import type { CalcEvent, CalcPlan, CalcStaff } from './hr-attendance';
import { calculateByTerms, changeTerms, isFreePlan, type DatedTerms, type TermsPeriod } from './hr-terms';
import { toDate } from './hr-time';
import type { HrEventStatus, HrPayType } from './hr-types';

const PLAN: CalcPlan = {
  shift: 'full',
  payType: 'daily',
  checkIn: '09:00',
  checkOut: '21:00',
  breakStart: null,
  breakEnd: null,
  overtimeIn: null,
  overtimeOut: null,
  checkPenalty: false,
  breakPenalty: false,
  overtimePenalty: false,
  workDays: [1, 2, 3, 4, 5, 6, 7],
};
const staff = (salary: number, extra: Partial<CalcStaff> = {}): CalcStaff => ({
  salary,
  overtimeRate: 0,
  overtimeType: 'hourly',
  penaltyEnabled: true,
  ...extra,
});
const ev = (date: string, time: string, status: HrEventStatus): CalcEvent => ({
  occurredAt: toDate(date, time),
  date,
  time,
  status,
  label: null,
});
const shift = (date: string, from = '09:00:00', to = '21:00:00') => [
  ev(date, from, 'checkIn'),
  ev(date, to, 'checkOut'),
];
const run = (events: CalcEvent[], periods: TermsPeriod[], extra: object = {}) =>
  calculateByTerms(
    {
      events,
      leaves: [],
      penalties: [],
      dateFrom: '2026-10-05',
      dateTo: '2026-10-08',
      includeLeave: false,
      today: '2026-10-31',
      now: toDate('2026-10-31', '12:00:00'),
      ...extra,
    },
    periods,
  );

