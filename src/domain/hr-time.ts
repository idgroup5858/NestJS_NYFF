/**
 * HR davomat vaqtlari — har doim Toshkent (UTC+5, yozgi vaqt yo'q), jarayon vaqt zonasidan qat'i nazar: filial HR
 * dasturi (`NestJS_HR_System_NYFF/src/common/time.ts`) bilan bir xil sana chiqishi shart.
 */
const OFFSET_MS = 300 * 60_000;
const DAY_MS = 86_400_000;

const pad = (value: number) => String(value).padStart(2, '0');
const utcDate = (date: Date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** Date → `YYYY-MM-DD`. */
export function localDate(date: Date): string {
  return utcDate(new Date(date.getTime() + OFFSET_MS));
}

/** Date → `HH:MM:SS`. */
export function localTime(date: Date): string {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
}

/** `YYYY-MM-DD` + `HH:MM[:SS]` → Date. */
export function toDate(date: string, time = '00:00:00'): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh = 0, mm = 0, ss = 0] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm, ss) - OFFSET_MS);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return utcDate(new Date(Date.UTC(y, m - 1, d) + days * DAY_MS));
}

/** ISO hafta kuni: 1 — Dushanba … 7 — Yakshanba. */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

/** [from, to] oralig'idagi hamma sana (ikkalasi ham kiradi). */
export function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let current = from; current <= to; current = addDays(current, 1)) dates.push(current);
  return dates;
}

/** `YYYY-MM` → oyning birinchi va oxirgi kuni. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}` };
}

/** `HH:MM[:SS]` → kun boshidan soniyalar. */
export function timeToSeconds(time: string): number {
  const [hh = 0, mm = 0, ss = 0] = time.split(':').map(Number);
  return hh * 3600 + mm * 60 + ss;
}

/** Haqiqiy kalendar sanasi (`2026-02-30` — yo'q; Postgres'ga yuborilsa xato beradi). */
export function isRealDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date;
}

export const HR_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
export const HR_HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const HR_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
