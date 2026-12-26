/**
 * HR davomat: ish vaqti, kechikish, jarima va oylik hisobi — sof funksiyalar (2026-12-22). Filial HR dasturidagi
 * hisoblagich bilan bir xil (`NestJS_HR_System_NYFF/src/attendance/calculator.ts`, qoidalari — uning PLAN.md 5-bo'limi):
 * o'tishlarni juftlash, kechikish / erta ketish, oylik / kunlik / soatbay stavka, jarima chegaralari, qo'shimcha ish,
 * ruxsatlar. Biri o'zgarsa — ikkinchisi ham (testlari ham bir xil: `hr-attendance.spec.ts`). Faqat shu yerda (2026-12-25):
 * hozir ishda turganning puli, kunlik summa, bosilmagan tugma belgisi, qo'lda tuzatilgan o'tishlar, kunlik haqning
 * chegarasi (rejadagi 12 soatdan ortig'iga pul yo'q) va ortiqcha bosilgan «Chiqish» ([isSpareClosing]).
 */
import {
  isOpening,
  type HrDayProblem,
  type HrDayStatus,
  type HrEventStatus,
  type HrLeaveType,
  type HrOvertimeType,
  type HrPayType,
  type HrPenaltyKind,
  type HrSegmentState,
  type HrShift,
} from './hr-types';
import { addDays, dateRange, isoWeekday, monthBounds, timeToSeconds } from './hr-time';

export interface CalcEvent {
  occurredAt: Date;
  date: string;
  time: string;
  status: HrEventStatus;
  label: string | null;
  /** admin qo'lda yozgan */
  manual?: boolean;
  /** admin hisobdan chiqargan (adashib bosilgan) — faqat ko'rsatiladi */
  ignored?: boolean;
}

export interface CalcPlan {
  shift: HrShift;
  payType: HrPayType;
  checkIn: string | null;
  checkOut: string | null;
  breakStart: string | null;
  breakEnd: string | null;
  overtimeIn: string | null;
  overtimeOut: string | null;
  checkPenalty: boolean;
  breakPenalty: boolean;
  overtimePenalty: boolean;
  workDays: number[];
}

export interface CalcLeave {
  id: string;
  type: HrLeaveType;
  dateFrom: string | null;
  dateTo: string | null;
  date: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  comment: string | null;
}

export interface CalcStaff {
  salary: number;
  overtimeRate: number;
  overtimeType: HrOvertimeType;
  penaltyEnabled: boolean;
}

export interface CalcPenalty {
  payType: HrPayType;
  thresholdMinutes: number;
  amount: number;
  kind: HrPenaltyKind;
}

export interface CalcInput {
  staff: CalcStaff;
  plan: CalcPlan | null;
  /**
   * Kamida [dateFrom − 2, dateTo + 1] oralig'idagi hodisalar (tungi smena uchun); 12 soatlik chegara smena boshidan
   * sanalgani uchun — [REST] dam olib kelingan kundan (`HrService.loadFrom`). Tartib ahamiyatsiz.
   */
  events: CalcEvent[];
  /** Hodisalar boshlangan kundan [dateTo] gacha. */
  leaves: CalcLeave[];
  penalties: CalcPenalty[];
  dateFrom: string;
  dateTo: string;
  includeLeave: boolean;
  today: string;
  /** hozirgi vaqt — chiqmagan xodim hali ishdami yoki «Chiqish» ni bosmay ketganmi */
  now: Date;
  /**
   * Xodim tizimda bo'lgan davr (qo'shilgan kun / ishdan bo'shatilgan kun). Bu davrdan tashqaridagi
   * hodisasiz kunlar "kelmadi" emas va ish kunlari / reja vaqtiga kirmaydi.
   */
  activeFrom?: string | null;
  activeTo?: string | null;
}

export interface EventRef {
  date: string;
  time: string;
  status: HrEventStatus;
  label: string | null;
  manual: boolean;
}

/** Kunning o'tishi — hisobdan chiqarilganlari ham. */
export interface DayEvent extends EventRef {
  occurredAt: Date;
  ignored: boolean;
}

