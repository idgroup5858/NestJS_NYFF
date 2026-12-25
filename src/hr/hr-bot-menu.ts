import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { addDays, localDate } from '../domain/hr-time';
import { HrBotManager } from '../hr-bot/hr-bot.entities';
import { HrBotService, type HrBotMenuSource, type HrBotScreen } from '../hr-bot/hr-bot.service';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import {
  branchDayText,
  byState,
  menuText,
  staffButton,
  staffDayText,
  type HrMenuDay,
} from './hr-bot-menu.texts';
import { HrStaff } from './hr.entities';
import { HrService } from './hr.service';

/** Bir sahifadagi xodimlar. */
const PAGE_SIZE = 10;

type Button =
  | { screen: 'branches' }
  | { screen: 'staff'; branchId: string; day: HrMenuDay; page: number }
  | { screen: 'day'; staffId: string; day: HrMenuDay; page: number };

/**
 * Tugma ma'lumoti (Telegram cheki — 64 bayt): `hr:b` — filiallar, `hr:l:<filial>:<kun>:<sahifa>` — xodimlar,
 * `hr:s:<xodim>:<kun>:<sahifa>` — xodimning kuni (sahifa — orqaga qaytish uchun). Kun: `t` — bugun, `y` — kecha.
 */
const BUTTON = /^hr:(?:l:(br_[A-Za-z0-9_]{1,37})|s:(hst_[0-9a-f]{16})):([ty]):(\d{1,2})$/;

function buttonData(button: Button): string {
  if (button.screen === 'branches') return 'hr:b';
  const target = button.screen === 'staff' ? `l:${button.branchId}` : `s:${button.staffId}`;
  return `hr:${target}:${button.day === 'today' ? 't' : 'y'}:${button.page}`;
}

function parseButton(data: string): Button | null {
  if (data === 'hr:b') return { screen: 'branches' };
  const match = BUTTON.exec(data);
  if (!match) return null;
  const [, branchId, staffId, code, page] = match;
  const at = { day: code === 't' ? 'today' : 'yesterday', page: Number(page) } as const;
  return branchId ? { screen: 'staff', branchId, ...at } : { screen: 'day', staffId, ...at };
}

/**
 * HR boti menyusi — ulangan rahbarga (2026-12-25): filial → xodimlar → xodimning kuni (qachon keldi, qancha ishladi,
 * puli — ishda bo'lsa shu daqiqagacha). Telegram bilan gaplashish — `HrBotService` da; bu yerda ruxsat, ma'lumot va
 * tugmalar. Ruxsat har bosishda qayta tekshiriladi: rahbar uzilgan yoki filial yopilgan bo'lishi mumkin.
 */
