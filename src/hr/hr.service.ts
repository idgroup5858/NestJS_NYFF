import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  Between,
  Brackets,
  DataSource,
  type FindOptionsWhere,
  In,
  IsNull,
  MoreThan,
  MoreThanOrEqual,
  SelectQueryBuilder,
} from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { pageParams, type Page } from '../common/pagination';
import { Setting } from '../database/setting.entity';
import { dailyPlanSeconds, maxShiftSeconds, REST, type CalcResult } from '../domain/hr-attendance';
import { workedSince, type MonthDue } from '../domain/hr-balance';
import { calculateByTerms, type TermsPeriod } from '../domain/hr-terms';
import { addDays, dateRange, isRealDate, localDate, monthBounds, toDate } from '../domain/hr-time';
import {
  HR_EVENT_STATUSES,
  isOpening,
  type HrDayStatus,
  type HrEventStatus,
  type HrPaymentType,
  type HrPayType,
} from '../domain/hr-types';
import { hrKeySetting } from '../faceid/hr-keys.service';
import type { HrEventsQuery, HrPaymentsQuery, HrStaffQuery } from './hr.dto';
import {
  HrEvent,
  hrFullName,
  HrLeave,
  HrLink,
  HrPastTerms,
  HrPayment,
  HrPenalty,
  HrPlan,
  HrStaff,
} from './hr.entities';

const MAX_RANGE_DAYS = 400;
/** Smena boshi shuncha kungacha qidiriladi — undan uzoq dam olmasdan ishlangan bo'lmaydi. */
const LOOK_BACK = 60;
/** Hisob-kitob shu kundan boshlab (`settings`, migratsiya yozadi) — undan oldingi kunlar puli tizimdan tashqarida. */
export const BALANCE_FROM_KEY = 'hr_balance_from';

/** Hisobga kiradigan ma'lumotlar — bir martada, xodim bo'yicha guruhlangan. */
interface Context {
  events: Map<string, HrEvent[]>;
  leaves: Map<string, HrLeave[]>;
  penalties: HrPenalty[];
  /** avvalgi haq shartlari, sana bo'yicha o'sish tartibida */
  pastTerms: Map<string, HrPastTerms[]>;
  now: Date;
}

export function toStaffView(staff: HrStaff) {
  return {
    id: staff.id,
    branchId: staff.branchId,
    employeeNo: staff.employeeNo,
    firstName: staff.firstName,
    lastName: staff.lastName,
    middleName: staff.middleName,
    fullName: hrFullName(staff),
    status: staff.status,
    dismissedAt: staff.dismissedAt,
    addedAt: staff.addedAt,
    salary: staff.salary,
    overtimeRate: staff.overtimeRate,
    overtimeType: staff.overtimeType,
    planId: staff.planId,
    penaltyEnabled: staff.penaltyEnabled,
  };
}

export type HrStaffView = ReturnType<typeof toStaffView>;

export function toPlanView({ createdAt: _created, branch: _branch, ...plan }: HrPlan, staffCount = 0) {
  return { ...plan, staffCount };
}

export function toPaymentView(payment: HrPayment, staff: HrStaff) {
  return {
    id: payment.id,
    staffId: payment.staffId,
    branchId: staff.branchId,
    staffName: hrFullName(staff),
    employeeNo: staff.employeeNo,
    type: payment.type,
    amount: payment.amount,
    method: payment.method,
    comment: payment.comment,
    date: payment.date,
    time: payment.time,
    createdAt: payment.createdAt,
  };
}

export function toEventView(event: HrEvent, staff: HrStaff) {
  const { staffId, occurredAt, date, time, status, label, manual, ignored } = event;
  return {
    staffId,
    branchId: staff.branchId,
    employeeNo: staff.employeeNo,
    fullName: hrFullName(staff),
    occurredAt,
    date,
    time,
    status,
    label,
    manual,
    ignored,
  };
}

