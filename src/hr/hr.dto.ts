import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQuery } from '../common/pagination';
import { PartialDto } from '../common/partial';
import { DATE_KEY_PATTERN } from '../domain/dates';
import { HR_HHMM_PATTERN, HR_MONTH_PATTERN, HR_TIME_PATTERN } from '../domain/hr-time';
import {
  HR_EVENT_STATUSES,
  HR_LEAVE_TYPES,
  HR_OVERTIME_TYPES,
  HR_PAY_TYPES,
  HR_PAYMENT_METHODS,
  HR_PAYMENT_TYPES,
  HR_PENALTY_KINDS,
  HR_SHIFTS,
  HR_STAFF_STATUSES,
  type HrEventStatus,
  type HrLeaveType,
  type HrOvertimeType,
  type HrPaymentMethod,
  type HrPaymentType,
  type HrPayType,
  type HrPenaltyKind,
  type HrShift,
  type HrStaffStatus,
} from '../domain/hr-types';

/** So'm: bigint'ga sig'adigan, JS'da aniq. */
const MAX_SUM = 1_000_000_000_000;

// ───────────────────────── admin panel ─────────────────────────

export class HrBranchQuery {
  /** berilmasa — hamma filial */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string;
}

export class HrTodayQuery extends HrBranchQuery {
  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  date?: string;
}

export class HrMonthQuery extends HrBranchQuery {
  @Matches(HR_MONTH_PATTERN)
  month: string;
}

export class HrStaffMonthQuery {
  @Matches(HR_MONTH_PATTERN)
  month: string;
}

export class HrStaffQuery extends HrBranchQuery {
  @IsOptional()
  @IsIn(HR_STAFF_STATUSES)
  status?: HrStaffStatus;
}

export class HrAttendanceQuery {
  @Matches(DATE_KEY_PATTERN)
  from: string;

  @Matches(DATE_KEY_PATTERN)
  to: string;

  /** ruxsat kunlari ham ish vaqtiga qo'shilgan hisob */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  includeLeave?: boolean;
}

export class HrListQuery extends PageQuery {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  staffId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class HrEventsQuery extends HrListQuery {
  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  from?: string;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  to?: string;
}

export class HrPaymentsQuery extends HrBranchQuery {
  @IsOptional()
  @Matches(HR_MONTH_PATTERN)
  month?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  staffId?: string;
}

/** Oylik belgilash. */
export class HrTermsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_SUM)
  salary?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_SUM)
  overtimeRate?: number;

  @IsOptional()
  @IsIn(HR_OVERTIME_TYPES)
  overtimeType?: HrOvertimeType;

  /** `null` — rejasiz (qat'iy oylik) */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  planId?: string | null;

  @IsOptional()
  @IsBoolean()
  penaltyEnabled?: boolean;

  /**
   * Qaysi kundan: oldingi kunlar avvalgi shartda qoladi, undan keyingi hamma shartda faqat yuborilgan maydonlar
   * almashadi; kelgusi kun — `invalid_period`. `null` — hamma kunlarga (boshidan shunday bo'lgandek). Berilmasa —
   * hozirgi shart tuzatiladi, undan oldingilariga tegilmaydi.
   */
  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  from?: string | null;
}

/** Bosilmay qolgan tugma — admin qo'lda yozadi. */
export class CreateHrEventDto {
  @Matches(DATE_KEY_PATTERN)
  date: string;

  @Matches(HR_TIME_PATTERN)
  time: string;

  @IsIn(HR_EVENT_STATUSES)
  status: HrEventStatus;
}

export class UpdateHrEventDto {
  /** `true` — adashib bosilgan, hisobga olinmasin */
  @IsBoolean()
  ignored: boolean;
}

/** Ish rejasining o'zi (admin ham, filialdan ko'chirish ham). */
class HrPlanFields {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsIn(HR_SHIFTS)
  shift: HrShift;

  @IsIn(HR_PAY_TYPES)
  payType: HrPayType;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  breakStart?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  breakEnd?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  overtimeIn?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  overtimeOut?: string | null;

  @IsOptional()
  @IsBoolean()
  checkPenalty?: boolean;

  @IsOptional()
  @IsBoolean()
  breakPenalty?: boolean;

  @IsOptional()
  @IsBoolean()
  overtimePenalty?: boolean;

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  workDays: number[];
}

export class HrPlanDto extends HrPlanFields {
  /** `null` yoki yo'q — hamma filial uchun */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string | null;

  @Matches(HR_HHMM_PATTERN)
  checkIn: string;

  @Matches(HR_HHMM_PATTERN)
  checkOut: string;
}

export class UpdateHrPlanDto extends PartialDto(HrPlanDto) {}

class HrPenaltyFields {
  @IsIn(HR_PAY_TYPES)
  payType: HrPayType;

  @IsInt()
  @Min(0)
  @Max(44_640)
  thresholdMinutes: number;

  @IsInt()
  @Min(0)
  @Max(MAX_SUM)
  amount: number;

  @IsIn(HR_PENALTY_KINDS)
  kind: HrPenaltyKind;
}

export class HrPenaltyDto extends HrPenaltyFields {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string | null;
}

export class UpdateHrPenaltyDto extends PartialDto(HrPenaltyDto) {}

export class HrLeaveFields {
  @IsIn(HR_LEAVE_TYPES)
  type: HrLeaveType;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  dateFrom?: string | null;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  dateTo?: string | null;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  date?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  timeFrom?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  timeTo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string | null;
}

