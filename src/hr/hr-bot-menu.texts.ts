import { localTime } from '../domain/hr-time';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import type { HrDayItem } from './hr.service';

/** HR boti menyusi matnlari (Telegram, HTML) — vaqt va pulni `HrService` hisoblagan, bu yerda faqat yoziladi. */
const TEXT = {
  uz: {
    today: 'Bugun',
    yesterday: 'Kecha',
    refresh: '🔄 Yangilash',
    back: '⬅️ Orqaga',
    branches: '⬅️ Filiallar',
    updated: 'Yangilandi',
    chooseBranch: '🏢 <b>Filialni tanlang</b>',
    noBranches: 'Sizga ulangan filial hozir ishlamayapti.',
    chooseStaff: 'Xodimni tanlang',
    page: 'sahifa',
    noStaff: "Bu filialda xodim yo'q.",
    working: 'Hozir ishda',
    done: 'Ketgan',
    problem: 'Tugma bosilmagan',
    leave: 'Ruxsatda',
    notYet: 'Hali kelmagan',
    notWorked: 'Ishlamagan',
    absent: 'Kelmagan',
    dayOff: 'Dam olish kuni',
    sinceYesterday: 'kechadan',
    sinceYesterdayCount: 'Kechadan ishlayotganlar: {count} — puli kechagi kunda',
    sinceYesterdayNote: 'Smenasi kecha boshlangan — puli kechagi kunga yoziladi.',
    problemsBefore: "Kecha tugma bosmaganlar: {count} — «Kecha» ni bosib ko'ring",
    came: 'Keldi',
    left: 'ketdi',
    now: 'hozir ishda',
    noOut: '«Chiqish» bosilmagan',
    noIn: '«Kirish» bosilmagan',
    problemNote:
      "Bosilmagan joyi hisobga kirmadi. Vaqtini administrator panelda («HR davomat») qo'lda yozishi kerak.",
    manualNote: "✍️ — vaqtni administrator qo'lda yozgan",
    workTime: 'Ishlagan vaqti',
    soFar: 'Hozirgacha',
    total: 'Jami',
    totalSoFar: 'Jami hozirgacha',
    counted: 'Hisoblangani',
    uncounted: 'hisobga kirmadi',
    uncountedCount: 'Tugma bosgan, hisobga kirmagan',
    unpaid: "Rejadagi soatdan ortiq {time} pulga qo'shilmagan",
    noRate: "Stavkasi belgilanmagan — puli hisoblanmaydi. Uni administrator panelda («HR davomat») qo'yadi.",
    fixed: 'Oylik maoshda ishlaydi — kunlik puli hisoblanmaydi.',
    dismissed: "Ishdan bo'shagan",
    sum: "so'm",
    hours: 'soat',
    minutes: 'daqiqa',
    notManager: "Siz bu botga rahbar sifatida ulanmagansiz. Administratordan havola so'rang.",
    noAccess: "Bu ma'lumot sizga ochiq emas yoki endi yo'q. Menyuni qayta oching: /menu",
    badButton: 'Bu tugma eskirgan. Menyuni qayta oching: /menu',
  },
  ru: {
    today: 'Сегодня',
    yesterday: 'Вчера',
    refresh: '🔄 Обновить',
    back: '⬅️ Назад',
    branches: '⬅️ Филиалы',
    updated: 'Обновлено',
    chooseBranch: '🏢 <b>Выберите филиал</b>',
    noBranches: 'Подключённый к вам филиал сейчас не работает.',
    chooseStaff: 'Выберите сотрудника',
    page: 'страница',
    noStaff: 'В этом филиале нет сотрудников.',
    working: 'Сейчас на работе',
    done: 'Ушли',
    problem: 'Не нажата кнопка',
    leave: 'Отгул',
    notYet: 'Ещё нет на работе',
    notWorked: 'Не было на работе',
    absent: 'Неявка',
    dayOff: 'Выходной',
    sinceYesterday: 'со вчера',
    sinceYesterdayCount: 'Работают со вчера: {count} — сумма во вчерашнем дне',
    sinceYesterdayNote: 'Смена началась вчера — сумма запишется на вчерашний день.',
    problemsBefore: 'Вчера не нажали кнопку: {count} — нажмите «Вчера»',
    came: 'Приход',
    left: 'уход',
    now: 'сейчас на работе',
    noOut: 'не нажат «Уход»',
    noIn: 'не нажат «Приход»',
    problemNote:
      'Время без отметки не посчитано. Администратор должен вписать его вручную в разделе «HR посещаемость».',
    manualNote: '✍️ — время вписал администратор',
    workTime: 'Отработано',
    soFar: 'На данный момент',
    total: 'Итого',
    totalSoFar: 'Итого на данный момент',
    counted: 'Посчитано',
    uncounted: 'не учтено',
    uncountedCount: 'Нажал(а) кнопку, но не учтено',
    unpaid: 'Сверх часов графика {time} — в сумму не входит',
    noRate: 'Ставка не указана — сумма не считается. Её указывает администратор в разделе «HR посещаемость».',
    fixed: 'Месячный оклад — сумма за день не считается.',
    dismissed: 'Уволен(а)',
    sum: 'сум',
    hours: 'ч',
    minutes: 'мин',
    notManager: 'Вы не подключены к этому боту как руководитель. Попросите ссылку у администратора.',
    noAccess: 'Эти данные вам недоступны или их больше нет. Откройте меню заново: /menu',
    badButton: 'Эта кнопка устарела. Откройте меню заново: /menu',
  },
} as const;

