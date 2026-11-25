import { HttpException, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Like } from 'typeorm';
import { telegramChat, AiService } from '../ai/ai.service';
import { waitingText } from '../ai/waiting';
import { BOT_COMMANDS, COMMANDS_HELP, parseCommand } from './commands';
import { AuthService, toAuthUser } from '../auth/auth.service';
import type { AuthUser } from '../auth/auth.types';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { newSecret } from '../common/ids';
import { Setting } from '../database/setting.entity';
import type { FaceIdRequest, FaceIdRequestMessage } from '../faceid/faceid-request.entity';
import { FaceIdService } from '../faceid/faceid.service';
import { ShiftEvents, type ShiftClosed } from '../shifts/shift-events';
import { fullName, User } from '../users/user.entity';
import { LowStockEvents, type LowStockCrossing } from '../warehouse/low-stock-events';
import { PurchaseEvents } from '../warehouse/purchase-events';
import type { Purchase } from '../warehouse/purchase.entity';
import { faceIdCallback, faceIdOutcomeLine, faceIdRequestText, parseFaceIdCallback } from './faceid-text';
import { loadCrossedLowStock, lowStockAlertText } from './low-stock';
import { loadPurchaseNotice, purchaseNoticeText } from './purchase-text';
import { loadShiftReport, shiftReportText } from './shift-report';
import { type BotSlot, BOT_SLOTS, TelegramChat } from './telegram-chat.entity';
import {
  splitMessage,
  TelegramApi,
  TelegramApiError,
  type TgCallbackQuery,
  type TgMessage,
  type TgUpdate,
  type TgUser,
  type TgVoice,
} from './telegram.api';

/** `settings` kalitlari (har bot uchun): bot tokeni, bot ma'lumoti (JSON) va har adminning start link kodi (prefiks). */
const KEYS: Record<BotSlot, { token: string; bot: string; link: string }> = {
  main: { token: 'telegram_bot_token', bot: 'telegram_bot', link: 'telegram_link:' },
  stock: { token: 'telegram_stock_bot_token', bot: 'telegram_stock_bot', link: 'telegram_stock_link:' },
};
const OTHER: Record<BotSlot, BotSlot> = { main: 'stock', stock: 'main' };
const BOT_TITLE: Record<BotSlot, string> = { main: 'Asosiy bot', stock: 'Ombor boti' };

/** `/start`, `/start <kod>` (guruhda — `/start@bot`). */
const START = /^\/start(?:@\w+)?(?:\s+(\S+))?$/;

/** BotFather tokeni: `123456789:AA...`. URL'ga qo'yiladi — boshqa belgilar o'tkazilmaydi. */
const TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,50}$/;

export interface BotInfo {
  id: number;
  username: string;
  name: string;
}

export interface TelegramChatView {
  chatId: string;
  userId: string;
  userName: string;
  username: string | null;
  name: string;
  linkedAt: Date;
}

export interface TelegramStatus {
  /** `null` — token kiritilmagan */
  bot: BotInfo | null;
  /** server botni tinglayaptimi (polling) */
  running: boolean;
  /** shu adminning start linki — bosgan Telegram chati unga bog'lanadi */
  link: string | null;
  chats: TelegramChatView[];
}