export interface Segment {
  in: EventRef | null;
  out: EventRef | null;
  planIn: string | null;
  planOut: string | null;
  lateSeconds: number;
  earlySeconds: number;
  /** faqat yopilganida (`done`); hozir ishda turgani — `AttendanceDay.openSeconds` */
  workSeconds: number;
  isOvertime: boolean;
  isLeave: boolean;
  state: HrSegmentState;
}

export interface AttendanceDay {
  date: string;
  isWorkDay: boolean;
  status: HrDayStatus;
  leave: { id: string; type: HrLeaveType; comment: string | null } | null;
  segments: Segment[];
  events: DayEvent[];
  firstIn: string | null;
  lastOut: string | null;
  workSeconds: number;
  penaltySeconds: number;
  overtimeSeconds: number;
  /** hozir ishda: oxirgi kirganidan beri o'tgan vaqt (`workSeconds` ga kirmaydi); ishda emas — `null` */
  openSeconds: number | null;
  /** shu kun ishlagani uchun (jarimasiz — u oy bo'yicha); rejasiz (qat'iy oylik) — `null` */
  pay: number | null;
  /** hozir ishda: `openSeconds` uchun — `pay` ga kirmaydi, «Chiqish» bosilgach unga o'tadi */
  openPay: number;
  /** kunlik haqda rejadagi soatdan (12) ortiq ishlagani — pulga kirmaydi; hozir ishda turganniki ham */
  unpaidSeconds: number;
  /** tugma bosilmagan — shu qismi pulga hisoblanmagan */
  problem: HrDayProblem | null;
}

export interface Totals {
  workSeconds: number;
  normalSeconds: number;
  overtimeSeconds: number;
  penaltySeconds: number;
  planSeconds: number;
  /** `workSeconds` ning pulga kirmagan qismi (`AttendanceDay.unpaidSeconds`), faqat yopilgan vaqtlar */
  unpaidSeconds: number;
  overtimeCount: number;
  workDays: number;
  presentDays: number;
  absentDays: number;
  /** «Kirish» yoki «Chiqish» bosilmagan kunlar */
  problemDays: number;
}

export interface SalaryCalc {
  mode: 'calculated' | 'fixed';
  hourlyRate: number;
  earned: number;
  planAmount: number;
  normalAmount: number;
  penaltyAmount: number;
  overtimeAmount: number;
  total: number;
}

export interface CalcResult {
  days: AttendanceDay[];
  totals: Totals;
  salary: SalaryCalc;
}

type PlanTimeField = 'checkIn' | 'checkOut' | 'breakStart' | 'breakEnd' | 'overtimeIn' | 'overtimeOut';
type PenaltyField = 'checkPenalty' | 'breakPenalty' | 'overtimePenalty';

/** Hodisa → reja vaqti va jarima bayrog'i (PLAN.md §5.2). */
const RULES: Record<HrEventStatus, { plan: PlanTimeField; penalty: PenaltyField }> = {
  checkIn: { plan: 'checkIn', penalty: 'checkPenalty' },
  checkOut: { plan: 'checkOut', penalty: 'checkPenalty' },
  breakOut: { plan: 'breakStart', penalty: 'breakPenalty' },
  breakIn: { plan: 'breakEnd', penalty: 'breakPenalty' },
  overtimeIn: { plan: 'overtimeIn', penalty: 'overtimePenalty' },
  overtimeOut: { plan: 'overtimeOut', penalty: 'overtimePenalty' },
};

const HALF_DAY = 43_200;
const DAY = 86_400;

/**
 * Kirgandan keyin shuncha vaqt o'tsa — «Chiqish» bosilmagan: keyingi kungi chiqish bilan ulanib ketmasin. Rejadagi ish
 * vaqti 12 soatdan uzun bo'lsa — undan yana 4 soat.
 */
const MAX_SHIFT = 16 * 3600;
const OVER_PLAN = 4 * 3600;
/** Yarim tundan keyin qaytgan odam shuncha dam olgan bo'lsa — yangi smena, kam bo'lsa — tanaffusdan qaytgan. */
export const REST = 3 * 3600;
/** Shu vaqt ichida o'sha tugma yana bosilsa — takror (terminal ikki marta tanigan), hisobga olinmaydi. */
const REPEAT = 600;

