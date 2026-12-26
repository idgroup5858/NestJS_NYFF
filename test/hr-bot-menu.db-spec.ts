import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, Like } from 'typeorm';
import { Branch } from '../src/branches/branch.entity';
import { Setting } from '../src/database/setting.entity';
import { toDate } from '../src/domain/hr-time';
import type { HrEventStatus } from '../src/domain/hr-types';
import { HrBotManager, HrBotRequest } from '../src/hr-bot/hr-bot.entities';
import { HrBotService, type HrBotStatus } from '../src/hr-bot/hr-bot.service';
import { HrEvent, HrLeave, HrPayment, HrPlan, HrStaff } from '../src/hr/hr.entities';
import { BALANCE_FROM_KEY, HrService } from '../src/hr/hr.service';
import { TelegramApi, TelegramApiError, type TgUpdate } from '../src/telegram/telegram.api';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN, BRANCH_CHILONZOR as C, BRANCH_YUNUSOBOD as Y } from './fixtures/demo-data';
import { createTestApp } from './test-app';

/**
 * HR boti menyusi (2026-12-25): rahbar shaxsiy chatda filial → xodim → kunini ko'radi: qachon keldi, qancha ishladi,
 * puli (ishda bo'lsa shu daqiqagacha). Telegram — soxta, "hozir" — 25.12.2026 16:00.
 */

const TOKEN = '555555555:AAFfHrBotTokenForTestsOnly_01234567890';
const BOSS = '1001';
const MANAGER = '1002';
const STRANGER = '3003';
const GROUP = '-100500';
const TODAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const NOW = toDate(TODAY, '16:00');
const RATE = 150_000;

interface Sent {
  method: string;
  params: Record<string, unknown>;
}
interface Screen {
  chat_id: string;
  message_id?: number;
  text: string;
  reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] };
}

class FakeTelegram {
  sent: Sent[] = [];
  /** usul → keyingi chaqiruvdagi xato */
  errors: Record<string, Error> = {};
  /** polling testi: birinchi `getUpdates` javobi, keyingisi to'xtatilguncha kutadi */
  updates: TgUpdate[] = [];

  async call<T>(
    _token: string,
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    this.sent.push({ method, params });
    const error = this.errors[method];
    if (error) throw error;
    if (method === 'getMe')
      return { id: 555, username: 'nyff_hr_bot', is_bot: true, first_name: 'NYFF HR' } as T;
    if (method === 'getUpdates') {
      if (this.updates.length) return this.updates.splice(0) as T;
      await new Promise((resolve) => signal!.addEventListener('abort', resolve, { once: true }));
      return [] as T;
    }
    return true as T;
  }

  of(method: string): Record<string, unknown>[] {
    return this.sent.filter((s) => s.method === method).map((s) => s.params);
  }

  /** oxirgi menyu xabari (yangi yoki tahrirlangan) */
  screen(): Screen {
    return this.sent.filter((s) => ['sendMessage', 'editMessageText'].includes(s.method)).at(-1)!
      .params as unknown as Screen;
  }

  labels(): string[] {
    return this.screen()
      .reply_markup.inline_keyboard.flat()
      .map((button) => button.text);
  }
}

const message = (chatId: string, text: string): TgUpdate => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: Number(chatId), type: chatId.startsWith('-') ? 'supergroup' : 'private', title: 'Rahbarlar' },
    from: { id: Math.abs(Number(chatId)), is_bot: false, first_name: 'Ali' },
    text,
  },
});
const callback = (chatId: string, data: string): TgUpdate => ({
  update_id: 2,
  callback_query: {
    id: 'cb1',
    from: { id: Math.abs(Number(chatId)), is_bot: false, first_name: 'Ali' },
    message: { ...message(chatId, 'menyu').message!, message_id: 77 },
    data,
  },
});

const staffId = (n: number) => `hst_${n.toString(16).padStart(16, '0')}`;

