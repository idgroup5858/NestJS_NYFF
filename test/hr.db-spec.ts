import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, Like } from 'typeorm';
import { Setting } from '../src/database/setting.entity';
import { addDays, toDate } from '../src/domain/hr-time';
import { HrKeysService } from '../src/faceid/hr-keys.service';
import { Branch } from '../src/branches/branch.entity';
import {
  HrEvent,
  HrLeave,
  HrLink,
  HrPastTerms,
  HrPayment,
  HrPenalty,
  HrPlan,
  HrStaff,
} from '../src/hr/hr.entities';
import { HrService } from '../src/hr/hr.service';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN, BRANCH_CHILONZOR as C, BRANCH_YUNUSOBOD as Y } from './fixtures/demo-data';
import { createTestApp } from './test-app';

/**
 * HR davomat (2026-12-22): filial HR dasturi xodimlar ro'yxati va o'tishlarni yuboradi, eski oylik ma'lumotlari bir marta
 * ko'chadi; oylik, reja, jarima, ruxsat va to'lovlar — admin panelda. 2026-10: 22 ish kuni (Du–Ju), kuniga 9 soat.
 */

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALI = uid(1);
const VALI = uid(2);

const person = (id: string, employeeNo: number, lastName: string, firstName: string, extra: object = {}) => ({
  uid: id,
  employeeNo,
  firstName,
  lastName,
  middleName: null,
  status: 'active',
  dismissedAt: null,
  addedAt: '2026-09-01',
  ...extra,
});
const STAFF = [person(ALI, 1, 'Aliyev', 'Ali'), person(VALI, 2, 'Valiyev', 'Vali')];
const event = (id: string, date: string, time: string, status: string, label: string | null = null) => ({
  uid: id,
  occurredAt: toDate(date, time).toISOString(),
  status,
  label,
});
const PLAN = {
  name: 'Kunduzgi',
  shift: 'day',
  payType: 'monthly',
  checkIn: '09:00',
  checkOut: '18:00',
  breakStart: null,
  breakEnd: null,
  overtimeIn: '19:00',
  overtimeOut: '22:00',
  checkPenalty: true,
  breakPenalty: false,
  overtimePenalty: false,
  workDays: [1, 2, 3, 4, 5],
};
const IMPORT = {
  staff: STAFF,
  plans: [{ ref: 7, ...PLAN }],
  penalties: [{ payType: 'monthly', thresholdMinutes: 10, amount: 50_000, kind: 'fixed' }],
  terms: [
    {
      uid: ALI,
      salary: 2_200_000,
      overtimeRate: 20_000,
      overtimeType: 'hourly',
      planRef: 7,
      penaltyEnabled: true,
    },
    {
      uid: VALI,
      salary: 5_000_000,
      overtimeRate: 0,
      overtimeType: 'hourly',
      planRef: null,
      penaltyEnabled: true,
    },
  ],
  leaves: [
    {
      uid: ALI,
      type: 'days',
      dateFrom: '2026-10-07',
      dateTo: '2026-10-07',
      comment: 'kasal',
      createdAt: '2026-10-06T07:00:00.000Z',
    },
  ],
  payments: [
    {
      uid: ALI,
      type: 'advance',
      amount: 300_000,
      method: 'cash',
      comment: null,
      date: '2026-10-10',
      time: '12:00:00',
      salarySnapshot: 2_200_000,
      createdAt: '2026-10-10T07:00:00.000Z',
    },
  ],
};
/** Ali: 5-okt kech keldi (15 daqiqa), 6-okt o'z vaqtida + 2 soat qo'shimcha. */
const EVENTS = [
  event(ALI, '2026-10-05', '09:15:00', 'checkIn', 'Keldi'),
  event(ALI, '2026-10-05', '18:00:00', 'checkOut'),
  event(ALI, '2026-10-06', '09:00:00', 'checkIn'),
  event(ALI, '2026-10-06', '18:00:00', 'checkOut'),
  event(ALI, '2026-10-06', '19:00:00', 'overtimeIn'),
  event(ALI, '2026-10-06', '21:00:00', 'overtimeOut'),
];

