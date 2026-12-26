import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { bigintNumber, ID_LENGTH } from '../common/columns';
import type {
  HrEventStatus,
  HrLeaveType,
  HrOvertimeType,
  HrPaymentMethod,
  HrPaymentType,
  HrPayType,
  HrPenaltyKind,
  HrShift,
  HrStaffStatus,
} from '../domain/hr-types';

/** Filial HR dasturi bilan almashinuv holati (HR davomat, 2026-12-22). */
@Entity('hr_links')
export class HrLink {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  branchId: string;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch;

  /** exe'dagi oylik, ish rejasi, jarima, ruxsat va to'lovlar ko'chirilgan vaqt (bir marta) */
  @Column({ type: 'timestamptz', nullable: true })
  importedAt: Date | null;

  /** oxirgi almashinuv */
  @Column({ type: 'timestamptz', nullable: true })
  syncedAt: Date | null;

  /** oxirgi qabul qilingan xodimlar ro'yxati belgisi — filialdagisi boshqa bo'lsa ro'yxat qayta so'raladi */
  @Column({ type: 'varchar', length: 64, default: '' })
  staffHash: string;

  /**
   * O'tishlar yozilgan so'rovlar soni. Filial oxirgi olgan sonini qaytaradi: bizdagisi kichik bo'lsa — baza zaxira
   * nusxadan tiklangan (yoki filial ma'lumoti tozalangan), hamma o'tish qayta so'raladi.
   */
  @Column({ type: 'int', default: 0 })
  seq: number;
}

/** Ish rejasi; `branchId: null` — hamma filial uchun. Vaqtlar `HH:MM`. */
@Entity('hr_plans')
export class HrPlan {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId: string | null;

  @ManyToOne(() => Branch, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch | null;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 10 })
  shift: HrShift;

  @Column({ type: 'varchar', length: 10 })
  payType: HrPayType;

  @Column({ type: 'varchar', length: 5, nullable: true })
  checkIn: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  checkOut: string | null;

  /** tushlikka chiqish */
  @Column({ type: 'varchar', length: 5, nullable: true })
  breakStart: string | null;

  /** tushlikdan qaytish */
  @Column({ type: 'varchar', length: 5, nullable: true })
  breakEnd: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  overtimeIn: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  overtimeOut: string | null;

  @Column({ default: false })
  checkPenalty: boolean;

  @Column({ default: false })
  breakPenalty: boolean;

  @Column({ default: false })
  overtimePenalty: boolean;

  /** 1 — Dushanba … 7 — Yakshanba */
  @Column('int', { array: true })
  workDays: number[];

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

/** Jarima: oydagi jami kechikish [thresholdMinutes] ga yetsa — chegarasi eng kattasi olinadi. `branchId: null` — hamma filial. */
@Entity('hr_penalties')
export class HrPenalty {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId: string | null;

  @ManyToOne(() => Branch, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch | null;

  @Column({ type: 'varchar', length: 10 })
  payType: HrPayType;

  @Column({ type: 'int' })
  thresholdMinutes: number;

  /** `fixed` — so'm, `percent` — oylikdan foiz */
  @Column('bigint', { transformer: bigintNumber })
  amount: number;

  @Column({ type: 'varchar', length: 10 })
  kind: HrPenaltyKind;
}

/**
 * Filial xodimi. Tabel raqami, ism va holat — filial HR dasturidan ([uid] — u yerdagi yozuvning doimiy belgisi); oylik,
 * ish rejasi va jarima — faqat shu yerda (admin "HR davomat"). Ikki filialda ishlaydigan odam — ikkita yozuv.
 */
@Entity('hr_staff')
@Index(['branchId', 'uid'], { unique: true })
export class HrStaff {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId: string;