export type HrMenuDay = 'today' | 'yesterday';

export const menuText = (lang: HrBotLanguage, key: keyof (typeof TEXT)['uz']): string => TEXT[lang][key];

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const displayDate = (date: string) => date.split('-').reverse().join('.');

type StaffState = 'problem' | 'working' | 'done' | 'leave' | 'none';
const ICON: Record<StaffState, string> = {
  problem: '🔴',
  working: '🟢',
  done: '✅',
  leave: '🌴',
  none: '▫️',
};
const ORDER = Object.keys(ICON) as StaffState[];

function stateOf(item: HrDayItem): StaffState {
  if (item.problem) return 'problem';
  if (item.openSeconds !== null) return 'working';
  if (item.status === 'leave') return 'leave';
  return item.segments.length > 0 ? 'done' : 'none';
}

/** Ro'yxat tartibi: tugma bosilmagan va hozir ishdagilar, ketganlar, qolganlari. */
export const byState = (a: HrDayItem, b: HrDayItem) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b));

/** Tugma bosgan, lekin hisobga kirmagan (rejada yo'q tugma, ruxsat kuni) — "kelmagan" bo'lib ko'rinmasin. */
const uncounted = (item: HrDayItem) => item.segments.length === 0 && item.firstIn !== null;

const sumOf = (item: HrDayItem) => (item.pay ?? 0) + item.openPay;

/** Telegram uzun tugmaning oxirini kesadi — summa ko'rinib tursin. */
const shortName = (name: string) => (name.length > 26 ? `${name.slice(0, 25).trimEnd()}…` : name);

/** Xodim tugmasi: `🟢 Aliyev Ali · 87 500`. */
export function staffButton(lang: HrBotLanguage, item: HrDayItem, date: string): string {
  return [
    `${ICON[stateOf(item)]} ${shortName(item.fullName)}`,
    sumOf(item) > 0 && money(sumOf(item)),
    item.date !== date && TEXT[lang].sinceYesterday,
  ]
    .filter(Boolean)
    .join(' · ');
}

const header = (lang: HrBotLanguage, day: HrMenuDay, date: string) =>
  `📅 ${TEXT[lang][day]}, ${displayDate(date)}`;
const updated = (lang: HrBotLanguage, now: Date) =>
  `<i>${TEXT[lang].updated}: ${localTime(now).slice(0, 5)}</i>`;

