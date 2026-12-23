/** Filial HR dasturidagi `calculator.spec.ts` bilan bir xil holatlar — ikkala hisob bir xil chiqishi shart. */
import type { HrEventStatus } from './hr-types';
import { toDate } from './hr-time';
import { calculate, type CalcEvent, type CalcInput, type CalcPlan } from './hr-attendance';

// 2026-10: 1-oktyabr — payshanba, Du–Ju bo'yicha 22 ish kuni
const dayPlan: CalcPlan = {
  shift: 'day',
  payType: 'monthly',
  checkIn: '09:00',
  checkOut: '18:00',
  breakStart: '13:00',
  breakEnd: '14:00',
  overtimeIn: '19:00',
  overtimeOut: '22:00',
  checkPenalty: true,
  breakPenalty: true,
  overtimePenalty: false,
  workDays: [1, 2, 3, 4, 5],
};

function ev(date: string, time: string, status: HrEventStatus): CalcEvent {
  return { occurredAt: toDate(date, time), date, time, status, label: null };
}

function input(overrides: Partial<CalcInput>): CalcInput {
  return {
    staff: { salary: 2_200_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: true },
    plan: dayPlan,
    events: [],
    leaves: [],
    penalties: [],
    dateFrom: '2026-10-05',
    dateTo: '2026-10-05',
    includeLeave: false,
    today: '2026-10-31',
    ...overrides,
  };
}

describe('calculate — segmentlar', () => {
  it('kechikib kelish va vaqtida ketish', () => {
    const result = calculate(
      input({ events: [ev('2026-10-05', '09:10:00', 'checkIn'), ev('2026-10-05', '18:00:00', 'checkOut')] }),
    );
    const day = result.days[0];
    expect(day.segments).toHaveLength(1);
    expect(day.segments[0].lateSeconds).toBe(600);
    expect(day.segments[0].earlySeconds).toBe(0);
    expect(day.workSeconds).toBe(8 * 3600 + 50 * 60);
    expect(day.status).toBe('late');
    expect(result.totals.penaltySeconds).toBe(600);
  });

  it('tartibsiz kelgan hodisalar ham to‘g‘ri juftlanadi', () => {
    const events = [ev('2026-10-05', '18:00:00', 'checkOut'), ev('2026-10-05', '09:10:00', 'checkIn')];
    expect(calculate(input({ events })).days[0].workSeconds).toBe(8 * 3600 + 50 * 60);
  });

  it('tushlik: erta chiqish va kech qaytish', () => {
    const events = [
      ev('2026-10-05', '09:00:00', 'checkIn'),
      ev('2026-10-05', '12:50:00', 'breakOut'),
      ev('2026-10-05', '14:20:00', 'breakIn'),
      ev('2026-10-05', '18:00:00', 'checkOut'),
    ];
    const day = calculate(input({ events })).days[0];
    expect(day.segments).toHaveLength(2);
    expect(day.segments[0].earlySeconds).toBe(600); // 13:00 dan 10 daqiqa oldin
    expect(day.segments[1].lateSeconds).toBe(1200); // 14:00 dan 20 daqiqa keyin
    expect(day.penaltySeconds).toBe(1800);
    expect(day.workSeconds).toBe((3 * 60 + 50) * 60 + (3 * 60 + 40) * 60);
  });

  it('xodimda jarima o‘chiq bo‘lsa kechikish hisoblanmaydi', () => {
    const result = calculate(
      input({
        staff: { salary: 0, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: false },
        events: [ev('2026-10-05', '09:30:00', 'checkIn'), ev('2026-10-05', '18:00:00', 'checkOut')],
      }),
    );
    expect(result.totals.penaltySeconds).toBe(0);
    expect(result.days[0].status).toBe('present');
  });

  it('dam olish kunidagi hodisa hisobga olinmaydi', () => {
    const result = calculate(
      input({
        dateFrom: '2026-10-04', // yakshanba
        dateTo: '2026-10-04',
        events: [ev('2026-10-04', '09:00:00', 'checkIn'), ev('2026-10-04', '18:00:00', 'checkOut')],
      }),
    );
    expect(result.days[0].status).toBe('dayOff');
    expect(result.days[0].segments).toHaveLength(0);
    expect(result.days[0].events).toHaveLength(2);
  });

  it('tungi smena ertasi kuni (hatto dam olish kunida) yopiladi', () => {
    const nightPlan: CalcPlan = { ...dayPlan, shift: 'night', checkIn: '22:00', checkOut: '06:00' };
    const result = calculate(
      input({
        plan: nightPlan,
        dateFrom: '2026-10-09', // juma
        dateTo: '2026-10-09',
        events: [ev('2026-10-09', '22:05:00', 'checkIn'), ev('2026-10-10', '06:00:00', 'checkOut')],
      }),
    );
    const day = result.days[0];
    expect(day.segments).toHaveLength(1);
    expect(day.workSeconds).toBe(7 * 3600 + 55 * 60);
    expect(day.segments[0].lateSeconds).toBe(300);
  });

  it('kelmagan ish kuni — absent, kelajak — future', () => {
    const result = calculate(input({ dateFrom: '2026-10-05', dateTo: '2026-10-06', today: '2026-10-05' }));
    expect(result.days.map((d) => d.status)).toEqual(['absent', 'future']);
  });

  it('tizimga qo‘shilishidan oldin va bo‘shatilganidan keyin "kelmadi" emas', () => {
    const result = calculate(
      input({
        dateFrom: '2026-10-05',
        dateTo: '2026-10-09',
        activeFrom: '2026-10-06',
        activeTo: '2026-10-08',
      }),
    );
    expect(result.days.map((d) => d.status)).toEqual(['inactive', 'absent', 'absent', 'absent', 'inactive']);
    expect(result.totals.workDays).toBe(3);
    expect(result.totals.planSeconds).toBe(3 * 9 * 3600);
  });

  it('"Ketdi" faqat oxirgi segment yopilganda; tungi smenada ertasi kungi chiqish', () => {
    const lunch = calculate(
      input({
        events: [
          ev('2026-10-05', '09:00:00', 'checkIn'),
          ev('2026-10-05', '13:00:00', 'breakOut'),
          ev('2026-10-05', '14:00:00', 'breakIn'),
        ],
      }),
    ).days[0];
    expect(lunch.firstIn).toBe('09:00:00');
    expect(lunch.lastOut).toBeNull();

    const night = calculate(
      input({
        plan: { ...dayPlan, shift: 'night', checkIn: '22:00', checkOut: '06:00' },
        events: [ev('2026-10-05', '22:00:00', 'checkIn'), ev('2026-10-06', '06:00:00', 'checkOut')],
      }),
    ).days[0];
    expect(night.firstIn).toBe('22:00:00');
    expect(night.lastOut).toBe('06:00:00');
  });
});

