import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { newId } from '../common/ids';
import { pageParams } from '../common/pagination';
import { splitByMonth } from '../domain/hr-balance';
import { changeTerms, type Terms } from '../domain/hr-terms';
import { isRealDate, localDate, localTime, monthBounds, toDate } from '../domain/hr-time';
import type { HrEventStatus, HrPaymentMethod } from '../domain/hr-types';
import { HrBotService } from '../hr-bot/hr-bot.service';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import { leaveNotice, paymentNotice, settlementNotice, type NoticePerson } from './hr-notices';
import { planRow } from './hr-sync.service';
import type {
  CreateHrEventDto,
  CreateHrLeaveDto,
  CreateHrPaymentDto,
  HrLeaveFields,
  HrListQuery,
  HrPenaltyDto,
  HrPlanDto,
  HrTermsDto,
  UpdateHrLeaveDto,
  UpdateHrPaymentDto,
  UpdateHrPenaltyDto,
  UpdateHrPlanDto,
} from './hr.dto';
import {
  HrEvent,
  hrFullName,
  HrLeave,
  HrPastTerms,
  HrPayment,
  HrPenalty,
  HrPlan,
  HrStaff,
} from './hr.entities';
import {
  HrService,
  inBranch,
  searchStaff,
  toEventView,
  toPaymentView,
  toPlanView,
  toStaffView,
} from './hr.service';

type LeaveValues = Pick<HrLeave, 'type' | 'dateFrom' | 'dateTo' | 'date' | 'timeFrom' | 'timeTo' | 'comment'>;

/**
 * HR davomat — boshqarish (admin, 2026-12-22): oylik belgilash, ish rejalari, jarimalar, ruxsatlar va to'lovlar. Reja va
 * ruxsatlarni filial HR dasturi keyingi almashinuvda oladi; to'lov va ruxsat xabari Telegram'ga filial orqali boradi.
 */
