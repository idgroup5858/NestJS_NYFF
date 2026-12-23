import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, LessThan, Like, MoreThan } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { newSecret, sha256 } from '../common/ids';
import { Setting } from '../database/setting.entity';
import { FaceIdService } from '../faceid/faceid.service';
import { hrKeySetting } from '../faceid/hr-keys.service';
import {
  assertBotFree,
  BOT_KEYS,
  checkBotToken,
  pollUpdates,
  START,
  type BotInfo,
} from '../telegram/bot-common';
import { TelegramApi, type TgMessage, type TgUpdate } from '../telegram/telegram.api';
import type { HrBotSyncDto } from './hr-bot.dto';
import { HrBotManager, HrBotRequest } from './hr-bot.entities';
import {
  HR_EVENT_MODES,
  hrBotText,
  type HrBotLanguage,
  type HrBotTextKey,
  type HrEventMode,
} from './hr-bot.texts';

const KEYS = BOT_KEYS.hr;
const LANGUAGE_KEY = 'telegram_hr_language';
const EVENT_MODE_KEY = 'telegram_hr_event_mode';
/** Hamma filial havolasi kodi: `telegram_hr_link:all`; filialniki — `telegram_hr_link:<filial id>`. */
const ALL_BRANCHES = 'all';

/** Filial shu vaqt ichida so'rov yuborgan bo'lsa — aloqada (HR har 5 soniyada murojaat qiladi). */
const ONLINE_MS = 60_000;
/** Filial shuncha vaqt olib ketmagan so'rov o'chiriladi. */
export const HR_BOT_REQUEST_TTL_MS = 30 * 24 * 3_600_000;
/** Bitta chatdan kutib turgan so'rovlar chegarasi — begona odam navbatni to'ldirib yubormasin. */
const MAX_PENDING_PER_CHAT = 20;
/** Bitta javobda filialga beriladigan so'rovlar. */
const SYNC_BATCH = 100;

/** Rahbar havolasi: `M-<kod>`. */
const MANAGER_CODE = /^M-([A-Za-z0-9_-]{16,64})$/;
/** Xodim havolasi (filial HR'i yasaydi): `S-<filial id>-<xodim kodi>`; filial id'sida `-` bo'lmaydi. */
const STAFF_CODE = /^S-(br_[A-Za-z0-9_]+)-([A-Za-z0-9_-]{8,40})$/;
const STOP = /^\/stop(?:@\w+)?$/;
/** Guruhda buyruq qaysi botga: `/stop@boshqa_bot`. */
const ADDRESSEE = /^\/\w+@(\w+)/;

/** Filial HR'iga beriladigan bot sozlamalari. */
export interface HrBotConfig {
  /** `null` — umumiy bot ulanmagan (filial o'zining eski boti bilan ishlayveradi) */
  bot: { token: string; username: string } | null;
  language: HrBotLanguage;
  eventMode: HrEventMode;
  /** xabarlarda ko'rinadigan filial nomi */
  branchName: string;
  /** shu filial xabarlarini oladigan rahbarlar (hamma filialga ulanganlari ham) */
  managers: string[];
}

export interface HrBotSync {
  revision: string;
  /** faqat o'zgargan bo'lsa */
  config?: HrBotConfig;
  requests: (
    | { id: number; kind: 'start' | 'stop'; chatId: string; token: string; name: string }
    | {
        id: number;
        kind: 'notice';
        uid: string | null;
        managers: boolean;
        text: Record<HrBotLanguage, string>;
      }
  )[];
}

/** Filial yuboradigan tayyor xabar: xodimning o'ziga va [managers] bo'lsa rahbarlarga. */
export interface HrBotNotice {
  branchId: string;
  uid: string;
  managers: boolean;
  text: Record<HrBotLanguage, string>;
}