/** Bosilmagan tugma: qaysi biri va qaysi vaqt oralig'ida bosilgan bo'lishi mumkin ([after] dan keyin, [before] gacha). */
export interface HrMissedPunch {
  status: HrEventStatus;
  after: Date;
  before: Date;
  /** xodim hozir ishda (yoki endi kelgan) — «Hozir» deyish mumkin */
  live: boolean;
  /** kunlik haqda rejadagi soat (12) to'ladigan payt; hali to'lmagan bo'lsa — `null` */
  fullAt: Date | null;
}

export type HrBalance = Awaited<ReturnType<HrService['balance']>>;

/** Bitta xodimning bitta kuni: kelib-ketishi, ishlagan vaqti va puli. */
export type HrDayItem = ReturnType<HrService['dayItem']>;

/**
 * HR davomat — ko'rish (admin, 2026-12-22): kim kelgan, oylik jadval, ish vaqti va oylik hisobi. Hech narsa saqlab
 * qo'yilmaydi — har safar o'tishlardan qayta hisoblanadi (`domain/hr-attendance.ts`): filialdan kechikib kelgan o'tish
 * ham, o'zgargan reja ham darhol aks etadi.
 */
@Injectable()
export class HrService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private get em() {
    return this.dataSource.manager;
  }

  /** Qaysi filialdan ma'lumot kelyapti. */
  async branches() {
    const branches = await this.em.find(Branch, {
      where: { active: true },
      order: { createdAt: 'ASC', name: 'ASC' },
    });
    const links = new Map((await this.em.find(HrLink)).map((link) => [link.branchId, link]));
    const keys = await this.em.findBy(Setting, {
      key: In(branches.map((branch) => hrKeySetting(branch.id))),
    });
    const withKey = new Set(keys.map((row) => row.key));
    const counts: { branchId: string; count: number }[] = await this.em.query(
      `SELECT "branchId", COUNT(*)::int AS count FROM hr_staff WHERE status = 'active' GROUP BY "branchId"`,
    );
    const countOf = new Map(counts.map((row) => [row.branchId, row.count]));
    return branches.map(({ id, name, hrSeenAt }) => ({
      id,
      name,
      hasKey: withKey.has(hrKeySetting(id)),
      hrSeenAt,
      syncedAt: links.get(id)?.syncedAt ?? null,
      importedAt: links.get(id)?.importedAt ?? null,
      staffCount: countOf.get(id) ?? 0,
    }));
  }

  async staffList(query: HrStaffQuery): Promise<HrStaffView[]> {
    const status = query.status ?? 'active';
    const staff = await this.em.findBy(HrStaff, {
      status,
      ...inBranch(query.branchId),
    });
    return staff.map(toStaffView).sort(byName);
  }

  /**
   * Bugun (yoki [date]) kim keldi, qancha ishladi va qancha pul bo'ldi; hozir ishda turganniki — shu daqiqagacha.
   * Ishlayotgan xodimlar va o'sha kuni kelgan bo'shatilganlar.
   */
  async today(branchId?: string, date?: string, now = new Date()) {
    const today = localDate(now);
    date ??= today;
    if (!isRealDate(date)) fail('invalid_period', date);
    const staff = await this.em.find(HrStaff, {
      where: inBranch(branchId),
      relations: { plan: true },
    });
    const yesterday = addDays(date, -1);
    const context = await this.context(staff, yesterday, date, now);
    const shown = staff.filter(
      ({ id, status }) =>
        status === 'active' || context.events.get(id)?.some((event) => event.date === date && !event.ignored),
    );
    const items = shown
      .map((person) => this.dayItem(person, context, date))
      .filter((item) => item.status !== 'inactive')
      .sort(byName);
    const before = date === today ? staff.map((person) => this.dayItem(person, context, yesterday)) : [];
    const count = (...statuses: HrDayStatus[]) =>
      items.filter((item) => statuses.includes(item.status)).length;
    return {
      date,
      total: items.length,
      present: count('present', 'late'),
      late: count('late'),
      absent: count('absent'),
      onLeave: count('leave'),
      working: items.filter((item) => item.openSeconds !== null).length,
      problems: items.filter((item) => item.problem !== null).length,
      /** hozir ishda turganlarniki ham (shu daqiqagacha); jarima ayrilmagan, qat'iy oylikdagilar yo'q */
      pay: items.reduce((sum, item) => sum + (item.pay ?? 0) + item.openPay, 0),
      /** tungi smena: kecha kirgan, hali chiqmagan — puli kechagi kunda */
      openBefore: before.filter((item) => item.openSeconds !== null).sort(byName),
      /** kecha tugmasi bosilmaganlar — bugungi ekranda ham eslatib turiladi, to'g'rilanmasa puli to'liq emas */
      problemsBefore: before.filter((item) => item.problem !== null).length,
      items,
    };
  }

  /** Bitta xodimning kuni — HR boti uchun. */
  async staffDay(id: string, date: string, now = new Date()): Promise<HrDayItem> {
    const staff = await this.findStaff(id);
    return this.dayItem(staff, await this.context([staff], date, date, now), date);
  }

  private dayItem(person: HrStaff, context: Context, date: string) {
    const { days, salary } = this.compute(person, context, date, date, false);
    const [day] = days;
    const terms = termsOn(person, context.pastTerms.get(person.id), date);
    return {
      date,
      staffId: person.id,
      branchId: person.branchId,
      employeeNo: person.employeeNo,
      fullName: hrFullName(person),
      planName: terms.plan?.name ?? null,
      /** `null` — rejasiz (qat'iy oylik): kunlik summasi yo'q */
      payType: (terms.plan?.payType ?? null) as HrPayType | null,
      /** shu kundagi stavka; 0 — belgilanmagan */
      salary: terms.salary,
      hourlyRate: salary.hourlyRate,
      status: day.status,
      segments: day.segments.filter((segment) => !segment.isLeave),
      firstIn: day.firstIn,
      lastOut: day.lastOut,
      lateSeconds: day.segments.reduce((sum, segment) => sum + segment.lateSeconds, 0),
      workSeconds: day.workSeconds,
      openSeconds: day.openSeconds,
      pay: day.pay,
      openPay: day.openPay,
      unpaidSeconds: day.unpaidSeconds,
      problem: day.problem,
    };
  }

  /**
   * Oylik jadval: har xodim — kunlar holati, necha kun keldi, ish vaqti, hisoblangan oylik, berilgani va qolgani. Faol
   * xodimlar, shu oyda (yoki keyin) bo'shatilganlar va shu oyda pul olganlar; oydan keyin qo'shilgan yoki yopilgan
   * filialda bo'lib, shu oyda hech narsasi yo'qlari — yo'q.
   */
  async month(month: string, branchId?: string, now = new Date()) {
    const { from, to } = monthBounds(month);
    const staff = await this.em.find(HrStaff, {
      where: branchId ? { branchId } : {},
      relations: { plan: true, branch: true },
    });
    const [sums, debts] = await Promise.all([this.sums(from, to), this.sums(null, null)]);
    // bo'shatilgan deb yozilgan, lekin shu oyda ishga kelganlar ham — oyligi hisoblanadi
    const left = staff.filter((person) => leftBefore(person, from));
    const came = new Set(
      left.length === 0
        ? []
        : (
            await this.em.find(HrEvent, {
              where: {
                staffId: In(left.map((person) => person.id)),
                date: Between(from, to),
                status: In(HR_EVENT_STATUSES.filter(isOpening)),
                ignored: false,
              },
              select: { staffId: true },
            })
          ).map((event) => event.staffId),
    );
    const working = staff.filter(
      (person) => !leftBefore(person, from) || sums.has(person.id) || came.has(person.id),
    );
    const context = await this.context(working, from, to, now);
    const items = working
      .filter(
        ({ id, addedAt, branch }) =>
          (branch!.active && addedAt <= to) ||
          sums.has(id) ||
          (branch!.active && context.leaves.get(id)?.some(leaveInPeriod(from, to))) ||
          context.events.get(id)?.some(inPeriod(from, to)),
      )
      .map((person) => {
        const { days, totals, salary } = this.compute(person, context, from, to, false, sums.has(person.id));
        const paid = (sums.get(person.id)?.advance ?? 0) + (sums.get(person.id)?.salary ?? 0);
        return {
          staff: toStaffView(person),
          planName: person.plan?.name ?? null,
          payType: (person.plan?.payType ?? null) as HrPayType | null,
          days: Object.fromEntries(days.map((day) => [day.date, day.status])),
          /** «Kirish» yoki «Chiqish» bosilmagan kunlar — pulga to'liq kirmagan */
          problems: days.filter((day) => day.problem !== null).map((day) => day.date),
          presentDays: totals.presentDays,
          lateDays: days.filter((day) => day.status === 'late').length,
          absentDays: totals.absentDays,
          workDays: totals.workDays,
          workSeconds: totals.workSeconds,
          overtimeSeconds: totals.overtimeSeconds,
          penaltySeconds: totals.penaltySeconds,
          salary,
          paid,
          bonus: sums.get(person.id)?.bonus ?? 0,
          debtTotal: debts.get(person.id)?.debt ?? 0,
          toPay: toPayOf(salary.total, paid, days),
        };
      })
      .sort((a, b) => byName(a.staff, b.staff));
    return { month, days: dateRange(from, to), items };
  }

  /** Bitta xodim: kunma-kun o'tishlar, jami vaqtlar va oylik hisobi. */
  async attendance(id: string, from: string, to: string, includeLeave: boolean, now = new Date()) {
    if (!isRealDate(from) || !isRealDate(to) || from > to || addDays(from, MAX_RANGE_DAYS) < to) {
      fail('invalid_period', `${from} – ${to}`);
    }
    const staff = await this.findStaff(id);
    const context = await this.context([staff], from, to, now);
    const paid =
      staff.addedAt > to && (await this.em.existsBy(HrPayment, { staffId: id, date: Between(from, to) }));
    const result = this.compute(staff, context, from, to, includeLeave, paid);
    return {
      staff: toStaffView(staff),
      plan: staff.plan ? toPlanView(staff.plan) : null,
      /** avvalgi shartlar — `to` kunigacha amal qilgan, eskisi birinchi */
      pastTerms: (context.pastTerms.get(id) ?? []).map(
        ({ to: until, salary, overtimeRate, overtimeType, planId, plan, penaltyEnabled }) => ({
          to: until,
          salary,
          overtimeRate,
          overtimeType,
          planId,
          planName: plan?.name ?? null,
          payType: (plan?.payType ?? null) as HrPayType | null,
          penaltyEnabled,
        }),
      ),
      ...result,
    };
  }

  /** Bitta xodimning oyi: hisoblangan oylik, berilganlar, to'lanishi kerak. */
  async staffMonth(id: string, month: string, now = new Date()) {
    const { from, to } = monthBounds(month);
    const staff = await this.findStaff(id);
    const [context, payments, debts] = await Promise.all([
      this.context([staff], from, to, now),
      this.payments({ staffId: id, month }),
      this.sums(null, null, id),
    ]);
    const { days, salary } = this.compute(staff, context, from, to, false, payments.length > 0);
    const sumOf = (...types: HrPaymentType[]) =>
      payments
        .filter((payment) => types.includes(payment.type))
        .reduce((sum, payment) => sum + payment.amount, 0);
    const paid = sumOf('advance', 'salary');
    return {
      month,
      salary,
      paid,
      bonus: sumOf('bonus'),
      debt: sumOf('debt'),
      debtTotal: debts.get(id)?.debt ?? 0,
      toPay: toPayOf(salary.total, paid, days),
      payments,
    };
  }

  /**
   * Hisob-kitob: xodimga [now] gacha qancha berish kerak — hisob boshlangan kundan ([BALANCE_FROM_KEY]) beri ishlagani
   * (hozir ishda bo'lsa shu daqiqagacha) minus berilgan avans va oylik. Oxirgi hisob-kitobdan keyin 0 dan yig'iladi;
   * yopilgan kun keyin tuzatilsa, farqi shu yerga qo'shiladi. Qat'iy oylikdagilarniki — yo'q ([payable]).
   */
  async balance(id: string, now = new Date()) {
    const staff = await this.findStaff(id);
    const today = localDate(now);
    const setting = await this.em.findOneBy(Setting, { key: BALANCE_FROM_KEY });
    const from = setting?.value ?? staff.addedAt;
    const [context, payments, debts] = await Promise.all([
      this.context([staff], from, today, now),
      this.em.findBy(HrPayment, {
        staffId: id,
        type: In(['advance', 'salary']),
        date: MoreThanOrEqual(from),
      }),
      this.sums(null, null, id),
    ]);
    const until = (context.events.get(id) ?? []).filter((event) => event.occurredAt <= now);
    context.events.set(id, until);

    const months: MonthDue[] = [];
    const days: CalcResult['days'] = [];
    for (let start = from; start <= today; start = addDays(monthBounds(start.slice(0, 7)).to, 1)) {
      const month = start.slice(0, 7);
      const end = monthBounds(month).to;
      const result = this.compute(staff, context, start, end < today ? end : today, false);
      const sum = (value: (day: CalcResult['days'][number]) => number) =>
        result.days.reduce((total, day) => total + value(day), 0);
      // oyning bir qismi qat'iy oylikda o'tgan bo'lsa — u kunlar bu yerga kirmaydi
      const earned = result.days.some((day) => day.pay === null)
        ? sum((day) => day.pay ?? 0) - result.salary.penaltyAmount
        : result.salary.total;
      const paid = payments
        .filter((payment) => {
          const paidFor = payment.date.slice(0, 7);
          return paidFor === month || (end >= today && paidFor > month);
        })
        .reduce((total, payment) => total + payment.amount, 0);
      months.push({ month, due: earned + sum((day) => day.openPay) - paid });
      days.push(...result.days);
    }

    const since = payments.reduce<Date | null>(
      (last, { settledAt }) => (settledAt && (!last || settledAt > last) ? settledAt : last),
      null,
    );
    const sinceDate = since ? localDate(since) : from;
    return {
      /** kunlik / soatbay haq va stavkasi bor; aks holda summalar ma'nosiz */
      payable: Boolean(staff.plan && staff.salary > 0),
      from,
      /** oxirgi hisob-kitob; `null` — hali bo'lmagan */
      since,
      ...workedSince(days, since, now),
      /** shundan beri berilgan avans / oylik — [amount] dan ayrilgan */
      advances: payments
        .filter((payment) => !payment.settledAt && (!since || payment.createdAt > since))
        .reduce((total, payment) => total + payment.amount, 0),
      /** berish kerak; manfiy — ortiqcha berilgan */
      amount: months.reduce((total, { due }) => total + due, 0),
      months,
      live: days.some((day) => day.openSeconds !== null),
      /** tugma bosilmagan kunlar — puli to'liq kirmagan */
      problems: days.filter((day) => day.problem && day.date >= sinceDate).map((day) => day.date),
      debt: debts.get(id)?.debt ?? 0,
    };
  }

  /**
   * [date] kunida bosilmagan tugma (rahbar o'rniga qo'yishi uchun): hozir ishda yoki «Chiqish» siz ketgan — «Chiqish»,
   * kelmagan yoki «Kirish» siz chiqqan — «Kirish». Qo'yadigan narsa bo'lmasa — `null`.
   */
  async missedPunch(id: string, date: string, now = new Date()): Promise<HrMissedPunch | null> {
    const staff = await this.findStaff(id);
    const context = await this.context([staff], date, date, now);
    const item = this.dayItem(staff, context, date);
    const events = (context.events.get(id) ?? []).filter((event) => !event.ignored);
    const { plan } = termsOn(staff, context.pastTerms.get(id), date);
    const maxShift = maxShiftSeconds(plan ?? null) * 1000;
    /** [now] gacha, lekin keyingi o'tishdan oldin */
    const beforeNext = (next: HrEvent | null | undefined, ...limits: number[]) =>
      new Date(Math.min(now.getTime(), next ? next.occurredAt.getTime() - 1000 : Infinity, ...limits));

    const unclosed =
      item.segments.find((segment) => segment.state === 'open') ??
      item.segments.filter((segment) => segment.state === 'noOut').at(-1);
    if (unclosed?.in) {
      const after = toDate(unclosed.in.date, unclosed.in.time);
      const next = await this.em.findOne(HrEvent, {
        where: { staffId: id, ignored: false, occurredAt: MoreThan(new Date(after.getTime() + 999)) },
        order: { occurredAt: 'ASC' },
      });
      const before = beforeNext(next, after.getTime() + maxShift);
      const left = plan?.payType === 'daily' ? dailyPlanSeconds(plan) - item.workSeconds : 0;
      const fullAt = new Date(after.getTime() + left * 1000);
      return {
        status: unclosed.in.status === 'overtimeIn' ? 'overtimeOut' : 'checkOut',
        after,
        before,
        live: unclosed.state === 'open',
        fullAt: left > 0 && fullAt <= before ? fullAt : null,
      };
    }

    const noIn = item.segments.find((segment) => segment.state === 'noIn')?.out;
    const absent = item.segments.length === 0 && item.firstIn === null;
    if (!noIn && (!absent || ['leave', 'dayOff', 'inactive', 'future'].includes(item.status))) return null;
    const dayStart = toDate(date).getTime();
    const end = noIn ? toDate(noIn.date, noIn.time).getTime() - 1000 : dayStart + 86_399_000;
    const start = noIn ? end - maxShift : dayStart - 1000;
    // tungi smenadan ertalab chiqqan odam keyin yana kelgan bo'lishi mumkin — oldingi o'tishidan keyin
    const previous = events.filter((event) => event.occurredAt.getTime() <= end).at(-1);
    return {
      status: noIn?.status === 'overtimeOut' ? 'overtimeIn' : 'checkIn',
      after: new Date(Math.max(start, previous?.occurredAt.getTime() ?? 0)),
      before: beforeNext(null, end),
      live: !noIn && date === localDate(now),
      fullAt: null,
    };
  }

  async payments(query: HrPaymentsQuery) {
    const qb = this.em
      .createQueryBuilder(HrPayment, 'p')
      .innerJoinAndSelect('p.staff', 's')
      .orderBy('p.date', 'DESC')
      .addOrderBy('p.time', 'DESC')
      .addOrderBy('p.id', 'DESC');
    if (query.month) qb.andWhere('p.date BETWEEN :from AND :to', monthBounds(query.month));
    if (query.branchId) qb.andWhere('s.branchId = :branchId', { branchId: query.branchId });
    if (query.staffId) qb.andWhere('p.staffId = :staffId', { staffId: query.staffId });
    return (await qb.getMany()).map((payment) => toPaymentView(payment, payment.staff!));
  }

  /** O'tishlar jurnali. */
  async events(query: HrEventsQuery) {
    for (const date of [query.from, query.to]) if (date && !isRealDate(date)) fail('invalid_period', date);
    const { page, limit, skip } = pageParams(query);
    const qb = this.em
      .createQueryBuilder(HrEvent, 'e')
      .innerJoinAndSelect('e.staff', 's')
      .orderBy('e.occurredAt', 'DESC')
      .addOrderBy('e.staffId', 'DESC')
      .skip(skip)
      .take(limit);
    if (query.branchId) qb.andWhere('s.branchId = :branchId', { branchId: query.branchId });
    if (query.staffId) qb.andWhere('e.staffId = :staffId', { staffId: query.staffId });
    if (query.from) qb.andWhere('e.date >= :from', { from: query.from });
    if (query.to) qb.andWhere('e.date <= :to', { to: query.to });
    searchStaff(qb, query.search);
    const [rows, total] = await qb.getManyAndCount();
    const items = rows.map((event) => toEventView(event, event.staff!));
    return { items, total, page, limit } satisfies Page<unknown>;
  }

  async findStaff(id: string): Promise<HrStaff> {
    return (
      (await this.em.findOne(HrStaff, { where: { id }, relations: { plan: true } })) ??
      fail('not_found', `staff ${id}`)
    );
  }

  /** To'lovlar yig'indisi turlari bo'yicha; davr berilmasa — hammasi. */
  async sums(
    from: string | null,
    to: string | null,
    staffId?: string,
  ): Promise<Map<string, Partial<Record<HrPaymentType, number>>>> {
    const rows: { staffId: string; type: HrPaymentType; total: string }[] = await this.em.query(
      `SELECT "staffId", type, SUM(amount) AS total FROM hr_payments
       WHERE ($1::date IS NULL OR date BETWEEN $1 AND $2) AND ($3::varchar IS NULL OR "staffId" = $3)
       GROUP BY "staffId", type`,
      [from, to, staffId ?? null],
    );
    const result = new Map<string, Partial<Record<HrPaymentType, number>>>();
    for (const row of rows)
      result.set(row.staffId, { ...result.get(row.staffId), [row.type]: Number(row.total) });
    return result;
  }

  /**
   * Oydan oldin bo'shatilgan yoki oydan keyin qo'shilgan xodim shu oyda ishga kelmagan bo'lsa — qat'iy oylik
   * hisoblanmaydi. Tungi smenadan ertalab chiqish yangi oyda ishlagan hisoblanmaydi. [paid] — shu oyda pul olgan:
   * qo'shilganidan oldin ishlagan.
   */
  private compute(
    staff: HrStaff,
    context: Context,
    from: string,
    to: string,
    includeLeave: boolean,
    paid = false,
  ): CalcResult {
    const own = context.penalties.filter((penalty) => penalty.branchId === staff.branchId);
    const common = context.penalties.filter((penalty) => penalty.branchId === null);
    const events = context.events.get(staff.id) ?? [];
    const came = events.some(
      (event) => isOpening(event.status) && !event.ignored && inPeriod(from, to)(event),
    );
    const outside = leftBefore(staff, from) || (staff.addedAt > to && !paid);
    const periods: TermsPeriod[] = [...(context.pastTerms.get(staff.id) ?? []), { ...staff, to: null }].map(
      ({ to: until, plan, salary, overtimeRate, overtimeType, penaltyEnabled }) => ({
        to: until,
        plan: plan ?? null,
        staff: { salary: outside && !came ? 0 : salary, overtimeRate, overtimeType, penaltyEnabled },
      }),
    );
    return calculateByTerms(
      {
        events,
        leaves: context.leaves.get(staff.id) ?? [],
        // chegarasi teng bo'lsa filialning o'z jarimasi umumiysidan ustun (hisoblagich birinchisini oladi)
        penalties: [...own, ...common],
        dateFrom: from,
        dateTo: to,
        includeLeave,
        today: localDate(context.now),
        now: context.now,
        activeFrom: staff.addedAt,
        activeTo: staff.status === 'dismissed' ? staff.dismissedAt : null,
      },
      periods,
    );
  }

  /**
   * O'tishlar qaysi kundan yuklanadi. 12 soatlik chegara smena boshidan sanaladi: yarim tundagi tanaffusdan qaytgan
   * «Kirish» yangi smena deb olinsa, undan keyingi hamma smena noto'g'ri bo'linib ketadi. Shuning uchun har xodimda
   * smena aniq boshlangan kungacha qaytiladi — kunning birinchi o'tishi «Kirish» va undan oldin kamida [REST] dam olgan.
   */
  private async loadFrom(ids: string[], from: string): Promise<string> {
    const recent = addDays(from, -2);
    const rows: { start: string | null }[] = await this.em.query(
      `SELECT MIN(start)::text AS start FROM (
         SELECT COALESCE(MAX(date) FILTER (WHERE status = ANY($4) AND NOT ignored AND rested), $2::date) AS start
         FROM (
           SELECT "staffId", date, status, ignored,
             LAG(date) OVER staff IS NULL OR (
               LAG(date) OVER staff < date
               AND "occurredAt" - LAG("occurredAt") OVER staff >= make_interval(secs => $5)
             ) AS rested
           FROM hr_events
           WHERE "staffId" = ANY($1) AND date BETWEEN $2 AND $3
           WINDOW staff AS (PARTITION BY "staffId" ORDER BY "occurredAt")
         ) events
         GROUP BY "staffId"
         HAVING MAX(date) >= $6
       ) starts`,
      [ids, addDays(from, -LOOK_BACK), from, HR_EVENT_STATUSES.filter(isOpening), REST, recent],
    );
    const start = rows[0]?.start;
    return start && start < recent ? start : recent;
  }

  /** O'tishlar va ruxsatlar — tungi smena uchun oldingi ([loadFrom]) va keyingi kunlar bilan. */
  private async context(staff: HrStaff[], from: string, to: string, now: Date): Promise<Context> {
    const ids = staff.map((person) => person.id);
    if (ids.length === 0)
      return { events: new Map(), leaves: new Map(), penalties: [], pastTerms: new Map(), now };
    const before = await this.loadFrom(ids, from);
    const [events, leaves, penalties, pastTerms] = await Promise.all([
      this.em
        .createQueryBuilder(HrEvent, 'e')
        .where('e.staffId IN (:...ids)', { ids })
        .andWhere('e.date BETWEEN :before AND :after', { before, after: addDays(to, 1) })
        .orderBy('e.occurredAt', 'ASC')
        .getMany(),
      this.em
        .createQueryBuilder(HrLeave, 'l')
        .where('l.staffId IN (:...ids)', { ids })
        .andWhere(
          new Brackets((where) => {
            where
              .where("l.type = 'days' AND l.dateFrom <= :to AND l.dateTo >= :before", { before, to })
              .orWhere("l.type = 'hours' AND l.date BETWEEN :before AND :to", { before, to });
          }),
        )
        .orderBy('l.createdAt', 'ASC')
        .addOrderBy('l.id', 'ASC')
        .getMany(),
      this.em.find(HrPenalty, { order: { id: 'ASC' } }),
      this.em.find(HrPastTerms, {
        where: { staffId: In(ids) },
        relations: { plan: true },
        order: { to: 'ASC' },
      }),
    ]);
    return { events: group(events), leaves: group(leaves), penalties, pastTerms: group(pastTerms), now };
  }
}