@Injectable()
export class HrManageService {
  private readonly logger = new Logger('Hr');

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hr: HrService,
    private readonly bot: HrBotService,
  ) {}

  private get em() {
    return this.dataSource.manager;
  }

  // ───────────────────────── oylik belgilash ─────────────────────────

  /**
   * Shart [dto.from] kunidan: oldingi kunlar avvalgisi bo'yicha hisoblanaveradi, keyingilarida faqat yuborilgan maydonlar
   * almashadi. Hozirgisi — `hr_staff` da, avvalgilari — `hr_past_terms` da.
   */
  async setTerms(id: string, dto: HrTermsDto, now = new Date()) {
    const { from } = dto;
    if (from && (!isRealDate(from) || from > localDate(now))) fail('invalid_period', from);
    await this.dataSource.transaction(async (em) => {
      const staff =
        (await em.findOne(HrStaff, { where: { id }, lock: { mode: 'pessimistic_write' } })) ??
        fail('not_found', `staff ${id}`);
      const planId = dto.planId === undefined ? staff.planId : dto.planId || null;
      if (planId && planId !== staff.planId) {
        const usable = await em.existsBy(HrPlan, [
          { id: planId, branchId: staff.branchId },
          { id: planId, branchId: IsNull() },
        ]);
        if (!usable) fail('not_found', `plan ${planId}`);
      }
      const change = defined<Partial<Terms>>({
        salary: dto.salary ?? undefined,
        overtimeRate: dto.overtimeRate ?? undefined,
        overtimeType: dto.overtimeType ?? undefined,
        planId: dto.planId === undefined ? undefined : planId,
        penaltyEnabled: dto.penaltyEnabled ?? undefined,
      });
      const next = pickTerms({ ...staff, ...change });
      // rejasiz xodimda kechikish degan narsa yo'q
      if (planId === null) next.penaltyEnabled = false;
      if (from === null) await em.delete(HrPastTerms, { staffId: id });
      else if (from) await changePastTerms(em, staff, change, from);
      await em.update(HrStaff, id, next);
    });
    return toStaffView(await this.hr.findStaff(id));
  }

  // ───────────────────────── o'tishlarni tuzatish ─────────────────────────

  /** Shu soniyada boshqa o'tish bo'lsa — keyingisiga (terminalniki ustiga yozilmasin). */
  async createEvent(staffId: string, dto: CreateHrEventDto, userId: string, now = new Date()) {
    const staff = await this.hr.findStaff(staffId);
    if (!isRealDate(dto.date)) fail('invalid_period', dto.date);
    const at = toDate(dto.date, dto.time);
    if (at > now) fail('invalid_period', `${dto.date} ${dto.time}`);
    return this.punch(staff, dto.status, at, userId);
  }

  /** Qo'lda yozilgan o'tish; vaqtini chaqiruvchi tekshirgan. */
  async punch(staff: HrStaff, status: HrEventStatus, at: Date, editedBy: string) {
    const staffId = staff.id;
    while (await this.em.existsBy(HrEvent, { staffId, occurredAt: at })) at = new Date(at.getTime() + 1000);
    const event: HrEvent = {
      staffId,
      occurredAt: at,
      date: localDate(at),
      time: localTime(at),
      status,
      label: null,
      manual: true,
      ignored: false,
      editedBy,
    };
    await this.em.insert(HrEvent, event);
    return toEventView(event, staff);
  }

  async updateEvent(staffId: string, at: string, ignored: boolean, userId: string) {
    const event = await this.findEvent(staffId, at);
    await this.em.update(HrEvent, { staffId, occurredAt: event.occurredAt }, { ignored, editedBy: userId });
    return toEventView({ ...event, ignored }, event.staff!);
  }

  async removeEvent(staffId: string, at: string): Promise<void> {
    const event = await this.findEvent(staffId, at);
    // terminalniki o'chirilmaydi: filial qayta yuborishi mumkin — u hisobdan chiqariladi
    if (!event.manual) fail('forbidden', 'terminal');
    await this.em.delete(HrEvent, { staffId, occurredAt: event.occurredAt });
  }

  // ───────────────────────── ish rejalari ─────────────────────────

  async plans() {
    const plans = await this.em.find(HrPlan, { order: { createdAt: 'ASC', id: 'ASC' } });
    const counts: { planId: string; count: number }[] = await this.em.query(
      `SELECT "planId", COUNT(*)::int AS count FROM hr_staff WHERE status = 'active' AND "planId" IS NOT NULL GROUP BY "planId"`,
    );
    const countOf = new Map(counts.map((row) => [row.planId, row.count]));
    return plans.map((plan) => toPlanView(plan, countOf.get(plan.id)));
  }

  async createPlan(dto: HrPlanDto, now = new Date()) {
    const plan = planRow(dto, await this.branchScope(dto.branchId), now);
    checkPlan(plan);
    await this.em.insert(HrPlan, plan);
    return toPlanView(plan);
  }

  async updatePlan(id: string, dto: UpdateHrPlanDto) {
    const plan = (await this.em.findOneBy(HrPlan, { id })) ?? fail('not_found', `plan ${id}`);
    const branchId = dto.branchId === undefined ? plan.branchId : await this.branchScope(dto.branchId);
    // bitta filialga o'tkazilsa — boshqa filial xodimlari rejasiz qolmasin (avvalgi shartida ham: filial o'chirilsa reja ham o'chadi)
    if (branchId && branchId !== plan.branchId) {
      const elsewhere = Not(branchId);
      if (await this.em.existsBy(HrStaff, { planId: id, branchId: elsewhere })) fail('in_use', 'hr_staff');
      if (await this.em.existsBy(HrPastTerms, { planId: id, staff: { branchId: elsewhere } }))
        fail('in_use', 'hr_past_terms');
    }
    const next = { ...planRow({ ...plan, ...defined(dto) }, branchId, plan.createdAt), id };
    checkPlan(next);
    await this.em.update(HrPlan, id, next);
    return toPlanView(next, await this.em.countBy(HrStaff, { planId: id, status: 'active' }));
  }

  /** Xodimga (bo'shatilganiga ham) hozir yoki avval biriktirilgan reja o'chirilmaydi — `in_use`. */
  async removePlan(id: string): Promise<void> {
    if (!(await this.em.existsBy(HrPlan, { id }))) fail('not_found', `plan ${id}`);
    if (await this.em.existsBy(HrStaff, { planId: id })) fail('in_use', 'hr_staff');
    if (await this.em.existsBy(HrPastTerms, { planId: id })) fail('in_use', 'hr_past_terms');
    await this.em.delete(HrPlan, id);
  }

  // ───────────────────────── jarimalar ─────────────────────────

  async penalties() {
    const rows = await this.em.find(HrPenalty, {
      order: { payType: 'ASC', thresholdMinutes: 'ASC', id: 'ASC' },
    });
    return rows.map(toPenaltyView);
  }

  async createPenalty(dto: HrPenaltyDto) {
    const { payType, thresholdMinutes, amount, kind } = dto;
    const penalty = {
      id: newId('hpn'),
      branchId: await this.branchScope(dto.branchId),
      payType,
      thresholdMinutes,
      amount,
      kind,
    };
    checkPenalty(penalty);
    await this.em.insert(HrPenalty, penalty);
    return toPenaltyView(penalty);
  }

  async updatePenalty(id: string, dto: UpdateHrPenaltyDto) {
    const penalty = (await this.em.findOneBy(HrPenalty, { id })) ?? fail('not_found', `penalty ${id}`);
    const next = { ...penalty, ...defined(dto) };
    if (dto.branchId !== undefined) next.branchId = await this.branchScope(dto.branchId);
    checkPenalty(next);
    await this.em.update(HrPenalty, id, next);
    return toPenaltyView(next);
  }

  async removePenalty(id: string): Promise<void> {
    if (!(await this.em.delete(HrPenalty, id)).affected) fail('not_found', `penalty ${id}`);
  }

  // ───────────────────────── ruxsatlar ─────────────────────────

  async leaves(query: HrListQuery) {
    const { page, limit, skip } = pageParams(query);
    const qb = this.em
      .createQueryBuilder(HrLeave, 'l')
      .innerJoinAndSelect('l.staff', 's')
      .orderBy('l.createdAt', 'DESC')
      .addOrderBy('l.id', 'DESC')
      .skip(skip)
      .take(limit);
    if (query.branchId) qb.andWhere('s.branchId = :branchId', { branchId: query.branchId });
    if (query.staffId) qb.andWhere('l.staffId = :staffId', { staffId: query.staffId });
    searchStaff(qb, query.search);
    const [rows, total] = await qb.getManyAndCount();
    return { items: rows.map((leave) => toLeaveView(leave, leave.staff!)), total, page, limit };
  }

  /** Bitta xodimga yoki hamma faol xodimga (filial berilsa — shu filialdagilarga, aks holda ishlayotgan filiallarga). */
  async createLeave(dto: CreateHrLeaveDto, now = new Date()): Promise<{ created: number }> {
    const values = leaveValues(dto);
    const targets = dto.allStaff
      ? await this.em.findBy(HrStaff, { status: 'active', ...inBranch(dto.branchId) })
      : [await this.hr.findStaff(dto.staffId ?? fail('invalid_input', 'staffId'))];
    const rows = targets.map((staff) => ({ ...values, id: newId('hlv'), staffId: staff.id, createdAt: now }));
    if (rows.length) await this.em.insert(HrLeave, rows);
    await this.notifyLeave(targets, values, false);
    return { created: rows.length };
  }

  async updateLeave(id: string, dto: UpdateHrLeaveDto) {
    const leave = await this.findLeave(id);
    const values = leaveValues({ ...leave, ...defined(dto) });
    await this.em.update(HrLeave, id, values);
    await this.notifyLeave([leave.staff!], values, false);
    return toLeaveView({ ...leave, ...values }, leave.staff!);
  }

  async removeLeave(id: string): Promise<void> {
    const leave = await this.findLeave(id);
    await this.em.delete(HrLeave, id);
    await this.notifyLeave([leave.staff!], leave, true);
  }

  // ───────────────────────── to'lovlar ─────────────────────────

  async createPayment(dto: CreateHrPaymentDto, userId: string, now = new Date()) {
    const staff = await this.hr.findStaff(dto.staffId);
    const payment: HrPayment = {
      id: newId('hpy'),
      staffId: staff.id,
      type: dto.type,
      amount: dto.amount,
      method: dto.method,
      comment: dto.comment?.trim() || null,
      date: dto.date ?? localDate(now),
      time: dto.time ?? localTime(now),
      salarySnapshot: staff.salary,
      createdBy: userId,
      createdAt: now,
      settledAt: null,
    };
    checkPayment(payment);
    await this.em.insert(HrPayment, payment);
    await this.notifyPayment(staff, payment, false);
    return toPaymentView(payment, staff);
  }

  /**
   * Hisob-kitob (HR botidan): [order.at] gacha yig'ilgan pul berildi — keyingisi 0 dan. Rahbar ko'rgan summa
   * ([order.amount]) o'zgargan bo'lsa (ikkinchi marta bosildi, boshqa rahbar berib qo'ydi, o'tish keldi) — yozilmaydi,
   * `false`. Eski oylarniki o'sha oyga yoziladi: "to'lov sanasi — qaysi oy hisobiga".
   */
  async settle(
    staff: HrStaff,
    order: { at: Date; amount: number; method: HrPaymentMethod; comment: string },
    now = new Date(),
  ): Promise<boolean> {
    const { at, amount, method, comment } = order;
    const balance = await this.dataSource.transaction(async (em) => {
      // ikki rahbar bir vaqtda bossa — navbat bilan
      await em.query('SELECT 1 FROM hr_staff WHERE id = $1 FOR NO KEY UPDATE', [staff.id]);
      const current = await this.hr.balance(staff.id, at);
      if (!current.payable || amount <= 0 || current.amount !== amount) return null;
      const date = localDate(at);
      const rows = splitByMonth(amount, current.months).map((part): HrPayment => {
        const thisMonth = date.startsWith(part.month);
        return {
          id: newId('hpy'),
          staffId: staff.id,
          type: 'salary',
          amount: part.amount,
          method,
          comment,
          date: thisMonth ? date : monthBounds(part.month).to,
          time: thisMonth ? localTime(at) : '23:59:59',
          salarySnapshot: staff.salary,
          createdBy: null,
          createdAt: now,
          settledAt: at,
        };
      });
      await em.insert(HrPayment, rows);
      return current;
    });
    if (!balance) return false;
    await this.notify([staff], true, (lang, person) =>
      settlementNotice(lang, person, { ...balance, at, method, comment }),
    );
    return true;
  }

  async updatePayment(id: string, dto: UpdateHrPaymentDto) {
    const payment = await this.findPayment(id);
    const { staff, ...current } = payment;
    const next: HrPayment = { ...current, ...defined(dto) };
    next.comment = next.comment?.trim() || null;
    checkPayment(next);
    await this.em.update(HrPayment, id, next);
    return toPaymentView(next, staff!);
  }

  async removePayment(id: string): Promise<void> {
    const payment = await this.findPayment(id);
    await this.em.delete(HrPayment, id);
    await this.notifyPayment(payment.staff!, payment, true);
  }

  // ───────────────────────── yordamchi ─────────────────────────

  private async findEvent(staffId: string, at: string): Promise<HrEvent> {
    const occurredAt = new Date(at);
    if (Number.isNaN(occurredAt.getTime())) fail('invalid_input', 'at');
    return (
      (await this.em.findOne(HrEvent, { where: { staffId, occurredAt }, relations: { staff: true } })) ??
      fail('not_found', `event ${at}`)
    );
  }

  private async findLeave(id: string): Promise<HrLeave> {
    return (
      (await this.em.findOne(HrLeave, { where: { id }, relations: { staff: true } })) ??
      fail('not_found', `leave ${id}`)
    );
  }

  private async findPayment(id: string): Promise<HrPayment> {
    return (
      (await this.em.findOne(HrPayment, { where: { id }, relations: { staff: true } })) ??
      fail('not_found', `payment ${id}`)
    );
  }

  /** `null` yoki bo'sh — hamma filial. */
  private async branchScope(branchId: string | null | undefined): Promise<string | null> {
    if (!branchId) return null;
    if (!(await this.em.existsBy(Branch, { id: branchId }))) fail('not_found', `branch ${branchId}`);
    return branchId;
  }

  private async notifyPayment(staff: HrStaff, payment: HrPayment, removed: boolean): Promise<void> {
    const { from, to } = monthBounds(payment.date.slice(0, 7));
    const month = (await this.hr.sums(from, to, staff.id)).get(staff.id);
    const all = (await this.hr.sums(null, null, staff.id)).get(staff.id);
    const sums = { paidThisMonth: (month?.advance ?? 0) + (month?.salary ?? 0), debts: all?.debt ?? 0 };
    await this.notify([staff], true, (lang, person) => paymentNotice(lang, person, payment, sums, removed));
  }

  private notifyLeave(staff: HrStaff[], leave: LeaveValues, removed: boolean): Promise<void> {
    return this.notify(staff, false, (lang, person) => leaveNotice(lang, person, leave, removed));
  }

  /** Telegram xabari — qo'shimcha: chiqmay qolsa ham yozuv saqlangan bo'ladi. Filialda o'chirilgan xodimga — yo'q. */
  private async notify(
    staff: HrStaff[],
    managers: boolean,
    text: (lang: HrBotLanguage, person: NoticePerson) => string,
  ): Promise<void> {
    try {
      const branches = await this.em.findBy(Branch, {
        id: In([...new Set(staff.map((person) => person.branchId))]),
      });
      const nameOf = new Map(branches.map((branch) => [branch.id, branch.name]));
      await this.bot.notify(
        staff.map((person) => {
          const { branchId, uid, employeeNo } = person;
          const about = { fullName: hrFullName(person), employeeNo, branchName: nameOf.get(branchId) ?? '' };
          return { branchId, uid, managers, text: { uz: text('uz', about), ru: text('ru', about) } };
        }),
      );
    } catch (error) {
      this.logger.warn(`xabar navbatga qo'yilmadi: ${(error as Error).message}`);
    }
  }
}