/** Filial kuni: nechta odam ishda, jami summa. [rows] — kechadan beri ishlayotganlar bilan. */
export function branchDayText(
  lang: HrBotLanguage,
  view: {
    branchName: string;
    day: HrMenuDay;
    date: string;
    rows: HrDayItem[];
    /** kechadan beri ishlayotganlarnikisiz — u kechagi kunda */
    pay: number;
    /** kecha tugmasi bosilmaganlar soni — bugungi ro'yxatda eslatma */
    problemsBefore: number;
    page: number;
    pages: number;
  },
  now: Date,
): string {
  const t = TEXT[lang];
  const { rows, day, date } = view;
  const line = (state: StaffState, label: string, shown = (_item: HrDayItem) => true) => {
    const count = rows.filter((item) => stateOf(item) === state && shown(item)).length;
    return count > 0 ? [`${ICON[state]} ${label}: ${count}`] : [];
  };
  // tugmasi bosilmagan odam keyin yana kirgan bo'lishi mumkin — u ham ishda
  const working = rows.filter((item) => item.openSeconds !== null);
  const sinceYesterday = rows.filter((item) => item.date !== date).length;
  const live = day === 'today' || working.length > 0;
  return [
    `🏢 <b>${escapeHtml(view.branchName)}</b>`,
    header(lang, day, date),
    '',
    ...(rows.length === 0
      ? [t.noStaff]
      : [
          `${ICON.working} ${t.working}: <b>${working.length}</b>`,
          ...line('problem', t.problem),
          ...line('done', t.done),
          ...line('leave', t.leave),
          ...line('none', t.uncountedCount, uncounted),
          ...line('none', day === 'today' ? t.notYet : t.notWorked, (item) => !uncounted(item)),
          `💰 ${live ? t.totalSoFar : t.total}: <b>${money(view.pay)} ${t.sum}</b>`,
          ...(sinceYesterday
            ? [`🌙 ${t.sinceYesterdayCount.replace('{count}', String(sinceYesterday))}`]
            : []),
          ...(view.problemsBefore
            ? [`⚠️ ${t.problemsBefore.replace('{count}', String(view.problemsBefore))}`]
            : []),
          '',
          `${t.chooseStaff}${view.pages > 1 ? ` (${t.page}: ${view.page + 1}/${view.pages})` : ''}`,
        ]),
    updated(lang, now),
  ].join('\n');
}

/** Xodimning bir kuni. [item] kechagi bo'lib, [date] bugun bo'lsa — kecha kelgan, hali ishda. */
export function staffDayText(
  lang: HrBotLanguage,
  view: {
    branchName: string;
    dismissedAt: string | null;
    day: HrMenuDay;
    date: string;
    item: HrDayItem;
  },
  now: Date,
): string {
  const t = TEXT[lang];
  const { item, day, date } = view;
  const worked = item.status !== 'leave' && item.segments.length > 0;
  const manual = item.segments.some(({ in: came, out }) => came?.manual || out?.manual);
  return [
    `👤 <b>${escapeHtml(item.fullName)}</b> (№ ${item.employeeNo})`,
    ...(view.dismissedAt ? [`🚫 ${t.dismissed}: ${displayDate(view.dismissedAt)}`] : []),
    `🏢 ${escapeHtml(view.branchName)}`,
    header(lang, day, date),
    '',
    ...(worked
      ? [
          ...item.segments.map((segment) => segmentLine(lang, item, segment, date)),
          '',
          ...payLines(lang, item),
        ]
      : absenceLines(lang, item, day)),
    ...(item.problem ? [`⚠️ ${t.problemNote}`] : []),
    ...(item.date !== date ? [`🌙 ${t.sinceYesterdayNote}`] : []),
    ...(worked && manual ? [t.manualNote] : []),
    '',
    updated(lang, now),
  ].join('\n');
}