export class CreateHrLeaveDto extends HrLeaveFields {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  staffId?: string;

  /** hamma faol xodimga ([branchId] berilsa — faqat shu filialdagilarga) */
  @IsOptional()
  @IsBoolean()
  allStaff?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string | null;
}

export class UpdateHrLeaveDto extends PartialDto(HrLeaveFields) {}

class HrPaymentFields {
  @IsIn(HR_PAYMENT_TYPES)
  type: HrPaymentType;

  @IsInt()
  @Max(MAX_SUM)
  amount: number;

  @IsIn(HR_PAYMENT_METHODS)
  method: HrPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string | null;
}

export class CreateHrPaymentDto extends HrPaymentFields {
  @IsString()
  @MaxLength(40)
  staffId: string;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  date?: string;

  @IsOptional()
  @Matches(HR_TIME_PATTERN)
  time?: string;
}

class HrPaymentUpdateFields extends HrPaymentFields {
  @Matches(DATE_KEY_PATTERN)
  date: string;

  @Matches(HR_TIME_PATTERN)
  time: string;
}

export class UpdateHrPaymentDto extends PartialDto(HrPaymentUpdateFields) {}

// ───────────────────────── filial HR dasturi ─────────────────────────

export class HrStaffRowDto {
  @IsUUID()
  uid: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  employeeNo: number;

  @IsString()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @MaxLength(100)
  lastName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  middleName?: string | null;

  @IsIn(HR_STAFF_STATUSES)
  status: HrStaffStatus;

  @IsOptional()
  @Matches(DATE_KEY_PATTERN)
  dismissedAt?: string | null;

  @Matches(DATE_KEY_PATTERN)
  addedAt: string;
}

export class HrEventRowDto {
  @IsUUID()
  uid: string;

  @IsISO8601({ strict: true })
  occurredAt: string;

  @IsIn(HR_EVENT_STATUSES)
  status: HrEventStatus;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  label?: string | null;
}

/** Filialdagi xodimlar chegarasi. */
const MAX_STAFF = 5_000;
/** Bitta so'rovdagi o'tishlar. */
export const HR_SYNC_EVENTS = 500;

export class HrSyncDto {
  @IsString()
  @MaxLength(64)
  staffHash: string;

  /** to'liq ro'yxat — faqat o'zgarganda */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_STAFF)
  @ValidateNested({ each: true })
  @Type(() => HrStaffRowDto)
  staff?: HrStaffRowDto[];

  @IsArray()
  @ArrayMaxSize(HR_SYNC_EVENTS)
  @ValidateNested({ each: true })
  @Type(() => HrEventRowDto)
  events: HrEventRowDto[];

  /** oldingi javobdagi `seq` (`HrLink.seq`); hali olinmagan — 0 */
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  seq: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  revision?: string;
}

class HrImportPlanDto extends HrPlanFields {
  /** filialdagi raqami — `terms.planRef` shunga ishora qiladi */
  @IsInt()
  ref: number;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  checkIn?: string | null;

  @IsOptional()
  @Matches(HR_HHMM_PATTERN)
  checkOut?: string | null;
}

class HrImportPenaltyDto extends HrPenaltyFields {}

class HrImportTermsDto {
  @IsUUID()
  uid: string;

  @IsInt()
  @Min(0)
  salary: number;

  @IsInt()
  @Min(0)
  overtimeRate: number;

  @IsIn(HR_OVERTIME_TYPES)
  overtimeType: HrOvertimeType;

  @IsOptional()
  @IsInt()
  planRef?: number | null;

  @IsBoolean()
  penaltyEnabled: boolean;
}

class HrImportLeaveDto extends HrLeaveFields {
  @IsUUID()
  uid: string;

  @IsISO8601({ strict: true })
  createdAt: string;
}

class HrImportPaymentDto extends HrPaymentFields {
  @IsUUID()
  uid: string;

  @Matches(DATE_KEY_PATTERN)
  date: string;

  @Matches(HR_TIME_PATTERN)
  time: string;

  @IsInt()
  @Min(0)
  salarySnapshot: number;

  @IsISO8601({ strict: true })
  createdAt: string;
}

const MAX_IMPORT = 50_000;

/** Filialdagi mavjud oylik ma'lumotlari — bir marta ko'chiriladi. */
export class HrImportDto {
  @IsArray()
  @ArrayMaxSize(MAX_STAFF)
  @ValidateNested({ each: true })
  @Type(() => HrStaffRowDto)
  staff: HrStaffRowDto[];

  @IsArray()
  @ArrayMaxSize(1_000)
  @ValidateNested({ each: true })
  @Type(() => HrImportPlanDto)
  plans: HrImportPlanDto[];

  @IsArray()
  @ArrayMaxSize(1_000)
  @ValidateNested({ each: true })
  @Type(() => HrImportPenaltyDto)
  penalties: HrImportPenaltyDto[];

  @IsArray()
  @ArrayMaxSize(MAX_STAFF)
  @ValidateNested({ each: true })
  @Type(() => HrImportTermsDto)
  terms: HrImportTermsDto[];

  @IsArray()
  @ArrayMaxSize(MAX_IMPORT)
  @ValidateNested({ each: true })
  @Type(() => HrImportLeaveDto)
  leaves: HrImportLeaveDto[];

  @IsArray()
  @ArrayMaxSize(MAX_IMPORT)
  @ValidateNested({ each: true })
  @Type(() => HrImportPaymentDto)
  payments: HrImportPaymentDto[];
}
