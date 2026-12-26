import { splitByMonth, workedSince } from './hr-balance';
import { toDate } from './hr-time';

const ref = (date: string, time: string) => ({
  date,
  time: `${time}:00`,
  status: 'checkIn' as const,
  label: null,
  manual: false,
});
const segment = (
  date: string,
  from: string,
  to: string | null,
  state: 'done' | 'open' | 'noOut' = 'done',
) => ({
  in: ref(date, from),
  out: to ? ref(date, to) : null,
  planIn: null,
  planOut: null,
  lateSeconds: 0,
  earlySeconds: 0,
  workSeconds: 0,
  isOvertime: false,
  isLeave: false,
  state,
});

describe('hisob-kitob', () => {
  it('to‘lov oylarga eskisidan boshlab bo‘linadi, ortiqcha berilgan oy hisobga olinadi', () => {
    expect(splitByMonth(300, [{ month: '2026-12', due: 300 }])).toEqual([{ month: '2026-12', amount: 300 }]);
    expect(
      splitByMonth(500, [
        { month: '2026-12', due: 200 },
        { month: '2027-01', due: 300 },
      ]),
    ).toEqual([
      { month: '2026-12', amount: 200 },
      { month: '2027-01', amount: 300 },
    ]);
    // yanvarda 100 avans ortiqcha: jami 200 beriladi, hammasi dekabrga
    expect(
      splitByMonth(200, [
        { month: '2026-12', due: 300 },
        { month: '2027-01', due: -100 },
      ]),
    ).toEqual([{ month: '2026-12', amount: 200 }]);
    expect(
      splitByMonth(200, [
        { month: '2026-12', due: -100 },
        { month: '2027-01', due: 300 },
      ]),
    ).toEqual([{ month: '2027-01', amount: 200 }]);
    expect(splitByMonth(0, [{ month: '2026-12', due: 0 }])).toEqual([]);
  });

  it('oxirgi hisob-kitobdan beri ishlagani: smena o‘rtasidan, ortiqcha soatlarsiz, yopilmagani kirmaydi', () => {
    const now = toDate('2026-12-26', '12:00');
    const days = [
      { segments: [segment('2026-12-24', '09:00', '22:00')], unpaidSeconds: 3600 },
      { segments: [segment('2026-12-25', '09:00', null, 'noOut')], unpaidSeconds: 0 },
      { segments: [segment('2026-12-26', '09:00', null, 'open')], unpaidSeconds: 0 },
    ];
    expect(workedSince(days, null, now)).toEqual({ days: 2, seconds: 15 * 3600 });
    expect(workedSince(days, toDate('2026-12-24', '20:00'), now)).toEqual({ days: 2, seconds: 4 * 3600 });
    // pulsiz qismida hisob-kitob qilingan — undan keyingisi ham pulsiz
    expect(workedSince(days, toDate('2026-12-24', '21:30'), now)).toEqual({ days: 1, seconds: 3 * 3600 });
    expect(workedSince(days, now, now)).toEqual({ days: 0, seconds: 0 });
  });
});