/** Farqni (−12h, +12h] oralig'iga keltiradi — yarim tun atrofidagi vaqtlar uchun. */
function normalize(diff: number): number {
  if (diff > HALF_DAY) return diff - DAY;
  if (diff <= -HALF_DAY) return diff + DAY;
  return diff;
}

export function isWorkDay(plan: CalcPlan, date: string): boolean {
  return plan.workDays.includes(isoWeekday(date));
}

export function dailyPlanSeconds(plan: CalcPlan): number {
  if (!plan.checkIn || !plan.checkOut) return 0;
  let diff = timeToSeconds(plan.checkOut) - timeToSeconds(plan.checkIn);
  if (diff < 0) diff += DAY;
  return diff;
}

export function countWorkDays(plan: CalcPlan, from: string, to: string): number {
  return dateRange(from, to).filter((date) => isWorkDay(plan, date)).length;
}

export const maxShiftSeconds = (plan: CalcPlan | null): number =>
  Math.max(MAX_SHIFT, plan ? dailyPlanSeconds(plan) + OVER_PLAN : 0);

const secondsBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / 1000);

interface WorkSegment extends Segment {
  date: string;
  inAt: Date | null;
  outAt: Date | null;
  penaltyIn: boolean;
  penaltyOut: boolean;
  unpaidSeconds: number;
}

/**
 * Kirishsiz «Chiqish» — xato emas, ortiqcha bosilgan: (1) smenani rahbar qo'lda yopgan (svet o'chgan), xodim keyin o'zi
 * ham bosgan yoki terminaldagisi kechikib kelgan; (2) «Kirish» o'rniga adashib bosib, darhol to'g'rilagan.
 */
function isSpareClosing(
  event: CalcEvent,
  next: CalcEvent | undefined,
  closed: ClosedShift | null,
  maxShift: number,
) {
  if (next && isOpening(next.status) && secondsBetween(event.occurredAt, next.occurredAt) <= REPEAT)
    return true;
  if (!closed || secondsBetween(closed.inAt, event.occurredAt) > maxShift) return false;
  return closed.manual || (Boolean(event.manual) && secondsBetween(closed.outAt, event.occurredAt) < REST);
}

/** Oxirgi yopilgan kirish: [manual] — «Chiqish» i qo'lda yozilgan. */
interface ClosedShift {
  inAt: Date;
  outAt: Date;
  manual: boolean;
}

const toRef = ({ date, time, status, label, manual = false }: CalcEvent): EventRef => ({
  date,
  time,
  status,
  label,
  manual,
});

function daysLeaveFor(leaves: CalcLeave[], date: string): CalcLeave | null {
  return (
    leaves.find(
      (l) => l.type === 'days' && l.dateFrom && l.dateTo && l.dateFrom <= date && date <= l.dateTo,
    ) ?? null
  );
}

function hoursLeaveFor(leaves: CalcLeave[], date: string): CalcLeave | null {
  return leaves.find((l) => l.type === 'hours' && l.date === date) ?? null;
}

