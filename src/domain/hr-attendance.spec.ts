/** Filial HR dasturidagi `calculator.spec.ts` bilan bir xil holatlar — ikkala hisob bir xil chiqishi shart. */
import type { HrEventStatus } from './hr-types';
import { addDays, toDate } from './hr-time';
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
    now: toDate('2026-10-31', '12:00:00'),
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

/** "12 soatlik" reja: har kim har xil vaqtda keladi, 150 000 so'm — 12 soatga (soatiga 12 500). Faqat server hisobida. */
describe('calculate — kunlik pul va bosilmagan tugma', () => {
  const freePlan: CalcPlan = {
    ...dayPlan,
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
    workDays: [1, 2, 3, 4, 5, 6, 7],
  };
  const D = '2026-10-05';
  const NEXT = '2026-10-06';
  const free = (events: CalcEvent[], overrides: Partial<CalcInput> = {}) =>
    calculate(
      input({
        plan: freePlan,
        staff: { salary: 150_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: false },
        dateTo: NEXT,
        events,
        ...overrides,
      }),
    );
  const at = (date: string, time: string) => ({ today: date, now: toDate(date, time) });

  it.each([
    ['09:00:00', '21:00:00', 150_000],
    ['09:00:00', '20:30:00', 143_750], // yarim soat oldin ketdi
    ['11:20:00', '19:50:00', 106_250], // boshqa vaqtda keldi
    ['00:30:00', '12:30:00', 150_000],
  ])('%s–%s → %i', (from, to, pay) => {
    const { days, salary, totals } = free([ev(D, from, 'checkIn'), ev(D, to, 'checkOut')]);
    expect(days[0]).toMatchObject({ status: 'present', pay, openPay: 0, openSeconds: null, problem: null });
    expect(days[0].segments[0]).toMatchObject({ state: 'done', lateSeconds: 0, earlySeconds: 0 });
    expect(salary.total).toBe(pay);
    expect(totals).toMatchObject({ penaltySeconds: 0, problemDays: 0 });
  });

  it('12 soatdan ortig‘iga pul yo‘q — ishlagan vaqti ko‘rinadi', () => {
    const { days, salary, totals } = free([ev(D, '09:00:00', 'checkIn'), ev(D, '22:00:00', 'checkOut')]);
    expect(days[0]).toMatchObject({ workSeconds: 13 * 3600, unpaidSeconds: 3600, pay: 150_000 });
    expect(totals).toMatchObject({ workSeconds: 13 * 3600, unpaidSeconds: 3600 });
    expect(salary).toMatchObject({ earned: 150_000, normalAmount: 150_000, total: 150_000 });
    // hozir ishda — summa 12 soatda to'xtaydi
    const live = free([ev(D, '09:00:00', 'checkIn')], at(D, '22:30:00')).days[0];
    expect(live).toMatchObject({ openSeconds: 13.5 * 3600, unpaidSeconds: 1.5 * 3600, openPay: 150_000 });
    // ketib qaytgan bo'lsa — hammasi birga 12 soat
    const twice = [
      ev(D, '08:00:00', 'checkIn'),
      ev(D, '14:00:00', 'checkOut'),
      ev(D, '15:00:00', 'checkIn'),
      ev(D, '23:00:00', 'checkOut'),
    ];
    expect(free(twice).days[0]).toMatchObject({ workSeconds: 14 * 3600, pay: 150_000 });
    expect(free(twice.slice(0, 3), at(D, '22:00:00')).days[0]).toMatchObject({
      pay: 75_000,
      openPay: 75_000,
      unpaidSeconds: 3600,
    });
  });

  it('kechki smena 20:00 – ertasi 08:00: har kecha to‘liq 12 soat', () => {
    const night = (date: string) => [
      ev(date, '20:00:00', 'checkIn'),
      ev(addDays(date, 1), '08:00:00', 'checkOut'),
    ];
    const { days, salary, totals } = free([...night(D), ...night(NEXT)]);
    expect(days.map((day) => [day.pay, day.unpaidSeconds, day.problem])).toEqual([
      [150_000, 0, null],
      [150_000, 0, null],
    ]);
    expect(salary.total).toBe(300_000);
    expect(totals.presentDays).toBe(2);
    // yarim tundan keyin hali ishda
    expect(free(night(D).slice(0, 1), at(NEXT, '02:00:00')).days[0]).toMatchObject({
      openSeconds: 6 * 3600,
      openPay: 75_000,
    });
  });

  it('chegara smenaga, kalendar kuniga emas: yarim tundan keyingi tanaffus', () => {
    const shifts = (from: string) => [
      ev(from, '20:00:00', 'checkIn'),
      ev(addDays(from, 1), '00:30:00', 'checkOut'),
      ev(addDays(from, 1), '01:00:00', 'checkIn'),
      ev(addDays(from, 1), '09:30:00', 'checkOut'), // jami 13 soat
    ];
    const { days, salary } = free([...shifts(D), ...shifts(NEXT)], { dateTo: '2026-10-07' });
    // 6-sanada 8,5 soat kechagi smenadan (7,5 tasi pullik) va 4 soat yangisidan
    expect(days.map((day) => day.unpaidSeconds)).toEqual([0, 3600, 3600]);
    expect(days.map((day) => day.pay)).toEqual([50_000 + 6_250, 93_750 + 56_250, 93_750]);
    expect(salary.total).toBe(300_000);
  });

  it('kechasi ishlab, dam olib kunduzi ham kelgan — yangi smena', () => {
    const events = [
      ev(D, '20:00:00', 'checkIn'),
      ev(NEXT, '08:00:00', 'checkOut'),
      ev(NEXT, '12:00:00', 'checkIn'),
      ev(NEXT, '20:00:00', 'checkOut'),
    ];
    expect(free(events).days.map((day) => day.pay)).toEqual([150_000, 100_000]);
  });

  it('ruxsat yoki dam olish kuni kelgan bo‘lsa — uning «Chiqish» i oldingi smenani yopmaydi', () => {
    const events = [
      ev('2026-10-06', '18:00:00', 'checkIn'), // «Chiqish» bosilmagan
      ev('2026-10-07', '07:30:00', 'checkIn'),
      ev('2026-10-07', '09:30:00', 'checkOut'),
    ];
    const leave = {
      id: 'l1',
      type: 'days' as const,
      dateFrom: '2026-10-07',
      dateTo: '2026-10-07',
      date: null,
      timeFrom: null,
      timeTo: null,
      comment: null,
    };
    const range = { dateFrom: '2026-10-06', dateTo: '2026-10-07' };
    const onLeave = free(events, { ...range, leaves: [leave] });
    expect(onLeave.days[0]).toMatchObject({ problem: 'noOut', pay: 0 });
    expect(onLeave.days[1]).toMatchObject({ status: 'leave', problem: null, pay: 0, firstIn: '07:30:00' });
    // chorshanba — dam olish
    const dayOff = free(events, { ...range, plan: { ...freePlan, workDays: [1, 2, 4, 5, 6, 7] } });
    expect(dayOff.days[0]).toMatchObject({ problem: 'noOut', pay: 0 });
    expect(dayOff.days[1]).toMatchObject({ status: 'dayOff', problem: null, pay: 0 });
    // kirishi bo'lmasa — oldingi smenaniki
    expect(free([events[0], events[2]], { ...range, leaves: [leave] }).days[0]).toMatchObject({
      problem: null,
      workSeconds: 15.5 * 3600,
      pay: 150_000,
    });
    // ruxsat kechasi kelib, ertasiga ketgan: ertasi kun "Kirish bosilmagan" emas, keyingi kelishi — hisobda
    const night = free(
      [
        ev('2026-10-07', '18:00:00', 'checkIn'),
        ev('2026-10-08', '02:00:00', 'checkOut'),
        ev('2026-10-08', '10:00:00', 'checkIn'),
        ev('2026-10-08', '20:00:00', 'checkOut'),
      ],
      { dateFrom: '2026-10-08', dateTo: '2026-10-08', leaves: [leave] },
    );
    expect(night.days[0]).toMatchObject({ problem: null, workSeconds: 10 * 3600, pay: 125_000 });
  });

  it('chegara faqat kunlik haqda: soatbay va qo‘shimcha ish — to‘liq', () => {
    const long = [ev(D, '09:00:00', 'checkIn'), ev(D, '22:00:00', 'checkOut')];
    const hourly = free(long, {
      plan: { ...freePlan, payType: 'hourly' },
      staff: { salary: 10_000, overtimeRate: 0, overtimeType: 'hourly', penaltyEnabled: false },
    });
    expect(hourly.days[0]).toMatchObject({ pay: 130_000, unpaidSeconds: 0 });
    const extra = free(
      [
        ev(D, '08:00:00', 'checkIn'),
        ev(D, '20:00:00', 'checkOut'),
        ev(D, '21:00:00', 'overtimeIn'),
        ev(D, '23:00:00', 'overtimeOut'),
      ],
      { plan: { ...freePlan, overtimeIn: '21:00', overtimeOut: '23:00' } },
    );
    expect(extra.days[0]).toMatchObject({ pay: 175_000, unpaidSeconds: 0 });
  });

  it('yarim tundan keyin ketsa ham — kirgan kuniga', () => {
    const { days } = free([ev(D, '15:00:00', 'checkIn'), ev(NEXT, '02:00:00', 'checkOut')]);
    expect(days.map((day) => day.pay)).toEqual([137_500, 0]);
    expect(days[0].segments[0].out).toMatchObject({ date: NEXT, time: '02:00:00' });
    expect(days[1]).toMatchObject({ segments: [], problem: null });
  });

  it('hali chiqmagan: shu daqiqagacha — alohida, oylikka qo‘shilmaydi', () => {
    const { days, salary, totals } = free([ev(D, '09:00:00', 'checkIn')], at(D, '15:30:00'));
    expect(days[0]).toMatchObject({
      status: 'present',
      workSeconds: 0,
      pay: 0,
      openSeconds: 6.5 * 3600,
      openPay: 81_250,
      lastOut: null,
      problem: null,
    });
    expect(days[0].segments[0].state).toBe('open');
    expect(salary.total).toBe(0);
    expect(totals.workSeconds).toBe(0);
  });

  it('chiqib qaytgan: yopilgani ham, hozirgisi ham', () => {
    const events = [
      ev(D, '09:00:00', 'checkIn'),
      ev(D, '12:00:00', 'checkOut'),
      ev(D, '14:00:00', 'checkIn'),
    ];
    expect(free(events, at(D, '16:00:00')).days[0]).toMatchObject({ pay: 37_500, openPay: 25_000 });
  });

  it('16 soatgacha — ishda, keyin — «Chiqish» bosilmagan, pul yo‘q', () => {
    const events = [ev(D, '09:00:00', 'checkIn')];
    expect(free(events, at(NEXT, '01:00:00')).days[0]).toMatchObject({ openPay: 150_000, problem: null });
    const late = free(events, at(NEXT, '01:00:01'));
    expect(late.days[0]).toMatchObject({ openSeconds: null, openPay: 0, pay: 0, problem: 'noOut' });
    expect(late.totals).toMatchObject({ problemDays: 1, presentDays: 1 });
  });

  it('bir kun «Chiqish», ertasiga «Kirish» unutilgan — 36 soatga ulanmaydi', () => {
    const { days, salary, totals } = free([ev(D, '09:00:00', 'checkIn'), ev(NEXT, '21:00:00', 'checkOut')]);
    expect(days.map((day) => day.problem)).toEqual(['noOut', 'noIn']);
    expect(days.map((day) => day.segments.map((s) => s.state))).toEqual([['noOut'], ['noIn']]);
    expect(salary.total).toBe(0);
    expect(totals.problemDays).toBe(2);
  });

  it('qo‘lda yozilgan vaqt bilan o‘sha ikki kun to‘liq hisoblanadi', () => {
    const manual = (date: string, time: string, status: HrEventStatus) => ({
      ...ev(date, time, status),
      manual: true,
    });
    const { days, salary } = free([
      ev(D, '09:00:00', 'checkIn'),
      manual(D, '21:00:00', 'checkOut'),
      manual(NEXT, '10:00:00', 'checkIn'),
      ev(NEXT, '21:00:00', 'checkOut'),
    ]);
    expect(days.map((day) => day.pay)).toEqual([150_000, 137_500]);
    expect(days.map((day) => day.problem)).toEqual([null, null]);
    expect(days[0].segments[0]).toMatchObject({ in: { manual: false }, out: { manual: true } });
    expect(salary.total).toBe(287_500);
  });

  it('«Kirish» ikki marta, «Chiqish» ikki marta — vaqt ikki marta to‘lanmaydi', () => {
    const { days } = free([
      ev(D, '09:00:00', 'checkIn'),
      ev(D, '10:00:00', 'checkIn'),
      ev(D, '20:00:00', 'checkOut'),
      ev(D, '21:00:00', 'checkOut'),
    ]);
    expect(days[0]).toMatchObject({ pay: 125_000, problem: 'noOut' });
    expect(days[0].segments.map((s) => s.state)).toEqual(['noOut', 'done', 'noIn']);
  });

  it('10 daqiqa ichidagi takror bosish — birinchisi hisob, xato emas', () => {
    const { days } = free([
      ev(D, '09:00:00', 'checkIn'),
      ev(D, '09:00:20', 'checkIn'),
      ev(D, '21:00:00', 'checkOut'),
      ev(D, '21:09:00', 'checkOut'),
    ]);
    expect(days[0]).toMatchObject({ pay: 150_000, problem: null });
    expect(days[0].segments).toHaveLength(1);
    expect(days[0].events).toHaveLength(4);
  });

  describe('ortiqcha bosilgan «Chiqish» — xato emas', () => {
    const put = (date: string, time: string, status: CalcEvent['status']): CalcEvent => ({
      ...ev(date, time, status),
      manual: true,
    });

    it('svet o‘chib rahbar yopgan, keyin xodim o‘zi ham bosgan', () => {
      const closed = [ev(D, '09:00:00', 'checkIn'), put(D, '20:00:00', 'checkOut')];
      const { days, salary } = free([...closed, ev(D, '21:10:00', 'checkOut')]);
      expect(days[0]).toMatchObject({ problem: null, pay: 137_500, lastOut: '20:00:00' });
      expect(salary.total).toBe(137_500);
      // ertaga faqat «Kirish» — har kungidek
      const next = free([...closed, ev(NEXT, '09:00:00', 'checkIn'), ev(NEXT, '21:00:00', 'checkOut')]);
      expect(next.days.map((day) => [day.pay, day.problem])).toEqual([
        [137_500, null],
        [150_000, null],
      ]);
      // tungi smena: ertalab bosgani yangi kunga xato bo'lib tushmaydi
      const night = free([
        ev(D, '20:00:00', 'checkIn'),
        put(NEXT, '02:00:00', 'checkOut'),
        ev(NEXT, '08:00:00', 'checkOut'),
      ]);
      expect(night.days.map((day) => [day.pay, day.problem])).toEqual([
        [75_000, null],
        [0, null],
      ]);
    });

    it('terminaldagi «Chiqish» kechikib keldi — vaqti o‘shaniki, rahbarniki ortiqcha', () => {
      const { days } = free([
        ev(D, '09:00:00', 'checkIn'),
        ev(D, '19:50:00', 'checkOut'),
        put(D, '20:05:00', 'checkOut'),
      ]);
      expect(days[0]).toMatchObject({ problem: null, pay: 135_417, lastOut: '19:50:00' });
    });

    it('ertalab adashib «Chiqish», darhol «Kirish»', () => {
      const { days } = free([
        ev(D, '09:00:00', 'checkIn'),
        ev(D, '21:00:00', 'checkOut'),
        ev(NEXT, '08:58:00', 'checkOut'),
        ev(NEXT, '08:59:00', 'checkIn'),
        ev(NEXT, '20:59:00', 'checkOut'),
      ]);
      expect(days.map((day) => [day.pay, day.problem])).toEqual([
        [150_000, null],
        [150_000, null],
      ]);
    });

    it('haqiqiy unutilgan «Kirish» — xatoligicha qoladi', () => {
      const lunch = [ev(D, '09:00:00', 'checkIn'), ev(D, '13:00:00', 'checkOut')];
      expect(free([...lunch, ev(D, '21:00:00', 'checkOut')]).days[0].problem).toBe('noIn');
      expect(free([...lunch, put(D, '21:00:00', 'checkOut')]).days[0].problem).toBe('noIn');
      const manual = [ev(D, '09:00:00', 'checkIn'), put(D, '20:00:00', 'checkOut')];
      expect(free([...manual, ev(NEXT, '21:00:00', 'checkOut')]).days[1].problem).toBe('noIn');
    });
  });

  it('hisobdan chiqarilgan o‘tish — faqat ko‘rinadi', () => {
    const wrong = { ...ev(D, '12:00:00', 'checkOut'), ignored: true };
    const { days } = free([ev(D, '09:00:00', 'checkIn'), wrong, ev(D, '21:00:00', 'checkOut')]);
    expect(days[0]).toMatchObject({ pay: 150_000, problem: null });
    expect(days[0].events.map((event) => event.ignored)).toEqual([false, true, false]);

    const only = free([{ ...ev(D, '09:00:00', 'checkIn'), ignored: true }]);
    expect(only.days[0]).toMatchObject({ status: 'absent', firstIn: null, segments: [] });
  });

  it('uzun reja (24 soatlik navbat) — chegara rejadan 4 soat ko‘p', () => {
    const plan = { ...freePlan, checkIn: '09:00', checkOut: '08:00' }; // 23 soat
    const events = [ev(D, '09:00:00', 'checkIn'), ev(NEXT, '10:00:00', 'checkOut')];
    expect(free(events, { plan }).days[0]).toMatchObject({
      workSeconds: 25 * 3600,
      unpaidSeconds: 2 * 3600,
      pay: 150_000,
      problem: null,
    });
  });

  it('kunduzgi smena: yarim tundan keyin "hozir ishda" emas', () => {
    const plan: CalcPlan = { ...freePlan, shift: 'day' };
    const events = [ev(D, '18:00:00', 'checkIn')];
    expect(free(events, { plan, ...at(D, '23:59:00') }).days[0].segments[0].state).toBe('open');
    expect(free(events, { plan, ...at(NEXT, '00:01:00') }).days[0].problem).toBe('noOut');
  });

  it('kunlik summalar yig‘indisi — oylik hisob bilan bir xil (jarimasiz)', () => {
    const { days, salary } = free(
      [
        ev(D, '09:00:00', 'checkIn'),
        ev(D, '19:00:00', 'checkOut'),
        ev(NEXT, '10:00:00', 'checkIn'),
        ev(NEXT, '20:00:00', 'checkOut'),
        ev(NEXT, '20:30:00', 'overtimeIn'),
        ev(NEXT, '22:30:00', 'overtimeOut'),
      ],
      {
        plan: { ...freePlan, overtimeIn: '21:00', overtimeOut: '23:00' },
        staff: { salary: 150_000, overtimeRate: 5_000, overtimeType: 'hourly', penaltyEnabled: false },
      },
    );
    expect(days.map((day) => day.pay)).toEqual([125_000, 160_000]);
    expect(salary.total).toBe(285_000);
  });

  it('stavka yo‘q — 0; rejasiz (qat’iy oylik) — kunlik summasi yo‘q', () => {
    const events = [ev(D, '09:00:00', 'checkIn'), ev(D, '21:00:00', 'checkOut')];
    const staff = { salary: 0, overtimeRate: 0, overtimeType: 'hourly' as const, penaltyEnabled: false };
    expect(free(events, { staff }).days[0].pay).toBe(0);
    expect(free(events, { plan: null }).days[0]).toMatchObject({ pay: null, openPay: 0, problem: null });
  });
});
