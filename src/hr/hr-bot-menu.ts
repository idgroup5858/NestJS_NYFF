import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { addDays, localDate, toDate } from '../domain/hr-time';
import type { HrPaymentMethod } from '../domain/hr-types';
import { HrBotManager } from '../hr-bot/hr-bot.entities';
import { HrBotService, type HrBotMenuSource, type HrBotScreen } from '../hr-bot/hr-bot.service';
import type { HrBotLanguage } from '../hr-bot/hr-bot.texts';
import { HrManageService } from './hr-manage.service';
import {
  allOutText,
  branchDayText,
  byState,
  clock,
  duration,
  isOut,
  menuText,
  outOfRangeText,
  punchText,
  settleText,
  staffButton,
  staffDayText,
  sumText,
  type HrMenuDay,
} from './hr-bot-menu.texts';
import { hrFullName, HrStaff } from './hr.entities';
import { HrService, type HrDayItem } from './hr.service';

/** Bir sahifadagi xodimlar. */
const PAGE_SIZE = 10;
/** «Hisob-kitob» dagi summa shuncha vaqt amal qiladi: ishda turganniki o'sib boradi, eski xabar bosilib qolmasin. */
const SETTLE_TTL_MS = 10 * 60_000;
/** Rahbar yozadigan vaqt shuncha kutiladi. */
const TYPING_TTL_MS = 15 * 60_000;

/** Filialga tegishli: `staff` — xodimlar, `allOut` — hammaga «Chiqish» ([arg] — tasdiqlangan vaqti). */
const BRANCH_SCREENS = { staff: 'l', allOut: 'a' } as const;
/** Xodimga tegishli: `day` — kuni, `settle` — hisob-kitob, `punch` — tugma qo'yish ([arg] — tasdiqlangani). */
const STAFF_SCREENS = { day: 's', settle: 'p', punch: 'o' } as const;

type Place = { day: HrMenuDay; page: number; arg?: string };
type BranchButton = Place & { screen: keyof typeof BRANCH_SCREENS; branchId: string };
type StaffButton = Place & { screen: keyof typeof STAFF_SCREENS; staffId: string };
type Button = { screen: 'branches' } | BranchButton | StaffButton;

/**
 * Tugma ma'lumoti (Telegram cheki — 64 bayt): `hr:b` — filiallar, qolgani `hr:<oyna>:<filial yoki xodim>:<kun>:<sahifa>`
 * (sahifa — orqaga qaytish uchun; kun: `t` — bugun, `y` — kecha). Oxirida `:<arg>` bo'lsa — tasdiq: vaqt
 * soniyalarda (36 lik sanoq), hisob-kitobda usuli va summasi ham: `c.<vaqt>.<summa>`.
 */
const BUTTON =
  /^hr:(?:([la]):(br_[A-Za-z0-9_]{1,37})|([spo]):(hst_[0-9a-f]{16})):([ty]):(\d{1,2})(?::([a-z0-9.]{1,24}))?$/;

function buttonData(button: Button): string {
  if (button.screen === 'branches') return 'hr:b';
  const target =
    'branchId' in button
      ? `${BRANCH_SCREENS[button.screen]}:${button.branchId}`
      : `${STAFF_SCREENS[button.screen]}:${button.staffId}`;
  const { day, page, arg } = button;
  return `hr:${target}:${day === 'today' ? 't' : 'y'}:${page}${arg ? `:${arg}` : ''}`;
}

const screenOf = <T extends string>(codes: Record<T, string>, code: string) =>
  (Object.keys(codes) as T[]).find((screen) => codes[screen] === code)!;

function parseButton(data: string): Button | null {
  if (data === 'hr:b') return { screen: 'branches' };
  const match = BUTTON.exec(data);
  if (!match) return null;
  const [, branchCode, branchId, staffCode, staffId, code, page, arg] = match;
  const place: Place = { day: code === 't' ? 'today' : 'yesterday', page: Number(page), arg };
  return branchId
    ? { screen: screenOf(BRANCH_SCREENS, branchCode), branchId, ...place }
    : { screen: screenOf(STAFF_SCREENS, staffCode), staffId, ...place };
}

const METHOD_CODES: Record<string, HrPaymentMethod> = { c: 'cash', k: 'card' };
const packTime = (at: Date) => Math.floor(at.getTime() / 1000).toString(36);
const unpackTime = (code: string) => new Date(parseInt(code, 36) * 1000);
const minuteOf = (at: Date) => new Date(Math.floor(at.getTime() / 60_000) * 60_000);