describe("haq shartlari o'zgarishi", () => {
  const events = ['2026-10-05', '2026-10-06', '2026-10-07'].flatMap((date) => shift(date));

  it('yangi stavka eski kunlarni o‘zgartirmaydi', () => {
    const { days, totals, salary } = run(events, [
      { to: '2026-10-05', staff: staff(150_000), plan: PLAN },
      { to: null, staff: staff(180_000), plan: PLAN },
    ]);
    expect(days.map((day) => day.pay)).toEqual([150_000, 180_000, 180_000, 0]);
    expect(totals).toMatchObject({ workDays: 4, presentDays: 3, absentDays: 0, workSeconds: 36 * 3600 });
    expect(salary).toMatchObject({ mode: 'calculated', hourlyRate: 15_000, earned: 510_000, total: 510_000 });
  });

  it('chegaradan o‘tgan smena — kirgan kunining stavkasida, ikki marta emas', () => {
    const night = [ev('2026-10-05', '18:00:00', 'checkIn'), ev('2026-10-06', '06:00:00', 'checkOut')];
    const { days, salary, totals } = run(night, [
      { to: '2026-10-05', staff: staff(150_000), plan: PLAN },
      { to: null, staff: staff(180_000), plan: PLAN },
    ]);
    expect(days.map((day) => day.pay)).toEqual([150_000, 0, 0, 0]);
    expect(salary.total).toBe(150_000);
    expect(totals.problemDays).toBe(0);
  });

  it('davrga tegmaydigan eski shartlar hisobga kirmaydi', () => {
    const one = run(events, [
      { to: '2026-09-01', staff: staff(100_000), plan: null },
      { to: '2026-10-04', staff: staff(100_000), plan: PLAN },
      { to: null, staff: staff(150_000), plan: PLAN },
    ]);
    expect(one).toEqual(run(events, [{ to: null, staff: staff(150_000), plan: PLAN }]));
    // davr tugagandan keyin o'zgargan stavka ham
    const past = run(events, [
      { to: '2026-10-08', staff: staff(150_000), plan: PLAN },
      { to: null, staff: staff(999_000), plan: PLAN },
    ]);
    expect(past.salary.total).toBe(450_000);
  });

  it('qat’iy oylikdan rejaga o‘tdi: oylik qismi kunlariga mutanosib', () => {
    const { days, salary } = run(events, [
      { to: '2026-10-05', staff: staff(4_000_000), plan: null },
      { to: null, staff: staff(150_000), plan: PLAN },
    ]);
    expect(days.map((day) => day.pay)).toEqual([null, 150_000, 150_000, 0]);
    expect(salary).toMatchObject({ mode: 'calculated', earned: 1_300_000, total: 1_300_000 }); // 4 mln × 1/4 + 300 000
  });

  it('jarima — butun davr kechikishidan, bir marta', () => {
    const strict: CalcPlan = { ...PLAN, checkPenalty: true };
    const late = ['2026-10-05', '2026-10-06'].flatMap((date) => shift(date, '09:20:00'));
    const penalties = [
      { payType: 'daily' as const, thresholdMinutes: 15, amount: 10_000, kind: 'fixed' as const },
      { payType: 'daily' as const, thresholdMinutes: 30, amount: 25_000, kind: 'fixed' as const },
    ];
    const { salary, totals } = run(
      late,
      [
        { to: '2026-10-05', staff: staff(144_000), plan: strict },
        { to: null, staff: staff(180_000), plan: strict },
      ],
      { penalties },
    );
    // 11 soat 40 daqiqa: 12 000 × 11⅔ + 15 000 × 11⅔ = 315 000; 40 daqiqa → 30 daqiqalik qoida
    expect(totals).toMatchObject({ penaltySeconds: 2400, absentDays: 2 });
    expect(salary).toMatchObject({
      earned: 315_000,
      normalAmount: 290_000,
      penaltyAmount: 25_000,
      total: 290_000,
    });
  });

  it('ish haqi turi almashsa eski kunlar jarimasi o‘zgarmaydi', () => {
    const monthly: CalcPlan = { ...PLAN, payType: 'monthly', checkPenalty: true };
    const late = shift('2026-10-05', '10:40:00');
    const penalties = [
      { payType: 'monthly' as const, thresholdMinutes: 60, amount: 100_000, kind: 'fixed' as const },
      { payType: 'daily' as const, thresholdMinutes: 15, amount: 10, kind: 'percent' as const },
    ];
    const first = { to: '2026-10-05', staff: staff(3_100_000), plan: monthly };
    const strict: CalcPlan = { ...PLAN, checkPenalty: true };
    const penaltyOf = (events: CalcEvent[], periods: TermsPeriod[]) =>
      run(events, periods, { penalties }).salary.penaltyAmount;
    expect(penaltyOf(late, [first, { to: null, staff: staff(150_000), plan: PLAN }])).toBe(100_000);
    // har tur o'z kechikishi bilan: 100 daqiqa — oylik qoidasi, 20 daqiqa — kunlik (150 000 ning 10% i)
    const both = [...late, ...shift('2026-10-06', '09:20:00')];
    expect(penaltyOf(both, [first, { to: null, staff: staff(150_000), plan: strict }])).toBe(115_000);
    // foiz — kechikkan paytidagi stavkadan, keyin oshgani ta'sir qilmaydi
    const raised = [
      { to: '2026-10-05', staff: staff(150_000), plan: strict },
      { to: null, staff: staff(300_000), plan: strict },
    ];
    expect(penaltyOf([...late, ...shift('2026-10-06')], raised)).toBe(15_000);
    // ikkala stavkada ham kechikkan — har biri o'z ulushiga: 100/120 × 15 000 + 20/120 × 30 000
    expect(penaltyOf(both, raised)).toBe(17_500);
  });

  it('erkin rejada ishlamagan kun "kelmadi" emas', () => {
    expect(isFreePlan(PLAN)).toBe(true);
    expect(isFreePlan({ ...PLAN, workDays: [1, 2, 3, 4, 5, 6] })).toBe(false);
    expect(isFreePlan({ ...PLAN, checkPenalty: true })).toBe(false);

    const status = (plan: CalcPlan) =>
      run(shift('2026-10-05'), [{ to: null, staff: staff(150_000), plan }], { today: '2026-10-07' });
    expect(status(PLAN).days.map((day) => day.status)).toEqual([
      'present',
      'notWorked',
      'notWorked',
      'future',
    ]);
    expect(status(PLAN).totals.absentDays).toBe(0);
    expect(status({ ...PLAN, checkPenalty: true }).days[1].status).toBe('absent');
  });
});

