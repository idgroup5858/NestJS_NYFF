import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { Setting } from '../src/database/setting.entity';
import { ShiftsService } from '../src/shifts/shifts.service';
import type { TgUpdate } from '../src/telegram/telegram.api';
import { TelegramApi } from '../src/telegram/telegram.api';
import { TelegramChat } from '../src/telegram/telegram-chat.entity';
import { TelegramService } from '../src/telegram/telegram.service';
import { StockItem } from '../src/warehouse/stock-item.entity';
import { StockService } from '../src/warehouse/stock.service';
import { WarehouseService } from '../src/warehouse/warehouse.service';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN, BRANCH_CHILONZOR as C, WAREHOUSE_CENTRAL as CENTRAL } from './fixtures/demo-data';
import { actor, createTestApp, expectCode } from './test-app';

/**
 * Ikkinchi bot — "ombor boti" (2026-11-25): yangi kirim va "kam qoldi" xabarlari unga, asosiy botga — faqat smena
 * hisoboti (va AI, FaceID, zaxira). Ombor boti ulanmagan bo'lsa — hammasi asosiy botga (avvalgidek). Telegram — soxta.
 */

const MAIN_TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
const STOCK_TOKEN = '987654321:AAFfOtherBotTokenForTestsOnly_0123456';
const BOTS: Record<string, { id: number; username: string }> = {
  [MAIN_TOKEN]: { id: 777, username: 'nyff_test_bot' },
  [STOCK_TOKEN]: { id: 888, username: 'nyff_ombor_bot' },
};

class FakeTelegram {
  sent: { token: string; method: string; params: Record<string, unknown> }[] = [];

  async call<T>(token: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (method === 'getMe') return { ...BOTS[token], is_bot: true, first_name: 'NYFF' } as T;
    this.sent.push({ token, method, params });
    return true as T;
  }

  /** [token] botidan [chatId] ga ketgan matnlar */
  texts(token: string, chatId: string): string[] {
    return this.sent
      .filter((s) => s.token === token && s.method === 'sendMessage' && s.params.chat_id === chatId)
      .map((s) => String(s.params.text));
  }
}

const now = new Date('2026-11-25T12:00:00');
const WC = 'wh_chilonzor';
/** direktor ikkala botga ulangan — shaxsiy chatda chat id ikkalasida bir xil */
const ADMIN_CHAT = '1001';
const cashier = actor('usr_cashier_c1', 'cashier', C);
const admin = actor('usr_admin', 'admin');
const BOT_KEYS = ['telegram_bot_token', 'telegram_bot', 'telegram_stock_bot_token', 'telegram_stock_bot'];

const startMessage = (chatId: string, text: string): TgUpdate => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: Number(chatId), type: 'private' },
    from: { id: Number(chatId), is_bot: false, first_name: 'Direktor', username: 'boss' },
    text,
  },
});

