/**
 * HR davomat: haq shartlari (stavka, reja, jarima) davr ichida o'zgargan xodimning hisobi — har bir qism o'z sharti
 * bo'yicha (2026-12-25). Bitta kunning hisobi — `hr-attendance.ts`.
 */
import {
  calculate,
  penaltyAmount,
  type CalcInput,
  type CalcPenalty,
  type CalcPlan,
  type CalcResult,
  type CalcStaff,
  type SalaryCalc,
  type Totals,
} from './hr-attendance';
import { addDays, dateRange } from './hr-time';
import type { HrPayType } from './hr-types';

/** Shartlar [to] kunigacha (shu kun ham) amal qiladi; `null` — hozirgisi. */
export interface TermsPeriod {
  to: string | null;
  staff: CalcStaff;
  plan: CalcPlan | null;
}

/**
 * Erkin reja: hamma kun ish kuni va kelish vaqti tekshirilmaydi (har kim har xil vaqtda keladi). Bunda ishlamagan kun —
 * "kelmadi" emas.
 */
export const isFreePlan = (plan: Pick<CalcPlan, 'checkPenalty' | 'workDays'>): boolean =>
  !plan.checkPenalty && plan.workDays.length === 7;

/** Saqlanadigan shart: reja — id si bilan. */
export type Terms = CalcStaff & { planId: string | null };
export type DatedTerms = Terms & { to: string | null };

const sameTerms = (a: Terms, b: Terms): boolean =>
  a.salary === b.salary &&
  a.planId === b.planId &&
  a.overtimeRate === b.overtimeRate &&
  a.overtimeType === b.overtimeType &&
  a.penaltyEnabled === b.penaltyEnabled;

/**
 * Shart [from] kunidan o'zgaradi. Undan keyin boshlangan shartlarda ham faqat o'zgargan maydonlar ([change]) almashadi:
 * reja o'zgartirilganda orada oshirilgan stavka oldingi kunlarga yozilib qolmasin. Stavka rejadagi ish haqi turiga
 * (oylik / kunlik / soatbay), qo'shimcha haq summasi o'z turiga bog'liq — ular birga almashadi. Hozirgi shartning o'zi
 * keyinroq kundan yuborilsa — boshlanishi suriladi: oradagi kunlar undan oldingi shartga qaytadi. [rows] — [to]
 * bo'yicha o'sish tartibida, oxirgisi — hozirgisi (`to: null`); natija ham shunday.
 */
export function changeTerms(
  rows: DatedTerms[],
  change: Partial<Terms>,
  from: string,
  payTypeOf: (planId: string | null) => HrPayType | null,
): DatedTerms[] {
  const lastDay = addDays(from, -1);
  const current = rows.at(-1)!;
  const previous = rows.at(-2);
  const next = { ...current, ...change };
  if (previous && previous.to! < lastDay && sameTerms(next, current))
    return [...rows.slice(0, -2), { ...previous, to: lastDay }, current];
  const pay = change.salary !== undefined || change.planId !== undefined;
  const overtime = change.overtimeRate !== undefined || change.overtimeType !== undefined;
  const changed = (row: DatedTerms): DatedTerms => {
    const otherPay = pay && payTypeOf(row.planId) !== payTypeOf(next.planId);
    const terms = {
      ...row,
      ...change,
      ...(otherPay && { salary: next.salary, planId: next.planId }),
      ...(overtime && { overtimeRate: next.overtimeRate, overtimeType: next.overtimeType }),
    };
    // rejasiz xodimda kechikish degan narsa yo'q
    return { ...terms, penaltyEnabled: terms.penaltyEnabled && terms.planId !== null };
  };

  const result: DatedTerms[] = [];
  for (const row of rows) {
    if (row.to !== null && row.to <= lastDay) {
      result.push(row);
      continue;
    }
    const start = result.at(-1)?.to;
    if (!start || start < lastDay) result.push({ ...row, to: lastDay });
    result.push(changed(row));
  }
  return result.filter((row, index) => index === result.length - 1 || !sameTerms(row, result[index + 1]));
}