export interface HrBotStatus {
  bot: BotInfo | null;
  running: boolean;
  language: HrBotLanguage;
  eventMode: HrEventMode;
  /** hamma filial uchun rahbar havolasi */
  link: string | null;
  branches: {
    id: string;
    name: string;
    /** faqat shu filial uchun rahbar havolasi */
    link: string | null;
    /** HR oxirgi murojaati (har qanday) */
    hrSeenAt: Date | null;
    /** HR umumiy bot bilan ishlayaptimi: oxirgi bot so'rovi; `null` — server ishga tushgandan beri yo'q (eski versiya / o'chiq) */
    botSeenAt: Date | null;
  }[];
  managers: {
    id: number;
    chatId: string;
    username: string | null;
    name: string;
    /** `null` — hamma filial */
    branchId: string | null;
    linkedAt: Date;
  }[];
}

/**
 * Filiallar HR boti — hamma filial uchun bitta (2026-12-22; ilgari har filial HR'ining o'z boti bor edi). Token va
 * rahbarlar shu yerda, xodimlar esa filialda, shuning uchun ish bo'lingan:
 * - **markaz** botni tinglaydi (Telegram bitta botni faqat bitta joyda tinglashga ruxsat beradi): rahbar havolasi —
 *   shu yerda ulanadi, xodim havolasi (`S-<filial>-<kod>`) va `/stop` — filialga navbat bilan uzatiladi;
 * - **filial HR'i** har 5 soniyada so'raydi (`sync`): token, til, rejim, rahbarlar ro'yxati va o'ziga tegishli
 *   so'rovlar. Kelib-ketish xabarini surati bilan Telegram'ga **o'zi** yuboradi — surat markazdan o'tmaydi, markaz
 *   ishlamay qolsa ham xabarlar boraveradi. To'lov va ruxsat (admin "HR davomat") matnini markaz tayyorlaydi
 *   (`notify`), uni ham filial yuboradi: xodimlar obunasi o'sha yerda.
 */