  @ManyToOne(() => Branch, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch;

  @Column({ type: 'uuid' })
  uid: string;

  @Column({ type: 'int' })
  employeeNo: number;

  @Column({ length: 100 })
  firstName: string;

  @Column({ length: 100 })
  lastName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  middleName: string | null;

  @Column({ type: 'varchar', length: 10 })
  status: HrStaffStatus;

  @Column({ type: 'date', nullable: true })
  dismissedAt: string | null;

  /** filialda butunlay o'chirilgan (bo'shatilgan hisoblanadi; to'lov tarixi yo'qolmasin deb bu yerda qoladi) */
  @Column({ type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  /** HR dasturiga qo'shilgan kun — undan oldingi kunlar "kelmadi" emas */
  @Column({ type: 'date' })
  addedAt: string;

  /** rejaga qarab oylik / kunlik / soatlik stavka; rejasiz — qat'iy oylik; 0 — belgilanmagan */
  @Column('bigint', { default: 0, transformer: bigintNumber })
  salary: number;

  @Column('bigint', { default: 0, transformer: bigintNumber })
  overtimeRate: number;

  @Column({ type: 'varchar', length: 10, default: 'hourly' })
  overtimeType: HrOvertimeType;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  planId: string | null;

  @ManyToOne(() => HrPlan, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan?: HrPlan | null;

  /** rejasiz xodimda doim `false` */
  @Column({ default: false })
  penaltyEnabled: boolean;
}

/**
 * Xodimning avvalgi haq shartlari — [to] kunigacha (shu kun ham) amal qilgan. Stavka yoki reja o'zgarsa oldingi kunlar
 * eskisi bo'yicha hisoblanaveradi. Hozirgisi — `hr_staff` da; bu yerda yozuv yo'q bo'lsa — boshidan shu shart.
 */
@Entity('hr_past_terms')
export class HrPastTerms {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  staffId: string;

  @ManyToOne(() => HrStaff, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staffId' })
  staff?: HrStaff;

  @PrimaryColumn({ type: 'date' })
  to: string;

  @Column('bigint', { transformer: bigintNumber })
  salary: number;

  @Column('bigint', { transformer: bigintNumber })
  overtimeRate: number;

  @Column({ type: 'varchar', length: 10 })
  overtimeType: HrOvertimeType;

  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  planId: string | null;

  @ManyToOne(() => HrPlan, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan?: HrPlan | null;

  @Column()
  penaltyEnabled: boolean;
}

export const hrFullName = (staff: Pick<HrStaff, 'firstName' | 'lastName' | 'middleName'>): string =>
  [staff.lastName, staff.firstName, staff.middleName].filter(Boolean).join(' ');

/**
 * Terminaldan o'tish (faqat vaqti va tugmasi — surat yo'q). Bir xodimning bir vaqtdagi o'tishi — bitta yozuv. Tugma
 * bosilmay qolganini admin qo'lda yozadi ([manual]), adashib bosilganini hisobdan chiqaradi ([ignored]).
 */
@Entity('hr_events')
@Index(['staffId', 'date'])
@Index(['date'])
export class HrEvent {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  staffId: string;

  @ManyToOne(() => HrStaff, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staffId' })
  staff?: HrStaff;

  @PrimaryColumn({ type: 'timestamptz' })
  occurredAt: Date;

  /** Toshkent bo'yicha sana va vaqt */
  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 8 })
  time: string;

  @Column({ type: 'varchar', length: 16 })
  status: HrEventStatus;

  @Column({ type: 'varchar', length: 64, nullable: true })
  label: string | null;

  @Column({ default: false })
  manual: boolean;

  /** hisobga olinmaydi; filial shu o'tishni qayta yuborsa ham saqlanib qoladi */
  @Column({ default: false })
  ignored: boolean;

  /** kim qo'lda yozgan yoki hisobdan chiqargan: `users.id`, HR botidan bo'lsa — `tg:<chat>` */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  editedBy: string | null;
}

/** Ruxsat: `days` — sanalar oralig'i, `hours` — bir kunda soat oralig'i. */
@Entity('hr_leaves')
@Index(['staffId'])
export class HrLeave {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffId: string;

  @ManyToOne(() => HrStaff, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staffId' })
  staff?: HrStaff;

  @Column({ type: 'varchar', length: 10 })
  type: HrLeaveType;

  @Column({ type: 'date', nullable: true })
  dateFrom: string | null;

  @Column({ type: 'date', nullable: true })
  dateTo: string | null;

  @Column({ type: 'date', nullable: true })
  date: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  timeFrom: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  timeTo: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

/** Xodimga berilgan pul: avans va oylik — to'lanishi kerakdan ayriladi, bonus va qarz — alohida ko'rsatiladi. */
@Entity('hr_payments')
@Index(['staffId', 'date'])
@Index(['date'])
export class HrPayment {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffId: string;

  @ManyToOne(() => HrStaff, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staffId' })
  staff?: HrStaff;

  @Column({ type: 'varchar', length: 10 })
  type: HrPaymentType;

  @Column('bigint', { transformer: bigintNumber })
  amount: number;

  @Column({ type: 'varchar', length: 10 })
  method: HrPaymentMethod;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment: string | null;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 8 })
  time: string;

  /** to'lov paytidagi oylik */
  @Column('bigint', { default: 0, transformer: bigintNumber })
  salarySnapshot: number;

  /** kim kiritgan (`users.id`); filialdan ko'chirilgan va HR botidan yozilganlarida — `null` */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy: string | null;

  /** hisob-kitob: shu paytgacha ishlagani yopilgan, keyingisi 0 dan; oddiy to'lovda — `null` */
  @Column({ type: 'timestamptz', nullable: true })
  settledAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