/** [periods] — [to] bo'yicha o'sish tartibida, oxirgisi — hozirgi shart (`to: null`). */
export function calculateByTerms(
  input: Omit<CalcInput, 'staff' | 'plan'>,
  periods: TermsPeriod[],
): CalcResult {
  const parts: Part[] = [];
  let from = input.dateFrom;
  for (const period of periods) {
    if (from > input.dateTo) break;
    if (period.to !== null && period.to < from) continue;
    const to = period.to !== null && period.to < input.dateTo ? period.to : input.dateTo;
    const { staff, plan } = period;
    parts.push({
      result: calculatePart({ ...input, staff, plan, dateFrom: from, dateTo: to }),
      period,
      days: dateRange(from, to).length,
    });
    from = addDays(to, 1);
  }
  if (parts.length === 1) return parts[0].result;

  const totals = parts.map((part) => part.result.totals).reduce(addTotals);
  return {
    days: parts.flatMap((part) => part.result.days),
    totals,
    salary: joinSalaries(parts, input.penalties),
  };
}

function calculatePart(input: CalcInput): CalcResult {
  const result = calculate(input);
  if (!input.plan || !isFreePlan(input.plan)) return result;
  return {
    ...result,
    days: result.days.map((day) => (day.status === 'absent' ? { ...day, status: 'notWorked' } : day)),
    totals: { ...result.totals, absentDays: 0 },
  };
}

function addTotals(a: Totals, b: Totals): Totals {
  const sum = { ...a };
  for (const key of Object.keys(sum) as (keyof Totals)[]) sum[key] += b[key];
  return sum;
}

type Part = { result: CalcResult; period: TermsPeriod; days: number };

/**
 * Jarima: qoida bitta ish haqi turidagi jami kechikishdan tanlanadi (qismlarga bo'linib "kamaymasin"), har qism undan
 * kechikishiga yarasha va o'z stavkasi bo'yicha to'laydi — stavka yoki reja almashsa eski kunlarniki o'zgarmaydi.
 */
function joinPenalties(parts: Part[], penalties: CalcPenalty[]): number {
  const secondsOf = (payType: HrPayType) =>
    parts
      .filter((part) => part.period.plan?.payType === payType)
      .reduce((sum, part) => sum + part.result.totals.penaltySeconds, 0);
  return Math.round(
    parts.reduce((total, { period, result }) => {
      const own = result.totals.penaltySeconds;
      if (!period.plan || own === 0) return total;
      const { payType } = period.plan;
      const all = secondsOf(payType);
      return total + penaltyAmount({ staff: period.staff, penalties }, payType, all) * (own / all);
    }, 0),
  );
}

/** Qat'iy oylik (rejasiz) qismi — kunlariga mutanosib. */
function joinSalaries(parts: Part[], penalties: CalcPenalty[]): SalaryCalc {
  const allDays = parts.reduce((sum, part) => sum + part.days, 0);
  const planned = parts.filter((part) => part.period.plan !== null);
  const sum = (value: (salary: SalaryCalc) => number, only = parts) =>
    only.reduce((total, part) => total + value(part.result.salary), 0);
  const fixed = parts
    .filter((part) => part.period.plan === null)
    .reduce((total, part) => total + Math.round((part.period.staff.salary * part.days) / allDays), 0);
  const penalty = joinPenalties(parts, penalties);
  const earned = sum((salary) => salary.earned, planned) + fixed;
  const overtimeAmount = sum((salary) => salary.overtimeAmount);
  return {
    mode: planned.length > 0 ? 'calculated' : 'fixed',
    hourlyRate: parts.at(-1)!.result.salary.hourlyRate,
    earned,
    planAmount: sum((salary) => salary.planAmount),
    normalAmount: sum((salary) => salary.normalAmount + salary.penaltyAmount) - penalty,
    penaltyAmount: penalty,
    overtimeAmount,
    total: earned - penalty + overtimeAmount,
  };
}
