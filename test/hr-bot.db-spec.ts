import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, Like } from 'typeorm';
import { Branch } from '../src/branches/branch.entity';
import { BranchesService } from '../src/branches/branches.service';
import { Setting } from '../src/database/setting.entity';
import { HrKeysService } from '../src/faceid/hr-keys.service';
import { HrBotManager, HrBotRequest } from '../src/hr-bot/hr-bot.entities';
import {
  HR_BOT_REQUEST_TTL_MS,
  HrBotService,
  type HrBotStatus,
  type HrBotSync,
} from '../src/hr-bot/hr-bot.service';
import { TelegramApi, TelegramApiError, type TgUpdate } from '../src/telegram/telegram.api';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN, BRANCH_CHILONZOR as C, BRANCH_YUNUSOBOD as Y } from './fixtures/demo-data';
import { createTestApp } from './test-app';

/**
 * Filiallar HR boti (2026-12-22): hamma filial uchun bitta bot. Markaz botni tinglaydi va rahbarlarni ulaydi, xodimning
 * Start / Stop so'rovini filial HR'iga uzatadi; filial tokenni va rahbarlar ro'yxatini HR kaliti bilan oladi. Telegram —
 * soxta.
 */

const MAIN_TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
const HR_TOKEN = '555555555:AAFfHrBotTokenForTestsOnly_01234567890';
const HR_TOKEN_2 = '666666666:AAFfHrBotTokenForTestsOnly_01234567890';
const BOTS: Record<string, { id: number; username: string }> = {
  [MAIN_TOKEN]: { id: 777, username: 'nyff_test_bot' },
  [HR_TOKEN]: { id: 555, username: 'nyff_hr_bot' },
  [HR_TOKEN_2]: { id: 666, username: 'nyff_hr2_bot' },
};
const BOSS = '1001';
const MANAGER = '1002';
const WORKER = '3003';
const STAFF_CODE = 'AbCdEf-12_345678';

class FakeTelegram {
  sent: { token: string; method: string; params: Record<string, unknown> }[] = [];
  /** botni bloklagan chatlar */
  blocked = new Set<string>();

  async call<T>(token: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (method === 'getMe') {
      if (!BOTS[token]) throw new TelegramApiError(401, 'Unauthorized');
      return { ...BOTS[token], is_bot: true, first_name: 'NYFF HR' } as T;
    }
    if (this.blocked.has(String(params.chat_id)))
      throw new TelegramApiError(403, 'bot was blocked by the user');
    this.sent.push({ token, method, params });
    return true as T;
  }

  last(chatId: string): string | undefined {
    return this.sent
      .filter((s) => s.method === 'sendMessage' && s.params.chat_id === chatId)
      .map((s) => String(s.params.text))
      .at(-1);
  }
}

const message = (chatId: string, text: string, type: 'private' | 'supergroup' = 'private'): TgUpdate => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: Number(chatId), type, ...(type === 'supergroup' && { title: 'NYFF rahbarlar' }) },
    from: {
      id: Number(chatId),
      is_bot: false,
      first_name: 'Ali',
      last_name: 'Aliyev',
      username: `user${chatId}`,
    },
    text,
  },
});
const blockedUpdate = (chatId: string): TgUpdate => ({
  update_id: 1,
  my_chat_member: { chat: { id: Number(chatId), type: 'private' }, new_chat_member: { status: 'kicked' } },
});