@Injectable()
export class HrBotMenu implements HrBotMenuSource, OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hr: HrService,
    private readonly bot: HrBotService,
  ) {}

  onModuleInit(): void {
    this.bot.useMenu(this);
  }

  async open(chatId: string, language: HrBotLanguage, now: Date): Promise<HrBotScreen | null> {
    const branches = await this.branchesOf(chatId);
    return branches && this.firstScreen(branches, language, now);
  }

  async press(
    chatId: string,
    data: string,
    language: HrBotLanguage,
    now: Date,
  ): Promise<HrBotScreen | string> {
    const branches = await this.branchesOf(chatId);
    if (!branches) return menuText(language, 'notManager');
    const button = parseButton(data);
    if (!button) return menuText(language, 'badButton');
    if (button.screen === 'branches') return this.firstScreen(branches, language, now);

    const staff =
      button.screen === 'day'
        ? await this.dataSource.manager.findOneBy(HrStaff, { id: button.staffId })
        : null;
    const branchId = button.screen === 'staff' ? button.branchId : staff?.branchId;
    const branch = branches.find(({ id }) => id === branchId);
    if (!branch) return menuText(language, 'noAccess');
    const { day, page } = button;
    return staff
      ? this.dayScreen(branch, staff, day, page, language, now)
      : this.staffScreen(branch, branches.length > 1, day, page, language, now);
  }

  /** Rahbar ko'ra oladigan ishlayotgan filiallar; `null` — rahbar emas. */
  private async branchesOf(chatId: string): Promise<Branch[] | null> {
    const links = await this.dataSource.manager.findBy(HrBotManager, { chatId });
    if (links.length === 0) return null;
    const everything = links.some((link) => link.branchId === null);
    return this.dataSource.manager.find(Branch, {
      where: { active: true, ...(everything ? {} : { id: In(links.map((link) => link.branchId)) }) },
      order: { createdAt: 'ASC', name: 'ASC' },
    });
  }

  private async firstScreen(branches: Branch[], language: HrBotLanguage, now: Date): Promise<HrBotScreen> {
    if (branches.length === 1) return this.staffScreen(branches[0], false, 'today', 0, language, now);
    return {
      text: menuText(language, branches.length ? 'chooseBranch' : 'noBranches'),
      keyboard: branches.map(({ id, name }) => [
        {
          text: name,
          callback_data: buttonData({ screen: 'staff', branchId: id, day: 'today', page: 0 }),
        },
      ]),
    };
  }

  private async staffScreen(
    branch: Branch,
    severalBranches: boolean,
    day: HrMenuDay,
    wantedPage: number,
    language: HrBotLanguage,
    now: Date,
  ): Promise<HrBotScreen> {
    const date = dateOf(day, now);
    const { items, openBefore, problemsBefore, pay } = await this.hr.today(branch.id, date, now);
    // kechadan beri ishlayotgan odam bugun "kelmagan" bo'lib ko'rinmasin
    const sinceYesterday = new Set(openBefore.map((item) => item.staffId));
    const rows = [...openBefore, ...items.filter((item) => !sinceYesterday.has(item.staffId))].sort(byState);
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const page = Math.min(wantedPage, pages - 1);
    const to = (target: number, targetDay = day) =>
      buttonData({ screen: 'staff', branchId: branch.id, day: targetDay, page: target });
    return {
      text: branchDayText(
        language,
        { branchName: branch.name, day, date, rows, pay, problemsBefore, page, pages },
        now,
      ),
      keyboard: [
        ...rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item) => [
          {
            text: staffButton(language, item, date),
            callback_data: buttonData({ screen: 'day', staffId: item.staffId, day, page }),
          },
        ]),
        ...(pages > 1
          ? [
              [
                ...(page > 0 ? [{ text: '◀️', callback_data: to(page - 1) }] : []),
                ...(page < pages - 1 ? [{ text: '▶️', callback_data: to(page + 1) }] : []),
              ],
            ]
          : []),
        dayRow(language, day, (target) => to(0, target)),
        [
          { text: menuText(language, 'refresh'), callback_data: to(page) },
          ...(severalBranches
            ? [{ text: menuText(language, 'branches'), callback_data: buttonData({ screen: 'branches' }) }]
            : []),
        ],
      ],
    };
  }

  private async dayScreen(
    branch: Branch,
    staff: HrStaff,
    day: HrMenuDay,
    page: number,
    language: HrBotLanguage,
    now: Date,
  ): Promise<HrBotScreen> {
    const date = dateOf(day, now);
    // smenasi kecha boshlanib, hali ketmagan bo'lsa — "Bugun" da ham o'sha
    const before = day === 'today' ? await this.hr.staffDay(staff.id, addDays(date, -1), now) : null;
    const item = before && before.openSeconds !== null ? before : await this.hr.staffDay(staff.id, date, now);
    const to = (target: HrMenuDay) => buttonData({ screen: 'day', staffId: staff.id, day: target, page });
    return {
      text: staffDayText(
        language,
        {
          branchName: branch.name,
          dismissedAt: staff.status === 'dismissed' ? staff.dismissedAt : null,
          day,
          date,
          item,
        },
        now,
      ),
      keyboard: [
        dayRow(language, day, to),
        [
          { text: menuText(language, 'refresh'), callback_data: to(day) },
          {
            text: menuText(language, 'back'),
            callback_data: buttonData({ screen: 'staff', branchId: branch.id, day, page }),
          },
        ],
      ],
    };
  }
}

const dateOf = (day: HrMenuDay, now: Date) => addDays(localDate(now), day === 'today' ? 0 : -1);

/** "Bugun" / "Kecha" — tanlangani belgilangan. */
const dayRow = (language: HrBotLanguage, day: HrMenuDay, to: (day: HrMenuDay) => string) =>
  (['today', 'yesterday'] as const).map((target) => ({
    text: `${target === day ? '✓ ' : ''}${menuText(language, target)}`,
    callback_data: to(target),
  }));