/** Hodisalarni segmentlarga juftlash (PLAN.md §5.2). */
function pairSegments(input: CalcInput): WorkSegment[] {
  const { plan, staff, leaves } = input;
  const shift: HrShift = plan?.shift ?? 'full';
  const maxShift = maxShiftSeconds(plan);
  const sorted = input.events
    .filter((event) => !event.ignored)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const segments: WorkSegment[] = [];
  /** faqat oxirgi kirish yopiladi: undan oldingisi yopilmagan bo'lsa — «Chiqish» bosilmagan */
  let current: WorkSegment | null = null;
  let previous: CalcEvent | null = null;
  let closed: ClosedShift | null = null;

  for (const [index, event] of sorted.entries()) {
    const opening = isOpening(event.status);
    const rule = RULES[event.status];
    let skipped = false;

    if (plan) {
      // Reja bo'yicha hisob: rejada vaqti yo'q tugma va dam olish kunidagi hodisa hisobga olinmaydi
      if (!plan[rule.plan]) continue;
      const workDay = isWorkDay(plan, event.date);
      const prevWorkDay = shift !== 'day' && isWorkDay(plan, addDays(event.date, -1));
      if (!opening && !workDay && !prevWorkDay) continue;
      // To'liq kunlik ruxsatda ham real hodisalar hisobga olinmaydi (eski tizimdagidek). Baribir kelgan bo'lsa — jufti
      // topiladi, lekin hisobga kirmaydi: «Chiqish» i oldingi smenani yopib qo'ymasin
      skipped = opening && (!workDay || daysLeaveFor(leaves, event.date) !== null);
    }

    const repeated: boolean =
      previous?.status === event.status && secondsBetween(previous.occurredAt, event.occurredAt) <= REPEAT;
    if (!skipped) previous = event;
    if (repeated) continue;

    const planTime = plan ? plan[rule.plan] : null;
    const penalty = Boolean(plan && staff.penaltyEnabled && plan[rule.penalty]);
    const hoursLeave = hoursLeaveFor(leaves, event.date);

    if (opening) {
      current = {
        date: event.date,
        in: toRef(event),
        out: null,
        inAt: event.occurredAt,
        outAt: null,
        planIn: planTime,
        planOut: null,
        // Soatlik ruxsat kuni kirish/chiqish jarimasi hisoblanmaydi
        penaltyIn: penalty && !(hoursLeave && event.status === 'checkIn'),
        penaltyOut: false,
        lateSeconds: 0,
        earlySeconds: 0,
        workSeconds: 0,
        unpaidSeconds: 0,
        isOvertime: event.status === 'overtimeIn',
        isLeave: false,
        state: 'noOut',
      };
      if (!skipped) segments.push(current);
      continue;
    }

    const yesterday = addDays(event.date, -1);
    const open: WorkSegment | null =
      current &&
      (current.date === event.date || (shift !== 'day' && current.date === yesterday)) &&
      secondsBetween(current.inAt!, event.occurredAt) <= maxShift
        ? current
        : null;
    current = null;
    if (!open && isSpareClosing(event, sorted[index + 1], closed, maxShift)) continue;
    closed = open && { inAt: open.inAt!, outAt: event.occurredAt, manual: event.manual ?? false };
    const closeLeave = open ? hoursLeaveFor(leaves, open.date) : hoursLeave;
    const penaltyOut = penalty && !(closeLeave && event.status === 'checkOut');

    if (open) {
      open.out = toRef(event);
      open.outAt = event.occurredAt;
      open.planOut = planTime;
      open.penaltyOut = penaltyOut;
      open.state = 'done';
    } else {
      // Kirishsiz chiqish — faqat ko'rsatiladi, vaqt hisoblanmaydi
      segments.push({
        date: event.date,
        in: null,
        out: toRef(event),
        inAt: null,
        outAt: event.occurredAt,
        planIn: null,
        planOut: planTime,
        penaltyIn: false,
        penaltyOut,
        lateSeconds: 0,
        earlySeconds: 0,
        workSeconds: 0,
        unpaidSeconds: 0,
        isOvertime: false,
        isLeave: false,
        state: 'noIn',
      });
    }
  }
  // kunduzgi smena yarim tundan keyin yopilmaydi (yuqorida) — ertasi kuni endi "ishda" emas
  const canClose = current && (shift !== 'day' || current.date === input.today);
  if (current && canClose && secondsBetween(current.inAt!, input.now) <= maxShift) current.state = 'open';

  for (const segment of segments) {
    if (segment.in && segment.penaltyIn && segment.planIn) {
      segment.lateSeconds = Math.max(
        0,
        normalize(timeToSeconds(segment.in.time) - timeToSeconds(segment.planIn)),
      );
    }
    if (segment.out && segment.penaltyOut && segment.planOut) {
      segment.earlySeconds = Math.max(
        0,
        -normalize(timeToSeconds(segment.out.time) - timeToSeconds(segment.planOut)),
      );
    }
    if (segment.inAt && segment.outAt) {
      segment.workSeconds = secondsBetween(segment.inAt, segment.outAt);
    }
  }
  const limit = plan?.payType === 'daily' ? dailyPlanSeconds(plan) : 0;
  if (limit > 0) limitPaid(segments, limit, input.now);
  return segments;
}