describe('HR boti — hamma filial uchun bitta', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bot: HrBotService;
  let auth: { Authorization: string };
  const keys: Record<string, string> = {};
  const telegram = new FakeTelegram();
  const http = () => request(app.getHttpServer());
  const say = (chatId: string, text: string, now?: Date) =>
    bot.handleUpdate(HR_TOKEN, message(chatId, text), now);
  const code = (link: string | null) => link!.split('?start=')[1];
  const status = async (): Promise<HrBotStatus> =>
    (await http().get('/api/telegram/hr').set(auth).expect(200)).body;
  const branchLink = (s: HrBotStatus, id: string) => s.branches.find((b) => b.id === id)!.link;
  const sync = async (
    branchId: string,
    body: { done?: number[]; revision?: string } = {},
  ): Promise<HrBotSync> =>
    (
      await http()
        .post('/api/hr/bot/sync')
        .set('X-Hr-Key', keys[branchId])
        .send({ done: [], ...body })
        .expect(200)
    ).body;
  const connect = async (): Promise<HrBotStatus> =>
    (await http().put('/api/telegram/hr/token').set(auth).send({ token: HR_TOKEN }).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(TelegramApi).useValue(telegram));
    ds = app.get(DataSource);
    bot = app.get(HrBotService);
  });

  const cleanSettings = async () => {
    for (const prefix of ['telegram_', 'hr_key:'])
      await ds.manager.delete(Setting, { key: Like(`${prefix}%`) });
  };

  beforeEach(async () => {
    await seedDemo(app, { activity: false });
    await cleanSettings();
    await ds.query('DELETE FROM hr_bot_managers');
    await ds.query('DELETE FROM hr_bot_requests');
    (bot as unknown as { seen: Map<string, Date> }).seen.clear();
    const { token } = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body;
    auth = { Authorization: `Bearer ${token}` };
    for (const id of [C, Y]) keys[id] = await app.get(HrKeysService).get(id);
    telegram.sent = [];
    telegram.blocked.clear();
  });

  afterAll(async () => {
    await cleanSettings();
    await app.close();
  });

  it("ulanmagan: holat bo'sh, filialga `bot: null` (o'z eski boti bilan ishlayveradi)", async () => {
    const s = await status();
    expect(s).toMatchObject({
      bot: null,
      running: false,
      link: null,
      language: 'uz',
      eventMode: 'all',
      managers: [],
    });
    expect(s.branches.map((b) => [b.id, b.link])).toEqual(
      expect.arrayContaining([
        [C, null],
        [Y, null],
      ]),
    );
    expect((await sync(C)).config).toMatchObject({ bot: null, managers: [] });
    await http().post('/api/telegram/hr/link').set(auth).send({}).expect(409);
    await http().post('/api/telegram/hr/test').set(auth).expect(409);
  });

  it("token bir marta kiritiladi — har filial uni HR kaliti bilan oladi; admin javobida token yo'q", async () => {
    const connected = await connect();
    expect(connected.bot).toEqual({ id: 555, username: 'nyff_hr_bot', name: 'NYFF HR' });
    expect(JSON.stringify(connected)).not.toContain(HR_TOKEN);
    const names = new Map((await ds.manager.find(Branch)).map((b) => [b.id, b.name]));
    for (const id of [C, Y]) {
      const { config } = await sync(id);
      expect(config).toEqual({
        bot: { token: HR_TOKEN, username: 'nyff_hr_bot' },
        language: 'uz',
        eventMode: 'all',
        branchName: names.get(id),
        managers: [],
      });
    }
    // kalitsiz yoki noto'g'ri kalit bilan — token berilmaydi
    await http().post('/api/hr/bot/sync').send({ done: [] }).expect(401);
    await http().post('/api/hr/bot/sync').set('X-Hr-Key', `${C}.notogri`).send({ done: [] }).expect(401);
    await http().get('/api/telegram/hr').expect(401);
    // filial endi aloqada
    const s = await status();
    expect(s.branches.find((b) => b.id === C)).toMatchObject({
      botSeenAt: expect.any(String),
      hrSeenAt: expect.any(String),
    });
  });

  it("o'zgarmagan sozlama qayta yuborilmaydi (`revision`); til, rejim yoki rahbar o'zgarsa — yuboriladi", async () => {
    await connect();
    const first = await sync(C);
    expect((await sync(C, { revision: first.revision })).config).toBeUndefined();
    await http()
      .patch('/api/telegram/hr/settings')
      .set(auth)
      .send({ language: 'ru', eventMode: 'daily' })
      .expect(200);
    const second = await sync(C, { revision: first.revision });
    expect(second.config).toMatchObject({ language: 'ru', eventMode: 'daily' });
    await http().patch('/api/telegram/hr/settings').set(auth).send({ eventMode: 'check' }).expect(200);
    expect((await sync(C)).config).toMatchObject({ language: 'ru', eventMode: 'check' });
    await http().patch('/api/telegram/hr/settings').set(auth).send({ eventMode: 'first' }).expect(400);
    await http().patch('/api/telegram/hr/settings').set(auth).send({ language: 'en' }).expect(400);
    await say(BOSS, `/start ${code((await status()).link)}`);
    expect((await sync(C, { revision: second.revision })).config).toMatchObject({ managers: [BOSS] });
  });

  it('umumiy havola — hamma filial, filial havolasi — faqat shu filial', async () => {
    const s = await connect();
    await say(BOSS, `/start ${code(s.link)}`);
    expect(telegram.last(BOSS)).toContain('hamma filial');
    await say(MANAGER, `/start ${code(branchLink(s, Y))}`);
    expect(telegram.last(MANAGER)).toContain(s.branches.find((b) => b.id === Y)!.name);

    expect((await sync(C)).config!.managers).toEqual([BOSS]);
    expect((await sync(Y)).config!.managers).toEqual([BOSS, MANAGER]);
    expect((await status()).managers).toMatchObject([
      { chatId: BOSS, branchId: null, name: 'Ali Aliyev', username: 'user1001' },
      { chatId: MANAGER, branchId: Y },
    ]);

    // qayta bosish — takror yozilmaydi; ikkinchi filial qo'shiladi; umumiysi hammasining o'rniga
    await say(MANAGER, `/start ${code(branchLink(s, Y))}`);
    expect(telegram.last(MANAGER)).toContain('allaqachon');
    await say(MANAGER, `/start ${code(branchLink(s, C))}`);
    expect(await ds.manager.countBy(HrBotManager, { chatId: MANAGER })).toBe(2);
    await say(MANAGER, `/start ${code(s.link)}`);
    expect(await ds.manager.findBy(HrBotManager, { chatId: MANAGER })).toMatchObject([{ branchId: null }]);
    await say(MANAGER, `/start ${code(branchLink(s, C))}`);
    expect(telegram.last(MANAGER)).toContain('hamma filial');
    expect(await ds.manager.countBy(HrBotManager, { chatId: MANAGER })).toBe(1);
  });

  it("havola yangilansa eskisi ishlamaydi, ulangan rahbar qoladi; boshqa filial havolasi o'zgarmaydi", async () => {
    const s = await connect();
    await say(BOSS, `/start ${code(s.link)}`);
    const renewed: HrBotStatus = (await http().post('/api/telegram/hr/link').set(auth).send({}).expect(200))
      .body;
    expect(renewed.link).not.toBe(s.link);
    expect(branchLink(renewed, C)).toBe(branchLink(s, C));
    await say(MANAGER, `/start ${code(s.link)}`);
    expect(telegram.last(MANAGER)).toContain("Havola noto'g'ri");
    expect(renewed.managers).toHaveLength(1);
    const branchRenewed: HrBotStatus = (
      await http().post('/api/telegram/hr/link').set(auth).send({ branchId: C }).expect(200)
    ).body;
    expect(branchLink(branchRenewed, C)).not.toBe(branchLink(s, C));
    expect(branchRenewed.link).toBe(renewed.link);
    await http().post('/api/telegram/hr/link').set(auth).send({ branchId: 'br_yoq' }).expect(404);
  });

  it("xodim havolasi — faqat o'z filialiga uzatiladi, bajarilgach o'chadi; filial aloqada bo'lmasa — «kuting»", async () => {
    await connect();
    await say(WORKER, `/start S-${C}-${STAFF_CODE}`);
    expect(telegram.last(WORKER)).toContain("So'rovingiz qabul qilindi");
    expect((await sync(Y)).requests).toEqual([]);
    const { requests } = await sync(C);
    expect(requests).toEqual([
      {
        id: expect.any(Number),
        kind: 'start',
        chatId: WORKER,
        token: STAFF_CODE,
        name: 'Ali Aliyev @user3003',
      },
    ]);
    // tasdiqlanmaguncha qayta beriladi (filial javobni olmay qolgan bo'lishi mumkin), boshqa filial tasdiqlay olmaydi
    expect((await sync(C)).requests).toHaveLength(1);
    await sync(Y, { done: [requests[0].id] });
    expect((await sync(C)).requests).toHaveLength(1);
    expect((await sync(C, { done: [requests[0].id] })).requests).toEqual([]);

    // endi aloqada — javobni filialning o'zi yozadi, markaz jim
    telegram.sent = [];
    await say(WORKER, `/start S-${C}-${STAFF_CODE}`);
    expect(telegram.last(WORKER)).toBeUndefined();
    expect((await sync(C)).requests).toHaveLength(1);
  });

  it("noto'g'ri havolalar: eski shakl, noma'lum filial, HR'i ulanmagan filial, kodsiz /start", async () => {
    await connect();
    await ds.manager.delete(Setting, { key: `hr_key:${Y}` });
    for (const bad of [
      `S-${STAFF_CODE}`,
      `M-${STAFF_CODE}xx`,
      `S-br_yoq-${STAFF_CODE}`,
      `S-${Y}-${STAFF_CODE}`,
      'boshqa',
    ]) {
      await say(WORKER, `/start ${bad}`);
      expect(telegram.last(WORKER)).toContain("Havola noto'g'ri");
    }
    expect(await ds.manager.count(HrBotRequest)).toBe(0);
    await say(WORKER, '/start');
    expect(telegram.last(WORKER)).toContain('Bu bot filiallardagi');
    await say(WORKER, 'salom');
    expect(telegram.last(WORKER)).toContain('Bu bot filiallardagi');
  });

  it("/stop va botni bloklash: rahbar o'chadi, hamma filialga `stop` boradi; Start → Stop → Start tartibi saqlanadi", async () => {
    const s = await connect();
    await sync(C);
    await say(BOSS, `/start ${code(s.link)}`);
    await say(BOSS, '/stop');
    expect(telegram.last(BOSS)).toContain('bekor qilindi');
    expect((await sync(C)).config!.managers).toEqual([]);
    for (const id of [C, Y])
      expect((await sync(id)).requests).toMatchObject([{ kind: 'stop', chatId: BOSS }]);

    for (const text of [`/start S-${C}-${STAFF_CODE}`, '/stop', `/start S-${C}-${STAFF_CODE}`])
      await say(WORKER, text);
    const mine = (await sync(C)).requests
      .filter((r) => r.kind !== 'notice' && r.chatId === WORKER)
      .map((r) => r.kind);
    expect(mine).toEqual(['stop', 'start']);

    await say(MANAGER, `/start ${code(s.link)}`);
    await bot.handleUpdate(HR_TOKEN, blockedUpdate(MANAGER));
    expect(await ds.manager.countBy(HrBotManager, { chatId: MANAGER })).toBe(0);
    expect((await sync(Y)).requests.filter((r) => r.kind !== 'notice' && r.chatId === MANAGER)).toMatchObject(
      [{ kind: 'stop' }],
    );
  });

  it("guruh: rahbar havolasi kodi bilan ulanadi, boshqa suhbatga aralashmaydi, xodim havolasi — yo'q", async () => {
    const s = await connect();
    const group = '-100500';
    const inGroup = (text: string) => bot.handleUpdate(HR_TOKEN, message(group, text, 'supergroup'));
    await inGroup('bugun kim keldi?');
    await inGroup('/start');
    expect(telegram.last(group)).toBeUndefined();
    await inGroup(`/start@nyff_hr_bot ${code(s.link)}`);
    expect((await status()).managers).toMatchObject([
      { chatId: group, name: 'NYFF rahbarlar', username: null },
    ]);
    await inGroup(`/start S-${C}-${STAFF_CODE}`);
    expect(await ds.manager.count(HrBotRequest)).toBe(0);

    // boshqa botga aytilgani — e'tiborsiz
    await inGroup('/stop@boshqa_bot');
    expect((await status()).managers).toHaveLength(1);
    // guruh supergruppaga aylandi — yangi raqami bilan qoladi
    await bot.handleUpdate(HR_TOKEN, {
      update_id: 2,
      message: {
        message_id: 2,
        date: 0,
        chat: { id: Number(group), type: 'group', title: 'NYFF rahbarlar' },
        migrate_to_chat_id: -100777,
      },
    });
    expect((await sync(C)).config!.managers).toEqual(['-100777']);
    await bot.handleUpdate(HR_TOKEN, message('-100777', '/stop@NYFF_hr_bot', 'supergroup'));
    expect((await status()).managers).toEqual([]);
  });

  it("to'lov xabari: bot o'chirilsa ham filialga yetadi, 30 kundan eskisi — yo'q", async () => {
    await connect();
    const text = { uz: "To'lov", ru: 'Выплата' };
    const notice = { branchId: C, uid: '00000000-0000-4000-8000-000000000001', managers: true, text };
    await bot.notify([notice], new Date(Date.now() - HR_BOT_REQUEST_TTL_MS - 60_000));
    expect((await sync(C)).requests).toEqual([]);
    await bot.notify([notice]);
    expect(await ds.manager.count(HrBotRequest)).toBe(1);
    await say(WORKER, `/start S-${C}-${STAFF_CODE}`);
    await http().delete('/api/telegram/hr/token').set(auth).expect(204);
    expect((await sync(C)).requests).toMatchObject([{ kind: 'notice', managers: true, text }]);
  });

  it("begona odam navbatni to'ldira olmaydi (chatdan 20 ta); eskirgan so'rovlar o'chadi", async () => {
    await connect();
    for (let i = 0; i < 25; i++) await say(WORKER, `/start S-${C}-kod_${String(i).padStart(8, '0')}`);
    expect(await ds.manager.countBy(HrBotRequest, { chatId: WORKER })).toBe(20);
    await say(BOSS, `/start S-${C}-${STAFF_CODE}`, new Date(Date.now() + HR_BOT_REQUEST_TTL_MS + 60_000));
    expect(await ds.manager.find(HrBotRequest)).toMatchObject([{ chatId: BOSS }]);
  });

  it('rahbarni uzish, sinov xabari (bloklagan — sanalmaydi)', async () => {
    const s = await connect();
    for (const chat of [BOSS, MANAGER]) await say(chat, `/start ${code(s.link)}`);
    telegram.blocked.add(MANAGER);
    expect((await http().post('/api/telegram/hr/test').set(auth).expect(200)).body).toEqual({ sent: 1 });
    const { managers } = await status();
    await http().delete(`/api/telegram/hr/managers/${managers[0].id}`).set(auth).expect(204);
    expect(telegram.last(BOSS)).toContain('uzdi');
    await http().delete(`/api/telegram/hr/managers/${managers[0].id}`).set(auth).expect(404);
    expect((await sync(C)).config!.managers).toEqual([MANAGER]);
  });

  it('bitta bot ikki vazifaga ulanmaydi (ikki tomonga ham)', async () => {
    await http().put('/api/telegram/token').set(auth).send({ token: MAIN_TOKEN }).expect(200);
    const taken = await http()
      .put('/api/telegram/hr/token')
      .set(auth)
      .send({ token: MAIN_TOKEN })
      .expect(409);
    expect(taken.body.code).toBe('telegram_bot_taken');
    await connect();
    for (const path of ['/api/telegram/token', '/api/telegram/stock/token']) {
      expect((await http().put(path).set(auth).send({ token: HR_TOKEN }).expect(409)).body.code).toBe(
        'telegram_bot_taken',
      );
    }
    expect(
      (await http().put('/api/telegram/hr/token').set(auth).send({ token: 'xato' }).expect(400)).body.code,
    ).toBe('telegram_token_invalid');
  });

  it("boshqa bot ulansa yoki o'chirilsa — rahbarlar, havolalar va so'rovlar tozalanadi; o'sha bot — qoladi", async () => {
    const s = await connect();
    await say(BOSS, `/start ${code(s.link)}`);
    await say(WORKER, `/start S-${C}-${STAFF_CODE}`);
    expect(await connect()).toMatchObject({ link: s.link, managers: [{ chatId: BOSS }] });
    const other: HrBotStatus = (
      await http().put('/api/telegram/hr/token').set(auth).send({ token: HR_TOKEN_2 }).expect(200)
    ).body;
    expect(other.managers).toEqual([]);
    expect(code(other.link)).not.toBe(code(s.link));
    expect(await sync(C)).toMatchObject({ config: { bot: { token: HR_TOKEN_2 } }, requests: [] });
    await http().delete('/api/telegram/hr/token').set(auth).expect(204);
    expect((await sync(C)).config).toMatchObject({ bot: null, managers: [] });
    expect(await ds.manager.countBy(Setting, { key: Like('telegram_hr_link:%') })).toBe(0);
  });

  it("filial o'chirilsa — havolasi va shu filial rahbarlari ham", async () => {
    await connect();
    const branch = await app
      .get(BranchesService)
      .create({ name: 'Yangi', address: '', phone: '', active: true } as never);
    const s = await status();
    await say(MANAGER, `/start ${code(branchLink(s, branch.id))}`);
    expect(await ds.manager.countBy(HrBotManager, { branchId: branch.id })).toBe(1);
    await http().delete(`/api/branches/${branch.id}`).set(auth).expect(204);
    expect(await ds.manager.countBy(HrBotManager, { chatId: MANAGER })).toBe(0);
    expect(await ds.manager.countBy(Setting, { key: `telegram_hr_link:${branch.id}` })).toBe(0);
  });
});