describe('changeTerms — shart qaysi kundan', () => {
  const PAY_TYPES: Record<string, HrPayType> = { p12: 'daily', p10: 'daily', month: 'monthly' };
  const payTypeOf = (planId: string | null) => (planId ? PAY_TYPES[planId] : null);
  const row = (to: string | null, salary: number, planId: string | null, extra = {}): DatedTerms => ({
    ...staff(salary, { penaltyEnabled: false, ...extra }),
    planId,
    to,
  });
  const change = (rows: DatedTerms[], fields: Parameters<typeof changeTerms>[1], from: string) =>
    changeTerms(rows, fields, from, payTypeOf);

  it('oldingi kunlar joyida; o‘sha kundan boshlangan bo‘lsa — alohida bo‘lak ochilmaydi', () => {
    const now = [row(null, 150_000, 'p12')];
    const raised = [row('2026-10-09', 150_000, 'p12'), row(null, 180_000, 'p12')];
    expect(change(now, { salary: 180_000 }, '2026-10-10')).toEqual(raised);
    expect(change(raised, { salary: 200_000 }, '2026-10-10')).toEqual([raised[0], row(null, 200_000, 'p12')]);
    expect(change(raised, { salary: 150_000 }, '2026-10-10')).toEqual(now);
    // o'zi o'sha stavka, lekin keyinroq boshlangan ekan — oradagi kunlar eskisiga qaytadi
    expect(change(raised, { salary: 180_000 }, '2026-10-12')).toEqual([
      row('2026-10-11', 150_000, 'p12'),
      row(null, 180_000, 'p12'),
    ]);
    expect(change(raised, { salary: 180_000 }, '2026-10-10')).toEqual(raised);
    expect(change(now, { salary: 150_000 }, '2026-10-12')).toEqual(now);
    // oshirish aslida ertaroq bo'lgan ekan
    expect(change(raised, { salary: 180_000 }, '2026-10-05')).toEqual([
      row('2026-10-04', 150_000, 'p12'),
      row(null, 180_000, 'p12'),
    ]);
  });

  it('faqat o‘zgargan maydon: reja yoki qo‘shimcha haq almashsa orada oshgan stavka joyida', () => {
    const raised = [row('2026-10-09', 150_000, 'p12'), row(null, 200_000, 'p12')];
    expect(change(raised, { planId: 'p10' }, '2026-10-05')).toEqual([
      row('2026-10-04', 150_000, 'p12'),
      row('2026-10-09', 150_000, 'p10'),
      row(null, 200_000, 'p10'),
    ]);
    const bonus = { overtimeRate: 30_000, overtimeType: 'bonus' as const };
    expect(
      change([row(null, 1, 'p12', { overtimeType: 'bonus' })], { overtimeRate: 30_000 }, '2026-10-05')[1],
    ).toEqual(row(null, 1, 'p12', bonus));
  });

  it('boshqa ish haqi turidagi kunlarga stavka reja bilan birga o‘tadi — kunlik summa oylik bo‘lib qolmaydi', () => {
    const moved = [
      row('2026-10-09', 3_000_000, 'month', { penaltyEnabled: true }),
      row(null, 150_000, 'p12'),
    ];
    const expected = (salary: number, planId: string) => [
      row('2026-10-04', 3_000_000, 'month', { penaltyEnabled: true }),
      row('2026-10-09', salary, planId, { penaltyEnabled: true }),
      row(null, salary, planId),
    ];
    expect(change(moved, { salary: 160_000 }, '2026-10-05')).toEqual(expected(160_000, 'p12'));
    expect(change(moved, { planId: 'p10' }, '2026-10-05')).toEqual(expected(150_000, 'p10'));
    // rejasiz qilinsa jarima ham o'chadi
    expect(change(moved, { planId: null }, '2026-10-05').slice(1)).toEqual([row(null, 150_000, null)]);
  });
});