const pickTerms = ({ salary, overtimeRate, overtimeType, planId, penaltyEnabled }: Terms): Terms => ({
  salary,
  overtimeRate,
  overtimeType,
  planId,
  penaltyEnabled,
});

/** Avvalgi shartlar: [from] gacha bo'lgani joyida qoladi, undan keyingilarida [change] almashadi (`changeTerms`). */
async function changePastTerms(
  em: EntityManager,
  staff: HrStaff,
  change: Partial<Terms>,
  from: string,
): Promise<void> {
  const past = await em.find(HrPastTerms, { where: { staffId: staff.id }, order: { to: 'ASC' } });
  const planIds = [staff, change, ...past].flatMap(({ planId }) => planId ?? []);
  const payTypes = new Map(
    (await em.findBy(HrPlan, { id: In(planIds) })).map((plan) => [plan.id, plan.payType]),
  );
  const rows = changeTerms(
    [...past, { ...pickTerms(staff), to: null }],
    change,
    from,
    (planId) => payTypes.get(planId ?? '') ?? null,
  )
    .slice(0, -1)
    .map((row) => ({ ...pickTerms(row), staffId: staff.id, to: row.to! }));
  await em.delete(HrPastTerms, { staffId: staff.id });
  if (rows.length) await em.insert(HrPastTerms, rows);
}