describe('ombor boti — Telegram', () => {
  let app: INestApplication;
  let ds: DataSource;
  let service: TelegramService;
  let warehouse: WarehouseService;
  const telegram = new FakeTelegram();
  const http = () => request(app.getHttpServer());
  let adminToken = '';

  const mainTexts = () => telegram.texts(MAIN_TOKEN, ADMIN_CHAT);
  const stockTexts = () => telegram.texts(STOCK_TOKEN, ADMIN_CHAT);
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
  const purchase = () =>
    warehouse.createPurchase({ warehouseId: CENTRAL, items: [{ ingredientId: 'tomato', qty: 2, price: 15000 }] }, 'usr_supplier', now);
  /** Chilonzor omborida ketchup chegaradan tushadi (1850 → 1650, chegara 1800) */
  const dropKetchup = async () => {
    await ds.manager.update(StockItem, { warehouseId: WC, ingredientId: 'ketchup' }, { qty: 1850, minQty: 1800 });
    await ds.transaction((em) =>
      app.get(StockService).applyDeltas(em, WC, [{ ingredientId: 'ketchup', qty: -200 }], 'sale', 'ord_x', now),
    );
  };
  const closeShift = async () => {
    const shifts = app.get(ShiftsService);
    const shift = await shifts.openOrResume(cashier.id, C, now);
    await shifts.close(shift.id, now, cashier);
  };
  const isPurchase = (text: string) => text.startsWith('📦');
  const isLowStock = (text: string) => text.startsWith('⚠️');
  const isShift = (text: string) => text.startsWith('Smena yopildi');

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(TelegramApi).useValue(telegram));
    ds = app.get(DataSource);
    service = app.get(TelegramService);
    warehouse = app.get(WarehouseService);
  });

  beforeEach(async () => {
    await seedDemo(app, { activity: false }, now);
    await ds.manager.delete(Setting, { key: In(BOT_KEYS) });
    adminToken = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body.token;
    // asosiy bot ulangan, direktor chati unga bog'langan
    await service.connect(MAIN_TOKEN, admin);
    await ds.manager.insert(TelegramChat, { bot: 'main', chatId: ADMIN_CHAT, userId: 'usr_admin', username: null, name: 'Direktor', linkedAt: now });
    telegram.sent = [];
  });

  afterAll(async () => {
    await ds.manager.delete(Setting, { key: In(BOT_KEYS) });
    await app.close();
  });

  it("ombor boti ulanmagan — kirim, kam qoldi va smena hisoboti asosiy botga (avvalgidek)", async () => {
    await purchase();
    await dropKetchup();
    await closeShift();
    await until(() => mainTexts().some(isShift) && mainTexts().some(isLowStock) && mainTexts().some(isPurchase));
    expect(mainTexts().filter(isPurchase)).toHaveLength(1);
    expect(mainTexts().filter(isLowStock)).toHaveLength(1);
    expect(mainTexts().filter(isShift)).toHaveLength(1);
  });

  it("start link bilan ulanadi (o'sha chat id — asosiy botda ham qoladi); savolga — «faqat xabar beradi»", async () => {
    const status = await service.connect(STOCK_TOKEN, admin, 'stock');
    expect(status).toMatchObject({ bot: { id: 888, username: 'nyff_ombor_bot' }, chats: [] });
    expect(status.link).toMatch(/^https:\/\/t\.me\/nyff_ombor_bot\?start=[\w-]+$/);
    // asosiy botning linki boshqa — ombor botida ishlamaydi
    const mainLink = (await service.status(admin)).link!;
    expect(mainLink.split('start=')[1]).not.toBe(status.link!.split('start=')[1]);
    await service.handleUpdate(STOCK_TOKEN, startMessage(ADMIN_CHAT, `/start ${mainLink.split('start=')[1]}`), 'stock');
    expect(await ds.manager.countBy(TelegramChat, { bot: 'stock' })).toBe(0);

    await service.handleUpdate(STOCK_TOKEN, startMessage(ADMIN_CHAT, `/start ${status.link!.split('start=')[1]}`), 'stock');
    expect(stockTexts().at(-1)).toContain('Ulandingiz, Admin Adminov!');
    expect((await service.status(admin, 'stock')).chats).toMatchObject([{ chatId: ADMIN_CHAT, userId: 'usr_admin' }]);
    expect((await service.status(admin)).chats).toMatchObject([{ chatId: ADMIN_CHAT }]);

    await service.handleUpdate(STOCK_TOKEN, startMessage(ADMIN_CHAT, 'Bugungi tushum qancha?'), 'stock');
    expect(stockTexts().at(-1)).toBe(
      'Bu bot faqat xabar beradi: yangi kirim va filiallarda kam qolgan mahsulotlar. Savollar va smena hisobotlari — @nyff_test_bot da.',
    );
    // ulanmagan chat — rad
    await service.handleUpdate(STOCK_TOKEN, startMessage('5005', 'salom'), 'stock');
    expect(telegram.texts(STOCK_TOKEN, '5005').at(-1)).toContain('rahbariyati uchun');
  });

  it("ombor boti ulangan — kirim va kam qoldi faqat unga, smena hisoboti faqat asosiy botga; uzilsa — yana asosiyga", async () => {
    await service.connect(STOCK_TOKEN, admin, 'stock');
    await ds.manager.insert(TelegramChat, { bot: 'stock', chatId: ADMIN_CHAT, userId: 'usr_admin', username: null, name: 'Direktor', linkedAt: now });
    telegram.sent = [];

    await purchase();
    await dropKetchup();
    await closeShift();
    await until(() => mainTexts().some(isShift) && stockTexts().some(isLowStock) && stockTexts().some(isPurchase));
    await settle();
    expect(stockTexts().filter(isPurchase)).toHaveLength(1);
    expect(stockTexts().filter(isLowStock)).toHaveLength(1);
    expect(stockTexts().filter(isShift)).toEqual([]);
    expect(mainTexts().filter(isShift)).toHaveLength(1);
    expect(mainTexts().filter((text) => isPurchase(text) || isLowStock(text))).toEqual([]);

    // ombor boti o'chirildi — chatlari ham; xabarlar yana asosiy botga
    await http().delete('/api/telegram/stock/token').set({ Authorization: `Bearer ${adminToken}` }).expect(204);
    expect(await ds.manager.countBy(TelegramChat, { bot: 'stock' })).toBe(0);
    expect(await ds.manager.countBy(TelegramChat, { bot: 'main' })).toBe(1);
    telegram.sent = [];
    await purchase();
    await until(() => mainTexts().some(isPurchase));
    expect(mainTexts().filter(isPurchase)).toHaveLength(1);
  });

  it("HTTP: ombor boti holati alohida; asosiy botning tokeni — telegram_bot_taken; uzish — faqat o'z chati", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    expect((await http().get('/api/telegram/stock').set(auth).expect(200)).body).toEqual({ bot: null, running: false, link: null, chats: [] });
    const taken = await http().put('/api/telegram/stock/token').set(auth).send({ token: MAIN_TOKEN }).expect(409);
    expect(taken.body.code).toBe('telegram_bot_taken');
    await expectCode('telegram_not_connected', () => service.regenerateLink(admin, 'stock'));

    const connected = await http().put('/api/telegram/stock/token').set(auth).send({ token: STOCK_TOKEN }).expect(200);
    expect(connected.body.bot).toEqual({ id: 888, username: 'nyff_ombor_bot', name: 'NYFF' });
    // ombor botiga buyruqlar menyusi qo'yilmaydi
    expect(telegram.sent.filter((s) => s.token === STOCK_TOKEN).map((s) => s.method)).toEqual(['deleteMyCommands']);
    const taken2 = await http().put('/api/telegram/token').set(auth).send({ token: STOCK_TOKEN }).expect(409);
    expect(taken2.body.code).toBe('telegram_bot_taken');

    const relinked = await http().post('/api/telegram/stock/link').set(auth).expect(200);
    expect(relinked.body.link).not.toBe(connected.body.link);

    await ds.manager.insert(TelegramChat, { bot: 'stock', chatId: ADMIN_CHAT, userId: 'usr_admin', username: null, name: 'Direktor', linkedAt: now });
    await http().delete(`/api/telegram/stock/chats/${ADMIN_CHAT}`).set(auth).expect(204);
    expect(await ds.manager.countBy(TelegramChat, { bot: 'stock' })).toBe(0);
    expect(await ds.manager.countBy(TelegramChat, { bot: 'main', chatId: ADMIN_CHAT })).toBe(1);
    expect(telegram.texts(STOCK_TOKEN, ADMIN_CHAT).at(-1)).toContain('uzildi');
    await http().delete(`/api/telegram/stock/chats/${ADMIN_CHAT}`).set(auth).expect(404);
  });
});
