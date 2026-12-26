import type { HrLeaveType, HrPaymentMethod, HrPaymentType } from '../domain/hr-types';
import { localDate, localTime } from '../domain/hr-time';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import { workedText } from './hr-bot-menu.texts';

/**
 * To'lov va ruxsat xabarlari (Telegram, HTML) — matnlari filial HR dasturidagidek (`NestJS_HR_System_NYFF/src/telegram`).
 * Yuborishni filial bajaradi: xodimlar obunasi o'sha yerda. Belgilangan oylik yozilmaydi — u filialga berilmaydi.
 */
const TYPE: Record<HrBotLanguage, Record<HrPaymentType, string>> = {
  uz: { advance: 'Avans', debt: 'Qarz', bonus: 'Bonus', salary: 'Oylik' },
  ru: { advance: 'Аванс', debt: 'Долг', bonus: 'Бонус', salary: 'Зарплата' },
};
const METHOD: Record<HrBotLanguage, Record<HrPaymentMethod, string>> = {
  uz: { cash: 'Naqd', card: 'Karta', corporate: 'Korporativ' },
  ru: { cash: 'Наличные', card: 'Карта', corporate: 'Корпоративный' },
};
const TEXT = {
  uz: {
    paymentAdded: "💳 <b>To'lov qo'shildi</b>",
    paymentRemoved: "❌ <b>To'lov bekor qilindi</b>",
    settled: '🧾 <b>Hisob-kitob qilindi</b>',
    worked: 'Ishlagan',
    given: 'Berildi',
    advances: 'Oldin berilgan avans',
    fromZero: 'Keyingi hisob shu daqiqadan 0 dan boshlanadi.',
    type: 'Turi',
    amount: 'Summa',
    method: 'Usuli',
    paidThisMonth: 'Shu oy berilgan (avans + oylik)',
    debts: 'Jami qarzlar',
    comment: 'Izoh',
    sum: "so'm",
    leaveGranted: '🌴 <b>Sizga ruxsat berildi</b>',
    leaveRemoved: '❌ <b>Ruxsatingiz bekor qilindi</b>',
    from: 'Boshlanishi',
    to: 'Tugashi',
    duration: 'Davomiyligi',
    days: 'kun',
    hours: 'soat',
    minutes: 'daqiqa',
  },
  ru: {
    paymentAdded: '💳 <b>Добавлена выплата</b>',
    paymentRemoved: '❌ <b>Выплата отменена</b>',
    settled: '🧾 <b>Расчёт произведён</b>',
    worked: 'Отработано',
    given: 'Выдано',
    advances: 'Аванс, выданный ранее',
    fromZero: 'Следующий расчёт начинается с 0 с этой минуты.',
    type: 'Тип',
    amount: 'Сумма',
    method: 'Способ',
    paidThisMonth: 'Выдано за месяц (аванс + зарплата)',
    debts: 'Всего долгов',
    comment: 'Комментарий',
    sum: 'сум',
    leaveGranted: '🌴 <b>Вам предоставлен отгул</b>',
    leaveRemoved: '❌ <b>Ваш отгул отменён</b>',
    from: 'Начало',
    to: 'Конец',
    duration: 'Длительность',
    days: 'дн.',
    hours: 'ч',
    minutes: 'мин',
  },
} as const;