describe('HR davomat', () => {
  let app: INestApplication;
  let ds: DataSource;
  let auth: { Authorization: string };
  const keys: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const post = async (branchId: string, path: string, body: object, code = 200) =>
    (await http().post(`/api/hr/${path}`).set('X-Hr-Key', keys[branchId]).send(body).expect(code)).body;
  const sync = (branchId: string, body: object = {}) =>
    post(branchId, 'sync', { staffHash: 'h1', events: [], seq: 0, ...body });
  const admin = async (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    code = 200,
    body?: object,
  ) => {
    const call = http()[method](`/api/hr-admin/${path}`).set(auth);
    return (await (body ? call.send(body) : call).expect(code)).body;
  };
  /** Ulangan filial: ro'yxat, ko'chirish va o'tishlar */
  const connect = async (branchId = C) => {
    await sync(branchId, { staff: STAFF });
    await post(branchId, 'import', IMPORT);
    await sync(branchId, { events: EVENTS });
  };
  const staffOf = async (branchId = C) => {
    const list: { id: string; employeeNo: number }[] = await admin('get', `staff?branchId=${branchId}`);
    return Object.fromEntries(list.map((row) => [row.employeeNo, row.id]));
  };
  const notices = async (branchId = C) => {
    const body = await http()
      .post('/api/hr/bot/sync')
      .set('X-Hr-Key', keys[branchId])
      .send({ done: [] })
      .expect(200);
    const requests: {
      id: number;
      kind: string;
      uid: string;
      managers: boolean;
      text: { uz: string; ru: string };
    }[] = body.body.requests;
    await http()
      .post('/api/hr/bot/sync')
      .set('X-Hr-Key', keys[branchId])
      .send({ done: requests.map((row) => row.id) })
      .expect(200);
    return requests;
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  const cleanSettings = () =>
    ds.manager.delete(Setting, [{ key: Like('hr_key:%') }, { key: Like('telegram_hr%') }]);

  beforeEach(async () => {
    await seedDemo(app, { activity: false });
    await ds.query(
      'TRUNCATE hr_links, hr_plans, hr_penalties, hr_staff, hr_events, hr_leaves, hr_payments, hr_bot_requests CASCADE',
    );
    await cleanSettings();
    const { token } = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body;
    auth = { Authorization: `Bearer ${token}` };
    for (const id of [C, Y]) keys[id] = await app.get(HrKeysService).get(id);
  });

  afterAll(async () => {
    await cleanSettings();
    await app.close();
  });

  it("faqat HR kaliti bilan yuboriladi, faqat admin ko'radi", async () => {
    await http().post('/api/hr/sync').send({ staffHash: 'h', events: [] }).expect(401);
    await http().post('/api/hr/import').set('X-Hr-Key', `${C}.xato`).send(IMPORT).expect(401);
    await http().get('/api/hr-admin/branches').expect(401);
    const login = await http()
      .post('/api/auth/login')
      .send({ userId: 'usr_cashier_c1', pin: '1234' })
      .expect(200);
    for (const path of ['branches', 'staff', 'month?month=2026-10', 'payments'])
      await http()
        .get('/api/hr-admin/' + path)
        .set('Authorization', 'Bearer ' + login.body.token)
        .expect(403);
  });

  it("birinchi ulanish: ro'yxat so'raladi, eski ma'lumotlar bir marta ko'chadi", async () => {
    expect(await sync(C)).toMatchObject({ needImport: true, needStaff: true, unknown: [] });
    const first = await sync(C, { staff: STAFF, events: EVENTS });
    expect(first).toMatchObject({ needImport: true, needStaff: false, unknown: [] });
    // ko'chirishgacha ham shartlar beriladi (ko'chiradigan narsasi yo'q dastur shu bilan ishlayveradi)
    expect(first.terms).toMatchObject({ plans: [], leaves: [] });

    expect(await post(C, 'import', IMPORT)).toEqual({ imported: true });
    expect(await post(C, 'import', IMPORT)).toEqual({ imported: false });
    expect(await ds.manager.count(HrPayment)).toBe(1);
    const [leave] = await ds.manager.find(HrLeave);
    expect(leave.createdAt.toISOString()).toBe('2026-10-06T07:00:00.000Z');

    const after = await sync(C, { revision: first.revision });
    expect(after.needImport).toBe(false);
    expect(after.terms.plans).toHaveLength(1);
    expect(after.terms.staff).toEqual([
      { uid: ALI, planId: after.terms.plans[0].id, penaltyEnabled: true },
      { uid: VALI, planId: null, penaltyEnabled: false },
    ]);
    expect(after.terms.leaves).toMatchObject([{ uid: ALI, type: 'days', dateFrom: '2026-10-07' }]);
    // oylik summasi filialga qaytmaydi
    expect(JSON.stringify(after)).not.toContain('2200000');
    expect((await sync(C, { revision: after.revision })).terms).toBeUndefined();

    const branches = await admin('get', 'branches');
    expect(branches.find((row: { id: string }) => row.id === C)).toMatchObject({
      hasKey: true,
      staffCount: 2,
    });
    expect(branches.find((row: { id: string }) => row.id === C).importedAt).not.toBeNull();
    expect(branches.find((row: { id: string }) => row.id === Y)).toMatchObject({
      syncedAt: null,
      staffCount: 0,
    });
  });

  it('oylik jadval: necha kun keldi, ish vaqti, hisoblangan oylik, berilgani va qolgani', async () => {
    await connect();
    const month = await admin('get', `month?month=2026-10&branchId=${C}`);
    expect(month.days).toHaveLength(31);
    expect(month.items.map((row: { staff: { fullName: string } }) => row.staff.fullName)).toEqual([
      'Aliyev Ali',
      'Valiyev Vali',
    ]);
    const [ali, vali] = month.items;
    expect(ali.days).toMatchObject({
      '2026-10-04': 'dayOff',
      '2026-10-05': 'late',
      '2026-10-06': 'present',
      '2026-10-07': 'leave',
      '2026-10-08': 'absent',
    });
    expect(ali).toMatchObject({
      planName: 'Kunduzgi',
      payType: 'monthly',
      presentDays: 2,
      lateDays: 1,
      absentDays: 19,
      workDays: 22,
    });
    // 8:45 + 9:00 + 2:00 qo'shimcha
    expect(ali.workSeconds).toBe(19.75 * 3600);
    expect(ali.overtimeSeconds).toBe(2 * 3600);
    expect(ali.penaltySeconds).toBe(900);
    const hourly = 2_200_000 / (22 * 9);
    const earned = Math.round(hourly * 19.75);
    expect(ali.salary).toMatchObject({
      mode: 'calculated',
      earned,
      penaltyAmount: 50_000,
      overtimeAmount: 40_000,
    });
    expect(ali.salary.total).toBe(Math.round(hourly * 19.75 - 50_000 + 40_000));
    expect(ali).toMatchObject({ paid: 300_000, bonus: 0, debtTotal: 0, toPay: ali.salary.total - 300_000 });
    // rejasiz — qat'iy oylik
    expect(vali).toMatchObject({
      planName: null,
      presentDays: 0,
      salary: { mode: 'fixed', total: 5_000_000 },
      toPay: 5_000_000,
    });
    expect(vali.days['2026-10-05']).toBe('noPlan');

    // boshqa filial — bo'sh, filialsiz — hammasi; qo'shilgandan oldingi oy — hech kim
    expect((await admin('get', `month?month=2026-10&branchId=${Y}`)).items).toEqual([]);
    expect((await admin('get', 'month?month=2026-10')).items).toHaveLength(2);
    expect((await admin('get', 'month?month=2026-08')).items).toEqual([]);
    await admin('get', 'month?month=2026-13', 400);
  });

  it("kunlik ko'rinish va bitta xodim: o'tishlar, ruxsat bilan hisob, oy yakuni", async () => {
    await connect();
    const today = await admin('get', 'today?date=2026-10-05');
    expect(today).toMatchObject({ date: '2026-10-05', total: 2, present: 1, late: 1, absent: 0, onLeave: 0 });
    expect(today.items[0]).toMatchObject({
      fullName: 'Aliyev Ali',
      status: 'late',
      firstIn: '09:15:00',
      lastOut: '18:00:00',
      lateSeconds: 900,
    });
    expect(await admin('get', 'today?date=2026-10-07')).toMatchObject({ onLeave: 1, present: 0 });
    await admin('get', 'today?date=2026-02-30', 400);

    const { 1: ali } = await staffOf();
    const plain = await admin('get', `staff/${ali}/attendance?from=2026-10-05&to=2026-10-07`);
    expect(plain.plan.name).toBe('Kunduzgi');
    expect(plain.days.map((day: { status: string }) => day.status)).toEqual(['late', 'present', 'leave']);
    expect(plain.days[0].events[0]).toEqual({
      occurredAt: '2026-10-05T04:15:00.000Z',
      date: '2026-10-05',
      time: '09:15:00',
      status: 'checkIn',
      label: 'Keldi',
      manual: false,
      ignored: false,
    });
    expect(plain.pastTerms).toEqual([]);
    expect(plain.totals.workSeconds).toBe(19.75 * 3600);
    const withLeave = await admin(
      'get',
      `staff/${ali}/attendance?from=2026-10-05&to=2026-10-07&includeLeave=true`,
    );
    expect(withLeave.totals.workSeconds).toBe(28.75 * 3600);
    await admin('get', `staff/${ali}/attendance?from=2026-10-07&to=2026-10-05`, 400);
    await admin('get', `staff/${ali}/attendance?from=2020-01-01&to=2026-10-05`, 400);
    await admin('get', 'staff/yoq/attendance?from=2026-10-05&to=2026-10-05', 404);

    const own = await admin('get', `staff/${ali}/month?month=2026-10`);
    expect(own).toMatchObject({
      paid: 300_000,
      debt: 0,
      payments: [{ amount: 300_000, staffName: 'Aliyev Ali' }],
    });
    expect(own.toPay).toBe(own.salary.total - 300_000);

    const events = await admin('get', 'events?search=ali&limit=4');
    expect(events).toMatchObject({ total: 6, page: 1, limit: 4 });
    expect(events.items[0]).toMatchObject({
      date: '2026-10-06',
      time: '21:00:00',
      status: 'overtimeOut',
      fullName: 'Aliyev Ali',
      branchId: C,
    });
    expect((await admin('get', 'events?from=2026-10-05&to=2026-10-05')).total).toBe(2);
    expect((await admin('get', `events?branchId=${Y}`)).total).toBe(0);
  });

  it("qayta yuborilgan o'tish takrorlanmaydi, holati aniqlashsa — yangilanadi; notanish xodimniki saqlanmaydi", async () => {
    await connect();
    await sync(C, { events: [...EVENTS, EVENTS[0]] });
    expect(await ds.manager.count(HrEvent)).toBe(6);
    await sync(C, { events: [event(ALI, '2026-10-05', '18:00:00', 'breakOut')] });
    expect(await ds.manager.countBy(HrEvent, { status: 'breakOut' })).toBe(1);
    expect(await ds.manager.count(HrEvent)).toBe(6);

    const stranger = uid(99);
    const result = await sync(C, {
      events: [
        event(stranger, '2026-10-05', '10:00:00', 'checkIn'),
        event(VALI, '2026-10-05', '10:00:00', 'checkIn'),
      ],
    });
    expect(result.unknown).toEqual([stranger]);
    expect(await ds.manager.count(HrEvent)).toBe(7);
    // boshqa filial shu uid bilan bu xodimga yoza olmaydi
    expect((await sync(Y, { events: [event(ALI, '2026-10-05', '10:00:00', 'checkIn')] })).unknown).toEqual([
      ALI,
    ]);
    await post(
      C,
      'sync',
      { staffHash: 'h', events: [{ uid: ALI, occurredAt: 'kecha', status: 'checkIn' }] },
      400,
    );
  });

  it("ikki filialda ishlaydigan odam — ikkita alohida xodim; tabel raqami bir xil bo'lsa ham aralashmaydi", async () => {
    await connect(C);
    await connect(Y);
    const items = (await admin('get', 'month?month=2026-10')).items;
    expect(items).toHaveLength(4);
    expect(new Set(items.map((row: { staff: { id: string } }) => row.staff.id)).size).toBe(4);
    const { 1: ali } = await staffOf(C);
    await admin('patch', `staff/${ali}`, 200, { salary: 9_000_000 });
    const other = await staffOf(Y);
    expect((await ds.manager.findOneByOrFail(HrStaff, { id: other[1] })).salary).toBe(2_200_000);
  });

  it("filialda bo'shatilgan / o'chirilgan xodim: tarixi qoladi, narsasi yo'g'i o'chadi; dastur qayta o'rnatilsa — ulanadi", async () => {
    await connect();
    const extra = person(uid(3), 3, 'Yangi', 'Xodim');
    await sync(C, { staff: [...STAFF, extra], staffHash: 'h2' });
    const before = await staffOf();
    expect(Object.keys(before)).toHaveLength(3);

    // Vali bo'shatildi, uchinchisi butunlay o'chirildi
    const dismissed = person(VALI, 2, 'Valiyev', 'Vali', { status: 'dismissed', dismissedAt: '2026-10-20' });
    await sync(C, { staff: [STAFF[0], dismissed], staffHash: 'h3' });
    expect(await ds.manager.existsBy(HrStaff, { id: before[3] })).toBe(false);
    expect(await admin('get', `staff?status=dismissed`)).toMatchObject([
      { id: before[2], dismissedAt: '2026-10-20', salary: 5_000_000 },
    ]);
    expect((await admin('get', 'month?month=2026-10')).items).toHaveLength(2);
    expect((await admin('get', 'month?month=2026-11')).items).toHaveLength(1);

    // HR dasturi qayta o'rnatildi: hamma uid yangi, "qo'shilgan kun" ham
    const again = person(uid(51), 1, 'aliyev', 'ALI', { addedAt: '2026-12-01' });
    await sync(C, { staff: [], staffHash: 'h4' });
    expect(await staffOf()).toEqual({});
    await sync(C, { staff: [again], staffHash: 'h5' });
    expect((await staffOf())[1]).toBe(before[1]);
    const ali = await ds.manager.findOneByOrFail(HrStaff, { id: before[1] });
    expect(ali).toMatchObject({
      uid: uid(51),
      salary: 2_200_000,
      status: 'active',
      removedAt: null,
      dismissedAt: null,
      addedAt: '2026-09-01',
    });
    // raqami bir xil, ismi boshqa — yangi odam
    await sync(C, { staff: [again, person(uid(52), 2, 'Boshqa', 'Odam')], staffHash: 'h6' });
    expect((await staffOf())[2]).not.toBe(before[2]);
  });

  it("oylik belgilash: reja filialga mos bo'lsin, rejasiz jarima yo'q; o'zgarish darhol hisobda", async () => {
    await connect();
    const { 1: ali, 2: vali } = await staffOf();
    const daily = await admin('post', 'plans', 201, {
      ...PLAN,
      name: ' Kunlik ',
      payType: 'daily',
      workDays: [6, 1, 2, 3, 4, 5],
    });
    expect(daily).toMatchObject({ name: 'Kunlik', branchId: null, workDays: [1, 2, 3, 4, 5, 6] });
    const foreign = await admin('post', 'plans', 201, { ...PLAN, branchId: Y });

    expect(
      await admin('patch', `staff/${vali}`, 200, { planId: daily.id, salary: 90_000, penaltyEnabled: true }),
    ).toMatchObject({
      planId: daily.id,
      salary: 90_000,
      penaltyEnabled: true,
    });
    await admin('patch', `staff/${vali}`, 404, { planId: foreign.id });
    await admin('patch', `staff/${vali}`, 400, { salary: -1 });
    expect(await admin('patch', `staff/${ali}`, 200, { planId: null, penaltyEnabled: true })).toMatchObject({
      planId: null,
      penaltyEnabled: false,
      salary: 2_200_000,
    });
    const items = (await admin('get', 'month?month=2026-10')).items;
    expect(items[0].salary).toMatchObject({ mode: 'fixed', total: 2_200_000 });
    expect(items[1]).toMatchObject({ workDays: 27, payType: 'daily' });

    // filial yangi rejani keyingi almashinuvda oladi
    const { terms } = await sync(C, { revision: 'eski' });
    expect(terms.plans.map((plan: { id: string }) => plan.id)).toContain(daily.id);
    expect(terms.plans.map((plan: { id: string }) => plan.id)).not.toContain(foreign.id);
    expect(terms.staff.find((row: { uid: string }) => row.uid === VALI)).toEqual({
      uid: VALI,
      planId: daily.id,
      penaltyEnabled: true,
    });
  });

  it("ish rejasi: noto'g'ri vaqt, band reja va filialini almashtirish", async () => {
    await connect();
    const [plan] = await admin('get', 'plans');
    expect(plan).toMatchObject({ name: 'Kunduzgi', branchId: C, staffCount: 1 });
    expect((await admin('post', 'plans', 400, { ...PLAN, checkOut: '09:00' })).code).toBe('invalid_period');
    expect((await admin('post', 'plans', 400, { ...PLAN, workDays: [] })).code).toBe('invalid_period');
    expect((await admin('post', 'plans', 400, { ...PLAN, name: '  ' })).code).toBe('name_required');
    await admin('post', 'plans', 400, { ...PLAN, checkIn: '25:00' });
    expect((await admin('patch', `plans/${plan.id}`, 409, { branchId: Y })).code).toBe('in_use');
    // boshqa filial xodimining avvalgi shartida bo'lsa ham
    const { 2: vali } = await staffOf();
    const common = await admin('post', 'plans', 201, PLAN);
    await admin('patch', `staff/${vali}`, 200, { planId: common.id, from: null });
    await admin('patch', `staff/${vali}`, 200, { planId: null, from: '2026-10-05' });
    expect((await admin('patch', `plans/${common.id}`, 409, { branchId: Y })).code).toBe('in_use');
    await admin('patch', `plans/${common.id}`, 200, { branchId: C });
    await admin('patch', `staff/${vali}`, 200, { from: null });
    await admin('delete', `plans/${common.id}`, 204);
    expect(
      await admin('patch', `plans/${plan.id}`, 200, { branchId: null, checkOut: '17:00' }),
    ).toMatchObject({
      id: plan.id,
      branchId: null,
      checkOut: '17:00',
      checkIn: '09:00',
      overtimeIn: '19:00',
      staffCount: 1,
    });
    expect(
      (await admin('patch', `plans/${plan.id}`, 200, { overtimeIn: null, overtimeOut: null })).overtimeIn,
    ).toBeNull();
    expect((await admin('delete', `plans/${plan.id}`, 409)).code).toBe('in_use');
    const { 1: ali } = await staffOf();
    await admin('patch', `staff/${ali}`, 200, { planId: null });
    await admin('delete', `plans/${plan.id}`, 204);
    await admin('delete', `plans/${plan.id}`, 404);
  });

  it('jarima: boshqa filialniki qo‘llanmaydi, foiz 100 dan oshmaydi', async () => {
    await connect();
    const [own] = await admin('get', 'penalties');
    await admin('delete', `penalties/${own.id}`, 204);
    const total = async () =>
      (await admin('get', `month?month=2026-10&branchId=${C}`)).items[0].salary.penaltyAmount;
    expect(await total()).toBe(0);
    const rule = { payType: 'monthly', thresholdMinutes: 15, amount: 10, kind: 'percent' };
    const foreign = await admin('post', 'penalties', 201, { ...rule, branchId: Y });
    expect(await total()).toBe(0);
    await admin('patch', `penalties/${foreign.id}`, 200, { branchId: null });
    expect(await total()).toBe(220_000);
    expect((await admin('patch', `penalties/${foreign.id}`, 400, { amount: 101 })).code).toBe(
      'invalid_amount',
    );
    expect((await admin('post', 'penalties', 400, { ...rule, amount: 200 })).code).toBe('invalid_amount');
  });

  it("ruxsat: bitta xodimga yoki filialdagi hammaga; faqat xodimning o'ziga xabar boradi", async () => {
    await connect(C);
    await connect(Y);
    const { 1: ali } = await staffOf();
    const hours = { type: 'hours', date: '2026-10-08', timeFrom: '09:00', timeTo: '11:30' };
    expect(await admin('post', 'leaves', 201, { staffId: ali, ...hours })).toEqual({ created: 1 });
    const [notice] = await notices();
    expect(notice).toMatchObject({ kind: 'notice', uid: ALI, managers: false });
    expect(notice.text.uz).toContain('Sizga ruxsat berildi');
    expect(notice.text.uz).toContain('08.10.2026 09:00');
    expect(notice.text.uz).toContain('2 soat 30 daqiqa');
    expect(notice.text.ru).toContain('08.10.2026 09:00');
    expect(notice.text.ru).not.toContain('ruxsat');

    expect(
      await admin('post', 'leaves', 201, {
        allStaff: true,
        branchId: C,
        type: 'days',
        dateFrom: '2026-10-12',
        dateTo: '2026-10-13',
      }),
    ).toEqual({ created: 2 });
    expect((await notices()).map((row) => row.uid).sort()).toEqual([ALI, VALI]);
    expect(await notices(Y)).toEqual([]);
    const page = await admin('get', `leaves?staffId=${ali}`);
    expect(page.total).toBe(3);
    expect(page.items[0]).toMatchObject({
      type: 'days',
      dateFrom: '2026-10-12',
      staffName: 'Aliyev Ali',
      employeeNo: 1,
      branchId: C,
    });
    expect((await admin('get', 'month?month=2026-10')).items[0].days).toMatchObject({
      '2026-10-12': 'leave',
      '2026-10-13': 'leave',
    });

    const id = page.items[0].id;
    expect(await admin('patch', `leaves/${id}`, 200, { ...hours })).toMatchObject({
      type: 'hours',
      dateFrom: null,
      date: '2026-10-08',
    });
    expect((await admin('patch', `leaves/${id}`, 400, { timeTo: '09:00' })).code).toBe('invalid_period');
    await admin('delete', `leaves/${id}`, 204);
    expect((await notices()).map((row) => row.text.uz.split('\n')[0])).toEqual([
      '🌴 <b>Sizga ruxsat berildi</b>',
      '❌ <b>Ruxsatingiz bekor qilindi</b>',
    ]);

    for (const bad of [
      { type: 'days', dateFrom: '2026-10-13', dateTo: '2026-10-12' },
      { type: 'days', dateFrom: '2026-02-30', dateTo: '2026-03-01' },
      { type: 'days' },
      { type: 'hours', date: '2026-10-08' },
    ])
      expect((await admin('post', 'leaves', 400, { staffId: ali, ...bad })).code).toBe('invalid_period');
    await admin('post', 'leaves', 400, { type: 'days', dateFrom: '2026-10-12', dateTo: '2026-10-12' });
    // 2 filialdan ko'chirilgan + 3 ta yangi − 1 ta o'chirilgan
    expect(await ds.manager.count(HrLeave)).toBe(4);
  });

  it("to'lov: oy yakunida ayriladi, bonus va qarz alohida; rahbar va xodimga xabar", async () => {
    await connect();
    const { 1: ali } = await staffOf();
    const pay = (type: string, amount: number, date = '2026-10-15') =>
      admin('post', 'payments', 201, {
        staffId: ali,
        type,
        amount,
        method: 'card',
        date,
        time: '10:05',
        comment: ' <b>x</b> ',
      });
    const advance = await pay('advance', 200_000);
    expect(advance).toMatchObject({
      staffName: 'Aliyev Ali',
      comment: '<b>x</b>',
      time: '10:05',
      branchId: C,
    });
    await pay('bonus', 70_000);
    await pay('debt', 40_000, '2026-09-15');
    const row = (await admin('get', 'month?month=2026-10')).items[0];
    expect(row).toMatchObject({
      paid: 500_000,
      bonus: 70_000,
      debtTotal: 40_000,
      toPay: row.salary.total - 500_000,
    });

    const [first] = await notices();
    expect(first).toMatchObject({ kind: 'notice', uid: ALI, managers: true });
    expect(first.text.uz).toContain("To'lov qo'shildi");
    expect(first.text.uz).toContain("200 000 so'm");
    expect(first.text.uz).toContain("Shu oy berilgan (avans + oylik): 500 000 so'm");
    expect(first.text.uz).toContain('&lt;b&gt;x&lt;/b&gt;');
    // belgilangan oylik xabarga yozilmaydi (guruhdagi rahbarlar ham ko'radi)
    expect(first.text.uz + first.text.ru).not.toContain('2 200 000');

    expect(
      await admin('patch', `payments/${advance.id}`, 200, { amount: 100_000, comment: '' }),
    ).toMatchObject({ amount: 100_000, comment: null, type: 'advance' });
    expect(await notices()).toEqual([]);
    expect((await admin('patch', `payments/${advance.id}`, 400, { amount: 0 })).code).toBe('invalid_amount');
    for (const bad of [{ date: null }, { time: null }])
      await admin('patch', `payments/${advance.id}`, 400, bad);
    expect(
      (await admin('post', 'payments', 400, { staffId: ali, type: 'advance', amount: -5, method: 'cash' }))
        .code,
    ).toBe('invalid_amount');
    expect(
      (
        await admin('post', 'payments', 400, {
          staffId: ali,
          type: 'advance',
          amount: 5,
          method: 'cash',
          date: '2026-02-30',
        })
      ).code,
    ).toBe('invalid_period');
    expect(await admin('get', `payments?month=2026-10&staffId=${ali}`)).toHaveLength(3);
    expect(await admin('get', `payments?month=2026-10&branchId=${Y}`)).toEqual([]);

    await admin('delete', `payments/${advance.id}`, 204);
    const [removed] = await notices();
    expect(removed.text.uz).toContain("To'lov bekor qilindi");
    expect(removed.text.uz).toContain("Shu oy berilgan (avans + oylik): 300 000 so'm");
    await admin('delete', `payments/${advance.id}`, 404);
  });

  it('tungi smena oy chegarasida: oxirgi kunga kelgan xodim keyingi oyning 1-sanasida chiqadi', async () => {
    await connect();
    const { 2: vali } = await staffOf();
    const night = await admin('post', 'plans', 201, {
      ...PLAN,
      name: 'Tungi',
      shift: 'night',
      payType: 'hourly',
      checkIn: '22:00',
      checkOut: '06:00',
      workDays: [1, 2, 3, 4, 5, 6, 7],
    });
    await admin('patch', `staff/${vali}`, 200, { planId: night.id, salary: 10_000 });
    await sync(C, {
      events: [
        event(VALI, '2026-10-31', '22:00:00', 'checkIn'),
        event(VALI, '2026-11-01', '06:00:00', 'checkOut'),
      ],
    });
    const october = (await admin('get', 'month?month=2026-10')).items[1];
    expect(october.days['2026-10-31']).toBe('present');
    expect(october.salary.total).toBe(80_000);
    const november = (await admin('get', 'month?month=2026-11')).items[1];
    expect(november).toMatchObject({ presentDays: 0, workSeconds: 0 });
    expect(november.days['2026-11-01']).toBe('absent');
  });

  it("katta ro'yxat ham o'tadi (body chegarasi), davomati bor filial o'chirilmaydi", async () => {
    await sync(C, { staff: STAFF });
    const payments = Array.from({ length: 6_000 }, (_, i) => ({
      ...IMPORT.payments[0],
      amount: i + 1,
      comment: 'x'.repeat(200),
    }));
    const events = Array.from({ length: 500 }, (_, i) =>
      event(ALI, addDays('2025-01-01', i), '09:00:00', 'checkIn', 'x'.repeat(60)),
    );
    expect(await post(C, 'import', { ...IMPORT, payments })).toEqual({ imported: true });
    await sync(C, { events });
    expect(await ds.manager.count(HrPayment)).toBe(6_000);
    expect(await ds.manager.count(HrEvent)).toBe(500);
    expect((await http().delete(`/api/branches/${C}`).set(auth).expect(409)).body.code).toBe('in_use');
  });

  it("oldin qo'shilgan o'tishlar (HR dasturi keyin ulangan) ham jadvalga tushadi", async () => {
    await sync(C, { staff: [person(ALI, 1, 'Aliyev', 'Ali', { addedAt: '2026-11-20' })] });
    await sync(C, { events: EVENTS });
    const { items } = await admin('get', 'month?month=2026-10');
    expect(items).toHaveLength(1);
    expect(items[0].presentDays).toBe(2);
  });

  it("markaz zaxira nusxadan tiklansa — filialdan hamma o'tish qayta so'raladi", async () => {
    expect(await sync(C, { staff: STAFF, events: EVENTS.slice(0, 2) })).toMatchObject({
      needEvents: false,
      seq: 1,
    });
    // o'tishsiz so'rov sanalmaydi; javobi yetib bormagan so'rov (filialda hali 0) ham muammo emas
    expect(await sync(C, { seq: 1 })).toMatchObject({ needEvents: false, seq: 1 });
    expect(await sync(C, { seq: 0, events: EVENTS.slice(2, 4) })).toMatchObject({
      needEvents: false,
      seq: 2,
    });

    // zaxira nusxa: oxirgi o'tishlar yo'q
    await ds.manager.update(HrLink, { branchId: C }, { seq: 1 });
    await ds.query('DELETE FROM hr_events');
    expect(await sync(C, { seq: 2, events: EVENTS.slice(4, 5) })).toMatchObject({ needEvents: true, seq: 1 });
    // filial hammasini qayta yuboradi
    expect(await sync(C, { seq: 1, events: EVENTS })).toMatchObject({ needEvents: false, seq: 2 });
    expect(await ds.manager.count(HrEvent)).toBe(EVENTS.length);
    await post(C, 'sync', { staffHash: 'h1', events: [], seq: -1 }, 400);
  });

  it("bo'sh dastur ko'chirildi deb belgilanmaydi; admin panelda belgilangan oylik ko'chirishda saqlanadi", async () => {
    await sync(C, { staff: STAFF });
    const empty = {
      staff: STAFF,
      plans: [],
      penalties: [],
      leaves: [],
      payments: [],
      terms: IMPORT.terms.map((terms) => ({ ...terms, salary: 0, overtimeRate: 0, planRef: null })),
    };
    expect(await post(C, 'import', empty)).toEqual({ imported: false });
    expect((await sync(C)).needImport).toBe(true);

    const { 1: ali } = await staffOf();
    await admin('patch', `staff/${ali}`, 200, { salary: 9_000_000 });
    expect(await post(C, 'import', IMPORT)).toEqual({ imported: true });
    const people = await ds.manager.find(HrStaff, { order: { employeeNo: 'ASC' } });
    expect(people.map((person) => [person.salary, person.planId !== null])).toEqual([
      [9_000_000, false],
      [5_000_000, false],
    ]);
    // reja va to'lovlar — ko'chgan
    expect(await ds.manager.count(HrPlan)).toBe(1);
    expect(await ds.manager.count(HrPayment)).toBe(1);
  });

  it("dastur qayta o'rnatilsa: ism boshqacha bo'lingan bo'lsa ham o'sha odam topiladi, ancha oldin ketgani — yo'q", async () => {
    const long = { lastName: 'Abdurahmonova-Sultonmurodova', firstName: 'Mohlaroyim Gulasalxon' };
    await sync(C, {
      staff: [
        person(uid(11), 1, 'Karimov', 'Abdul Aziz'),
        person(uid(12), 2, 'Valiyev', 'Vali', { middleName: 'Akbarovich' }),
        person(uid(13), 3, long.lastName, long.firstName),
        person(uid(14), 4, 'Toshmatov', 'Toshmat'),
        person(uid(15), 5, 'Eshmatov', 'Eshmat'),
        person(uid(16), 6, 'Karimov', 'Aziz', { middleName: 'Bahodirovich' }),
      ],
    });
    const old = await staffOf();
    for (const id of Object.values(old)) await admin('patch', `staff/${id}`, 200, { salary: 1_000_000 });
    // 5-tabel ancha oldin ishdan ketgan
    await ds.manager.update(HrStaff, { id: old[5] }, { removedAt: new Date(Date.now() - 40 * 86_400_000) });
    const device = `${long.firstName} ${long.lastName}`.slice(0, 32).split(' ');
    await sync(C, {
      staffHash: 'h2',
      staff: [
        person(uid(21), 1, 'Aziz Karimov', 'Abdul'),
        person(uid(22), 2, 'VALI', 'Valiyev'),
        person(uid(23), 3, device.slice(1).join(' '), device[0]),
        person(uid(24), 4, 'Boshqa', 'Odam'),
        person(uid(25), 5, 'Eshmatov', 'Eshmat'),
        person(uid(26), 6, 'Karimov', 'Aziz', { middleName: 'Olimovich' }),
      ],
    });
    const now = await ds.manager.find(HrStaff, { where: { branchId: C } });
    const byUid = Object.fromEntries(now.map((person) => [person.uid, person]));
    expect([21, 22, 23].map((n) => byUid[uid(n)].id)).toEqual([old[1], old[2], old[3]]);
    expect(byUid[uid(21)]).toMatchObject({ salary: 1_000_000, lastName: 'Aziz Karimov' });
    for (const [n, tabel] of [
      [24, 4],
      [25, 5],
      [26, 6],
    ]) {
      expect(byUid[uid(n)].id).not.toBe(old[tabel]);
      expect(byUid[uid(n)].salary).toBe(0);
    }
  });

  it("oylik oydan keyin qo'shilgan xodimga hisoblanmaydi; bo'shatilgan, lekin ishga kelgan — jadvalda ko'rinadi", async () => {
    await sync(C, {
      staff: [
        person(ALI, 1, 'Aliyev', 'Ali', { addedAt: '2026-12-10' }),
        person(VALI, 2, 'Valiyev', 'Vali', { status: 'dismissed', dismissedAt: '2026-10-31' }),
      ],
      events: [event(VALI, '2026-11-05', '09:00:00', 'checkIn')],
    });
    const { 1: ali } = await staffOf();
    const vali = (await admin('get', `staff?branchId=${C}&status=dismissed`))[0].id;
    for (const id of [ali, vali]) await admin('patch', `staff/${id}`, 200, { salary: 5_000_000 });
    const total = async (id: string, month: string) =>
      (await admin('get', `staff/${id}/month?month=${month}`)).salary.total;
    expect(await total(ali, '2026-11')).toBe(0);
    expect(await total(ali, '2026-12')).toBe(5_000_000);
    const november = (await admin('get', 'month?month=2026-11')).items;
    expect(november).toMatchObject([{ staff: { employeeNo: 2 }, salary: { total: 5_000_000 } }]);
    expect(await total(vali, '2026-11')).toBe(5_000_000);
    // oldingi oy uchun pul berilgan — demak ishlagan
    await admin('post', 'payments', 201, {
      staffId: ali,
      type: 'advance',
      amount: 1_000_000,
      method: 'cash',
      date: '2026-11-20',
    });
    expect(await admin('get', `staff/${ali}/month?month=2026-11`)).toMatchObject({ toPay: 4_000_000 });
  });

  it("filial ma'lumotini tozalash: hammasi filialdan qayta so'raladi; admin panelda to'lov bo'lsa — mumkin emas", async () => {
    await connect(C);
    await connect(Y);
    await admin('post', 'branches/yoq/reset', 404);
    await admin('post', `branches/${C}/reset`, 204);
    for (const entity of [HrStaff, HrPlan, HrPenalty]) {
      expect(await ds.manager.countBy(entity, { branchId: C })).toBe(0);
      expect(await ds.manager.countBy(entity, { branchId: Y })).not.toBe(0);
    }
    expect(await ds.manager.count(HrPayment)).toBe(1);
    expect(await ds.manager.count(HrEvent)).toBe(EVENTS.length);
    expect(await sync(C, { seq: 1 })).toMatchObject({
      needStaff: true,
      needImport: true,
      needEvents: true,
      seq: 0,
    });
    await connect(C);
    expect((await admin('get', `month?month=2026-10&branchId=${C}`)).items[0]).toMatchObject({
      presentDays: 2,
      paid: 300_000,
    });

    const { 1: ali } = await staffOf();
    await admin('post', 'payments', 201, { staffId: ali, type: 'advance', amount: 5, method: 'cash' });
    expect((await admin('post', `branches/${C}/reset`, 409)).code).toBe('in_use');
    expect(await ds.manager.countBy(HrStaff, { branchId: C })).toBe(2);

    // admin panelda kiritilgan ruxsat va filial rejasi ham to'xtatadi; o'chirilsa — mumkin
    const { 2: vali } = await staffOf(Y);
    const day = { type: 'days', dateFrom: '2026-10-12', dateTo: '2026-10-12' };
    await admin('post', 'leaves', 201, { staffId: vali, ...day });
    await admin('post', `branches/${Y}/reset`, 409);
    await admin('delete', `leaves/${(await admin('get', `leaves?staffId=${vali}`)).items[0].id}`, 204);
    const plan = await admin('post', 'plans', 201, { ...PLAN, branchId: Y });
    await admin('post', `branches/${Y}/reset`, 409);
    await admin('delete', `plans/${plan.id}`, 204);
    await admin('post', `branches/${Y}/reset`, 204);
    // aloqa vaqti o'chmaydi — "dastur eski" degan yozuv chiqmasin
    const link = (await admin('get', 'branches')).find((row: { id: string }) => row.id === Y);
    expect(link).toMatchObject({ importedAt: null, syncedAt: expect.any(String), staffCount: 0 });
  });

  it("bo'shatilgan xodimga keyingi oyda pul berilsa — oyligi 0; yopilgan filialda faqat tarixi borlar", async () => {
    await connect();
    const { 2: vali } = await staffOf();
    await sync(C, {
      staffHash: 'h2',
      staff: [
        STAFF[0],
        person(VALI, 2, 'Valiyev', 'Vali', { status: 'dismissed', dismissedAt: '2026-10-31' }),
      ],
    });
    expect((await admin('get', 'month?month=2026-11')).items).toHaveLength(1);
    await admin('post', 'payments', 201, {
      staffId: vali,
      type: 'salary',
      amount: 5_000_000,
      method: 'cash',
      date: '2026-11-03',
    });
    const november = (await admin('get', 'month?month=2026-11')).items;
    expect(november).toHaveLength(2);
    expect(november[1]).toMatchObject({ salary: { total: 0 }, paid: 5_000_000, toPay: -5_000_000 });
    expect((await admin('get', `staff/${vali}/month?month=2026-11`)).salary.total).toBe(0);
    // tungi smenadan 1-sanada chiqib ketgani — yangi oyda ishlagani emas
    await sync(C, { staffHash: 'h2', events: [event(VALI, '2026-11-01', '00:40:00', 'checkOut')] });
    expect((await admin('get', `staff/${vali}/month?month=2026-11`)).salary.total).toBe(0);
    // bo'shatilgan deb yozilgan, lekin ishga kelgan — hisoblanadi (HR dasturidagidek)
    await sync(C, { staffHash: 'h2', events: [event(VALI, '2026-11-05', '09:00:00', 'checkIn')] });
    expect((await admin('get', `staff/${vali}/month?month=2026-11`)).salary.total).toBe(5_000_000);

    await ds.manager.update(Branch, { id: C }, { active: false });
    const names = async (month: string) =>
      (await admin('get', `month?month=${month}`)).items.map(
        (row: { staff: { employeeNo: number } }) => row.staff.employeeNo,
      );
    expect(await names('2026-10')).toEqual([1]);
    expect(await names('2026-11')).toEqual([2]);
    expect(await names('2026-12')).toEqual([]);
    expect((await admin('get', 'today?date=2026-10-05')).total).toBe(0);
  });

  // ───────────── 12 soatlik reja: kunlik pul, stavka tarixi, qo'lda tuzatish (2026-12-25) ─────────────

  /** Har kim har xil vaqtda keladi: 12 soatga belgilangan pul, kechikish tekshirilmaydi, hamma kun. */
  const FREE = {
    ...PLAN,
    name: '12 soatlik',
    shift: 'full',
    payType: 'daily',
    checkOut: '21:00',
    overtimeIn: null,
    overtimeOut: null,
    checkPenalty: false,
    workDays: [1, 2, 3, 4, 5, 6, 7],
  };
  /** Ali va Vali — 12 soatlik rejada, stavkasi 150 000 va 180 000; Alining o'tishlari [events] */
  const free = async (events: object[]) => {
    await sync(C, { staff: STAFF, events });
    const plan = await admin('post', 'plans', 201, FREE);
    const { 1: ali, 2: vali } = await staffOf();
    const terms = { planId: plan.id, from: null };
    await admin('patch', `staff/${ali}`, 200, { ...terms, salary: 150_000 });
    await admin('patch', `staff/${vali}`, 200, { ...terms, salary: 180_000 });
    return { ali, vali, planId: plan.id as string };
  };
  const pays = async (id: string, from: string, to: string) =>
    (await admin('get', `staff/${id}/attendance?from=${from}&to=${to}`)).days.map(
      (day: { pay: number }) => day.pay,
    );

  it('bugun: ishlayotganlarning shu daqiqagacha puli; kecha — yakuniy; tungi smena kechagi kunda', async () => {
    const { ali, vali } = await free([
      event(ALI, '2026-10-05', '09:00:00', 'checkIn'),
      event(ALI, '2026-10-05', '20:30:00', 'checkOut'),
      event(VALI, '2026-10-05', '18:00:00', 'checkIn'),
      event(ALI, '2026-10-06', '08:00:00', 'checkIn'),
    ]);
    const hr = app.get(HrService);
    const now = toDate('2026-10-06', '09:00:00');

    const today = await hr.today(C, undefined, now);
    expect(today).toMatchObject({
      date: '2026-10-06',
      total: 2,
      present: 1,
      absent: 0,
      working: 1,
      problems: 0,
      pay: 12_500,
    });
    expect(today.items).toMatchObject([
      { staffId: ali, status: 'present', openSeconds: 3600, pay: 0, openPay: 12_500, hourlyRate: 12_500 },
      { staffId: vali, status: 'notWorked', openSeconds: null, pay: 0, openPay: 0, salary: 180_000 },
    ]);
    expect(today.openBefore).toMatchObject([
      { staffId: vali, date: '2026-10-05', firstIn: '18:00:00', openSeconds: 15 * 3600, openPay: 180_000 },
    ]);

    const yesterday = await hr.today(undefined, '2026-10-05', now);
    expect(today.problemsBefore).toBe(0);
    expect(yesterday).toMatchObject({ present: 2, working: 1, pay: 143_750 + 180_000, openBefore: [] });
    // 12 soatdan ortig'i — pulsiz
    expect(yesterday.items[1]).toMatchObject({ staffId: vali, unpaidSeconds: 3 * 3600 });
    expect(yesterday.items[0]).toMatchObject({ pay: 143_750, workSeconds: 11.5 * 3600, lastOut: '20:30:00' });
    expect(await hr.staffDay(ali, '2026-10-05', now)).toEqual(yesterday.items[0]);

    // 16 soatdan keyin — «Chiqish» bosilmagan: pul yo'q, oylik jadvalda ham belgi
    const later = toDate('2026-10-06', '10:00:01');
    expect(await hr.today(C, undefined, later)).toMatchObject({ openBefore: [], problemsBefore: 1 });
    expect(await hr.today(C, '2026-10-05', later)).toMatchObject({ working: 0, problems: 1, pay: 143_750 });
    const month = await hr.month('2026-10', C, later);
    expect(month.items.map((row) => row.problems)).toEqual([[], ['2026-10-05']]);
    expect(month.items[1]).toMatchObject({ presentDays: 1, absentDays: 0, salary: { total: 0 } });
    expect(month.items[1].days['2026-10-04']).toBe('notWorked');
  });

  it("stavka o'zgarishi: tanlangan kundan, hamma kunlarga yoki faqat hozirgisi", async () => {
    const days = ['2026-10-05', '2026-10-06', '2026-10-07'];
    const { ali, planId } = await free(
      days.flatMap((date) => [
        event(ALI, date, '09:00:00', 'checkIn'),
        event(ALI, date, '21:00:00', 'checkOut'),
      ]),
    );
    const aliPays = () => pays(ali, days[0], days[2]);
    const history = async () =>
      (await ds.manager.find(HrPastTerms, { where: { staffId: ali }, order: { to: 'ASC' } })).map(
        ({ to, salary }) => [to, salary],
      );
    const set = (body: object, code = 200) => admin('patch', `staff/${ali}`, code, body);
    expect(await aliPays()).toEqual([150_000, 150_000, 150_000]);

    await set({ salary: 180_000, from: '2026-10-07' });
    expect(await aliPays()).toEqual([150_000, 150_000, 180_000]);
    const month = (await admin('get', `month?month=2026-10&branchId=${C}`)).items[0];
    expect(month).toMatchObject({ presentDays: 3, workDays: 31, salary: { total: 480_000 } });
    expect((await admin('get', `staff/${ali}/month?month=2026-10`)).salary.total).toBe(480_000);
    const day = await admin('get', `today?date=2026-10-05&branchId=${C}`);
    expect(day.items[0]).toMatchObject({ salary: 150_000, hourlyRate: 12_500, pay: 150_000 });

    // sanasiz — hozirgi shartning o'zi tuzatiladi
    await set({ salary: 200_000 });
    expect(await aliPays()).toEqual([150_000, 150_000, 200_000]);
    // o'rtaga qo'yilsa — undan keyingilari shu bilan almashadi
    await set({ salary: 120_000, from: '2026-10-06' });
    expect(await aliPays()).toEqual([150_000, 120_000, 120_000]);
    expect(await history()).toEqual([['2026-10-05', 150_000]]);
    // o'sha stavkaning o'zi, lekin keyinroq boshlangan ekan — oradagi kun eskisiga qaytadi
    await set({ salary: 120_000, from: '2026-10-07' });
    expect(await aliPays()).toEqual([150_000, 150_000, 120_000]);
    expect(await history()).toEqual([['2026-10-06', 150_000]]);
    await set({ salary: 120_000, from: '2026-10-07' });
    expect(await history()).toEqual([['2026-10-06', 150_000]]);
    // shu kundagi oldingi stavkaga qaytarildi — tarix ham kerak emas
    await set({ salary: 150_000, from: '2026-10-06' });
    expect(await history()).toEqual([]);

    // reja ham shartning bir qismi: avvalgi rejani o'chirib bo'lmaydi
    const other = await admin('post', 'plans', 201, { ...FREE, name: '15 soatlik', checkOut: '00:00' });
    await set({ planId: other.id, from: '2026-10-07' });
    expect(await aliPays()).toEqual([150_000, 150_000, 120_000]); // 12 soat ÷ 15
    const view = await admin('get', `staff/${ali}/attendance?from=${days[0]}&to=${days[2]}`);
    expect(view.pastTerms).toEqual([
      {
        to: '2026-10-06',
        salary: 150_000,
        overtimeRate: 0,
        overtimeType: 'hourly',
        planId,
        planName: '12 soatlik',
        payType: 'daily',
        penaltyEnabled: false,
      },
    ]);
    const { 2: vali } = await staffOf();
    await admin('patch', `staff/${vali}`, 200, { planId: null, from: null });
    expect((await admin('delete', `plans/${planId}`, 409)).code).toBe('in_use');

    await set({ salary: 240_000, from: null });
    expect(await aliPays()).toEqual([192_000, 192_000, 192_000]); // 15 soatlik reja — hamma kunga
    expect(await history()).toEqual([]);
    await admin('delete', `plans/${planId}`, 204);

    // faqat reja o'zgardi — orada oshgan stavka oldingi kunlarga yozilib qolmaydi
    const again = await admin('post', 'plans', 201, { ...FREE, name: '10 soatlik', checkOut: '19:00' });
    await set({ salary: 300_000, from: '2026-10-07' });
    await set({ planId: again.id, from: '2026-10-06' });
    expect(await history()).toEqual([
      ['2026-10-05', 240_000],
      ['2026-10-06', 240_000],
    ]);
    expect(await aliPays()).toEqual([192_000, 240_000, 300_000]);
    // o'zi o'sha stavka, lekin ertaroq kundan boshlangan ekan
    await set({ salary: 300_000, from: '2026-10-06' });
    expect(await aliPays()).toEqual([192_000, 300_000, 300_000]);
    await set({ salary: 240_000, planId: other.id, from: null });

    expect((await set({ salary: 1, from: '2099-01-01' }, 400)).code).toBe('invalid_period');
    expect((await set({ salary: 1, from: '2026-02-30' }, 400)).code).toBe('invalid_period');
    await set({ salary: 1, from: 'kecha' }, 400);
    expect(await aliPays()).toEqual([192_000, 192_000, 192_000]);
  });

  it('ruxsat kuni kelgan odam: hamma ekranda bir xil — oldingi va keyingi kun ham', async () => {
    const { ali, vali } = await free([
      event(ALI, '2026-10-05', '18:00:00', 'checkIn'), // «Chiqish» bosilmagan
      event(ALI, '2026-10-06', '07:30:00', 'checkIn'),
      event(ALI, '2026-10-06', '09:30:00', 'checkOut'),
      event(VALI, '2026-10-06', '18:00:00', 'checkIn'),
      event(VALI, '2026-10-07', '02:00:00', 'checkOut'),
    ]);
    const leave = { type: 'days', dateFrom: '2026-10-06', dateTo: '2026-10-06' };
    for (const staffId of [ali, vali]) await admin('post', 'leaves', 201, { ...leave, staffId });
    const seen = async (id: string, date: string) => {
      const day = async (from: string, to: string) =>
        (await admin('get', `staff/${id}/attendance?from=${from}&to=${to}`)).days.find(
          (item: { date: string }) => item.date === date,
        );
      const views = [
        (await admin('get', `today?date=${date}&branchId=${C}`)).items.find(
          (item: { staffId: string }) => item.staffId === id,
        ),
        await day(date, date),
        await day('2026-10-01', '2026-10-31'),
      ].map(({ status, problem, pay, workSeconds }) => ({ status, problem, pay, workSeconds }));
      expect(views[1]).toEqual(views[0]);
      expect(views[2]).toEqual(views[0]);
      return views[0];
    };
    expect(await seen(ali, '2026-10-05')).toMatchObject({ problem: 'noOut', pay: 0 });
    expect(await seen(ali, '2026-10-06')).toMatchObject({ status: 'leave', problem: null, pay: 0 });
    expect(await seen(vali, '2026-10-07')).toMatchObject({ status: 'notWorked', problem: null, pay: 0 });
    const month = (await admin('get', `month?month=2026-10&branchId=${C}`)).items;
    expect(month.map((row: { problems: string[] }) => row.problems)).toEqual([['2026-10-05'], []]);
    expect(month[1]).toMatchObject({ presentDays: 0, salary: { total: 0 } });
  });

  it('har kecha yarim tunda tanaffus: 12 soatlik chegara smena boshidan — kun ham, oy ham bir xil', async () => {
    // 14:00–23:30 va 00:00–02:30 yoki 12:00–23:30 va 00:00–00:30: har biri roppa-rosa 12 soat
    const dates = Array.from({ length: 26 }, (_, index) => addDays('2026-09-25', index));
    const { ali } = await free(
      dates.flatMap((date, index) => [
        event(ALI, date, index % 2 ? '12:00:00' : '14:00:00', 'checkIn'),
        event(ALI, date, '23:30:00', 'checkOut'),
        event(ALI, addDays(date, 1), '00:00:00', 'checkIn'),
        event(ALI, addDays(date, 1), index % 2 ? '00:30:00' : '02:30:00', 'checkOut'),
      ]),
    );
    const total = async (month: string) =>
      (await admin('get', `staff/${ali}/month?month=${month}`)).salary.total;
    expect((await total('2026-09')) + (await total('2026-10'))).toBe(26 * 150_000);
    const month = await pays(ali, '2026-10-01', '2026-10-31');
    const hr = app.get(HrService);
    for (const day of [2, 8, 9, 15, 20]) {
      const date = `2026-10-${String(day).padStart(2, '0')}`;
      expect((await hr.staffDay(ali, date)).pay).toBe(month[day - 1]);
      expect((await hr.today(C, date)).items[0]).toMatchObject({ pay: month[day - 1], unpaidSeconds: 0 });
    }
  });

  it("bosilmagan tugma: vaqti qo'lda yoziladi, adashgani hisobdan chiqariladi; filial qayta yuborsa ham saqlanadi", async () => {
    const events = [
      event(ALI, '2026-10-05', '09:00:00', 'checkIn'),
      event(ALI, '2026-10-06', '21:00:00', 'checkOut'),
    ];
    const { ali, vali } = await free(events);
    const path = `staff/${ali}/events`;
    const at = (value: string) => `${path}/${encodeURIComponent(value)}`;
    const day = async (date: string) => (await admin('get', `today?date=${date}&branchId=${C}`)).items[0];
    expect(await day('2026-10-05')).toMatchObject({ problem: 'noOut', pay: 0 });
    expect(await day('2026-10-06')).toMatchObject({ problem: 'noIn', pay: 0 });

    const out = await admin('post', path, 201, { date: '2026-10-05', time: '20:00', status: 'checkOut' });
    expect(out).toMatchObject({
      staffId: ali,
      occurredAt: '2026-10-05T15:00:00.000Z',
      time: '20:00:00',
      manual: true,
      ignored: false,
    });
    expect(await day('2026-10-05')).toMatchObject({ problem: null, pay: 137_500 });
    await admin('post', path, 201, { date: '2026-10-06', time: '09:00', status: 'checkIn' });
    expect(await day('2026-10-06')).toMatchObject({ problem: null, pay: 150_000 });
    expect(await pays(ali, '2026-10-05', '2026-10-06')).toEqual([137_500, 150_000]);

    // xato yozilgani o'chiriladi, terminalniki — faqat hisobdan chiqariladi
    await admin('delete', at(out.occurredAt), 204);
    await admin('delete', at(out.occurredAt), 404);
    expect((await admin('delete', at(events[0].occurredAt), 403)).code).toBe('forbidden');
    expect(await admin('patch', at(events[0].occurredAt), 200, { ignored: true })).toMatchObject({
      ignored: true,
      manual: false,
    });
    expect(await day('2026-10-05')).toMatchObject({ status: 'notWorked', problem: null });
    await sync(C, { events });
    expect((await day('2026-10-05')).status).toBe('notWorked');
    const journal = await admin('get', `events?staffId=${ali}`);
    expect(
      journal.items.map((row: { manual: boolean; ignored: boolean }) => [row.manual, row.ignored]),
    ).toEqual([
      [false, false],
      [true, false],
      [false, true],
    ]);
    await admin('patch', at(events[0].occurredAt), 200, { ignored: false });
    expect((await day('2026-10-05')).problem).toBe('noOut');

    // o'sha soniyada terminalniki bor — ustiga yozilmaydi
    const same = await admin('post', path, 201, { date: '2026-10-05', time: '09:00', status: 'checkIn' });
    expect(same.time).toBe('09:00:01');

    expect(
      (await admin('post', path, 400, { date: '2099-01-01', time: '09:00', status: 'checkIn' })).code,
    ).toBe('invalid_period');
    await admin('post', path, 400, { date: '2026-10-05', time: '25:00', status: 'checkIn' });
    await admin('post', path, 400, { date: '2026-10-05', time: '09:00', status: 'xato' });
    await admin('post', 'staff/yoq/events', 404, { date: '2026-10-05', time: '09:00', status: 'checkIn' });
    await admin('patch', `staff/${vali}/events/${encodeURIComponent(events[0].occurredAt)}`, 404, {
      ignored: true,
    });
    await admin('patch', `${path}/kecha`, 400, { ignored: true });
    await http().post(`/api/hr-admin/staff/${ali}/events`).send({}).expect(401);
    // tuzatilgan o'tishlari bor filialni tozalab bo'lmaydi — filialdan qayta kelmaydi
    expect((await admin('post', `branches/${C}/reset`, 409)).code).toBe('in_use');
    // hammasi qaytarilsa — mumkin
    for (const row of (await admin('get', `events?staffId=${ali}`)).items)
      if (row.manual) await admin('delete', at(row.occurredAt), 204);
    await ds.manager.delete(HrPlan, { branchId: C });
    await admin('post', `branches/${C}/reset`, 204);
  });
});