/**
 * Kunlik haq rejadagi soatlar ([limit], 12) uchun: bitta smenada undan ortiq ishlaganiga pul yo'q. Chegara kalendar
 * kuniga emas, smenaga: kechasi ishlaydigan odam bir sanada kechagi smenasini tugatib, yangisini boshlaydi. Smena —
 * birinchi kirgandan 16 soat ichida: ketib qaytgani ham, yarim tundan keyin tanaffusdan qaytgani ham. Alohida tugmali
 * qo'shimcha ish bunga kirmaydi — uning o'z haqi bor.
 */
function limitPaid(segments: WorkSegment[], limit: number, now: Date): void {
  let start: WorkSegment | null = null;
  let end: Date | null = null;
  let left = limit;
  for (const segment of segments) {
    if (!segment.inAt || segment.isOvertime) continue;
    const sameShift: boolean =
      start !== null &&
      secondsBetween(start.inAt!, segment.inAt) <= MAX_SHIFT &&
      (segment.date === start.date || secondsBetween(end!, segment.inAt) < REST);
    if (!sameShift) {
      start = segment;
      left = limit;
    }
    end = segment.outAt ?? segment.inAt;
    const seconds = segment.state === 'open' ? openSecondsOf(segment, now) : segment.workSeconds;
    segment.unpaidSeconds = Math.max(0, seconds - left);
    left -= seconds - segment.unpaidSeconds;
  }
}

const openSecondsOf = (segment: WorkSegment, now: Date): number =>
  Math.max(0, secondsBetween(segment.inAt!, now));

function leaveSegment(plan: CalcPlan, date: string): WorkSegment {
  const checkIn = plan.checkIn ?? '00:00';
  const checkOut = plan.checkOut ?? '00:00';
  return {
    date,
    in: { date, time: `${checkIn}:00`, status: 'checkIn', label: null, manual: false },
    out: { date, time: `${checkOut}:00`, status: 'checkOut', label: null, manual: false },
    inAt: null,
    outAt: null,
    planIn: checkIn,
    planOut: checkOut,
    penaltyIn: false,
    penaltyOut: false,
    lateSeconds: 0,
    earlySeconds: 0,
    workSeconds: dailyPlanSeconds(plan),
    unpaidSeconds: 0,
    isOvertime: false,
    isLeave: true,
    state: 'done',
  };
}

const isComplete = (segment: Segment) => Boolean(segment.in && segment.out);

const stripSegment = ({
  date: _date,
  inAt: _inAt,
  outAt: _outAt,
  penaltyIn: _pi,
  penaltyOut: _po,
  unpaidSeconds: _unpaid,
  ...segment
}: WorkSegment): Segment => segment;