/** Ishlamagan kun; tugma bosgan bo'lsa (ruxsat kuni, rejada yo'q tugma) — vaqti ham, hisobga kirmagani aytilib. */
function absenceLines(lang: HrBotLanguage, item: HrDayItem, day: HrMenuDay): string[] {
  const t = TEXT[lang];
  // yolg'iz «Chiqish» — kechagi smenaniki; ruxsat kunida esa kirishi hisobdan tushib, chiqishi qoladi
  const left = item.firstIn !== null || item.segments.length > 0 ? item.lastOut : null;
  const pressed = [
    item.firstIn && `${t.came}: ${item.firstIn.slice(0, 5)}`,
    left && `${t.left}: ${left.slice(0, 5)}`,
  ]
    .filter(Boolean)
    .join(' — ');
  return [
    ...(item.status === 'leave' ? [`${ICON.leave} ${t.leave}`] : []),
    ...(pressed ? [`${ICON.none} ${pressed} (${t.uncounted})`] : []),
    ...(item.status !== 'leave' && !pressed ? [`${ICON.none} ${absence(lang, item, day)}`] : []),
  ];
}

function absence(lang: HrBotLanguage, item: HrDayItem, day: HrMenuDay): string {
  const t = TEXT[lang];
  if (item.status === 'dayOff') return t.dayOff;
  if (item.status === 'inactive') return t.notWorked;
  if (day === 'today') return t.notYet;
  return item.status === 'absent' ? t.absent : t.notWorked;
}

type DaySegment = HrDayItem['segments'][number];

/** `✅ Keldi: 09:00 — ketdi: 13:00`; boshqa kundagi vaqt sanasi bilan. */
function segmentLine(lang: HrBotLanguage, item: HrDayItem, segment: DaySegment, date: string): string {
  const t = TEXT[lang];
  // rejasiz (qat'iy oylik) xodimda bosilmagan tugma — muammo emas: ro'yxatda ham, admin panelda ham qizil emas
  const missed = item.problem ? ICON.problem : ICON.none;
  const time = (ref: NonNullable<DaySegment['in']>) =>
    [
      `<b>${ref.time.slice(0, 5)}</b>`,
      ref.date !== date && `(${displayDate(ref.date).slice(0, 5)})`,
      ref.manual && '✍️',
    ]
      .filter(Boolean)
      .join(' ');
  const icon = { done: ICON.done, open: ICON.working, noOut: missed, noIn: missed }[segment.state];
  const came = segment.in ? `${t.came}: ${time(segment.in)}` : t.noIn;
  const left = segment.out ? `${t.left}: ${time(segment.out)}` : segment.state === 'open' ? t.now : t.noOut;
  return `${icon} ${came} — ${left}`;
}

/** Vaqti va puli; tugma bosilmagan qismi — yo'q (o'ylab topilgan summa yozilmaydi). */
function payLines(lang: HrBotLanguage, item: HrDayItem): string[] {
  const t = TEXT[lang];
  const live = item.openSeconds !== null;
  const seconds = item.workSeconds + (item.openSeconds ?? 0);
  const counted = live || seconds > 0;
  if (item.salary === 0 || item.pay === null) {
    return [
      ...(counted ? [`⏱ ${t.workTime}: <b>${duration(lang, seconds)}</b>`] : []),
      item.salary === 0 ? `⚠️ ${t.noRate}` : `💼 ${t.fixed}`,
    ];
  }
  if (!counted) return [];
  const label = live ? t.soFar : item.problem ? t.counted : t.total;
  return [
    `💰 ${label}: <b>${money(sumOf(item))} ${t.sum}</b> (${duration(lang, seconds)})`,
    ...(item.unpaidSeconds >= 60
      ? [`➖ ${t.unpaid.replace('{time}', duration(lang, item.unpaidSeconds))}`]
      : []),
  ];
}

function duration(lang: HrBotLanguage, seconds: number): string {
  const t = TEXT[lang];
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} ${t.hours}`, (rest || !hours) && `${rest} ${t.minutes}`]
    .filter(Boolean)
    .join(' ');
}