@Injectable()
export class HrBotService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('HrBot');
  private polling: { abort: AbortController; done: Promise<void> } | null = null;
  /** filial → oxirgi `sync` vaqti (xotirada: server qayta ishga tushsa bir necha soniyada to'ladi) */
  private readonly seen = new Map<string, Date>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly api: TelegramApi,
    private readonly faceId: FaceIdService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const token = await this.setting(KEYS.token);
    if (token) this.startPolling(token);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stopPolling();
  }

  // ───────────────────────── admin panel ─────────────────────────

  async status(): Promise<HrBotStatus> {
    const em = this.dataSource.manager;
    const bot = await this.bot();
    const { language, eventMode } = await this.options();
    const branches = await em.find(Branch, {
      where: { active: true },
      order: { createdAt: 'ASC', name: 'ASC' },
    });
    const managers = await em.find(HrBotManager, { order: { linkedAt: 'ASC', id: 'ASC' } });
    const link = async (scope: string) =>
      bot ? `https://t.me/${bot.username}?start=M-${await this.linkCode(scope)}` : null;
    const branchViews: HrBotStatus['branches'] = [];
    for (const { id, name, hrSeenAt } of branches) {
      branchViews.push({ id, name, link: await link(id), hrSeenAt, botSeenAt: this.seen.get(id) ?? null });
    }
    return {
      bot,
      running: this.polling !== null,
      language,
      eventMode,
      link: await link(ALL_BRANCHES),
      branches: branchViews,
      managers: managers.map(({ id, chatId, username, name, branchId, linkedAt }) => ({
        id,
        chatId,
        username,
        name,
        branchId,
        linkedAt,
      })),
    };
  }

  /**
   * Token tekshiriladi va saqlanadi, bot tinglana boshlaydi. Filiallar yangi tokenni keyingi so'rovda oladi. Boshqa bot
   * bo'lsa — rahbarlar va havolalar o'chadi (yangi botda hamma qayta Start bosadi: bot birinchi bo'lib yoza olmaydi).
   */
  async connect(raw: string): Promise<HrBotStatus> {
    const { token, bot } = await checkBotToken(this.api, raw, this.logger);
    await assertBotFree(this.dataSource.manager, 'hr', bot.id);
    const previous = await this.bot();
    await this.dataSource.transaction(async (em) => {
      if (previous && previous.id !== bot.id) await this.forget(em);
      await em.upsert(
        Setting,
        [
          { key: KEYS.token, value: token },
          { key: KEYS.bot, value: JSON.stringify(bot) },
        ],
        ['key'],
      );
    });
    // oldin boshqa vazifada bo'lgan bot bo'lsa — uning buyruqlar menyusi qolmasin
    await this.api
      .call(token, 'deleteMyCommands', {})
      .catch((error: Error) => this.logger.warn(`buyruqlar: ${error.message}`));
    await this.stopPolling();
    this.startPolling(token);
    return this.status();
  }

  /**
   * Botni o'chirish: token, rahbarlar, havolalar va kutib turgan Start / Stop so'rovlari. Filiallar o'z eski botiga
   * qaytadi (to'lov va ruxsat xabarlari navbatda qoladi — ular o'sha bot bilan boradi).
   */
  async disconnect(): Promise<void> {
    await this.stopPolling();
    await this.dataSource.transaction(async (em) => {
      await em.delete(Setting, { key: In([KEYS.token, KEYS.bot]) });
      await this.forget(em);
    });
  }

  async updateSettings(changes: { language?: HrBotLanguage; eventMode?: HrEventMode }): Promise<HrBotStatus> {
    const rows = [
      ...(changes.language ? [{ key: LANGUAGE_KEY, value: changes.language }] : []),
      ...(changes.eventMode ? [{ key: EVENT_MODE_KEY, value: changes.eventMode }] : []),
    ];
    if (rows.length) await this.dataSource.manager.upsert(Setting, rows, ['key']);
    return this.status();
  }

  /** Yangi rahbar havolasi ([branchId] `null` — hamma filial uchun) — eskisi ishlamaydi, ulangan rahbarlar qoladi. */
  async regenerateLink(branchId: string | null): Promise<HrBotStatus> {
    if (!(await this.bot())) fail('telegram_not_connected');
    const em = this.dataSource.manager;
    if (branchId && !(await em.existsBy(Branch, { id: branchId }))) fail('not_found', `branch ${branchId}`);
    await em.upsert(Setting, { key: KEYS.link + (branchId ?? ALL_BRANCHES), value: newSecret(16) }, ['key']);
    return this.status();
  }

  async removeManager(id: number): Promise<void> {
    const em = this.dataSource.manager;
    const manager = (await em.findOneBy(HrBotManager, { id })) ?? fail('not_found', `manager ${id}`);
    await em.delete(HrBotManager, { id });
    const token = await this.setting(KEYS.token);
    // boshqa filialga ham ulangan bo'lsa — butunlay uzilmadi, xabar chalg'itmasin
    if (token && !(await em.existsBy(HrBotManager, { chatId: manager.chatId })))
      await this.reply(token, manager.chatId, 'unlinked');
  }

  /** Hamma ulangan rahbar chatlariga sinov xabari. */
  async sendTest(): Promise<{ sent: number }> {
    const token = (await this.setting(KEYS.token)) ?? fail('telegram_not_connected');
    const managers = await this.dataSource.manager.find(HrBotManager, { select: { id: true, chatId: true } });
    let sent = 0;
    for (const chatId of new Set(managers.map((m) => m.chatId)))
      if (await this.reply(token, chatId, 'test')) sent++;
    return { sent };
  }

  // ───────────────────────── filial HR'i ─────────────────────────

  /**
   * Filial HR'i har 5 soniyada chaqiradi: bajarilgan so'rovlar o'chiriladi, sozlamalar (o'zgargan bo'lsa) va yangi
   * so'rovlar qaytadi. Token faqat shu yerda va faqat to'g'ri HR kaliti bilan beriladi.
   */
  async sync(branchId: string, dto: HrBotSyncDto, now = new Date()): Promise<HrBotSync> {
    const em = this.dataSource.manager;
    if (dto.done.length) await em.delete(HrBotRequest, { id: In(dto.done), branchId });
    // tiriklik: kartochkadagi "HR: 3 daqiqa oldin" ham shu bilan yangilanadi
    const { branch } = await this.faceId.ping(branchId, now);
    this.seen.set(branchId, now);

    const [token, bot, { language, eventMode }] = await Promise.all([
      this.setting(KEYS.token),
      this.bot(),
      this.options(),
    ]);
    const managers = await em.find(HrBotManager, {
      where: [{ branchId: IsNull() }, { branchId }],
      order: { chatId: 'ASC' },
    });
    const config: HrBotConfig = {
      bot: token && bot ? { token, username: bot.username } : null,
      language,
      eventMode,
      branchName: branch.name,
      managers: [...new Set(managers.map((m) => m.chatId))],
    };
    const revision = sha256(JSON.stringify(config)).slice(0, 32);
    const requests = await em.find(HrBotRequest, {
      where: { branchId, createdAt: MoreThan(expiredBefore(now)) },
      order: { id: 'ASC' },
      take: SYNC_BATCH,
    });
    return {
      revision,
      ...(dto.revision === revision ? {} : { config }),
      requests: requests.map(({ id, kind, chatId, token: code, name, uid, managers: toManagers, text }) =>
        kind === 'notice'
          ? { id, kind, uid, managers: toManagers, text: text! }
          : { id, kind, chatId, token: code, name },
      ),
    };
  }

  /** To'lov / ruxsat xabarlari filial navbatiga (filial 5 soniyada olib, xodim va rahbarlarga yuboradi). */
  async notify(notices: HrBotNotice[], now = new Date()): Promise<void> {
    const em = this.dataSource.manager;
    await em.delete(HrBotRequest, { createdAt: LessThan(expiredBefore(now)) });
    for (let i = 0; i < notices.length; i += 500) {
      await em.insert(
        HrBotRequest,
        notices.slice(i, i + 500).map((notice) => ({ ...notice, kind: 'notice' as const, createdAt: now })),
      );
    }
  }

  // ───────────────────────── bot xabarlari ─────────────────────────

  /** Bitta Telegram hodisasi (polling va testlar shu yerdan). */
  async handleUpdate(token: string, update: TgUpdate, now = new Date()): Promise<void> {
    const member = update.my_chat_member;
    if (member) {
      // odam botni bloklagan yoki guruhdan chiqarilgan — endi unga yozib bo'lmaydi
      if (['kicked', 'left'].includes(member.new_chat_member.status))
        await this.unsubscribe(member.chat, now);
      return;
    }
    const message = update.message;
    if (message?.migrate_to_chat_id) return this.moveChat(message.chat.id, message.migrate_to_chat_id);
    if (!message?.text || message.chat.type === 'channel') return;
    const text = message.text.trim();
    const chatId = String(message.chat.id);
    const addressee = ADDRESSEE.exec(text)?.[1].toLowerCase();
    if (addressee && addressee !== (await this.bot())?.username.toLowerCase()) return;

    if (STOP.test(text)) {
      await this.unsubscribe(message.chat, now);
      await this.reply(token, chatId, 'stopped');
      return;
    }
    const start = START.exec(text);
    // guruhda begona suhbatga aralashilmaydi — faqat havola kodi bilan `/start`
    if (!start?.[1]) {
      if (message.chat.type === 'private') await this.reply(token, chatId, 'help');
      return;
    }
    const manager = MANAGER_CODE.exec(start[1]);
    if (manager) return this.startManager(token, message, manager[1], now);
    const staff = STAFF_CODE.exec(start[1]);
    if (staff && message.chat.type === 'private')
      return this.startStaff(token, message, staff[1], staff[2], now);
    await this.reply(token, chatId, 'invalidLink');
  }

  private async startManager(token: string, message: TgMessage, code: string, now: Date): Promise<void> {
    const em = this.dataSource.manager;
    const chatId = String(message.chat.id);
    const row = await em.findOne(Setting, { where: { key: Like(`${KEYS.link}%`), value: code } });
    const scope = row?.key.slice(KEYS.link.length);
    const branch = scope && scope !== ALL_BRANCHES ? await em.findOneBy(Branch, { id: scope }) : null;
    if (!scope || (scope !== ALL_BRANCHES && !branch))
      return void (await this.reply(token, chatId, 'invalidLink'));

    const linked = await em.findBy(HrBotManager, [
      { chatId, branchId: IsNull() },
      ...(branch ? [{ chatId, branchId: branch.id }] : []),
    ]);
    if (linked.length) {
      const { language } = await this.options();
      const everything = linked.some((m) => m.branchId === null);
      return void (await this.reply(token, chatId, 'already', {
        scope: everything ? hrBotText(language, 'allBranches') : branch!.name,
      }));
    }
    const { name, username } = describe(message);
    await this.dataSource.transaction(async (tx) => {
      // "hamma filial" — alohida filial ulanishlarining o'rniga
      if (!branch) await tx.delete(HrBotManager, { chatId });
      await tx.insert(HrBotManager, { chatId, branchId: branch?.id ?? null, username, name, linkedAt: now });
    });
    await (branch
      ? this.reply(token, chatId, 'managerBranch', { branch: branch.name })
      : this.reply(token, chatId, 'managerAll'));
  }

  /** Guruh "superguruh" ga aylandi — Telegram unga yangi raqam berdi, eskisiga xabar endi bormaydi. */
  private async moveChat(from: number, to: number): Promise<void> {
    const chatId = String(to);
    await this.dataSource.transaction(async (em) => {
      const rows = await em.findBy(HrBotManager, { chatId: String(from) });
      if (rows.length === 0) return;
      await em.delete(HrBotManager, { chatId });
      await em.update(HrBotManager, { chatId: String(from) }, { chatId });
    });
  }

  /** Xodim havolasi — kimniki ekanini filial biladi: so'rov navbatga, javobni filial yozadi (aloqada bo'lmasa — "kuting"). */
  private async startStaff(
    token: string,
    message: TgMessage,
    branchId: string,
    code: string,
    now: Date,
  ): Promise<void> {
    const chatId = String(message.chat.id);
    const em = this.dataSource.manager;
    const branch = await em.findOneBy(Branch, { id: branchId });
    const connected = branch && (await em.existsBy(Setting, { key: hrKeySetting(branchId) }));
    if (!branch || !connected || (await em.countBy(HrBotRequest, { chatId })) >= MAX_PENDING_PER_CHAT) {
      return void (await this.reply(token, chatId, 'invalidLink'));
    }
    const { name, username } = describe(message);
    await this.enqueue(
      [branchId],
      { kind: 'start', chatId, token: code },
      [name, username && `@${username}`].filter(Boolean).join(' '),
      now,
    );
    const seen = this.seen.get(branchId);
    if (!seen || now.getTime() - seen.getTime() > ONLINE_MS)
      await this.reply(token, chatId, 'queued', { branch: branch.name });
  }

  /** `/stop` yoki botni bloklash: rahbar ulanishlari o'chadi, xodim obunasini filiallar o'zida o'chiradi. */
  private async unsubscribe(chat: TgMessage['chat'], now: Date): Promise<void> {
    const em = this.dataSource.manager;
    const chatId = String(chat.id);
    await em.delete(HrBotManager, { chatId });
    if (chat.type !== 'private') return;
    const prefix = hrKeySetting('');
    const keys = await em.find(Setting, { where: { key: Like(`${prefix}%`) }, select: { key: true } });
    const branches = await em.find(Branch, {
      where: { id: In(keys.map((k) => k.key.slice(prefix.length))) },
      select: { id: true },
    });
    await this.enqueue(
      branches.map((b) => b.id),
      { kind: 'stop', chatId, token: '' },
      '',
      now,
    );
  }

  /** So'rov filiallar navbatiga. Aynan shunday kutib turgani bo'lsa — o'rniga (tartib saqlanadi: oxirgi bosilgani oxirida). */
  private async enqueue(
    branchIds: string[],
    request: Pick<HrBotRequest, 'kind' | 'chatId' | 'token'>,
    name: string,
    now: Date,
  ): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await em.delete(HrBotRequest, { createdAt: LessThan(expiredBefore(now)) });
      if (branchIds.length === 0) return;
      await em.delete(HrBotRequest, { ...request, branchId: In(branchIds) });
      await em.insert(
        HrBotRequest,
        branchIds.map((branchId) => ({ ...request, branchId, name: name.slice(0, 200), createdAt: now })),
      );
    });
  }

  /** `false` — yetmadi (masalan odam botni bloklagan). */
  private async reply(
    token: string,
    chatId: string,
    key: HrBotTextKey,
    params?: Record<string, string>,
  ): Promise<boolean> {
    const { language } = await this.options();
    try {
      await this.api.call(token, 'sendMessage', { chat_id: chatId, text: hrBotText(language, key, params) });
      return true;
    } catch (error) {
      this.logger.warn(`sendMessage ${chatId}: ${(error as Error).message}`);
      return false;
    }
  }

  // ───────────────────────── polling ─────────────────────────

  private startPolling(token: string): void {
    if (process.env.TELEGRAM === 'off') return;
    const abort = new AbortController();
    const polling = { abort, done: Promise.resolve() };
    polling.done = pollUpdates({
      api: this.api,
      token,
      title: 'HR boti',
      // `my_chat_member` — odam botni bloklaganini bilish uchun
      allowedUpdates: ['message', 'my_chat_member'],
      logger: this.logger,
      signal: abort.signal,
      // bittasidagi xato qolganlarini to'xtatmasin
      onUpdate: (update) =>
        this.handleUpdate(token, update).catch((error: Error) =>
          this.logger.error(`update ${update.update_id}: ${error.message}`),
        ),
    }).finally(() => {
      if (this.polling === polling) this.polling = null;
    });
    this.polling = polling;
  }

  private async stopPolling(): Promise<void> {
    const polling = this.polling;
    this.polling = null;
    if (!polling) return;
    polling.abort.abort();
    await polling.done;
  }

  // ───────────────────────── sozlamalar ─────────────────────────

  private async setting(key: string): Promise<string | null> {
    return (await this.dataSource.manager.findOneBy(Setting, { key }))?.value ?? null;
  }

  private async bot(): Promise<BotInfo | null> {
    const value = await this.setting(KEYS.bot);
    return value ? (JSON.parse(value) as BotInfo) : null;
  }

  private async options(): Promise<{ language: HrBotLanguage; eventMode: HrEventMode }> {
    const rows = await this.dataSource.manager.findBy(Setting, { key: In([LANGUAGE_KEY, EVENT_MODE_KEY]) });
    const value = (key: string) => rows.find((row) => row.key === key)?.value;
    return {
      language: value(LANGUAGE_KEY) === 'ru' ? 'ru' : 'uz',
      eventMode: HR_EVENT_MODES.find((mode) => mode === value(EVENT_MODE_KEY)) ?? 'all',
    };
  }

  /** Havola kodi — birinchi so'ralganda yaratiladi (bir vaqtdagi ikki so'rov — bitta kod). */
  private async linkCode(scope: string): Promise<string> {
    const key = KEYS.link + scope;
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

  private async forget(em: EntityManager): Promise<void> {
    await em.createQueryBuilder().delete().from(HrBotManager).execute();
    // to'lov va ruxsat xabarlari botga bog'liq emas — filial ularni o'zidagi bot bilan yuboradi
    await em.delete(HrBotRequest, { kind: In(['start', 'stop']) });
    await em.delete(Setting, { key: Like(`${KEYS.link}%`) });
  }
}

const expiredBefore = (now: Date) => new Date(now.getTime() - HR_BOT_REQUEST_TTL_MS);

/** Chat egasi: shaxsiy chatda — ism-familiya va `@username`, guruhda — guruh nomi. */
function describe(message: TgMessage): { name: string; username: string | null } {
  if (message.chat.type !== 'private')
    return { name: (message.chat.title ?? '').slice(0, 128), username: null };
  const from = message.from;
  return {
    name: [from?.first_name, from?.last_name].filter(Boolean).join(' ').slice(0, 128),
    username: from?.username ?? null,
  };
}
