import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { newId } from '../common/ids';
import { pageParams } from '../common/pagination';
import { isRealDate, localDate, localTime, monthBounds } from '../domain/hr-time';
import { HrBotService } from '../hr-bot/hr-bot.service';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import { leaveNotice, paymentNotice, type NoticePerson } from './hr-notices';
import { planRow } from './hr-sync.service';
import type {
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
import { hrFullName, HrLeave, HrPayment, HrPenalty, HrPlan, HrStaff } from './hr.entities';
import { HrService, inBranch, searchStaff, toPaymentView, toPlanView, toStaffView } from './hr.service';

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

  async setTerms(id: string, dto: HrTermsDto) {
    const staff = await this.hr.findStaff(id);
    const planId = dto.planId === undefined ? staff.planId : dto.planId || null;
    if (planId && planId !== staff.planId) {
      const usable = await this.em.existsBy(HrPlan, [
        { id: planId, branchId: staff.branchId },
        { id: planId, branchId: IsNull() },
      ]);
      if (!usable) fail('not_found', `plan ${planId}`);
    }
    await this.em.update(HrStaff, id, {
      salary: dto.salary ?? staff.salary,
      overtimeRate: dto.overtimeRate ?? staff.overtimeRate,
      overtimeType: dto.overtimeType ?? staff.overtimeType,
      planId,
      // rejasiz xodimda kechikish degan narsa yo'q
      penaltyEnabled: planId !== null && (dto.penaltyEnabled ?? staff.penaltyEnabled),
    });
    return toStaffView(await this.hr.findStaff(id));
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
    // bitta filialga o'tkazilsa — boshqa filial xodimlari rejasiz qolmasin
    if (
      branchId &&
      branchId !== plan.branchId &&
      (await this.em.existsBy(HrStaff, { planId: id, branchId: Not(branchId) }))
    ) {
      fail('in_use', 'hr_staff');
    }
    const next = { ...planRow({ ...plan, ...defined(dto) }, branchId, plan.createdAt), id };
    checkPlan(next);
    await this.em.update(HrPlan, id, next);
    return toPlanView(next, await this.em.countBy(HrStaff, { planId: id, status: 'active' }));
  }

  /** Xodimga (bo'shatilganiga ham) biriktirilgan reja o'chirilmaydi — `in_use`. */
  async removePlan(id: string): Promise<void> {
    if (!(await this.em.existsBy(HrPlan, { id }))) fail('not_found', `plan ${id}`);
    if (await this.em.existsBy(HrStaff, { planId: id })) fail('in_use', 'hr_staff');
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
    };
    checkPayment(payment);
    await this.em.insert(HrPayment, payment);
    await this.notifyPayment(staff, payment, false);
    return toPaymentView(payment, staff);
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