describe('calculate — oylik', () => {
  it('oylik stavka: 22 ish kuni × 9 soat', () => {
    const result = calculate(
      input({
        penalties: [
          { payType: 'monthly', thresholdMinutes: 5, amount: 10_000, kind: 'fixed' },
          { payType: 'monthly', thresholdMinutes: 30, amount: 50_000, kind: 'fixed' },
        ],
        events: [ev('2026-10-05', '09:10:00', 'checkIn'), ev('2026-10-05', '18:00:00', 'checkOut')],
      }),
    );
    // 2 200 000 / (22 × 9) = 11 111.11 so'm/soat; 8 soat 50 daqiqa ishlagan
    expect(result.salary.hourlyRate).toBe(11_111);
    expect(result.salary.earned).toBe(98_148);
    expect(result.salary.penaltyAmount).toBe(10_000); // 10 daqiqa → 5 daqiqalik qoida
    expect(result.salary.total).toBe(88_148);
    expect(result.salary.planAmount).toBe(100_000);
  });

  it('foizli jarima va eng katta mos chegara', () => {
    const result = calculate(
      input({
        penalties: [
          { payType: 'monthly', thresholdMinutes: 5, amount: 10_000, kind: 'fixed' },
          { payType: 'monthly', thresholdMinutes: 30, amount: 1, kind: 'percent' },
          { payType: 'daily', thresholdMinutes: 0, amount: 99_999, kind: 'fixed' },
        ],
        events: [ev('2026-10-05', '09:40:00', 'checkIn'), ev('2026-10-05', '18:00:00', 'checkOut')],
      }),
    );
    expect(result.salary.penaltyAmount).toBe(22_000); // 2 200 000 × 1%
  });

  it('qo‘shimcha ish: soatbay va bonus', () => {
    const events = [
      ev('2026-10-05', '09:00:00', 'checkIn'),
      ev('2026-10-05', '18:00:00', 'checkOut'),
      ev('2026-10-05', '19:00:00', 'overtimeIn'),
      ev('2026-10-05', '21:00:00', 'overtimeOut'),
    ];
    const hourly = calculate(
      input({
        staff: { salary: 2_200_000, overtimeRate: 20_000, overtimeType: 'hourly', penaltyEnabled: true },
        events,
      }),
    );
    expect(hourly.totals.overtimeSeconds).toBe(7200);
    expect(hourly.totals.normalSeconds).toBe(9 * 3600);
    expect(hourly.salary.overtimeAmount).toBe(40_000);

    const bonus = calculate(
      input({
        staff: { salary: 2_200_000, overtimeRate: 50_000, overtimeType: 'bonus', penaltyEnabled: true },
        events,
      }),
    );
    expect(bonus.salary.overtimeAmount).toBe(50_000);
  });

  it('kunlik va soatbay stavka', () => {
    const events = [ev('2026-10-05', '09:00:00', 'checkIn'), ev('2026-10-05', '13:30:00', 'checkOut')];
    const daily = calculate(
      input({
        plan: { ...dayPlan, payType: 'daily' },
        staff: { salary: 180_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: false },
        events,
      }),
    );
    expect(daily.salary.hourlyRate).toBe(20_000);
    expect(daily.salary.total).toBe(90_000);

    const hourly = calculate(
      input({
        plan: { ...dayPlan, payType: 'hourly' },
        staff: { salary: 30_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: false },
        events,
      }),
    );
    expect(hourly.salary.total).toBe(135_000);
  });

  it('rejasiz xodim: barcha kirish-chiqishlar, jarimasiz, qat‘iy oylik', () => {
    const events = [
      ev('2026-10-04', '08:00:00', 'checkIn'),
      ev('2026-10-04', '08:30:00', 'checkOut'),
      ev('2026-10-04', '09:00:00', 'checkIn'),
      ev('2026-10-04', '12:00:00', 'checkOut'),
    ];
    const result = calculate(
      input({
        plan: null,
        dateFrom: '2026-10-04',
        dateTo: '2026-10-04',
        staff: { salary: 9_000_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: true },
        events,
      }),
    );
    expect(result.days[0].segments).toHaveLength(2);
    expect(result.days[0].workSeconds).toBe(3.5 * 3600);
    expect(result.days[0].status).toBe('present');
    expect(result.totals.penaltySeconds).toBe(0);
    expect(result.salary).toMatchObject({ mode: 'fixed', total: 9_000_000 });
  });
});