/** Rahbar yozgan vaqt: `20:00`, `20.00`, `2000` yoki `20`. */
function parseClock(text: string): string | null {
  const match = /^(\d{1,2})(?:[:.,\- ]?(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2] ?? 0)];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Shu soat [after] va [before] oralig'ida qaysi kunga tushadi (smena yarim tundan o'tgan bo'lishi mumkin). */
function timeWithin(time: string, after: Date, before: Date): Date | null {
  for (let date = localDate(after); date <= localDate(before); date = addDays(date, 1)) {
    const at = toDate(date, time);
    if (at > after && at <= before) return at;
  }
  return null;
}

/** Qaysi oynada vaqt yozilishi kutilyapti. */
type Typing = { button: BranchButton | StaffButton; until: number };

/**
 * HR boti menyusi — ulangan rahbarga (2026-12-25): filial → xodimlar → xodimning kuni (qachon keldi, qancha ishladi,
 * puli — ishda bo'lsa shu daqiqagacha). 2026-12-26: hisob-kitob (yig'ilgan pul berildi — hisob 0 dan) va bosilmagan
 * tugmani o'rniga qo'yish, svet o'chsa — hammaga birdan «Chiqish». Telegram bilan gaplashish — `HrBotService` da; bu
 * yerda ruxsat, ma'lumot va tugmalar. Ruxsat har bosishda qayta tekshiriladi: rahbar uzilgan yoki filial yopilgan
 * bo'lishi mumkin.
 */