const TEXT = {
  denied:
    "Bu bot New York Fast Food rahbariyati uchun. Ulanish uchun admin paneldagi «AI → Telegram» bo'limidagi linkni oching.",
  badLink: "Link noto'g'ri yoki yangilangan. Admin paneldagi «AI → Telegram» bo'limidan yangi linkni oching.",
  linked: (name: string) =>
    `Ulandingiz, ${name}! Endi savolingizni yozing, masalan:\n` +
    "• Bugungi tushum qancha?\n• Shu haftada yetkazishdan qancha tushdi?\n• Qaysi mahsulotlar kam qoldi?\n" +
    "• Hozir qaysi filiallar ishlayapti?\n\nTez savollar — pastdagi «Menu» tugmasida (/tushum, /qoldiq, /filiallar…). " +
    'Yangi suhbat — /new',
  already: (name: string) => `Siz ${name} sifatida ulangansiz. Savolingizni yozing. Yangi suhbat — /new`,
  stockLinked: (name: string) =>
    `Ulandingiz, ${name}! Bu botga yangi kirimlar va filiallarda kam qolgan mahsulotlar haqida xabar keladi.`,
  stockAlready: (name: string) =>
    `Siz ${name} sifatida ulangansiz. Bu botga yangi kirim va kam qolgan mahsulotlar haqida xabar keladi.`,
  /** ombor botiga savol yozildi — u faqat xabar beradi */
  stockOnly: (mainBot: string | null) =>
    'Bu bot faqat xabar beradi: yangi kirim va filiallarda kam qolgan mahsulotlar.' +
    (mainBot ? ` Savollar va smena hisobotlari — @${mainBot} da.` : ''),
  notConfigured: "AI sozlanmagan — serverning .env faylida GEMINI_API_KEY yo'q.",
  failed: "Hozir javob bera olmadim — birozdan keyin qayta urinib ko'ring.",
  unlinked: "Bu chat NYFF tizimidan uzildi. Qayta ulanish uchun admin paneldagi linkni oching.",
  /** ovozli xabar uzun (direktor bergan ibora) */
  voiceTooLong: "Og'aaa, shuncha narsani nedan bilaman man, oddiyroq savol so'rivaring…",
  voiceUnclear: "Ovozni tushunolmadim — qaytadan yuboring yoki yozib yuboring.",
  passwordAsk: 'Admin panel uchun yangi parolni yozing (kamida 8 belgi). Bekor qilish — /bekor',
  passwordInvalid: "Parol 8 tadan 64 tagacha belgi bo'lishi kerak — qaytadan yozing. Bekor qilish — /bekor",
  passwordCancelled: "Parol o'zgarmadi.",
  passwordChanged: (email: string | null) =>
    `Parol o'zgartirildi. Admin panelga kirish: ${email ?? 'emailingiz'} va yangi parol.\n` +
    "Xavfsizlik uchun parol yozilgan xabar chatdan o'chirildi.",
};

/** Ovozli savol chegarasi — uzunrog'iga javob yo'q (so'rov va vaqt tejaladi). */
export const VOICE_MAX_SECONDS = 20;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * Telegram botlar — ikkita, har biri o'z tokeni, start linklari va chatlari bilan. Admin tokenni kiritadi, server botni
 * long polling bilan tinglaydi (webhook ochiq HTTPS manzil talab qiladi — server lokal). Start link
 * (`t.me/<bot>?start=<kod>`) bosilgan chat shu adminga bog'lanadi; boshqa chatlarga rad matni. Har xabarda xodim bazadan
 * olinadi — bloklansa / admin bo'lmasa darhol rad.
 * - **Asosiy bot** (`main`): AI savollar, smena yopilganda hisobot (filial omborida kam qolganlar bilan), FaceID
 *   ruxsati, zaxira nusxa.
 * - **Ombor boti** (`stock`): filial omborida mahsulot chegaradan tushsa — darhol ogohlantirish, yangi kirim kiritilsa —
 *   "Yangi kirim" (nima, qancha, narxi). Savollarga javob bermaydi. Ulanmagan bo'lsa — bu xabarlar asosiy botga.
 * `TELEGRAM=off` — polling o'chiq (testlar).
 */
