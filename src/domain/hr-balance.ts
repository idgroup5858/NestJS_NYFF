import type { AttendanceDay } from './hr-attendance';
import { toDate } from './hr-time';

/**
 * Hisob-kitob (2026-12-26): rahbar botda ishchining pulini berib, hisobini 0 ga tushiradi — sof funksiyalar. Alohida
 * "0 ga tushirildi" yozuvi yo'q: yig'ilgan pul to'lov bo'lib yoziladi, qoldiq esa har safar "ishlagani − berilgani".
 * Shuning uchun smena o'rtasida ham bo'ladi (12 soatlik chegara buzilmaydi), keyin tuzatilgan kunning puli ham yo'qolmaydi.
 */

/** Oydagi qoldiq: ishlagani − berilgani (manfiy — ortiqcha berilgan). */
export interface MonthDue {
  month: string;
  due: number;
}

/** To'lovni oylarga bo'lish — eskisidan boshlab: admin panelda har oyning «Berish kerak» i to'g'ri yopilsin. */
export function splitByMonth(amount: number, months: MonthDue[]): { month: string; amount: number }[] {
  const parts: { month: string; amount: number }[] = [];
  let left = amount;
  for (const { month, due } of months) {
    const part = Math.min(left, Math.max(0, due));
    if (part <= 0) continue;
    parts.push({ month, amount: part });
    left -= part;
  }
  return parts;
}

/** [since] dan [now] gacha necha kun va qancha ishlagan; pulga kirmaydigan (12 soatdan ortiq) qismi — yo'q. */
export function workedSince(
  days: Pick<AttendanceDay, 'segments' | 'unpaidSeconds'>[],
  since: Date | null,
  now: Date,
): { days: number; seconds: number } {
  const total = { days: 0, seconds: 0 };
  for (const day of days) {
    const seconds = day.segments.reduce((sum, { in: came, out, state, isLeave }) => {
      if (!came || isLeave || (!out && state !== 'open')) return sum;
      const start = Math.max(toDate(came.date, came.time).getTime(), since?.getTime() ?? 0);
      const end = out ? toDate(out.date, out.time).getTime() : now.getTime();
      return sum + Math.max(0, Math.round((end - start) / 1000));
    }, 0);
    // ortiqcha qismi har doim smena oxirida
    const paid = Math.max(0, seconds - day.unpaidSeconds);
    if (paid < 60) continue;
    total.days++;
    total.seconds += paid;
  }
  return total;
}