@Injectable()
export class HrBotMenu implements HrBotMenuSource, OnModuleInit {
  /** chat → vaqt kutilayotgan oyna; server qayta ishga tushsa — oynani yana ochish kerak */
  private readonly typing = new Map<string, Typing>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hr: HrService,
    private readonly manage: HrManageService,
    private readonly bot: HrBotService,
  ) {}

  onModuleInit(): void {
    this.bot.useMenu(this);
  }

  async open(chatId: string, language: HrBotLanguage, now: Date): Promise<HrBotScreen | null> {
    this.typing.delete(chatId);
    const branches = await this.branchesOf(chatId);
    return branches && this.firstScreen(branches, language, now);
  }

  async type(chatId: string, text: string, language: HrBotLanguage, now: Date): Promise<HrBotScreen | null> {
    const typing = this.typing.get(chatId);
    if (!typing || typing.until < now.getTime() || !/^\s*\d/.test(text)) return null;
    const { button } = typing;
    const time = parseClock(text);
    const result = await this.show(chatId, button, language, now, time ?? undefined);
    if (typeof result === 'string') return { text: result, keyboard: [] };
    return time ? result : withNote(menuText(language, 'badTime'), result);
  }

  async press(
    chatId: string,
    data: string,
    language: HrBotLanguage,
    now: Date,
  ): Promise<HrBotScreen | string> {
    const button = parseButton(data);
    if (button) return this.show(chatId, button, language, now);
    return menuText(language, (await this.branchesOf(chatId)) ? 'badButton' : 'notManager');
  }

  /** [typed] — rahbar shu oynaga yozgan vaqt. */
  private async show(
    chatId: string,
    button: Button,
    language: HrBotLanguage,
    now: Date,
    typed?: string,
  ): Promise<HrBotScreen | string> {
    this.typing.delete(chatId);
    const branches = await this.branchesOf(chatId);
    if (!branches) return menuText(language, 'notManager');
    if (button.screen === 'branches') return this.firstScreen(branches, language, now);

    const staff =
      'staffId' in button ? await this.dataSource.manager.findOneBy(HrStaff, { id: button.staffId }) : null;
    const branchId = 'branchId' in button ? button.branchId : staff?.branchId;
    const branch = branches.find(({ id }) => id === branchId);
    if (!branch) return menuText(language, 'noAccess');
    const { day, page } = button;
    if ('branchId' in button) {
      const several = branches.length > 1;
      return button.screen === 'allOut'
        ? this.allOutScreen(chatId, branch, several, button, language, now, typed)
        : this.staffScreen(branch, several, day, page, language, now);
    }
    if (button.screen === 'settle') return this.settleScreen(chatId, branch, staff!, button, language, now);
    if (button.screen === 'punch')
      return this.punchScreen(chatId, branch, staff!, button, language, now, typed);
    return this.dayScreen(branch, staff!, day, page, language, now);
  }

  private expectTime(chatId: string, button: BranchButton | StaffButton, now: Date): void {
    const { arg: _confirmed, ...rest } = button;
    this.typing.set(chatId, { button: rest as typeof button, until: now.getTime() + TYPING_TTL_MS });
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
    const working = day === 'today' ? rows.filter((item) => item.openSeconds !== null).length : 0;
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
        ...(working > 0
          ? [
              [
                {
                  text: menuText(language, 'allOut', { count: String(working) }),
                  callback_data: buttonData({ screen: 'allOut', branchId: branch.id, day, page }),
                },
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
    const item = await this.dayItem(staff, day, now);
    const [missed, balance] = await Promise.all([
      this.hr.missedPunch(staff.id, item.date, now),
      this.hr.balance(staff.id, now),
    ]);
    const to = (target: HrMenuDay) => buttonData({ screen: 'day', staffId: staff.id, day: target, page });
    const place = { staffId: staff.id, day, page };
    return {
      text: staffDayText(
        language,
        {
          branchName: branch.name,
          dismissedAt: staff.status === 'dismissed' ? staff.dismissedAt : null,
          day,
          date,
          item,
          balance: balance.payable ? balance : null,
        },
        now,
      ),
      keyboard: [
        ...(balance.payable && balance.amount > 0
          ? [
              [
                {
                  text: `${menuText(language, 'settle')} · ${sumText(language, balance.amount)}`,
                  callback_data: buttonData({ screen: 'settle', ...place }),
                },
              ],
            ]
          : []),
        ...(missed
          ? [
              [
                {
                  text: menuText(language, isOut(missed) ? 'putOut' : 'putIn'),
                  callback_data: buttonData({ screen: 'punch', ...place }),
                },
              ],
            ]
          : []),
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

  /** Xodimning tanlangan kuni; smenasi kecha boshlanib, hali ketmagan bo'lsa — "Bugun" da ham o'sha. */
  private async dayItem(staff: HrStaff, day: HrMenuDay, now: Date): Promise<HrDayItem> {
    const date = dateOf(day, now);
    const before = day === 'today' ? await this.hr.staffDay(staff.id, addDays(date, -1), now) : null;
    return before && before.openSeconds !== null ? before : this.hr.staffDay(staff.id, date, now);
  }

  // ───────────────────────── hisob-kitob ─────────────────────────

  private async settleScreen(
    chatId: string,
    branch: Branch,
    staff: HrStaff,
    button: StaffButton,
    language: HrBotLanguage,
    now: Date,
  ): Promise<HrBotScreen> {
    const { day, page, arg } = button;
    const back = () => this.dayScreen(branch, staff, day, page, language, now);
    if (arg) {
      const [code, time, sum] = arg.split('.');
      const at = unpackTime(time ?? '');
      const amount = parseInt(sum ?? '', 36);
      const method = METHOD_CODES[code];
      const age = now.getTime() - at.getTime();
      const name = await this.managerName(chatId);
      const order = { at, amount, method, comment: menuText(language, 'settleComment', { name }) };
      if (method && age >= 0 && age <= SETTLE_TTL_MS && (await this.manage.settle(staff, order, now))) {
        const done = menuText(language, 'settled', { sum: sumText(language, amount), time: clock(at) });
        return withNote(done, await back());
      }
    }
    const balance = await this.hr.balance(staff.id, now);
    if (!balance.payable || balance.amount <= 0)
      return withNote(menuText(language, 'settleNothing'), await back());
    const place = { staffId: staff.id, day, page };
    const confirm = (code: string) =>
      buttonData({
        screen: 'settle',
        ...place,
        arg: `${code}.${packTime(now)}.${balance.amount.toString(36)}`,
      });
    const screen: HrBotScreen = {
      text: settleText(language, personOf(staff, branch), balance, now),
      keyboard: [
        [{ text: menuText(language, 'paidCash'), callback_data: confirm('c') }],
        [{ text: menuText(language, 'paidCard'), callback_data: confirm('k') }],
        [{ text: menuText(language, 'no'), callback_data: buttonData({ screen: 'day', ...place }) }],
      ],
    };
    return arg ? withNote(menuText(language, 'settleChanged'), screen) : screen;
  }

  // ───────────────────────── bosilmagan tugmani qo'yish ─────────────────────────

  private async punchScreen(
    chatId: string,
    branch: Branch,
    staff: HrStaff,
    button: StaffButton,
    language: HrBotLanguage,
    now: Date,
    typed?: string,
  ): Promise<HrBotScreen> {
    const { day, page, arg } = button;
    const item = await this.dayItem(staff, day, now);
    const missed = await this.hr.missedPunch(staff.id, item.date, now);
    const back = () => this.dayScreen(branch, staff, day, page, language, now);
    if (!missed) return withNote(menuText(language, 'punchGone'), await back());

    const { status, after, before } = missed;
    const chosen = arg ? unpackTime(arg) : typed ? timeWithin(typed, after, before) : null;
    if (chosen && chosen > after && chosen <= before) {
      await this.manage.punch(staff, status, chosen, `tg:${chatId}`);
      const done = menuText(language, isOut(missed) ? 'punchedOut' : 'punchedIn', { time: clock(chosen) });
      return withNote(done, await back());
    }

    const place = { staffId: staff.id, day, page };
    const put = (at: Date) => buttonData({ screen: 'punch', ...place, arg: packTime(at) });
    const nowMinute = minuteOf(now);
    const full = missed.fullAt;
    const choices = [
      ...(missed.live && nowMinute > after
        ? [{ text: menuText(language, 'atNow', { time: clock(now) }), callback_data: put(nowMinute) }]
        : []),
      ...(full
        ? [
            {
              text: menuText(language, 'atFull', {
                hours: duration(language, (full.getTime() - after.getTime()) / 1000 + item.workSeconds),
                time: clock(full),
              }),
              callback_data: put(full),
            },
          ]
        : []),
    ];
    this.expectTime(chatId, button, now);
    const screen: HrBotScreen = {
      text: punchText(language, personOf(staff, branch), item.date, missed, choices.length > 0),
      keyboard: [
        ...choices.map((choice) => [choice]),
        [{ text: menuText(language, 'back'), callback_data: buttonData({ screen: 'day', ...place }) }],
      ],
    };
    if (typed) return withNote(outOfRangeText(language, typed, missed), screen);
    return arg ? withNote(menuText(language, 'punchGone'), screen) : screen;
  }

  /** Svet o'chdi: filialda hozir ishda turganlarning hammasiga bitta vaqtda «Chiqish». */
  private async allOutScreen(
    chatId: string,
    branch: Branch,
    severalBranches: boolean,
    button: BranchButton,
    language: HrBotLanguage,
    now: Date,
    typed?: string,
  ): Promise<HrBotScreen> {
    const { day, page, arg } = button;
    const back = () => this.staffScreen(branch, severalBranches, day, page, language, now);
    const { items, openBefore } = await this.hr.today(branch.id, localDate(now), now);
    const working = [...openBefore, ...items].flatMap((item) => {
      const came = item.segments.find((segment) => segment.state === 'open')?.in;
      return came ? [{ ...item, cameAt: toDate(came.date, came.time) }] : [];
    });
    if (working.length === 0) return withNote(menuText(language, 'allNobody'), await back());

    if (arg) {
      const at = unpackTime(arg);
      let count = 0;
      for (const { staffId, date } of working) {
        const missed = await this.hr.missedPunch(staffId, date, now);
        if (!missed?.live || !isOut(missed) || at <= missed.after || at > missed.before) continue;
        await this.manage.punch(await this.hr.findStaff(staffId), missed.status, at, `tg:${chatId}`);
        count++;
      }
      const note = count
        ? menuText(language, 'allDone', { count: String(count), time: clock(at) })
        : menuText(language, 'allNobody');
      return withNote(note, await back());
    }

    // yozilgan soat: oxirgi marta shu soat bo'lgan payt (yarim tundan keyin yozsa — kechagi)
    const at = typed ? timeWithin(typed, new Date(now.getTime() - 86_400_000), now)! : minuteOf(now);
    this.expectTime(chatId, button, now);
    const place = { branchId: branch.id, day, page };
    return {
      text: allOutText(language, branch.name, working, at),
      keyboard: [
        [
          {
            text: menuText(language, typed ? 'atTime' : 'atNow', { time: clock(at) }),
            callback_data: buttonData({ screen: 'allOut', ...place, arg: packTime(at) }),
          },
        ],
        [{ text: menuText(language, 'back'), callback_data: buttonData({ screen: 'staff', ...place }) }],
      ],
    };
  }

  private async managerName(chatId: string): Promise<string> {
    const manager = await this.dataSource.manager.findOneBy(HrBotManager, { chatId });
    return manager?.name ?? '';
  }
}

const withNote = (note: string, { text, keyboard }: HrBotScreen): HrBotScreen => ({
  text: `${note}\n\n${text}`,
  keyboard,
});

const personOf = (staff: HrStaff, branch: Branch) => ({
  fullName: hrFullName(staff),
  employeeNo: staff.employeeNo,
  branchName: branch.name,
});

const dateOf = (day: HrMenuDay, now: Date) => addDays(localDate(now), day === 'today' ? 0 : -1);

/** "Bugun" / "Kecha" — tanlangani belgilangan. */
const dayRow = (language: HrBotLanguage, day: HrMenuDay, to: (day: HrMenuDay) => string) =>
  (['today', 'yesterday'] as const).map((target) => ({
    text: `${target === day ? '✓ ' : ''}${menuText(language, target)}`,
    callback_data: to(target),
  }));