export function calculate(input: CalcInput): CalcResult {
  const { plan, leaves, dateFrom, dateTo, includeLeave, today } = input;
  const segments = pairSegments(input);
  const dates = dateRange(dateFrom, dateTo);
  const rate = plan ? hourlyRateOf(input.staff, plan, dateFrom) : null;

  if (plan) {
    for (const date of dates) {
      if (isWorkDay(plan, date) && daysLeaveFor(leaves, date)) segments.push(leaveSegment(plan, date));
    }
  }

  const totals: Totals = {
    workSeconds: 0,
    normalSeconds: 0,
    overtimeSeconds: 0,
    penaltySeconds: 0,
    planSeconds: 0,
    unpaidSeconds: 0,
    overtimeCount: 0,
    workDays: 0,
    presentDays: 0,
    absentDays: 0,
    problemDays: 0,
  };

  const days: AttendanceDay[] = dates.map((date) => {
    const daySegments = segments
      .filter((segment) => segment.date === date)
      .sort((a, b) => (a.in?.time ?? a.out?.time ?? '').localeCompare(b.in?.time ?? b.out?.time ?? ''));
    const allEvents = input.events
      .filter((event) => event.date === date)
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const dayEvents = allEvents.filter((event) => !event.ignored);

    let workSeconds = 0;
    let penaltySeconds = 0;
    let overtimeSeconds = 0;
    let overtimeCount = 0;
    let unpaidSeconds = 0;
    for (const segment of daySegments) {
      if (!isComplete(segment)) continue;
      if (segment.isLeave && !includeLeave) continue;
      workSeconds += segment.workSeconds;
      unpaidSeconds += segment.unpaidSeconds;
      if (segment.isOvertime) {
        overtimeSeconds += segment.workSeconds;
        overtimeCount++;
      }
      if (!segment.isLeave) penaltySeconds += segment.lateSeconds + segment.earlySeconds;
    }

    const workDay = plan ? isWorkDay(plan, date) : false;
    const daysLeave = plan && workDay ? daysLeaveFor(leaves, date) : null;
    const leave = daysLeave ?? hoursLeaveFor(leaves, date);
    const realSegments = daySegments.filter((segment) => !segment.isLeave);
    const inactive = Boolean(
      (input.activeFrom && date < input.activeFrom) || (input.activeTo && date > input.activeTo),
    );

    let status: HrDayStatus;
    if (date > today) status = 'future';
    else if (inactive && dayEvents.length === 0) status = 'inactive';
    else if (!plan) status = dayEvents.length > 0 ? 'present' : 'noPlan';
    else if (!workDay) status = 'dayOff';
    else if (daysLeave) status = 'leave';
    else if (realSegments.length > 0)
      status = realSegments.some((s) => s.lateSeconds > 0) ? 'late' : 'present';
    else status = 'absent';

    if (workDay && !inactive) totals.workDays++;
    if (status === 'present' || status === 'late') totals.presentDays++;
    if (status === 'absent') totals.absentDays++;
    totals.workSeconds += workSeconds;
    totals.penaltySeconds += penaltySeconds;
    totals.overtimeSeconds += overtimeSeconds;
    totals.overtimeCount += overtimeCount;
    totals.unpaidSeconds += unpaidSeconds;

    const open = realSegments.find((segment) => segment.state === 'open');
    const openSeconds = open ? openSecondsOf(open, input.now) : null;
    const problem = plan && !daysLeave ? problemOf(realSegments) : null;
    if (problem) totals.problemDays++;

    // Segmentlar bo'yicha: tungi smenada chiqish ertasi kuni bo'lsa ham shu kunga tegishli.
    // "Ketdi" — faqat oxirgi segment yopilgan bo'lsa (tushlikdan qaytgan odam "ketgan" emas).
    let firstIn: string | null;
    let lastOut: string | null;
    if (realSegments.length > 0) {
      firstIn = realSegments.find((segment) => segment.in)?.in?.time ?? null;
      lastOut = realSegments[realSegments.length - 1].out?.time ?? null;
    } else {
      const last = dayEvents[dayEvents.length - 1];
      firstIn = dayEvents.find((event) => isOpening(event.status))?.time ?? null;
      lastOut = last && !isOpening(last.status) ? last.time : null;
    }

    return {
      date,
      isWorkDay: workDay,
      status,
      leave: leave ? { id: leave.id, type: leave.type, comment: leave.comment } : null,
      segments: daySegments.map(stripSegment),
      events: allEvents.map((event) => ({
        ...toRef(event),
        occurredAt: event.occurredAt,
        ignored: event.ignored ?? false,
      })),
      firstIn,
      lastOut,
      workSeconds,
      penaltySeconds,
      overtimeSeconds,
      openSeconds,
      pay:
        rate === null
          ? null
          : Math.round(
              ((workSeconds - unpaidSeconds) / 3600) * rate +
                overtimeAmount(input.staff, overtimeSeconds, overtimeCount),
            ),
      openPay:
        rate === null || !open
          ? 0
          : Math.round(
              ((openSeconds! - open.unpaidSeconds) / 3600) * rate +
                (open.isOvertime ? overtimeAmount(input.staff, openSeconds!, 1) : 0),
            ),
      unpaidSeconds: unpaidSeconds + (open?.unpaidSeconds ?? 0),
      problem,
    };
  });

  totals.normalSeconds = totals.workSeconds - totals.overtimeSeconds;
  totals.planSeconds = plan ? totals.workDays * dailyPlanSeconds(plan) : 0;

  return { days, totals, salary: calculateSalary(input, totals) };
}