/** Filial tanlangan bo'lsa — o'sha, aks holda hamma ishlayotgan filial (yopilganlari ro'yxat va jamiga kirmaydi). */
export const inBranch = (branchId: string | null | undefined): FindOptionsWhere<HrStaff> =>
  branchId ? { branchId } : { branch: { active: true } };

/** [date] kuni amal qilgan shart: stavka va reja. */
const termsOn = (staff: HrStaff, past: HrPastTerms[] | undefined, date: string): HrStaff | HrPastTerms =>
  past?.find((terms) => terms.to >= date) ?? staff;

const inPeriod = (from: string, to: string) => (event: HrEvent) => event.date >= from && event.date <= to;

const leaveInPeriod = (from: string, to: string) => (leave: HrLeave) =>
  leave.type === 'days'
    ? leave.dateFrom! <= to && leave.dateTo! >= from
    : leave.date! >= from && leave.date! <= to;

/**
 * Berish kerak. Smena o'rtasida hisob-kitob qilingan bo'lsa, o'sha pul «Chiqish» bosilguncha oylikka kirmagan — hozir
 * ishda turganining puli "ortiqcha berilgan" bo'lib ko'rinmasin.
 */
function toPayOf(total: number, paid: number, days: CalcResult['days']): number {
  const left = total - paid;
  return left < 0 ? Math.min(0, left + days.reduce((sum, day) => sum + day.openPay, 0)) : left;
}

/** [from] gacha ishdan bo'shagan. */
const leftBefore = (staff: HrStaff, from: string): boolean =>
  staff.status === 'dismissed' && (staff.dismissedAt ?? '') < from;

export function searchStaff<T extends object>(qb: SelectQueryBuilder<T>, search: string | undefined): void {
  const text = search?.trim();
  if (!text) return;
  qb.andWhere(
    new Brackets((where) => {
      where
        .where("CONCAT_WS(' ', s.lastName, s.firstName, s.middleName) ILIKE :search", { search: `%${text}%` })
        .orWhere("CONCAT_WS(' ', s.firstName, s.lastName) ILIKE :search")
        .orWhere('CAST(s.employeeNo AS TEXT) LIKE :number', { number: `${text}%` });
    }),
  );
}

const byName = (a: { fullName: string; employeeNo: number }, b: { fullName: string; employeeNo: number }) =>
  a.fullName.localeCompare(b.fullName) || a.employeeNo - b.employeeNo;

function group<T extends { staffId: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.staffId);
    if (list) list.push(row);
    else map.set(row.staffId, [row]);
  }
  return map;
}