describe('HR boti menyusi — rahbarga', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bot: HrBotService;
  let auth: { Authorization: string };
  let names: Record<string, string>;
  const telegram = new FakeTelegram();
  const http = () => request(app.getHttpServer());

  const say = (chatId: string, text: string, now = NOW) =>
    bot.handleUpdate(TOKEN, message(chatId, text), now);
  const press = (chatId: string, data: string, now = NOW) =>
    bot.handleUpdate(TOKEN, callback(chatId, data), now);
  /** oxirgi menyudagi yozuvi [label] bilan boshlangan tugma */
  const tap = (chatId: string, label: string, now = NOW) => {
    const button = telegram
      .screen()
      .reply_markup.inline_keyboard.flat()
      .find(({ text }) => text.startsWith(label));
    if (!button) throw new Error(`tugma yo'q: ${label} — ${telegram.labels().join(' | ')}`);
    return press(chatId, button.callback_data, now);
  };
  const alert = () => telegram.of('answerCallbackQuery').at(-1)!.text;
  const link = (chatId: string, branchId: string | null) =>
    ds.manager.insert(HrBotManager, { chatId, branchId, username: null, name: 'Ali', linkedAt: NOW });

  const person = async (n: number, lastName: string, extra: Partial<HrStaff> = {}) => {
    await ds.manager.insert(HrStaff, {
      id: staffId(n),
      branchId: C,
      uid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      employeeNo: n,
      firstName: 'Xodim',
      lastName,
      middleName: null,
      status: 'active',
      addedAt: '2026-12-01',
      salary: RATE,
      planId: 'hpl_12',
      ...extra,
    });
    return staffId(n);
  };
  const event = (
    id: string,
    date: string,
    time: string,
    status: HrEventStatus = 'checkIn',
    extra: Partial<HrEvent> = {},
  ) =>
    ds.manager.insert(HrEvent, {
      staffId: id,
      occurredAt: toDate(date, time),
      date,
      time: `${time}:00`,
      status,
      label: null,
      ...extra,
    });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(TelegramApi).useValue(telegram));
    ds = app.get(DataSource);
    bot = app.get(HrBotService);
  });

  const countFrom = (date: string) =>
    ds.manager.upsert(Setting, { key: BALANCE_FROM_KEY, value: date }, ['key']);
  const cleanSettings = () => ds.manager.delete(Setting, { key: Like('telegram_%') });

  beforeEach(async () => {
    await seedDemo(app, { activity: false });
    await cleanSettings();
    await countFrom('2026-12-01');
    names = Object.fromEntries((await ds.manager.find(Branch)).map((branch) => [branch.id, branch.name]));
    // "12 soatlik" — hamma uchun bitta erkin reja
    await ds.manager.insert(HrPlan, {
      id: 'hpl_12',
      branchId: null,
      name: '12 soatlik',
      shift: 'full',
      payType: 'daily',
      checkIn: '09:00',
      checkOut: '21:00',
      workDays: [1, 2, 3, 4, 5, 6, 7],
      createdAt: NOW,
    });
    const { token } = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body;
    auth = { Authorization: `Bearer ${token}` };
    telegram.sent = [];
    telegram.errors = {};
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await cleanSettings();
    await app.close();
  });

  it('hamma filial rahbari: filial → xodimlar → xodim; summa shu daqiqagacha, xabar tahrirlanadi', async () => {
    await link(BOSS, null);
    const ali = await person(1, 'Aliyev');
    const vali = await person(2, 'Valiyev');
    await person(3, 'Karimov');
    await event(ali, TODAY, '09:00');
    await event(vali, TODAY, '08:00');
    await event(vali, TODAY, '12:00', 'checkOut');

    await say(BOSS, 'salom');
    expect(telegram.of('sendMessage')).toMatchObject([
      { chat_id: BOSS, parse_mode: 'HTML', text: expect.stringContaining('Filialni tanlang') },
    ]);
    expect(telegram.labels()).toEqual(expect.arrayContaining([names[C], names[Y]]));
    // menyudan oldin ulangan rahbarda ham buyruqlar chiqadi
    expect(telegram.of('setMyCommands')).toMatchObject([
      { scope: { type: 'chat', chat_id: BOSS }, commands: [{ command: 'menu' }] },
    ]);
    expect(telegram.of('setMyCommands')[0].commands).toHaveLength(1);

    await tap(BOSS, names[C]);
    expect(telegram.of('editMessageText')).toMatchObject([
      { chat_id: BOSS, message_id: 77, parse_mode: 'HTML' },
    ]);
    expect(telegram.of('answerCallbackQuery')).toEqual([{ callback_query_id: 'cb1' }]);
    const list = telegram.screen().text;
    expect(list).toContain(`🏢 <b>${names[C]}</b>`);
    expect(list).toContain('📅 Bugun, 25.12.2026');
    expect(list).toContain('🟢 Hozir ishda: <b>1</b>');
    expect(list).toContain('✅ Ketgan: 1');
    expect(list).toContain('▫️ Hali kelmagan: 1');
    // 7 soat + 4 soat
    expect(list).toContain("💰 Jami hozirgacha: <b>137 500 so'm</b>");
    expect(list).toContain('Yangilandi: 16:00');
    expect(telegram.labels()).toEqual([
      '🟢 Aliyev Xodim · 87 500',
      '✅ Valiyev Xodim · 50 000',
      '▫️ Karimov Xodim',
      '🚪 Hammaga chiqish (1)',
      '✓ Bugun',
      'Kecha',
      '🔄 Yangilash',
      '⬅️ Filiallar',
    ]);

    await tap(BOSS, '🟢 Aliyev');
    const card = telegram.screen().text;
    expect(card).toContain('👤 <b>Aliyev Xodim</b> (№ 1)');
    expect(card).toContain(names[C]);
    expect(card).toContain('🟢 Keldi: <b>09:00</b> — hozir ishda');
    expect(card).toContain("💰 Hozirgacha: <b>87 500 so'm</b> (7 soat)");
    // yarim soatdan keyin — ko'proq
    await tap(BOSS, '🔄', toDate(TODAY, '16:30'));
    expect(telegram.screen().text).toContain("💰 Hozirgacha: <b>93 750 so'm</b> (7 soat 30 daqiqa)");
    // chiqdi — endi o'zgarmaydi
    await event(ali, TODAY, '20:30', 'checkOut');
    for (const time of ['21:00', '23:30']) {
      await tap(BOSS, '🔄', toDate(TODAY, time));
      expect(telegram.screen().text).toContain('✅ Keldi: <b>09:00</b> — ketdi: <b>20:30</b>');
      expect(telegram.screen().text).toContain("💰 Jami: <b>143 750 so'm</b> (11 soat 30 daqiqa)");
    }

    await tap(BOSS, '⬅️ Orqaga');
    expect(telegram.labels()).toContain('▫️ Karimov Xodim');
    await tap(BOSS, '▫️ Karimov');
    expect(telegram.screen().text).toContain('▫️ Hali kelmagan');
    expect(telegram.screen().text).not.toContain('💰');
    await tap(BOSS, '⬅️ Orqaga');
    await tap(BOSS, '⬅️ Filiallar');
    expect(telegram.screen().text).toContain('Filialni tanlang');
    // hammasi bitta xabarda
    expect(telegram.of('sendMessage')).toHaveLength(1);
  });

  it("bitta filial rahbari — darhol xodimlar; boshqa filial, uning xodimi va o'chirilgan xodim ochilmaydi", async () => {
    await link(MANAGER, C);
    const own = await person(1, 'Aliyev');
    const foreign = await person(2, 'Begona', { branchId: Y });
    await event(foreign, TODAY, '09:00');
    await say(MANAGER, '/start');
    expect(telegram.screen().text).toContain(names[C]);
    expect(telegram.labels()).toEqual(['▫️ Aliyev Xodim', '✓ Bugun', 'Kecha', '🔄 Yangilash']);

    telegram.sent = [];
    for (const data of [
      `hr:l:${Y}:t:0`,
      `hr:s:${foreign}:t:0`,
      `hr:s:${staffId(99)}:t:0`,
      'hr:l:br_yoq:t:0',
    ]) {
      await press(MANAGER, data);
      expect(alert()).toContain('ochiq emas');
    }
    for (const data of [
      '',
      'hr:',
      'fid:fid_0123456789abcdef:1',
      `hr:s:${own}:x:0`,
      `hr:s:${own}:t:0; DROP`,
    ]) {
      await press(MANAGER, data);
      expect(alert()).toContain('eskirgan');
    }
    expect(telegram.of('answerCallbackQuery')).toHaveLength(9);
    expect(telegram.sent.some((s) => s.method !== 'answerCallbackQuery')).toBe(false);
    expect(JSON.stringify(telegram.sent)).not.toContain('Begona');
    // filiallar ro'yxati ham faqat o'ziniki
    await press(MANAGER, 'hr:b');
    expect(telegram.screen().text).toContain(names[C]);
    // o'z xodimi ro'yxatdan butunlay o'chdi
    await ds.manager.delete(HrStaff, { id: own });
    await press(MANAGER, `hr:s:${own}:t:0`);
    expect(alert()).toContain('ochiq emas');
  });

  it('bir nechta filialga ulangan — faqat shular; yopilgan filial chiqmaydi', async () => {
    await link(MANAGER, C);
    await link(MANAGER, Y);
    await say(MANAGER, '/menu');
    expect(telegram.labels().sort()).toEqual([names[C], names[Y]].sort());
    await ds.manager.update(Branch, { id: Y }, { active: false });
    await press(MANAGER, `hr:l:${Y}:t:0`);
    expect(alert()).toContain('ochiq emas');
    await say(MANAGER, '/menu');
    expect(telegram.screen().text).toContain(`🏢 <b>${names[C]}</b>`);
    await ds.manager.update(Branch, { id: C }, { active: false });
    await say(MANAGER, '/menu');
    expect(telegram.screen()).toMatchObject({
      text: 'Sizga ulangan filial hozir ishlamayapti.',
      reply_markup: { inline_keyboard: [] },
    });
  });

  it("uzilgan rahbar, begona odam va guruhga — ma'lumot yo'q", async () => {
    await link(BOSS, null);
    await link(GROUP, null);
    const ali = await person(1, 'Aliyev');
    await event(ali, TODAY, '09:00');
    await say(STRANGER, 'salom');
    expect(telegram.of('sendMessage').at(-1)!.text).toContain('Bu bot filiallardagi');
    await press(STRANGER, `hr:s:${ali}:t:0`);
    expect(alert()).toContain('ulanmagansiz');

    await ds.manager.delete(HrBotManager, { chatId: BOSS });
    telegram.sent = [];
    await press(BOSS, `hr:l:${C}:t:0`);
    expect(telegram.sent.map((s) => s.method)).toEqual(['answerCallbackQuery']);
    expect(alert()).toContain('ulanmagansiz');
    await say(BOSS, '/menu');
    expect(telegram.of('sendMessage').at(-1)!.text).toContain('Bu bot filiallardagi');

    // guruh rahbar sifatida ulangan bo'lsa ham
    telegram.sent = [];
    await say(GROUP, '/menu');
    await say(GROUP, 'kim ishda?');
    await press(GROUP, `hr:s:${ali}:t:0`);
    expect(telegram.sent).toEqual([{ method: 'answerCallbackQuery', params: { callback_query_id: 'cb1' } }]);
  });

  it("kecha: yopilgan kun summasi, ishlamagan va keyin qo'shilgan xodim", async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    const night = await person(2, 'Tungi');
    await person(3, 'Yangi', { addedAt: TODAY });
    await person(4, 'Dam');
    await event(ali, YESTERDAY, '09:00');
    await event(ali, YESTERDAY, '13:00', 'checkOut');
    await event(ali, YESTERDAY, '14:00', 'checkIn', { manual: true });
    await event(ali, YESTERDAY, '21:00', 'checkOut');
    await event(night, YESTERDAY, '18:00');
    await event(night, TODAY, '02:00', 'checkOut');

    await say(MANAGER, '/menu');
    // tungi smenadan chiqqani — bugungi ish emas
    expect(telegram.labels()).toContain('▫️ Tungi Xodim');
    await tap(MANAGER, 'Kecha');
    const list = telegram.screen().text;
    expect(list).toContain('📅 Kecha, 24.12.2026');
    expect(list).toContain('▫️ Ishlamagan: 1');
    expect(list).toContain("💰 Jami: <b>237 500 so'm</b>");
    expect(telegram.labels().slice(0, 5)).toEqual([
      '✅ Aliyev Xodim · 137 500',
      '✅ Tungi Xodim · 100 000',
      '▫️ Dam Xodim',
      'Bugun',
      '✓ Kecha',
    ]);

    await tap(MANAGER, '✅ Aliyev');
    const card = telegram.screen().text;
    expect(card).toContain('✅ Keldi: <b>09:00</b> — ketdi: <b>13:00</b>');
    expect(card).toContain('✅ Keldi: <b>14:00</b> ✍️ — ketdi: <b>21:00</b>');
    expect(card).toContain("✍️ — vaqti qo'lda yozilgan");
    expect(card).toContain("💰 Jami: <b>137 500 so'm</b> (11 soat)");
    await tap(MANAGER, 'Bugun');
    expect(telegram.screen().text).toContain('▫️ Hali kelmagan');
    await press(MANAGER, `hr:s:${night}:y:0`);
    expect(telegram.screen().text).toContain('ketdi: <b>02:00</b> (25.12)');
    for (const n of [3, 4]) {
      await press(MANAGER, `hr:s:${staffId(n)}:y:0`);
      expect(telegram.screen().text).toContain('▫️ Ishlamagan');
    }
  });

  it("kecha kelib, hali ishda: «Bugun» da ham ko'rinadi, puli — kechagi kunda", async () => {
    await link(MANAGER, C);
    const night = await person(1, 'Tungi');
    const ali = await person(2, 'Aliyev');
    await event(night, YESTERDAY, '22:00');
    await event(ali, TODAY, '04:00');
    const now = toDate(TODAY, '05:00');
    await say(MANAGER, '/menu', now);
    expect(telegram.screen().text).toContain('🟢 Hozir ishda: <b>2</b>');
    expect(telegram.screen().text).toContain('🌙 Kechadan ishlayotganlar: 1 — puli kechagi kunda');
    expect(telegram.screen().text).toContain("💰 Jami hozirgacha: <b>12 500 so'm</b>");
    expect(telegram.labels().slice(0, 2)).toEqual([
      '🟢 Tungi Xodim · 87 500 · kechadan',
      '🟢 Aliyev Xodim · 12 500',
    ]);
    await tap(MANAGER, '🟢 Tungi', now);
    const card = telegram.screen().text;
    expect(card).toContain('📅 Bugun, 25.12.2026');
    expect(card).toContain('🟢 Keldi: <b>22:00</b> (24.12) — hozir ishda');
    expect(card).toContain("💰 Hozirgacha: <b>87 500 so'm</b> (7 soat)");
    expect(card).toContain('🌙 Smenasi kecha boshlangan');
    await tap(MANAGER, 'Kecha', now);
    expect(telegram.screen().text).toContain('🟢 Keldi: <b>22:00</b> — hozir ishda');
    expect(telegram.screen().text).not.toContain('🌙');
  });

  it("tugma bosilmagan kun: summa o'ylab topilmaydi, admin yozishi kerakligi aytiladi", async () => {
    await link(MANAGER, C);
    const noOut = await person(1, 'Aliyev');
    const noIn = await person(2, 'Valiyev');
    const partly = await person(3, 'Karimov');
    const done = await person(4, 'Botirov');
    await event(noOut, YESTERDAY, '09:00');
    await event(noIn, YESTERDAY, '20:00', 'checkOut');
    await event(partly, YESTERDAY, '08:00');
    await event(partly, YESTERDAY, '12:00', 'checkOut');
    await event(partly, YESTERDAY, '13:00');
    await event(done, YESTERDAY, '09:00');
    await event(done, YESTERDAY, '21:00', 'checkOut');

    await press(MANAGER, `hr:l:${C}:y:0`);
    expect(telegram.screen().text).toContain('🔴 Tugma bosilmagan: 3');
    expect(telegram.labels().slice(0, 4)).toEqual([
      '🔴 Aliyev Xodim',
      '🔴 Karimov Xodim · 50 000',
      '🔴 Valiyev Xodim',
      '✅ Botirov Xodim · 150 000',
    ]);
    await tap(MANAGER, '🔴 Aliyev');
    expect(telegram.screen().text).toContain('🔴 Keldi: <b>09:00</b> — «Chiqish» bosilmagan');
    expect(telegram.screen().text).toContain("vaqtini pastdagi tugma bilan qo'ying");
    expect(telegram.labels()).toContain("🚪 Chiqish qo'yish");
    expect(telegram.screen().text).not.toContain('💰');
    await press(MANAGER, `hr:s:${noIn}:y:0`);
    expect(telegram.screen().text).toContain('🔴 «Kirish» bosilmagan — ketdi: <b>20:00</b>');
    expect(telegram.labels()).toContain("🚪 Kirish qo'yish");
    expect(telegram.screen().text).not.toContain('💰');
    await press(MANAGER, `hr:s:${partly}:y:0`);
    expect(telegram.screen().text).toContain('🔴 Keldi: <b>13:00</b> — «Chiqish» bosilmagan');
    expect(telegram.screen().text).toContain("💰 Hisoblangani: <b>50 000 so'm</b> (4 soat)");
  });

  it("stavkasi yo'q, oylik maoshdagi, ruxsatdagi va bo'shagan xodim", async () => {
    await link(MANAGER, C);
    const noRate = await person(1, 'Stavkasiz', { salary: 0 });
    const fixed = await person(2, 'Oylikchi', { salary: 5_000_000, planId: null });
    const onLeave = await person(3, 'Ruxsatli');
    const left = await person(4, 'Ketgan', { status: 'dismissed', dismissedAt: YESTERDAY });
    for (const id of [noRate, fixed]) await event(id, TODAY, '09:00');
    await event(left, YESTERDAY, '09:00');
    await event(left, YESTERDAY, '21:00', 'checkOut');
    await ds.manager.insert(HrLeave, {
      id: 'hlv_1',
      staffId: onLeave,
      type: 'days',
      dateFrom: YESTERDAY,
      dateTo: TODAY,
      createdAt: NOW,
    });

    await say(MANAGER, '/menu');
    expect(telegram.screen().text).toContain('🌴 Ruxsatda: 1');
    expect(telegram.labels().slice(0, 4)).toEqual([
      '🟢 Oylikchi Xodim',
      '🟢 Stavkasiz Xodim',
      '🌴 Ruxsatli Xodim',
      '🚪 Hammaga chiqish (2)',
    ]);
    const card = async (id: string, day = 't') => {
      await press(MANAGER, `hr:s:${id}:${day}:0`);
      return telegram.screen().text;
    };
    expect(await card(noRate)).toContain('⏱ Ishlagan vaqti: <b>7 soat</b>\n⚠️ Stavkasi belgilanmagan');
    expect(await card(fixed)).toContain('⏱ Ishlagan vaqti: <b>7 soat</b>\n💼 Oylik maoshda ishlaydi');
    expect(await card(onLeave)).toContain('🌴 Ruxsatda');
    expect(await card(left, 'y')).toContain("🚫 Ishdan bo'shagan: 24.12.2026");
    expect(telegram.screen().text).toContain("💰 Jami: <b>150 000 so'm</b> (12 soat)");
    expect(await card(left)).toContain('▫️ Ishlamagan');
  });

  it("tugma bosgan, lekin hisobga kirmagan — 'kelmagan' emas; qat'iy oylikda bosilmagan tugma qizil emas", async () => {
    await link(MANAGER, C);
    const wrongButton = await person(1, 'Adashgan');
    const onLeave = await person(2, 'Ruxsatli');
    const fixed = await person(3, 'Oylikchi', { salary: 5_000_000, planId: null });
    await person(4, 'Kelmagan');
    await event(wrongButton, YESTERDAY, '09:00', 'overtimeIn');
    await event(wrongButton, YESTERDAY, '21:00', 'overtimeOut');
    await event(onLeave, YESTERDAY, '10:00');
    await event(onLeave, YESTERDAY, '19:00', 'checkOut');
    await event(fixed, YESTERDAY, '09:00');
    await ds.manager.insert(HrLeave, {
      id: 'hlv_1',
      staffId: onLeave,
      type: 'days',
      dateFrom: YESTERDAY,
      dateTo: YESTERDAY,
      createdAt: NOW,
    });

    await press(MANAGER, `hr:l:${C}:y:0`);
    const list = telegram.screen().text;
    expect(list).toContain('▫️ Tugma bosgan, hisobga kirmagan: 1');
    expect(list).toContain('▫️ Ishlamagan: 1');
    expect(list).not.toContain('🔴');
    await press(MANAGER, `hr:s:${wrongButton}:y:0`);
    expect(telegram.screen().text).toContain('▫️ Keldi: 09:00 — ketdi: 21:00 (hisobga kirmadi)');
    expect(telegram.screen().text).not.toContain('Ishlamagan');
    await press(MANAGER, `hr:s:${onLeave}:y:0`);
    expect(telegram.screen().text).toMatch(/🌴 Ruxsatda\n▫️ .*ketdi: 19:00 \(hisobga kirmadi\)/);
    await press(MANAGER, `hr:s:${fixed}:y:0`);
    expect(telegram.screen().text).toContain('▫️ Keldi: <b>09:00</b> — «Chiqish» bosilmagan');
  });

  it('kechki smena va 12 soatdan ortiq ishlagan: summa 12 soatda to‘xtaydi', async () => {
    await link(MANAGER, C);
    const night = await person(1, 'Kechki');
    const long = await person(2, 'Uzoq');
    await event(night, YESTERDAY, '20:00');
    await event(night, TODAY, '08:00', 'checkOut');
    await event(long, YESTERDAY, '08:00');
    await event(long, YESTERDAY, '22:30', 'checkOut');
    await press(MANAGER, `hr:s:${night}:y:0`);
    expect(telegram.screen().text).toContain('✅ Keldi: <b>20:00</b> — ketdi: <b>08:00</b> (25.12)');
    expect(telegram.screen().text).toContain("💰 Jami: <b>150 000 so'm</b> (12 soat)");
    expect(telegram.screen().text).not.toContain('➖');
    await press(MANAGER, `hr:s:${long}:y:0`);
    expect(telegram.screen().text).toContain(
      "💰 Jami: <b>150 000 so'm</b> (14 soat 30 daqiqa)\n➖ Rejadagi soatdan ortiq 2 soat 30 daqiqa pulga qo'shilmagan",
    );
  });

  it("30 xodim — 10 tadan sahifalar; xodimdan orqaga — o'sha sahifaga", async () => {
    await link(BOSS, null);
    for (let n = 1; n <= 23; n++) await person(n, `Xodim${String(n).padStart(2, '0')}`);
    await event(staffId(23), TODAY, '09:00');
    await press(BOSS, `hr:l:${C}:t:0`);
    const rows = () => telegram.screen().reply_markup.inline_keyboard;
    expect(telegram.screen().text).toContain('sahifa: 1/3');
    // ishdagi — birinchi
    expect(rows()[0][0].text).toContain('🟢 Xodim23');
    expect(rows()).toHaveLength(14);
    expect(rows()[10].map((button) => button.text)).toEqual(['▶️']);
    await tap(BOSS, '▶️');
    expect(telegram.screen().text).toContain('sahifa: 2/3');
    expect(rows()[10].map((button) => button.text)).toEqual(['◀️', '▶️']);
    await tap(BOSS, '▫️ Xodim10');
    await tap(BOSS, '⬅️ Orqaga');
    expect(telegram.screen().text).toContain('sahifa: 2/3');
    await tap(BOSS, '▶️');
    expect(rows()).toHaveLength(7);
    expect(rows()[3].map((button) => button.text)).toEqual(['◀️']);
    // xodimlar kamaydi — oxirgi bor sahifa
    await press(BOSS, `hr:l:${C}:t:99`);
    expect(telegram.screen().text).toContain('sahifa: 3/3');
    for (const { callback_data } of rows().flat())
      expect(Buffer.byteLength(callback_data)).toBeLessThanOrEqual(64);
  });

  it('rus tilida; ism va filial nomidagi belgilar HTML ni buzmaydi', async () => {
    await http().patch('/api/telegram/hr/settings').set(auth).send({ language: 'ru' }).expect(200);
    await ds.manager.update(Branch, { id: C }, { name: 'A & <B>' });
    await link(MANAGER, C);
    const id = await person(1, '<b>Ali & Co', {
      middleName: 'Juda uzun otasining ismi bilan yozilgan',
    });
    await event(id, TODAY, '09:00');
    await say(MANAGER, '/menu');
    expect(telegram.screen().text).toContain('🏢 <b>A &amp; &lt;B&gt;</b>');
    expect(telegram.screen().text).toContain('🟢 Сейчас на работе: <b>1</b>');
    expect(telegram.screen().text).toContain('Итого на данный момент: <b>87 500 сум</b>');
    // tugma — oddiy matn, uzun ism qisqaradi
    expect(telegram.labels()[0]).toBe('🟢 <b>Ali & Co Xodim Juda uz… · 87 500');
    expect(telegram.of('setMyCommands').at(-1)).toMatchObject({
      commands: [{ description: 'Кто на работе, суммы и расчёт' }],
    });
    await tap(MANAGER, '🟢');
    expect(telegram.screen().text).toContain('👤 <b>&lt;b&gt;Ali &amp; Co Xodim');
    expect(telegram.screen().text).toContain('🟢 Приход: <b>09:00</b> — сейчас на работе');
    expect(telegram.screen().text).toContain('На данный момент: <b>87 500 сум</b> (7 ч)');
    await press(MANAGER, `hr:l:${Y}:t:0`);
    expect(alert()).toContain('недоступны');
  });

  it("Telegram xatolari: o'zgarmagan xabar — xato emas, o'chirilgani — yangisi, tugmaga har doim javob", async () => {
    await link(MANAGER, C);
    await person(1, 'Aliyev');
    const refresh = async (error?: Error) => {
      telegram.sent = [];
      telegram.errors = error ? { editMessageText: error } : {};
      await press(MANAGER, `hr:l:${C}:t:0`);
      expect(telegram.of('answerCallbackQuery')).toHaveLength(1);
      return telegram.of('sendMessage').length;
    };
    expect(await refresh(new TelegramApiError(400, 'Bad Request: message is not modified: …'))).toBe(0);
    expect(alert()).toBeUndefined();
    expect(await refresh(new TelegramApiError(400, 'Bad Request: message to edit not found'))).toBe(1);
    expect(alert()).toBeUndefined();
    expect(await refresh(new Error('fetch failed'))).toBe(0);
    expect(alert()).toContain("olib bo'lmadi");
    // juda eski xabar — Telegram uni bermaydi
    telegram.sent = [];
    const { message: _old, ...query } = callback(MANAGER, `hr:l:${C}:t:0`).callback_query!;
    await bot.handleUpdate(TOKEN, { update_id: 3, callback_query: query }, NOW);
    expect(telegram.sent.map((s) => s.method)).toEqual(['sendMessage', 'answerCallbackQuery']);
    expect(telegram.screen()).toMatchObject({ chat_id: MANAGER });

    telegram.errors = {};
    jest.spyOn(app.get(HrService), 'today').mockRejectedValue(new Error('baza'));
    await press(MANAGER, `hr:l:${C}:t:0`);
    expect(alert()).toContain("olib bo'lmadi");
    await say(MANAGER, '/menu');
    expect(telegram.of('sendMessage').at(-1)!.text).toContain("olib bo'lmadi");
    // javobning o'zi yetmasa ham bot to'xtamaydi
    telegram.errors = { answerCallbackQuery: new TelegramApiError(400, 'query is too old') };
    await press(MANAGER, 'hr:b');
  });

  // ───────────────────────── hisob-kitob ─────────────────────────

  const payments = () => ds.manager.find(HrPayment, { order: { date: 'ASC', id: 'ASC' } });
  const month = async (id: string, value = '2026-12') =>
    (await app.get(HrService).staffMonth(id, value, NOW)) as { toPay: number; paid: number };

  it("hisob-kitob: 3 kunlik pul beriladi, hisob shu daqiqadan 0 dan; to'lov panelda, o'chirilsa — qaytadi", async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    for (const [date, out] of [
      ['2026-12-23', '21:00'],
      [YESTERDAY, '20:00'],
    ]) {
      await event(ali, date, '09:00');
      await event(ali, date, out, 'checkOut');
    }
    await event(ali, TODAY, '09:00');
    const addPayment = (amount: number, type: string) =>
      http()
        .post('/api/hr-admin/payments')
        .set(auth)
        .send({ staffId: ali, type, amount, method: 'cash', date: TODAY, time: '10:00' })
        .expect(201);
    await addPayment(50_000, 'advance');
    await addPayment(30_000, 'debt');
    // API haqiqiy soat bilan yozadi, bu yerda "hozir" — [NOW]
    await ds.manager.update(HrPayment, { staffId: ali }, { createdAt: toDate(TODAY, '10:00') });

    // 150 000 + 137 500 + 87 500 (hozirgacha) − 50 000 avans
    await press(MANAGER, `hr:s:${ali}:t:0`);
    const card = telegram.screen().text;
    expect(card).toContain('Hisob 01.12.2026 dan boshlangan');
    expect(card).toContain("⏱ Shundan beri: 3 kun, 30 soat — 375 000 so'm\n➖ Avans berilgan: 50 000 so'm");
    expect(card).toContain("💵 Berish kerak: <b>325 000 so'm</b>\nℹ️ Qarzi: 30 000 so'm");
    await tap(MANAGER, "🧾 Hisob-kitob · 325 000 so'm");
    expect(telegram.screen().text).toContain('Shu summa berildimi?');
    expect(telegram.screen().text).toContain('🟢 Hozir ishda — 16:00 gacha hisoblandi');
    expect(telegram.screen().text).not.toContain('⚠️');
    expect(telegram.labels()).toEqual(['💵 Ha, naqd berildi', '💳 Ha, kartaga berildi', "⬅️ Yo'q, orqaga"]);
    for (const { callback_data } of telegram.screen().reply_markup.inline_keyboard.flat())
      expect(Buffer.byteLength(callback_data)).toBeLessThanOrEqual(64);
    const confirm = telegram.screen().reply_markup.inline_keyboard[0][0].callback_data;
    // "yo'q" — hech narsa yozilmaydi
    await tap(MANAGER, "⬅️ Yo'q");
    expect(await payments()).toHaveLength(2);

    // rahbar pulni sanab, 3 daqiqadan keyin tasdiqladi: ko'rgan summasi yoziladi, 3 daqiqalik ish keyingi hisobda
    await press(MANAGER, confirm, toDate(TODAY, '16:03'));
    expect(telegram.screen().text).toContain(
      "✅ <b>Hisob-kitob qilindi: 325 000 so'm</b>\nHisob 16:00 dan yana 0 dan",
    );
    expect(telegram.screen().text).toContain('Oxirgi hisob-kitob: 25.12, 16:00');
    expect(telegram.screen().text).toContain("💵 Berish kerak: <b>625 so'm</b>");
    const [paid] = (await payments()).filter((payment) => payment.settledAt);
    expect(paid).toMatchObject({
      staffId: ali,
      type: 'salary',
      amount: 325_000,
      method: 'cash',
      date: TODAY,
      time: '16:00:00',
      comment: 'Hisob-kitob — Ali (Telegram)',
      createdBy: null,
      settledAt: NOW,
    });
    // xodimning o'ziga va rahbarlarga xabar
    const notices = await ds.manager.find(HrBotRequest, { where: { kind: 'notice' }, order: { id: 'ASC' } });
    const notice = notices.at(-1)!;
    expect(notice.managers).toBe(true);
    expect(JSON.stringify(notice)).toContain('Hisob-kitob qilindi');
    expect(JSON.stringify(notice)).toContain('3 kun, 30 soat');

    // ikkinchi marta bosilsa — yana yozilmaydi, summa qaytadan so'raladi
    await press(MANAGER, confirm, toDate(TODAY, '16:04'));
    expect(telegram.screen().text).toContain("⚠️ Summa o'zgardi");
    expect(await payments()).toHaveLength(3);

    // smena oxirigacha: 16:00 dan 21:00 gacha — 5 soat
    await event(ali, TODAY, '21:00', 'checkOut');
    await press(MANAGER, `hr:s:${ali}:t:0`, toDate(TODAY, '22:00'));
    expect(telegram.screen().text).toContain("⏱ Shundan beri: 1 kun, 5 soat — 62 500 so'm");
    expect(telegram.screen().text).toContain("💰 Jami: <b>150 000 so'm</b> (12 soat)");
    // admin panelda ham shuncha qolgan
    expect(await month(ali)).toMatchObject({ toPay: 62_500, paid: 375_000 });

    // xato bosilgan — paneldan o'chiriladi, summa qaytadi
    await http().delete(`/api/hr-admin/payments/${paid.id}`).set(auth).expect(204);
    await press(MANAGER, `hr:s:${ali}:t:0`, toDate(TODAY, '22:00'));
    expect(telegram.screen().text).toContain('hali hisob-kitob qilinmagan');
    expect(telegram.screen().text).toContain("💵 Berish kerak: <b>387 500 so'm</b>");
  });

  it("hisob-kitob: smena o'rtasida qilinsa panelda «ortiqcha» emas; eskirgan va soxta tasdiq yozilmaydi", async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    const foreign = await person(2, 'Begona', { branchId: Y });
    const fixed = await person(3, 'Oylikchi', { salary: 5_000_000, planId: null });
    await event(ali, TODAY, '09:00');
    await event(foreign, TODAY, '09:00');
    await event(fixed, TODAY, '09:00');
    await press(MANAGER, `hr:p:${ali}:t:0`);
    const confirm = telegram.screen().reply_markup.inline_keyboard[1][0].callback_data;
    const [, time, sum] = confirm.split(':').at(-1)!.split('.');
    const forged = (id: string, arg: string) => press(MANAGER, `hr:p:${id}:t:0:${arg}`);
    // 10 daqiqadan eski, kelajakdagi, boshqa summa, noma'lum usul, buzuq
    await press(MANAGER, confirm, toDate(TODAY, '16:11'));
    expect(telegram.screen().text).toContain("⚠️ Summa o'zgardi");
    await press(MANAGER, confirm, toDate(TODAY, '15:59'));
    for (const arg of [`c.${time}.zzz`, `x.${time}.${sum}`, 'c', '...', `c.${time}.0`, 'constructor.1.1'])
      await forged(ali, arg);
    await forged(foreign, `c.${time}.${sum}`);
    expect(alert()).toContain('ochiq emas');
    await forged(fixed, `c.${time}.${sum}`);
    expect(telegram.screen().text).toContain("summa yo'q");
    expect(telegram.labels().join()).not.toContain('Hisob-kitob');
    expect(await payments()).toEqual([]);

    // ikki rahbar bir vaqtda bossa — bitta to'lov
    await Promise.all([press(MANAGER, confirm), press(MANAGER, confirm)]);
    expect(await payments()).toMatchObject([{ amount: 87_500, method: 'card' }]);
    await press(MANAGER, `hr:s:${ali}:t:0`);
    expect(telegram.screen().text).toContain("💵 Berish kerak: <b>0 so'm</b>");
    expect(telegram.labels().join()).not.toContain('Hisob-kitob');
    expect((await month(ali)).toPay).toBe(0);
    // «Chiqish» ertaroq qo'yildi (15:00) — ortiqcha berilgani keyingi hisobdan ayriladi
    await event(ali, TODAY, '15:00', 'checkOut', { manual: true });
    await press(MANAGER, `hr:s:${ali}:t:0`);
    expect(telegram.screen().text).toContain(
      "💵 Ortiqcha berilgan: <b>12 500 so'm</b> (keyingi hisobdan ayriladi)",
    );
    expect((await month(ali)).toPay).toBe(-12_500);
  });

  it("hisob-kitob: oy almashganda har oyga o'ziniki, hisob boshlanishidan oldingi kunlar kirmaydi", async () => {
    await countFrom('2026-12-30');
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    for (const date of ['2026-12-29', '2026-12-30']) {
      await event(ali, date, '09:00');
      await event(ali, date, '21:00', 'checkOut');
    }
    // yangi yil kechasi: 20:00 → 08:00, puli dekabrda
    await event(ali, '2026-12-31', '20:00');
    await event(ali, '2027-01-01', '08:00', 'checkOut');
    await event(ali, '2027-01-01', '20:00');
    await event(ali, '2027-01-02', '08:00', 'checkOut');
    // tugmasi bosilmagan kun — ogohlantiriladi
    await event(ali, '2027-01-02', '19:00');
    const now = toDate('2027-01-03', '12:00');
    await press(MANAGER, `hr:p:${ali}:t:0`, now);
    expect(telegram.screen().text).toContain("3 kun, 36 soat — 450 000 so'm");
    expect(telegram.screen().text).toContain('⚠️ Tugma bosilmagan kunlar: 02.01.');
    await tap(MANAGER, '💵', now);
    expect(await payments()).toMatchObject([
      { amount: 300_000, date: '2026-12-31', time: '23:59:59', settledAt: now },
      { amount: 150_000, date: '2027-01-03', time: '12:00:00', settledAt: now },
    ]);
    // yopilgan davrdagi kun keyin to'g'rilansa — puli yo'qolmaydi, keyingi hisobda
    await event(ali, '2027-01-03', '07:00', 'checkOut', { manual: true });
    await press(MANAGER, `hr:s:${ali}:t:0`, now);
    expect(telegram.screen().text).toContain("💵 Berish kerak: <b>150 000 so'm</b>");
  });

  it('filial tozalansa (qayta ulash) botdan qilingan hisob-kitob o‘chib ketmaydi', async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    await event(ali, YESTERDAY, '09:00');
    await event(ali, YESTERDAY, '21:00', 'checkOut');
    await press(MANAGER, `hr:p:${ali}:t:0`);
    await tap(MANAGER, '💵');
    const { body } = await http().post(`/api/hr-admin/branches/${C}/reset`).set(auth);
    expect(body.code ?? body.message).toContain('in_use');
    expect(await payments()).toHaveLength(1);
  });

  // ───────────────────────── o'rniga «Chiqish» / «Kirish» ─────────────────────────

  const events = (staff: string) =>
    ds.manager.find(HrEvent, { where: { staffId: staff }, order: { occurredAt: 'ASC' } });

  it("svet o'chdi: o'rniga «Chiqish» — hozir, to'liq 12 soat yoki yozilgan vaqtda", async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    const vali = await person(2, 'Valiyev');
    const sami = await person(3, 'Samiyev');
    for (const id of [ali, vali, sami]) await event(id, TODAY, '09:00');
    const night = toDate(TODAY, '21:30');

    // 12 soat hali to'lmagan — faqat «Hozir»
    await press(MANAGER, `hr:o:${ali}:t:0`);
    expect(telegram.labels()).toEqual(['✅ Hozir (16:00)', '⬅️ Orqaga']);
    expect(telegram.screen().text).toContain('Kirgan vaqti: 25.12, 09:00');
    await tap(MANAGER, '✅ Hozir');
    expect(telegram.screen().text).toContain("✅ «Chiqish» qo'yildi: 16:00");
    expect(telegram.screen().text).toContain('✅ Keldi: <b>09:00</b> — ketdi: <b>16:00</b> ✍️');
    expect(telegram.labels().join()).not.toContain('🚪');
    expect((await events(ali)).at(-1)).toMatchObject({
      status: 'checkOut',
      time: '16:00:00',
      manual: true,
      editedBy: `tg:${MANAGER}`,
    });

    await press(MANAGER, `hr:s:${vali}:t:0`, night);
    await tap(MANAGER, '🚪 Chiqish', night);
    expect(telegram.labels()).toEqual(['✅ Hozir (21:30)', "✅ To'liq 12 soat (21:00)", '⬅️ Orqaga']);
    const full = telegram.screen().reply_markup.inline_keyboard[1][0].callback_data;
    await press(MANAGER, full, night);
    expect(telegram.screen().text).toContain("💰 Jami: <b>150 000 so'm</b> (12 soat)");
    // ikkinchi marta — yozilmaydi
    await press(MANAGER, full, night);
    expect(telegram.screen().text).toContain('tugma qolmadi');
    expect(await events(vali)).toHaveLength(2);

    // vaqtni yozib yuborish: xato, oraliqdan tashqari, to'g'ri
    await press(MANAGER, `hr:o:${sami}:t:0`, night);
    await say(MANAGER, '25:00', night);
    expect(telegram.screen().text).toContain("ko'rinishida yozing");
    await say(MANAGER, '08:00', night);
    expect(telegram.screen().text).toContain(
      "08:00 to'g'ri kelmaydi: vaqt 25.12, 09:00 dan keyin, 25.12, 21:30 gacha",
    );
    await say(MANAGER, '20.00', night);
    expect(telegram.screen().text).toContain("✅ «Chiqish» qo'yildi: 20:00");
    expect(telegram.screen().text).toContain("<b>137 500 so'm</b> (11 soat)");
    // endi oddiy yozuv — menyu
    await say(MANAGER, '20:00', night);
    expect(telegram.screen().text).toContain(`🏢 <b>${names[C]}</b>`);
    expect(await events(sami)).toHaveLength(2);
  });

  it('kechagi va tungi smenaga «Chiqish», kelganini bosmaganga «Kirish»', async () => {
    await link(MANAGER, C);
    const forgot = await person(1, 'Aliyev');
    const night = await person(2, 'Tungi');
    const noIn = await person(3, 'Karimov');
    const morning = await person(4, 'Botirov');
    await person(5, 'Yangi', { addedAt: TODAY });
    await event(forgot, YESTERDAY, '09:00');
    await event(forgot, TODAY, '09:00');
    await event(night, YESTERDAY, '20:00');
    await event(noIn, YESTERDAY, '20:00', 'checkOut');

    await press(MANAGER, `hr:o:${forgot}:y:0`);
    // hozir ishda emas — «Hozir» yo'q
    expect(telegram.labels()).toEqual(["✅ To'liq 12 soat (21:00)", '⬅️ Orqaga']);
    await say(MANAGER, '19:30');
    expect(telegram.screen().text).toContain("<b>131 250 so'm</b> (10 soat 30 daqiqa)");
    // bugungisiga tegilmadi
    await press(MANAGER, `hr:s:${forgot}:t:0`);
    expect(telegram.screen().text).toContain('🟢 Keldi: <b>09:00</b> — hozir ishda');

    // tungi: 08:00 yozilsa — bugungi sana, puli kechagi kunda
    await press(MANAGER, `hr:o:${night}:y:0`);
    await say(MANAGER, '7');
    expect(telegram.screen().text).toContain('ketdi: <b>07:00</b> (25.12) ✍️');
    expect(telegram.screen().text).toContain("<b>137 500 so'm</b> (11 soat)");

    await press(MANAGER, `hr:s:${noIn}:y:0`);
    await tap(MANAGER, '🚪 Kirish');
    expect(telegram.labels()).toEqual(['⬅️ Orqaga']);
    await say(MANAGER, '21:00'); // chiqishidan 23 soat oldin bo'lardi
    expect(telegram.screen().text).toContain("to'g'ri kelmaydi");
    await say(MANAGER, '10:00');
    expect(telegram.screen().text).toContain("✅ «Kirish» qo'yildi: 10:00");
    expect(telegram.screen().text).toContain("<b>125 000 so'm</b> (10 soat)");

    // ertalab svet yo'q edi
    await press(MANAGER, `hr:s:${morning}:t:0`);
    await tap(MANAGER, '🚪 Kirish');
    expect(telegram.labels()).toEqual(['✅ Hozir (16:00)', '⬅️ Orqaga']);
    await say(MANAGER, '09:00');
    expect(telegram.screen().text).toContain('🟢 Keldi: <b>09:00</b> ✍️ — hozir ishda');
    expect(telegram.screen().text).toContain("💰 Hozirgacha: <b>87 500 so'm</b>");
    // qo'shilmasidan oldingi kun
    await press(MANAGER, `hr:s:${staffId(5)}:y:0`);
    expect(telegram.labels().join()).not.toContain('🚪');
  });

  it("svet o'chdi: hammaga birdan «Chiqish»; keyin kelgan va boshqa filialga tegilmaydi", async () => {
    await link(MANAGER, C);
    const ali = await person(1, 'Aliyev');
    const night = await person(2, 'Tungi');
    const late = await person(3, 'Kechki');
    const gone = await person(4, 'Ketgan');
    const foreign = await person(5, 'Begona', { branchId: Y });
    const now = toDate(TODAY, '11:00');
    await event(ali, TODAY, '08:00');
    await event(foreign, TODAY, '08:00');
    await event(night, YESTERDAY, '22:00');
    await event(late, TODAY, '10:30');
    await event(gone, TODAY, '07:00');
    await event(gone, TODAY, '09:00', 'checkOut');

    await press(MANAGER, `hr:l:${C}:t:0`, now);
    await tap(MANAGER, '🚪 Hammaga chiqish (3)', now);
    expect(telegram.screen().text).toContain('Hozir ishda: 3');
    expect(telegram.labels()).toEqual(['✅ Hozir (11:00)', '⬅️ Orqaga']);
    await say(MANAGER, '10:00', now);
    expect(telegram.screen().text).toContain('• Kechki Xodim — 25.12, 10:30 (keyin kelgan — tegilmaydi)');
    expect(telegram.screen().text).toContain('• Tungi Xodim — 24.12, 22:00\n');
    // yozishning o'zi hali hech kimni yopmaydi
    expect(await ds.manager.countBy(HrEvent, { manual: true })).toBe(0);
    await tap(MANAGER, '✅ 10:00 da chiqdi', now);
    expect(telegram.screen().text).toContain("✅ «Chiqish» qo'yildi: 2 kishi, 10:00");
    expect(telegram.labels()).toContain('🚪 Hammaga chiqish (1)');
    const put = await ds.manager.find(HrEvent, { where: { manual: true }, order: { staffId: 'ASC' } });
    expect(put).toMatchObject([
      { staffId: ali, time: '10:00:00', status: 'checkOut' },
      { staffId: night, time: '10:00:00', status: 'checkOut' },
    ]);
    expect(await events(foreign)).toHaveLength(1);
    await press(MANAGER, `hr:a:${Y}:t:0`, now);
    expect(alert()).toContain('ochiq emas');
    // hech kim qolmasa
    await event(late, TODAY, '10:50', 'checkOut');
    await press(MANAGER, `hr:a:${C}:t:0`, now);
    expect(telegram.screen().text).toContain("odam yo'q");
  });

  it("ulanganda menyu haqida aytiladi va buyruqlar qo'yiladi, uzilganda olib tashlanadi; guruhda — yo'q", async () => {
    const connected: HrBotStatus = (
      await http().put('/api/telegram/hr/token').set(auth).send({ token: TOKEN }).expect(200)
    ).body;
    const code = connected.link!.split('?start=')[1];
    telegram.sent = [];
    await say(GROUP, `/start ${code}`);
    expect(telegram.of('sendMessage').at(-1)!.text).not.toMatch(/\/menu|\{menu\}/);
    expect(telegram.of('setMyCommands')).toEqual([]);
    for (const chatId of [BOSS, MANAGER]) {
      await say(chatId, `/start ${code}`);
      expect(telegram.of('sendMessage').at(-1)!.text).toContain('/menu');
    }
    expect(telegram.of('setMyCommands').map(({ scope }) => scope)).toEqual([
      { type: 'chat', chat_id: BOSS },
      { type: 'chat', chat_id: MANAGER },
    ]);
    await say(BOSS, `/start ${code}`);
    expect(telegram.of('sendMessage').at(-1)!.text).toMatch(/allaqachon[^]*\/menu/);

    await say(BOSS, '/stop');
    const { managers }: HrBotStatus = (await http().get('/api/telegram/hr').set(auth).expect(200)).body;
    // Telegram javob bermasa ham uziladi
    telegram.errors = { deleteMyCommands: new Error('fetch failed') };
    for (const { id } of managers)
      await http().delete(`/api/telegram/hr/managers/${id}`).set(auth).expect(204);
    expect(telegram.of('deleteMyCommands').map(({ scope }) => scope)).toEqual([
      { type: 'chat', chat_id: BOSS },
      { type: 'chat', chat_id: MANAGER },
    ]);
    // ulanmagan odamning `/stop` i — buyruqlarga tegmaydi
    await say(STRANGER, '/stop');
    expect(telegram.of('deleteMyCommands')).toHaveLength(2);

    // bot o'chirilsa — rahbar chatlaridagi buyruqlar ham (bot keyin boshqa vazifaga qo'yilishi mumkin)
    telegram.errors = {};
    await say(MANAGER, `/start ${code}`);
    await http().delete('/api/telegram/hr/token').set(auth).expect(204);
    expect(telegram.of('deleteMyCommands').slice(2)).toEqual([{ scope: { type: 'chat', chat_id: MANAGER } }]);
  });

  it("polling tugmalarni ham so'raydi; menyudagi xato keyingi xabarlarni to'xtatmaydi", async () => {
    await link(MANAGER, C);
    const today = jest.spyOn(app.get(HrService), 'today').mockRejectedValueOnce(new Error('baza'));
    telegram.updates = [callback(MANAGER, `hr:l:${C}:t:0`), message(STRANGER, 'salom')];
    process.env.TELEGRAM = 'on';
    try {
      await http().put('/api/telegram/hr/token').set(auth).send({ token: TOKEN }).expect(200);
      // ikkinchi `getUpdates` — birinchisidagi hammasi bajarilgach
      while (telegram.of('getUpdates').length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
    } finally {
      process.env.TELEGRAM = 'off';
      await bot.disconnect();
    }
    expect(telegram.of('getUpdates')[0].allowed_updates).toEqual([
      'message',
      'my_chat_member',
      'callback_query',
    ]);
    expect(today).toHaveBeenCalledTimes(1);
    expect(alert()).toContain("olib bo'lmadi");
    expect(telegram.of('sendMessage').at(-1)).toMatchObject({ chat_id: STRANGER });
  });
});
