/** HR davomat (2026-12-22) — qiymatlar filial HR dasturi (`NestJS_HR_System_NYFF/src/common/enums.ts`) bilan bir xil. */

export const HR_SHIFTS = ['day', 'night', 'full'] as const;
export type HrShift = (typeof HR_SHIFTS)[number];

export const HR_PAY_TYPES = ['monthly', 'daily', 'hourly'] as const;
export type HrPayType = (typeof HR_PAY_TYPES)[number];

export const HR_OVERTIME_TYPES = ['hourly', 'bonus'] as const;
export type HrOvertimeType = (typeof HR_OVERTIME_TYPES)[number];

export const HR_PENALTY_KINDS = ['fixed', 'percent'] as const;
export type HrPenaltyKind = (typeof HR_PENALTY_KINDS)[number];

export const HR_STAFF_STATUSES = ['active', 'dismissed'] as const;
export type HrStaffStatus = (typeof HR_STAFF_STATUSES)[number];

export const HR_EVENT_STATUSES = [
  'checkIn',
  'checkOut',
  'breakOut',
  'breakIn',
  'overtimeIn',
  'overtimeOut',
] as const;
export type HrEventStatus = (typeof HR_EVENT_STATUSES)[number];

/** Ish vaqtini ochadigan o'tishlar (qolganlari — yopadi). */
const OPENING: readonly HrEventStatus[] = ['checkIn', 'breakIn', 'overtimeIn'];
export const isOpening = (status: HrEventStatus): boolean => OPENING.includes(status);

export const HR_LEAVE_TYPES = ['days', 'hours'] as const;
export type HrLeaveType = (typeof HR_LEAVE_TYPES)[number];

export const HR_PAYMENT_TYPES = ['advance', 'debt', 'bonus', 'salary'] as const;
export type HrPaymentType = (typeof HR_PAYMENT_TYPES)[number];

export const HR_PAYMENT_METHODS = ['cash', 'card', 'corporate'] as const;
export type HrPaymentMethod = (typeof HR_PAYMENT_METHODS)[number];

/**
 * `inactive` — xodim qo'shilishidan oldingi yoki bo'shatilganidan keyingi (o'tishsiz) kun; `notWorked` — erkin rejadagi
 * (har kuni ish kuni, kelish vaqti tekshirilmaydi) xodim ishlamagan kun: dam olganmi, kelmaganmi — bilib bo'lmaydi.
 */
export type HrDayStatus =
  'present' | 'late' | 'absent' | 'notWorked' | 'leave' | 'dayOff' | 'future' | 'noPlan' | 'inactive';

/**
 * Bitta kelib-ketish holati: `done` — kirgan va chiqqan, `open` — hozir ishda, `noOut` — «Chiqish» bosilmagan, `noIn` —
 * «Kirish» bosilmagan. Oxirgi ikkitasi pulga hisoblanmaydi — admin vaqtini qo'lda yozadi.
 */
export type HrSegmentState = 'done' | 'open' | 'noOut' | 'noIn';
export type HrDayProblem = 'noOut' | 'noIn';