/** Ikkalasi ham bo'lsa — «Chiqish»: u ko'proq unutiladi. */
function problemOf(segments: Segment[]): HrDayProblem | null {
  const has = (state: HrDayProblem) => segments.some((segment) => segment.state === state);
  return has('noOut') ? 'noOut' : has('noIn') ? 'noIn' : null;
}

/** Bir soat ish haqi (yaxlitlanmagan): oylik — shu oydagi ish soatlariga, kunlik — kunlik ish vaqtiga bo'linadi. */
export function hourlyRateOf(staff: Pick<CalcStaff, 'salary'>, plan: CalcPlan, date: string): number {
  if (staff.salary <= 0) return 0;
  const dailyHours = dailyPlanSeconds(plan) / 3600;
  if (plan.payType === 'monthly') {
    const month = monthBounds(date.slice(0, 7));
    const monthWorkDays = countWorkDays(plan, month.from, month.to) || 1;
    return staff.salary / (monthWorkDays * dailyHours || 1);
  }
  return plan.payType === 'daily' ? staff.salary / (dailyHours || 1) : staff.salary;
}

/** Qo'shimcha ish haqi — har soatiga yoki har safariga. Asosiy stavkasi belgilanmagan bo'lsa — yo'q. */
function overtimeAmount(staff: CalcStaff, seconds: number, count: number): number {
  if (seconds <= 0 || staff.overtimeRate <= 0 || staff.salary <= 0) return 0;
  return staff.overtimeType === 'bonus' ? staff.overtimeRate * count : (seconds / 3600) * staff.overtimeRate;
}

/** Jarima: chegarasi jami kechikishdan oshmaydigan eng katta qoida (PLAN.md §5.4). */
export function penaltyAmount(
  input: Pick<CalcInput, 'penalties' | 'staff'>,
  payType: HrPayType,
  penaltySeconds: number,
) {
  if (penaltySeconds <= 0) return 0;
  const minutes = penaltySeconds / 60;
  const rule = input.penalties
    .filter((penalty) => penalty.payType === payType)
    .sort((a, b) => b.thresholdMinutes - a.thresholdMinutes)
    .find((penalty) => minutes >= penalty.thresholdMinutes);
  if (!rule) return 0;
  return rule.kind === 'percent' ? (input.staff.salary * rule.amount) / 100 : rule.amount;
}

export function calculateSalary(input: CalcInput, totals: Totals): SalaryCalc {
  const { staff, plan } = input;
  const zero: SalaryCalc = {
    mode: plan ? 'calculated' : 'fixed',
    hourlyRate: 0,
    earned: 0,
    planAmount: 0,
    normalAmount: 0,
    penaltyAmount: 0,
    overtimeAmount: 0,
    total: 0,
  };
  // Rejasiz xodim — qat'iy oylik (direktorlar)
  if (!plan) return { ...zero, earned: staff.salary, total: staff.salary };
  if (staff.salary <= 0) return zero;

  const hourlyRate = hourlyRateOf(staff, plan, input.dateFrom);
  const penalty = penaltyAmount(input, plan.payType, totals.penaltySeconds);
  const overtime = overtimeAmount(staff, totals.overtimeSeconds, totals.overtimeCount);

  const earned = hourlyRate * ((totals.workSeconds - totals.unpaidSeconds) / 3600);
  const round = Math.round;
  return {
    mode: 'calculated',
    hourlyRate: round(hourlyRate),
    earned: round(earned),
    planAmount: round(hourlyRate * (totals.planSeconds / 3600)),
    normalAmount: round(hourlyRate * ((totals.normalSeconds - totals.unpaidSeconds) / 3600) - penalty),
    penaltyAmount: round(penalty),
    overtimeAmount: round(overtime),
    total: round(earned - penalty + overtime),
  };
}
