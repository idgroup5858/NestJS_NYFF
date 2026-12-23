import type { Logger } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { fail } from '../common/errors';
import { Setting } from '../database/setting.entity';
import type { BotSlot } from './telegram-chat.entity';
import { TelegramApiError, type TelegramApi, type TgUpdate, type TgUser } from './telegram.api';

/** Serverdagi hamma botlar: asosiy, ombor boti (`TelegramService`) va filiallar HR boti (`HrBotService`). */
export type AnyBotSlot = BotSlot | 'hr';

/** `settings` kalitlari (har bot uchun): bot tokeni, bot ma'lumoti (JSON) va start link kodlari (prefiks). */
export const BOT_KEYS: Record<AnyBotSlot, { token: string; bot: string; link: string }> = {
  main: { token: 'telegram_bot_token', bot: 'telegram_bot', link: 'telegram_link:' },
  stock: { token: 'telegram_stock_bot_token', bot: 'telegram_stock_bot', link: 'telegram_stock_link:' },
  hr: { token: 'telegram_hr_bot_token', bot: 'telegram_hr_bot', link: 'telegram_hr_link:' },
};

/** `/start`, `/start <kod>` (guruhda — `/start@bot`). */
export const START = /^\/start(?:@\w+)?(?:\s+(\S+))?$/;

/** BotFather tokeni: `123456789:AA...`. URL'ga qo'yiladi — boshqa belgilar o'tkazilmaydi. */
const TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,50}$/;

export interface BotInfo {
  id: number;
  username: string;
  name: string;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/** Token shakli va o'zi (`getMe`): noto'g'ri — `telegram_token_invalid`, Telegram javob bermadi — `telegram_unreachable`. */
export async function checkBotToken(
  api: TelegramApi,
  raw: string,
  logger: Logger,
): Promise<{ token: string; bot: BotInfo }> {
  const token = raw.trim();
  if (!TOKEN_PATTERN.test(token)) fail('telegram_token_invalid');
  try {
    const me = await api.call<TgUser>(token, 'getMe');
    return { token, bot: { id: me.id, username: me.username ?? '', name: me.first_name } };
  } catch (error) {
    if (error instanceof TelegramApiError && error.status >= 400 && error.status < 500)
      fail('telegram_token_invalid');
    logger.warn(`getMe: ${(error as Error).message}`);
    fail('telegram_unreachable');
  }
}

/** Bot boshqa vazifaga ulangan bo'lsa — `telegram_bot_taken` (bitta botni ikki joyda tinglab bo'lmaydi). */
export async function assertBotFree(em: EntityManager, slot: AnyBotSlot, botId: number): Promise<void> {
  const others = (Object.keys(BOT_KEYS) as AnyBotSlot[])
    .filter((other) => other !== slot)
    .map((other) => BOT_KEYS[other].bot);
  const rows = await em.findBy(Setting, { key: In(others) });
  if (rows.some((row) => (JSON.parse(row.value) as BotInfo).id === botId)) fail('telegram_bot_taken');
}

/**
 * Botni tinglash (long polling) — [signal] to'xtatguncha. [onUpdate] kutiladi: keyingi `getUpdates` (Telegram'ga "oldim"
 * degani) faqat u tugagach ketadi. Token yaroqsiz (401) bo'lsa to'xtaydi, boshqa xatoda kutib qayta urinadi.
 */
export async function pollUpdates(options: {
  api: TelegramApi;
  token: string;
  /** logdagi nom ("Asosiy bot") */
  title: string;
  allowedUpdates: string[];
  logger: Logger;
  signal: AbortSignal;
  onUpdate: (update: TgUpdate) => void | Promise<void>;
}): Promise<void> {
  const { api, token, title, logger, signal } = options;
  // avval webhook o'rnatilgan bo'lsa getUpdates 409 beradi
  await api.call(token, 'deleteWebhook', {}, signal).catch(() => {});
  logger.log(`${title} ishga tushdi (long polling)`);
  let offset = 0;
  let failures = 0;
  while (!signal.aborted) {
    try {
      const updates = await api.call<TgUpdate[]>(
        token,
        'getUpdates',
        { offset, timeout: 30, allowed_updates: options.allowedUpdates },
        signal,
      );
      failures = 0;
      for (const update of updates) {
        offset = update.update_id + 1;
        await options.onUpdate(update);
      }
    } catch (error) {
      if (signal.aborted) break;
      if (error instanceof TelegramApiError && error.status === 401) {
        logger.error(`${title}: tokeni yaroqsiz (o'chirilgan yoki almashtirilgan) — bot to'xtadi`);
        break;
      }
      failures++;
      const conflict = error instanceof TelegramApiError && error.status === 409;
      logger.warn(
        conflict
          ? `${title} boshqa joyda ham ishga tushirilgan (409) — kutilmoqda`
          : `${title} getUpdates: ${(error as Error).message}`,
      );
      await sleep(Math.min(failures * 5, 60) * 1000, signal);
    }
  }
}