@Injectable()
export class TelegramService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Telegram');
  private readonly polling = new Map<BotSlot, { abort: AbortController; done: Promise<void> }>();
  /** har chat xabarlari navbat bilan — tarix tartibi buzilmasin */
  private readonly queues = new Map<string, Promise<void>>();
  /** `/parol` bosilgan chatlar — keyingi matn yangi parol (AI'ga ketmaydi); server qayta ishga tushsa unutiladi */
  private readonly awaitingPassword = new Set<string>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly api: TelegramApi,
    private readonly ai: AiService,
    private readonly auth: AuthService,
    private readonly faceId: FaceIdService,
    shiftEvents: ShiftEvents,
    lowStock: LowStockEvents,
    purchaseEvents: PurchaseEvents,
  ) {
    shiftEvents.onClosed((event) => void this.sendShiftReport(event));
    lowStock.onLow((crossings) => void this.sendLowStock(crossings));
    purchaseEvents.onCreated((purchase) => void this.sendPurchase(purchase));
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.TELEGRAM === 'off') return;
    for (const slot of BOT_SLOTS) {
      const token = await this.setting(KEYS[slot].token);
      if (!token) continue;
      // buyruqlar ro'yxati o'zgargan bo'lishi mumkin — har ishga tushishda yangilanadi (kutilmaydi)
      if (slot === 'main') void this.registerCommands(slot, token);
      this.startPolling(slot, token);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(BOT_SLOTS.map((slot) => this.stopPolling(slot)));
  }

  // ───────────────────────── admin panel ─────────────────────────

  async status(user: AuthUser, slot: BotSlot = 'main'): Promise<TelegramStatus> {
    const bot = await this.bot(slot);
    const chats = await this.dataSource.manager.find(TelegramChat, { where: { bot: slot }, order: { linkedAt: 'ASC' } });
    const users = chats.length
      ? await this.dataSource.manager.find(User, { where: { id: In(chats.map((c) => c.userId)) } })
      : [];
    const userName = new Map(users.map((u) => [u.id, fullName(u)]));
    return {
      bot,
      running: this.polling.has(slot),
      link: bot ? `https://t.me/${bot.username}?start=${await this.linkCode(user.id, slot)}` : null,
      chats: chats.map((c) => ({
        chatId: c.chatId,
        userId: c.userId,
        userName: userName.get(c.userId) ?? c.userId,
        username: c.username,
        name: c.name,
        linkedAt: c.linkedAt,
      })),
    };
  }

  /**
   * Token tekshiriladi (`getMe`) va saqlanadi, bot qayta ishga tushadi. Boshqa bot bo'lsa — eski chatlar o'chadi. Ikkinchi
   * botga ulangan bot — `telegram_bot_taken` (bitta botni ikki joyda tinglab bo'lmaydi).
   */
  async connect(token: string, user: AuthUser, slot: BotSlot = 'main'): Promise<TelegramStatus> {
    const clean = token.trim();
    if (!TOKEN_PATTERN.test(clean)) fail('telegram_token_invalid');
    let me: TgUser;
    try {
      me = await this.api.call<TgUser>(clean, 'getMe');
    } catch (error) {
      if (error instanceof TelegramApiError && error.status >= 400 && error.status < 500) fail('telegram_token_invalid');
      this.logger.warn(`getMe: ${(error as Error).message}`);
      fail('telegram_unreachable');
    }
    const bot: BotInfo = { id: me.id, username: me.username ?? '', name: me.first_name };
    if ((await this.bot(OTHER[slot]))?.id === bot.id) fail('telegram_bot_taken');
    const previous = await this.bot(slot);
    const keys = KEYS[slot];
    await this.dataSource.transaction(async (em) => {
      if (previous && previous.id !== bot.id) await this.forgetChats(em, slot);
      await em.upsert(Setting, [{ key: keys.token, value: clean }, { key: keys.bot, value: JSON.stringify(bot) }], ['key']);
    });
    await this.registerCommands(slot, clean);
    await this.stopPolling(slot);
    this.startPolling(slot, clean);
    return this.status(user, slot);
  }

  /** Botni o'chirish: token, ulangan chatlar va start linklar o'chadi. */
  async disconnect(slot: BotSlot = 'main'): Promise<void> {
    await this.stopPolling(slot);
    await this.dataSource.transaction(async (em) => {
      await em.delete(Setting, { key: In([KEYS[slot].token, KEYS[slot].bot]) });
      await this.forgetChats(em, slot);
    });
  }

  /** Yangi start link — eskisi ishlamay qoladi, ulangan chatlar qoladi. */
  async regenerateLink(user: AuthUser, slot: BotSlot = 'main'): Promise<TelegramStatus> {
    if (!(await this.bot(slot))) fail('telegram_not_connected');
    await this.dataSource.manager.upsert(Setting, { key: KEYS[slot].link + user.id, value: newSecret(16) }, ['key']);
    return this.status(user, slot);
  }

  /** Chatni uzish — u endi javob olmaydi (xabar yuboriladi, yetmasa ham uziladi). */
  async unlink(chatId: string, slot: BotSlot = 'main'): Promise<void> {
    const result = await this.dataSource.manager.delete(TelegramChat, { bot: slot, chatId });
    if (!result.affected) fail('not_found', `telegram chat ${chatId}`);
    const token = await this.setting(KEYS[slot].token);
    if (token) await this.send(token, chatId, TEXT.unlinked);
  }

  // ───────────────────────── smena hisoboti ─────────────────────────

  /**
   * Smena yopildi (kassir, admin yoki avtomatik — keyingi kassir kirganda) — hisobot asosiy botdagi admin chatlariga.
   * Smenani yopish (va kirish) bunga kutmaydi: bot
   * ulanmagan, Telegram javob bermasa ham smena yopilaveradi (xato logga).
   */
  private async sendShiftReport({ shiftId, closedBy, auto }: ShiftClosed): Promise<void> {
    try {
      const targets = await this.adminTargets();
      if (!targets) return;
      const text = shiftReportText(await loadShiftReport(this.dataSource.manager, shiftId, closedBy, auto));
      for (const chatId of targets.chatIds) await this.send(targets.token, chatId, text);
    } catch (error) {
      this.logger.error(`Smena hisoboti ${shiftId}: ${(error as Error).message}`);
    }
  }

  // ───────────────────────── kam qoldi ─────────────────────────

  /**
   * Filial omborida mahsulot chegaradan pastga tushdi (sotuv, ko'chirish, offline sync — tranzaksiya tugagach) — darhol
   * ombor botidagi admin chatlariga, har filialga bitta xabar. Markaziy ombor — yo'q. Sotuv botni kutmaydi; bot ulanmagan /
   * Telegram javob bermasa — faqat log.
   */
  private async sendLowStock(crossings: LowStockCrossing[]): Promise<void> {
    try {
      const targets = await this.stockTargets();
      if (!targets) return;
      for (const group of await loadCrossedLowStock(this.dataSource.manager, crossings)) {
        const text = lowStockAlertText(group);
        for (const chatId of targets.chatIds) await this.send(targets.token, chatId, text);
      }
    } catch (error) {
      this.logger.error(`Kam qoldi xabari: ${(error as Error).message}`);
    }
  }

  // ───────────────────────── yangi kirim ─────────────────────────

  /**
   * Kirim saqlandi (ta'minotchi yoki admin, omborga qo'shilgach) — ombor botidagi admin chatlariga: nima, qancha, 1 birlik
   * narxi, qator summasi va kirim summasi. Kirim botni kutmaydi; bot ulanmagan / Telegram javob bermasa — faqat log.
   */
  private async sendPurchase(purchase: Purchase): Promise<void> {
    try {
      const targets = await this.stockTargets();
      if (!targets) return;
      const text = purchaseNoticeText(await loadPurchaseNotice(this.dataSource.manager, purchase));
      for (const chatId of targets.chatIds) await this.send(targets.token, chatId, text);
    } catch (error) {
      this.logger.error(`Kirim xabari ${purchase.id}: ${(error as Error).message}`);
    }
  }

  // ───────────────────────── admin chatlariga (zaxira nusxa) ─────────────────────────

  /** Bot ulangan va kamida bitta admin chati bor — yuborishga arziydi. */
  async hasAdminChats(): Promise<boolean> {
    return (await this.adminTargets()) !== null;
  }

  /** Matn ulangan hamma admin chatlariga (bot ulanmagan bo'lsa — hech narsa). */
  async notifyAdmins(text: string): Promise<void> {
    const targets = await this.adminTargets();
    if (!targets) return;
    for (const chatId of targets.chatIds) await this.send(targets.token, chatId, text);
  }

  /**
   * Fayllar (masalan zaxira nusxa bo'laklari) ulangan hamma admin chatlariga, tartib bilan; har biri `read()` bilan
   * yuborishdan oldin o'qiladi (xotirada bittadan). Natija — hammasini olgan chatlar soni: bitta chat xato bersa (botni
   * bloklagan), qolganlariga baribir ketadi.
   */
  async sendDocuments(documents: { filename: string; caption: string; read: () => Promise<Buffer> }[]): Promise<number> {
    const targets = await this.adminTargets();
    if (!targets) return 0;
    let delivered = 0;
    for (const chatId of targets.chatIds) {
      try {
        for (const document of documents) {
          await this.api.upload(
            targets.token,
            'sendDocument',
            { chat_id: chatId, caption: document.caption },
            {
              field: 'document',
              filename: document.filename,
              contentType: 'application/octet-stream',
              data: await document.read(),
            },
          );
        }
        delivered++;
      } catch (error) {
        this.logger.warn(`sendDocument ${chatId}: ${(error as Error).message}`);
      }
    }
    return delivered;
  }

  // ───────────────────────── FaceID ruxsati ─────────────────────────

  /**
   * Kassir terminaldan o'tolmadi — ulangan hamma admin chatlariga so'rov "Ruxsat berish" / "Rad etish" tugmalari bilan.
   * Natija — yetib borgan xabarlar (qaror qilingach tahrirlanadi); bo'sh — hech biriga yetmadi (bot yo'q / javob yo'q).
   */
  async sendFaceIdRequest(request: FaceIdRequest): Promise<FaceIdRequestMessage[]> {
    const targets = await this.adminTargets();
    if (!targets) return [];
    const text = faceIdRequestText(await this.faceIdInfo(request));
    const reply_markup = {
      inline_keyboard: [
        [
          { text: '✅ Ruxsat berish', callback_data: faceIdCallback(request.id, true) },
          { text: '❌ Rad etish', callback_data: faceIdCallback(request.id, false) },
        ],
      ],
    };
    const messages: FaceIdRequestMessage[] = [];
    for (const chatId of targets.chatIds) {
      try {
        const sent = await this.api.call<TgMessage>(targets.token, 'sendMessage', { chat_id: chatId, text, reply_markup });
        if (typeof sent?.message_id === 'number') messages.push({ chatId, messageId: sent.message_id });
      } catch (error) {
        this.logger.warn(`FaceID so'rovi ${chatId}: ${(error as Error).message}`);
      }
    }
    return messages;
  }

  /**
   * Admin tugmani bosdi: chat faol adminniki bo'lsa — qaror (birinchisi amal qiladi); so'rov xabari hamma chatlarda
   * natija bilan tahrirlanadi (tugmalar olib tashlanadi), bosgan adminga qisqa javob.
   */
  private async handleCallback(token: string, query: TgCallbackQuery): Promise<void> {
    const answer = (text?: string) =>
      this.api.call(token, 'answerCallbackQuery', { callback_query_id: query.id, ...(text && { text }) }).catch(() => {});
    const parsed = parseFaceIdCallback(query.data);
    if (!parsed) return void (await answer());
    const admin = await this.chatUser(String(query.message?.chat.id ?? query.from.id));
    if (!admin) return void (await answer(TEXT.denied));

    const result = await this.faceId.decide(parsed.requestId, parsed.approve, admin.id);
    if (!result) return void (await answer("So'rov topilmadi"));
    const { request, outcome } = result;
    await answer(
      outcome === 'expired'
        ? "So'rov muddati o'tgan"
        : outcome === 'already'
          ? 'Allaqachon hal qilingan'
          : request.status === 'approved'
            ? 'Ruxsat berildi'
            : 'Rad etildi',
    );

    const decider = request.decidedBy ? await this.dataSource.manager.findOneBy(User, { id: request.decidedBy }) : null;
    const line = faceIdOutcomeLine(
      outcome === 'expired' ? 'expired' : request.status === 'approved' ? 'approved' : 'rejected',
      decider ? fullName(decider) : null,
      request.decidedAt,
    );
    const text = `${faceIdRequestText(await this.faceIdInfo(request))}\n\n${line}`;
    for (const { chatId, messageId } of request.messages) {
      // tugmalarsiz (reply_markup berilmasa — olib tashlanadi); "o'zgarmadi" / o'chirilgan xabar — e'tiborsiz
      await this.api.call(token, 'editMessageText', { chat_id: chatId, message_id: messageId, text }).catch(() => {});
    }
  }

  private async faceIdInfo(request: FaceIdRequest) {
    const em = this.dataSource.manager;
    const [branch, cashier] = await Promise.all([
      em.findOneBy(Branch, { id: request.branchId }),
      em.findOneBy(User, { id: request.userId }),
    ]);
    return {
      branchName: branch?.name ?? request.branchId,
      cashierName: cashier ? fullName(cashier) : request.userId,
      action: request.action,
      createdAt: request.createdAt,
    };
  }

  /** Kirim va "kam qoldi" — ombor botiga; u ulanmagan bo'lsa (token yo'q) — asosiy botga, avvalgidek. */
  private async stockTargets(): Promise<{ token: string; chatIds: string[] } | null> {
    return this.adminTargets((await this.setting(KEYS.stock.token)) ? 'stock' : 'main');
  }

  /** Bot tokeni va unga ulangan chatlar — xodimi faol admin bo'lganlari; bot yoki shunday chat yo'q — `null`. */
  private async adminTargets(slot: BotSlot = 'main'): Promise<{ token: string; chatIds: string[] } | null> {
    const token = await this.setting(KEYS[slot].token);
    if (!token) return null;
    const em = this.dataSource.manager;
    const chats = await em.find(TelegramChat, { where: { bot: slot }, order: { linkedAt: 'ASC' } });
    const users = chats.length ? await em.find(User, { where: { id: In(chats.map((c) => c.userId)) } }) : [];
    const admins = new Set(users.filter((u) => u.active && u.role === 'admin').map((u) => u.id));
    const chatIds = chats.filter((c) => admins.has(c.userId)).map((c) => c.chatId);
    return chatIds.length ? { token, chatIds } : null;
  }

  // ───────────────────────── xabarlar ─────────────────────────

  /** Bitta Telegram xabari — matn, ovoz yoki tugma bosilishi (polling va testlar shu yerdan). */
  async handleUpdate(token: string, update: TgUpdate, slot: BotSlot = 'main'): Promise<void> {
    if (slot === 'stock') return this.handleStockUpdate(token, update);
    if (update.callback_query) return this.handleCallback(token, update.callback_query);
    const message = update.message;
    if (!message || message.chat.type !== 'private' || (!message.text && !message.voice)) return;
    const chatId = String(message.chat.id);
    const text = message.text?.trim() ?? '';

    const start = START.exec(text);
    if (start) return this.start(token, message, start[1], 'main');

    const user = await this.chatUser(chatId);
    if (!user) {
      this.awaitingPassword.delete(chatId);
      return this.send(token, chatId, TEXT.denied);
    }

    // `/parol` dan keyingi matn — yangi parol (AI'ga ham, xotiraga ham ketmaydi); buyruq yoki ovoz — bekor qiladi
    const command = parseCommand(text);
    if (this.awaitingPassword.has(chatId)) {
      if (message.text && !text.startsWith('/')) return this.resetPassword(token, message, user);
      this.awaitingPassword.delete(chatId);
      if (command === 'bekor') return this.send(token, chatId, TEXT.passwordCancelled);
    }
    if (message.voice) return this.handleVoice(token, chatId, user, message.voice);

    // "Menu" buyrug'i — tayyor savol; noma'lum buyruq — ro'yxat
    if (command === 'parol') {
      this.awaitingPassword.add(chatId);
      return this.send(token, chatId, TEXT.passwordAsk);
    }
    if (command === 'new') {
      const greeting = await this.ai.newChat(user.id, telegramChat(chatId));
      return this.send(token, chatId, greeting.text);
    }
    let question = text;
    if (command) {
      const known = BOT_COMMANDS.find((c) => c.command === command);
      if (!known?.question) return this.send(token, chatId, COMMANDS_HELP);
      question = known.question;
    }
    await this.answer(token, chatId, user, question);
  }

  /**
   * Ombor boti — faqat ulanish (`/start <kod>`); boshqa xabarga "faqat xabar beradi" (ulangan) yoki rad matni. Tugmalari
   * yo'q.
   */
  private async handleStockUpdate(token: string, update: TgUpdate): Promise<void> {
    if (update.callback_query) {
      await this.api.call(token, 'answerCallbackQuery', { callback_query_id: update.callback_query.id }).catch(() => {});
      return;
    }
    const message = update.message;
    if (!message || message.chat.type !== 'private' || (!message.text && !message.voice)) return;
    const chatId = String(message.chat.id);
    const start = START.exec(message.text?.trim() ?? '');
    if (start) return this.start(token, message, start[1], 'stock');
    if (!(await this.chatUser(chatId, 'stock'))) return this.send(token, chatId, TEXT.denied);
    await this.send(token, chatId, TEXT.stockOnly((await this.bot('main'))?.username || null));
  }

  /**
   * Favqulodda parol tiklash: chat shu adminga bog'langan — joriy parol, kod, vaqt yoki urinishlar so'ralmaydi.
   * Yaroqsiz bo'lsa qayta so'raladi; o'rnatilgach parol yozilgan xabar chatdan o'chiriladi (o'chmasa ham parol o'rnatilgan).
   */
  private async resetPassword(token: string, message: TgMessage, user: AuthUser): Promise<void> {
    const chatId = String(message.chat.id);
    try {
      await this.auth.setPassword(user.id, message.text ?? '');
    } catch (error) {
      const code = error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
      if (code === 'invalid_password') return this.send(token, chatId, TEXT.passwordInvalid);
      throw error;
    }
    this.awaitingPassword.delete(chatId);
    this.logger.log(`Admin ${user.id} paroli Telegram orqali tiklandi`);
    await this.api.call(token, 'deleteMessage', { chat_id: chatId, message_id: message.message_id }).catch(() => {});
    await this.send(token, chatId, TEXT.passwordChanged(user.email));
  }

  /**
   * Ovozli savol: 20 soniyadan uzun — javob yo'q (ibora); aks holda matnga o'giriladi (direktorga ko'rsatilmaydi),
   * javob — matn bilan.
   */
  private async handleVoice(token: string, chatId: string, user: AuthUser, voice: TgVoice): Promise<void> {
    const greeting = await this.ai.greetIfDue(user.id, telegramChat(chatId));
    if (greeting) await this.send(token, chatId, greeting.text);
    if (voice.duration > VOICE_MAX_SECONDS) return this.send(token, chatId, TEXT.voiceTooLong);

    let heard: string;
    try {
      heard = await this.typingWhile(token, chatId, async () =>
        this.ai.transcribe(await this.api.download(token, voice.file_id), voice.mime_type ?? 'audio/ogg'),
      );
    } catch (error) {
      return this.send(token, chatId, this.failText(error));
    }
    // direktorga ko'rsatilmaydi — logda (noto'g'ri eshitilgan so'zni topish uchun)
    this.logger.log(`Ovoz (${voice.duration} s) → «${heard}»`);
    if (!heard) return this.send(token, chatId, TEXT.voiceUnclear);
    await this.answer(token, chatId, user, heard);
  }

  /**
   * Savolga javob: darhol salom (kunning birinchi savolida) va savolga qarab kutish xabari (chatda qoladi), keyin AI
   * javobi.
   */
  private async answer(token: string, chatId: string, user: AuthUser, question: string): Promise<void> {
    const greeting = await this.ai.greetIfDue(user.id, telegramChat(chatId));
    if (greeting) await this.send(token, chatId, greeting.text);
    await this.send(token, chatId, waitingText(question));

    let reply: string;
    try {
      const result = await this.typingWhile(token, chatId, () => this.ai.ask(user, telegramChat(chatId), question));
      reply = result.answer.text;
    } catch (error) {
      return this.send(token, chatId, this.failText(error));
    }
    await this.send(token, chatId, reply);
  }

  /** Uzoq ish paytida "yozmoqda…" (Telegram uni 5 soniyada o'chiradi — qayta yuboriladi). */
  private async typingWhile<T>(token: string, chatId: string, work: () => Promise<T>): Promise<T> {
    const show = () => void this.api.call(token, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
    show();
    const timer = setInterval(show, 4500);
    try {
      return await work();
    } finally {
      clearInterval(timer);
    }
  }

  private failText(error: unknown): string {
    const code = error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
    if (!code) this.logger.error(`AI: ${(error as Error).message}`);
    return code === 'ai_not_configured' ? TEXT.notConfigured : TEXT.failed;
  }

  /**
   * `/start <kod>` — chat shu botning kod egasi bo'lgan adminga bog'lanadi. Kodsiz — ulangan bo'lsa salom, aks holda
   * rad.
   */
  private async start(token: string, message: TgMessage, code: string | undefined, slot: BotSlot): Promise<void> {
    const chatId = String(message.chat.id);
    if (!code) {
      const user = await this.chatUser(chatId, slot);
      const already = slot === 'main' ? TEXT.already : TEXT.stockAlready;
      return this.send(token, chatId, user ? already(fullName(user)) : TEXT.denied);
    }
    const em = this.dataSource.manager;
    const prefix = KEYS[slot].link;
    const owner = await em.findOne(Setting, { where: { key: Like(`${prefix}%`), value: code } });
    const user = owner && (await em.findOneBy(User, { id: owner.key.slice(prefix.length) }));
    if (!user || !user.active || user.role !== 'admin') return this.send(token, chatId, TEXT.badLink);

    const from = message.from;
    await em.upsert(
      TelegramChat,
      {
        bot: slot,
        chatId,
        userId: user.id,
        username: from?.username ?? null,
        name: [from?.first_name, from?.last_name].filter(Boolean).join(' ').slice(0, 128),
        linkedAt: new Date(),
      },
      ['bot', 'chatId'],
    );
    if (slot === 'stock') return this.send(token, chatId, TEXT.stockLinked(fullName(user)));
    // ulanish — yangi suhbat: salom, keyin qanday so'rash mumkinligi
    const greeting = await this.ai.newChat(user.id, telegramChat(chatId));
    await this.send(token, chatId, greeting.text);
    await this.send(token, chatId, TEXT.linked(fullName(user)));
  }

  /**
   * "Menu" tugmasidagi buyruqlar — Telegram'ga (xato bo'lsa bot baribir ishlaydi, faqat menyu yangilanmaydi). Ombor
   * botida buyruq yo'q — oldin asosiy bot bo'lgan bo'lsa, menyusi tozalanadi.
   */
  private async registerCommands(slot: BotSlot, token: string): Promise<void> {
    try {
      if (slot === 'stock') await this.api.call(token, 'deleteMyCommands', {});
      else {
        const commands = BOT_COMMANDS.map(({ command, description }) => ({ command, description }));
        await this.api.call(token, 'setMyCommands', { commands });
      }
    } catch (error) {
      this.logger.warn(`${BOT_TITLE[slot]} buyruqlari: ${(error as Error).message}`);
    }
  }

  /** Chat egasi — faqat faol admin (bloklansa yoki roli o'zgarsa bot darhol javob bermaydi). */
  private async chatUser(chatId: string, slot: BotSlot = 'main'): Promise<AuthUser | null> {
    const chat = await this.dataSource.manager.findOneBy(TelegramChat, { bot: slot, chatId });
    const user = chat && (await this.dataSource.manager.findOneBy(User, { id: chat.userId }));
    return user && user.active && user.role === 'admin' ? toAuthUser(user) : null;
  }

  private async send(token: string, chatId: string, text: string): Promise<void> {
    try {
      for (const chunk of splitMessage(text)) await this.api.call(token, 'sendMessage', { chat_id: chatId, text: chunk });
    } catch (error) {
      // masalan foydalanuvchi botni bloklagan (403)
      this.logger.warn(`sendMessage ${chatId}: ${(error as Error).message}`);
    }
  }

  // ───────────────────────── polling ─────────────────────────

  private startPolling(slot: BotSlot, token: string): void {
    if (process.env.TELEGRAM === 'off') return;
    const abort = new AbortController();
    const polling = { abort, done: Promise.resolve() };
    polling.done = this.poll(slot, token, abort.signal).finally(() => {
      if (this.polling.get(slot) === polling) this.polling.delete(slot);
    });
    this.polling.set(slot, polling);
  }

  private async stopPolling(slot: BotSlot): Promise<void> {
    const polling = this.polling.get(slot);
    this.polling.delete(slot);
    if (!polling) return;
    polling.abort.abort();
    await polling.done;
  }

  private async poll(slot: BotSlot, token: string, signal: AbortSignal): Promise<void> {
    const title = BOT_TITLE[slot];
    // avval webhook o'rnatilgan bo'lsa getUpdates 409 beradi
    await this.api.call(token, 'deleteWebhook', {}, signal).catch(() => {});
    this.logger.log(`${title} ishga tushdi (long polling)`);
    let offset = 0;
    let failures = 0;
    while (!signal.aborted) {
      try {
        const updates = await this.api.call<TgUpdate[]>(
          token,
          'getUpdates',
          { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] },
          signal,
        );
        failures = 0;
        for (const update of updates) {
          offset = update.update_id + 1;
          this.enqueue(slot, token, update);
        }
      } catch (error) {
        if (signal.aborted) break;
        if (error instanceof TelegramApiError && error.status === 401) {
          this.logger.error(`${title}: tokeni yaroqsiz (o'chirilgan yoki almashtirilgan) — bot to'xtadi`);
          break;
        }
        failures++;
        const conflict = error instanceof TelegramApiError && error.status === 409;
        this.logger.warn(
          conflict
            ? `${title} boshqa joyda ham ishga tushirilgan (409) — kutilmoqda`
            : `${title} getUpdates: ${(error as Error).message}`,
        );
        await sleep(Math.min(failures * 5, 60) * 1000, signal);
      }
    }
  }

  private enqueue(slot: BotSlot, token: string, update: TgUpdate): void {
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id ?? update.callback_query?.from.id;
    if (chatId === undefined) return;
    const key = `${slot}:${chatId}`;
    const next = (this.queues.get(key) ?? Promise.resolve())
      .then(() => this.handleUpdate(token, update, slot))
      .catch((error: Error) => this.logger.error(`update ${update.update_id}: ${error.message}`))
      .finally(() => {
        if (this.queues.get(key) === next) this.queues.delete(key);
      });
    this.queues.set(key, next);
  }

  // ───────────────────────── sozlamalar ─────────────────────────

  private async setting(key: string): Promise<string | null> {
    return (await this.dataSource.manager.findOneBy(Setting, { key }))?.value ?? null;
  }

  private async bot(slot: BotSlot): Promise<BotInfo | null> {
    const value = await this.setting(KEYS[slot].bot);
    return value ? (JSON.parse(value) as BotInfo) : null;
  }

  /** Adminning start link kodi — birinchi so'ralganda yaratiladi (muddatsiz; bir vaqtdagi ikki so'rov — bitta kod). */
  private async linkCode(userId: string, slot: BotSlot): Promise<string> {
    const key = KEYS[slot].link + userId;
    const existing = await this.setting(key);
    if (existing) return existing;
    await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(Setting)
      .values({ key, value: newSecret(16) })
      .orIgnore()
      .execute();
    return (await this.setting(key))!;
  }

  private async forgetChats(em: EntityManager, slot: BotSlot): Promise<void> {
    await em.delete(TelegramChat, { bot: slot });
    await em.delete(Setting, { key: Like(`${KEYS[slot].link}%`) });
  }
}