describe('calculate — ruxsat', () => {
  const daysLeave = {
    id: 'hlv_7',
    type: 'days' as const,
    dateFrom: '2026-10-05',
    dateTo: '2026-10-06',
    date: null,
    timeFrom: null,
    timeTo: null,
    comment: 'Kasal',
  };

  it('kunlik ruxsat faqat "ruxsat bilan" rejimida ish vaqtiga qo‘shiladi', () => {
    const base = { leaves: [daysLeave], dateFrom: '2026-10-05', dateTo: '2026-10-06' };
    const without = calculate(input(base));
    expect(without.days.map((d) => d.status)).toEqual(['leave', 'leave']);
    expect(without.totals.workSeconds).toBe(0);
    expect(without.totals.absentDays).toBe(0);

    const withLeave = calculate(input({ ...base, includeLeave: true }));
    expect(withLeave.totals.workSeconds).toBe(2 * 9 * 3600);
    expect(withLeave.totals.penaltySeconds).toBe(0);
  });

  it('soatlik ruxsat kuni kirish jarimasi hisoblanmaydi', () => {
    const hoursLeave = {
      id: 'hlv_8',
      type: 'hours' as const,
      dateFrom: null,
      dateTo: null,
      date: '2026-10-05',
      timeFrom: '09:00',
      timeTo: '11:00',
      comment: null,
    };
    const result = calculate(
      input({
        leaves: [hoursLeave],
        events: [ev('2026-10-05', '11:00:00', 'checkIn'), ev('2026-10-05', '18:00:00', 'checkOut')],
      }),
    );
    expect(result.totals.penaltySeconds).toBe(0);
    expect(result.days[0].leave).toMatchObject({ id: 'hlv_8', type: 'hours' });
  });
});