/** Yuborilgan maydonlar (PATCH). */
function defined<T extends object>(dto: T): Partial<T> {
  return Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function checkPlan(plan: HrPlan): void {
  if (!plan.name) fail('name_required');
  // kelish va ketish vaqti bir xil bo'lsa kunlik ish vaqti 0 chiqadi — soatlik stavka hisoblanmaydi
  if (!plan.checkIn || !plan.checkOut || plan.checkIn === plan.checkOut || plan.workDays.length === 0) {
    fail('invalid_period', 'plan');
  }
}

function checkPenalty(penalty: Pick<HrPenalty, 'kind' | 'amount'>): void {
  if (penalty.kind === 'percent' && penalty.amount > 100) fail('invalid_amount', 'percent');
}

function checkPayment(payment: HrPayment): void {
  if (payment.amount <= 0) fail('invalid_amount');
  if (!isRealDate(payment.date)) fail('invalid_period', payment.date);
}

/** Turiga keraklilari tekshiriladi, keraksizlari tozalanadi. */
function leaveValues(input: HrLeaveFields): LeaveValues {
  const comment = input.comment?.trim() || null;
  if (input.type === 'days') {
    const { dateFrom, dateTo } = input;
    if (!dateFrom || !dateTo || !isRealDate(dateFrom) || !isRealDate(dateTo) || dateFrom > dateTo)
      fail('invalid_period');
    return { type: 'days', dateFrom, dateTo, date: null, timeFrom: null, timeTo: null, comment };
  }
  const { date, timeFrom, timeTo } = input;
  if (!date || !isRealDate(date) || !timeFrom || !timeTo || timeFrom === timeTo) fail('invalid_period');
  return { type: 'hours', dateFrom: null, dateTo: null, date, timeFrom, timeTo, comment };
}

const toPenaltyView = ({
  id,
  branchId,
  payType,
  thresholdMinutes,
  amount,
  kind,
}: Omit<HrPenalty, 'branch'>) => ({
  id,
  branchId,
  payType,
  thresholdMinutes,
  amount,
  kind,
});

function toLeaveView(leave: HrLeave, staff: HrStaff) {
  const { id, staffId, type, dateFrom, dateTo, date, timeFrom, timeTo, comment, createdAt } = leave;
  return {
    id,
    staffId,
    branchId: staff.branchId,
    staffName: hrFullName(staff),
    employeeNo: staff.employeeNo,
    type,
    dateFrom,
    dateTo,
    date,
    timeFrom,
    timeTo,
    comment,
    createdAt,
  };
}