export interface NoticePerson {
  fullName: string;
  employeeNo: number;
  branchName: string;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = (value: number) =>
  Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const displayDate = (date: string) => date.split('-').reverse().join('.');

export function paymentNotice(
  lang: HrBotLanguage,
  person: NoticePerson,
  payment: {
    type: HrPaymentType;
    amount: number;
    method: HrPaymentMethod;
    comment: string | null;
    date: string;
    time: string;
  },
  sums: { paidThisMonth: number; debts: number },
  removed: boolean,
): string {
  const t = TEXT[lang];
  const sum = (value: number) => `${money(value)} ${t.sum}`;
  return [
    removed ? t.paymentRemoved : t.paymentAdded,
    '',
    `🏢 <b>${escapeHtml(person.branchName)}</b>`,
    `👤 <b>${escapeHtml(person.fullName)}</b> (№ ${person.employeeNo})`,
    `📝 ${t.type}: <b>${TYPE[lang][payment.type]}</b>`,
    `💰 ${t.amount}: <b>${sum(payment.amount)}</b>`,
    `🏧 ${t.method}: ${METHOD[lang][payment.method]}`,
    `📅 ${displayDate(payment.date)}   ⏰ ${payment.time.slice(0, 5)}`,
    '',
    `📈 ${t.paidThisMonth}: ${sum(sums.paidThisMonth)}`,
    `📊 ${t.debts}: ${sum(sums.debts)}`,
    ...(payment.comment ? [`💬 ${t.comment}: ${escapeHtml(payment.comment)}`] : []),
  ].join('\n');
}

/** Hisob-kitob — xodimning o'ziga va rahbarlarga: qancha ishlagani uchun qancha berildi. */
export function settlementNotice(
  lang: HrBotLanguage,
  person: NoticePerson,
  settlement: {
    at: Date;
    amount: number;
    method: HrPaymentMethod;
    comment: string;
    days: number;
    seconds: number;
    advances: number;
  },
): string {
  const t = TEXT[lang];
  const { at, amount, method, comment, advances } = settlement;
  return [
    t.settled,
    '',
    `🏢 <b>${escapeHtml(person.branchName)}</b>`,
    `👤 <b>${escapeHtml(person.fullName)}</b> (№ ${person.employeeNo})`,
    `⏱ ${t.worked}: ${workedText(lang, settlement)}`,
    ...(advances > 0 ? [`➖ ${t.advances}: ${money(advances)} ${t.sum}`] : []),
    `💰 ${t.given}: <b>${money(amount)} ${t.sum}</b>`,
    `🏧 ${t.method}: ${METHOD[lang][method]}`,
    `📅 ${displayDate(localDate(at))}   ⏰ ${localTime(at).slice(0, 5)}`,
    `💬 ${escapeHtml(comment)}`,
    '',
    t.fromZero,
  ].join('\n');
}

export function leaveNotice(
  lang: HrBotLanguage,
  person: NoticePerson,
  leave: {
    type: HrLeaveType;
    dateFrom: string | null;
    dateTo: string | null;
    date: string | null;
    timeFrom: string | null;
    timeTo: string | null;
  },
  removed: boolean,
): string {
  const t = TEXT[lang];
  const days = leave.type === 'days';
  const from = days ? displayDate(leave.dateFrom!) : `${displayDate(leave.date!)} ${leave.timeFrom}`;
  const to = days ? displayDate(leave.dateTo!) : `${displayDate(leave.date!)} ${leave.timeTo}`;
  return [
    removed ? t.leaveRemoved : t.leaveGranted,
    '',
    `🏢 <b>${escapeHtml(person.branchName)}</b>`,
    `👤 <b>${escapeHtml(person.fullName)}</b>`,
    `📅 ${t.from}: ${from}`,
    `🏁 ${t.to}: ${to}`,
    `⏳ ${t.duration}: ${days ? daysBetween(lang, leave.dateFrom!, leave.dateTo!) : hoursBetween(lang, leave.timeFrom!, leave.timeTo!)}`,
  ].join('\n');
}

const daysBetween = (lang: HrBotLanguage, from: string, to: string) =>
  `${Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1} ${TEXT[lang].days}`;

function hoursBetween(lang: HrBotLanguage, from: string, to: string): string {
  const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const total = (minutesOf(to) - minutesOf(from) + 1440) % 1440;
  const rest = total % 60;
  return `${Math.floor(total / 60)} ${TEXT[lang].hours}${rest ? ` ${rest} ${TEXT[lang].minutes}` : ''}`;
}
