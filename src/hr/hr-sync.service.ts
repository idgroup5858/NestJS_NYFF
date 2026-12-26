import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, MoreThan, Not } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { fail } from '../common/errors';
import { newId, sha256 } from '../common/ids';
import { addDays, localDate, localTime } from '../domain/hr-time';
import { FaceIdService } from '../faceid/faceid.service';
import type { HrEventRowDto, HrImportDto, HrStaffRowDto, HrSyncDto } from './hr.dto';
import { HrEvent, HrLeave, HrLink, HrPastTerms, HrPayment, HrPenalty, HrPlan, HrStaff } from './hr.entities';

/** Filialga beriladigan ruxsatlar — undan eskisi u yerdagi davomat ko'rinishiga kerak emas. */
const LEAVES_DAYS = 400;
/** INSERT bo'lagi (Postgres parametrlar chegarasi). */
const CHUNK = 500;
/** Filialda o'chirilgan xodim shu muddat ichida qayta paydo bo'lsa — o'sha yozuv; keyinroq bo'lsa — qayta ishga kirgan. */
const RETURN_MS = 31 * 86_400_000;
/** HR dasturi terminalga ismni shu uzunlikda yozadi. */
const DEVICE_NAME = 32;

type PlanTerms = Omit<HrPlan, 'branchId' | 'branch' | 'createdAt'>;
type LeaveTerms = Omit<HrLeave, 'id' | 'staffId' | 'staff' | 'createdAt'> & { uid: string };

/** Filial HR dasturi davomatni ko'rsatishi uchun: reja va ruxsatlar. Oylik summasi berilmaydi. */
export interface HrTerms {
  plans: PlanTerms[];
  staff: { uid: string; planId: string | null; penaltyEnabled: boolean }[];
  leaves: LeaveTerms[];
}

export interface HrSyncResult {
  /** filialdagi oylik, reja, to'lovlar hali ko'chirilmagan — bo'lsa `POST /hr/import` */
  needImport: boolean;
  /** xodimlar ro'yxati eskirgan — keyingi so'rovda to'liq yuborilsin */
  needStaff: boolean;
  /** markaz tanimaydigan xodimlar: ularning o'tishlari saqlanmadi, ro'yxat bilan qayta yuboriladi */
  unknown: string[];
  /** markaz oldingi o'tishlarni yo'qotgan (zaxiradan tiklangan yoki tozalangan) — hammasi qayta yuborilsin */
  needEvents: boolean;
  /** keyingi so'rovda qaytariladi (`HrLink.seq`) */
  seq: number;
  revision: string;
  /** faqat o'zgargan bo'lsa */
  terms?: HrTerms;
}

/**
 * Filial HR dasturidan davomat (2026-12-22): xodimlar ro'yxati va terminaldan o'tishlar (surat yo'q). Filial o'zi
 * yuboradi (lokal tarmoqda, markaz unga ulana olmaydi); internet uzilsa — filialda kutadi. Bitta filialning so'rovlari
 * navbat bilan bajariladi (`hr_links` qatori qulflanadi). Qayta yuborilgani takror yozilmaydi.
 */
@Injectable()
export class HrSyncService {
  private readonly logger = new Logger('HrSync');

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly faceId: FaceIdService,
  ) {}

  async sync(branchId: string, dto: HrSyncDto, now = new Date()): Promise<HrSyncResult> {
    // filial kartochkasidagi "HR: 3 daqiqa oldin" ham shu bilan yangilanadi
    await this.faceId.ping(branchId, now);
    return this.dataSource.transaction(async (em) => {
      const link = await lockLink(em, branchId);
      if (dto.staff) {
        await this.applyStaff(em, branchId, dto.staff, now);
        link.staffHash = dto.staffHash;
      }
      const needEvents = link.seq < dto.seq;
      const unknown = await saveEvents(em, branchId, dto.events);
      // filial hammasini qayta yuborishga ulgurmagan bo'lsa — keyingi so'rovda yana so'raladi
      if (dto.events.length > 0 && !needEvents) link.seq++;
      link.syncedAt = now;
      await em.save(HrLink, link);

      const terms = await readTerms(em, branchId, now);
      const revision = sha256(JSON.stringify(terms)).slice(0, 32);
      return {
        needImport: link.importedAt === null,
        needStaff: link.staffHash !== dto.staffHash,
        unknown,
        needEvents,
        seq: link.seq,
        revision,
        ...(dto.revision === revision ? {} : { terms }),
      };
    });
  }

  /**
   * Filialda shu paytgacha yuritilgan oylik, ish rejasi, jarima, ruxsat va to'lovlarni bir marta ko'chirish. Keyin ular
   * faqat admin panelda — takroriy so'rov hech narsani o'zgartirmaydi. Bo'sh ma'lumot (yangi o'rnatilgan dastur)
   * "ko'chirildi" deb belgilanmaydi: keyin haqiqiy bazasi bilan ulansa — o'shanda ko'chadi.
   */
  async import(branchId: string, dto: HrImportDto, now = new Date()): Promise<{ imported: boolean }> {
    return this.dataSource.transaction(async (em) => {
      const link = await lockLink(em, branchId);
      if (link.importedAt || isEmptyImport(dto)) return { imported: false };
      await this.applyStaff(em, branchId, dto.staff, now);
      const staff = await em.findBy(HrStaff, { branchId });
      const idOf = new Map(staff.map((person) => [person.uid, person.id]));

      const plans = dto.plans.map(({ ref, ...plan }) => ({ ref, row: planRow(plan, branchId, now) }));
      await insertChunks(
        em,
        HrPlan,
        plans.map((plan) => plan.row),
      );
      const planOf = new Map(plans.map((plan) => [plan.ref, plan.row.id]));
      await insertChunks(
        em,
        HrPenalty,
        dto.penalties.map(({ payType, thresholdMinutes, amount, kind }) => ({
          id: newId('hpn'),
          branchId,
          payType,
          thresholdMinutes,
          amount,
          kind,
        })),
      );
      for (const { uid, planRef, salary, overtimeRate, overtimeType, penaltyEnabled } of dto.terms) {
        const planId = (planRef != null && planOf.get(planRef)) || null;
        await em.update(
          HrStaff,
          // admin panelda allaqachon belgilangan bo'lsa — o'shanisi qoladi
          { branchId, uid, salary: 0, overtimeRate: 0, planId: IsNull() },
          { salary, overtimeRate, overtimeType, planId, penaltyEnabled: penaltyEnabled && planId !== null },
        );
      }
      await insertChunks(
        em,
        HrLeave,
        dto.leaves.flatMap(({ uid, type, dateFrom, dateTo, date, timeFrom, timeTo, comment, createdAt }) => {
          const staffId = idOf.get(uid);
          if (!staffId) return [];
          return {
            id: newId('hlv'),
            staffId,
            type,
            dateFrom: dateFrom ?? null,
            dateTo: dateTo ?? null,
            date: date ?? null,
            timeFrom: timeFrom ?? null,
            timeTo: timeTo ?? null,
            comment: comment ?? null,
            // filial soati oldinda bo'lsa ham admin panelda kiritilganidan ajralib tursin ([reset])
            createdAt: new Date(Math.min(Date.parse(createdAt), now.getTime())),
          };
        }),
      );
      await insertChunks(
        em,
        HrPayment,
        dto.payments.flatMap(
          ({ uid, type, amount, method, comment, date, time, salarySnapshot, createdAt }) => {
            const staffId = idOf.get(uid);
            if (!staffId) return [];
            return {
              id: newId('hpy'),
              staffId,
              type,
              amount,
              method,
              comment: comment ?? null,
              date,
              time,
              salarySnapshot,
              createdBy: null,
              createdAt: new Date(createdAt),
              settledAt: null,
            };
          },
        ),
      );
      link.importedAt = now;
      await em.save(HrLink, link);
      this.logger.log(
        `${branchId}: ko'chirildi — ${dto.staff.length} xodim, ${dto.plans.length} reja, ${dto.leaves.length} ruxsat, ${dto.payments.length} to'lov`,
      );
      return { imported: true };
    });
  }

  /**
   * Filialning HR davomatdagi hamma ma'lumotini tozalash (admin): bu filialga boshqa kompyuterning HR dasturi ulanib
   * qolgan bo'lsa. Filialdagi dastur keyingi almashinuvda ro'yxat, o'tishlar va oylik ma'lumotlarini boshidan yuboradi.
   * Admin panelda to'lov, ruxsat yoki filial rejasi kiritilgan, o'tishlar qo'lda tuzatilgan bo'lsa — `in_use`: ular
   * filialda yo'q, qaytmaydi.
   */
  async reset(branchId: string): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      if (!(await em.existsBy(Branch, { id: branchId }))) fail('not_found', `branch ${branchId}`);
      const link = await lockLink(em, branchId);
      const createdAt = MoreThan(link.importedAt ?? new Date(0));
      const entered =
        (await em.existsBy(HrPayment, [
          { staff: { branchId }, createdBy: Not(IsNull()) },
          // HR botidan qilingan hisob-kitob
          { staff: { branchId }, settledAt: Not(IsNull()) },
        ])) ||
        (await em.existsBy(HrLeave, { staff: { branchId }, createdAt })) ||
        (await em.existsBy(HrPlan, { branchId, createdAt })) ||
        (await em.existsBy(HrEvent, [
          { staff: { branchId }, manual: true },
          { staff: { branchId }, ignored: true },
        ]));
      if (entered) fail('in_use', 'hr');
      const staff = await em.find(HrStaff, { where: { branchId }, select: { id: true } });
      await em.delete(HrPayment, { staffId: In(staff.map((person) => person.id)) });
      // o'tish va ruxsatlar ham birga o'chadi
      for (const entity of [HrStaff, HrPlan, HrPenalty]) await em.delete(entity, { branchId });
      await em.update(HrLink, { branchId }, { importedAt: null, staffHash: '', seq: 0 });
    });
    this.logger.warn(`${branchId}: HR davomat ma'lumotlari tozalandi — filialdan qayta so'raladi`);
  }

  /**
   * Filialdagi to'liq ro'yxat. Yozuv [uid] bo'yicha topiladi; HR dasturi qayta o'rnatilgan bo'lsa (hamma uid yangi) —
   * tabel raqami va ismi bir xil, ro'yxatda qolmagan yozuv o'sha odam deb olinadi: oyligi va to'lovlari saqlanadi.
   * Ro'yxatda yo'q xodim — bo'shatilgan hisoblanadi (hech narsasi bo'lmasa — o'chiriladi).
   */
  private async applyStaff(
    em: EntityManager,
    branchId: string,
    rows: HrStaffRowDto[],
    now: Date,
  ): Promise<void> {
    const existing = await em.findBy(HrStaff, { branchId });
    const byUid = new Map(existing.map((person) => [person.uid, person]));
    const incoming = new Set(rows.map((row) => row.uid));
    const orphans = existing.filter((person) => !incoming.has(person.uid));
    const returning = (person: HrStaff) =>
      !person.removedAt || now.getTime() - person.removedAt.getTime() < RETURN_MS;
    const added: HrStaff[] = [];

    for (const row of rows) {
      const { uid, employeeNo, firstName, lastName, status, addedAt } = row;
      const fields = {
        uid,
        employeeNo,
        firstName,
        lastName,
        middleName: row.middleName ?? null,
        status,
        dismissedAt: status === 'dismissed' ? (row.dismissedAt ?? localDate(now)) : null,
        removedAt: null,
      };
      let person = byUid.get(uid);
      if (!person) {
        const index = orphans.findIndex(
          (orphan) => orphan.employeeNo === employeeNo && returning(orphan) && samePerson(orphan, row),
        );
        if (index >= 0) [person] = orphans.splice(index, 1);
      }
      if (person) {
        // qayta o'rnatilgan dasturda "qo'shilgan kun" yangi — davomat tarixi yo'qolmasin
        const patch = { ...fields, addedAt: person.addedAt < addedAt ? person.addedAt : addedAt };
        const changed = Object.entries(patch).some(([key, value]) => person[key as keyof HrStaff] !== value);
        if (changed) await em.update(HrStaff, person.id, patch);
      } else {
        added.push({
          ...fields,
          id: newId('hst'),
          branchId,
          addedAt,
          salary: 0,
          overtimeRate: 0,
          overtimeType: 'hourly',
          planId: null,
          penaltyEnabled: false,
        });
      }
    }
    await insertChunks(em, HrStaff, added);

    for (const person of orphans) {
      if (person.removedAt) continue;
      if (await isBlank(em, person)) await em.delete(HrStaff, person.id);
      else {
        await em.update(HrStaff, person.id, {
          status: 'dismissed',
          dismissedAt: person.dismissedAt ?? localDate(now),
          removedAt: now,
        });
      }
    }
  }
}

/** Filial qatori qulflanadi (bo'lmasa — yaratiladi): bitta filialning ikki so'rovi aralashib ketmasin. */
async function lockLink(em: EntityManager, branchId: string): Promise<HrLink> {
  await em.createQueryBuilder().insert().into(HrLink).values({ branchId }).orIgnore().execute();
  return em.findOneOrFail(HrLink, { where: { branchId }, lock: { mode: 'pessimistic_write' } });
}

/**
 * O'tishlarni yozadi; bir xil vaqtdagisi — yangilanadi (tugmasiz o'tish holati keyin aniqlashishi mumkin). Admin hisobdan
 * chiqargani (`ignored`) shunday qoladi.
 */
async function saveEvents(em: EntityManager, branchId: string, events: HrEventRowDto[]): Promise<string[]> {
  if (events.length === 0) return [];
  const staff = await em.find(HrStaff, {
    where: { branchId, uid: In([...new Set(events.map((event) => event.uid))]) },
    select: { id: true, uid: true },
  });
  const idOf = new Map(staff.map((person) => [person.uid, person.id]));
  const unknown = new Set<string>();
  // bitta INSERT da bir qator ikki marta bo'lmasin (ON CONFLICT DO UPDATE xato beradi)
  const rows = new Map<string, Omit<HrEvent, 'staff' | 'ignored' | 'editedBy'>>();
  for (const { uid, occurredAt, status, label } of events) {
    const staffId = idOf.get(uid);
    if (!staffId) {
      unknown.add(uid);
      continue;
    }
    const at = new Date(occurredAt);
    rows.set(`${staffId} ${at.getTime()}`, {
      staffId,
      occurredAt: at,
      date: localDate(at),
      time: localTime(at),
      status,
      label: label ?? null,
      manual: false,
    });
  }
  if (rows.size > 0) await em.upsert(HrEvent, [...rows.values()], ['staffId', 'occurredAt']);
  return [...unknown];
}

/** Filialga: uning rejalari (umumiylari ham), xodimlarining rejasi va ruxsatlari. Tartib doimiy — `revision` shundan. */
async function readTerms(em: EntityManager, branchId: string, now: Date): Promise<HrTerms> {
  const since = addDays(localDate(now), -LEAVES_DAYS);
  const plans = await em.find(HrPlan, {
    where: [{ branchId }, { branchId: IsNull() }],
    order: { id: 'ASC' },
  });
  const staff = await em.find(HrStaff, {
    where: { branchId, removedAt: IsNull() },
    order: { uid: 'ASC' },
    select: { id: true, uid: true, planId: true, penaltyEnabled: true },
  });
  const leaves = await em
    .createQueryBuilder(HrLeave, 'l')
    .innerJoinAndSelect('l.staff', 's')
    .where('s.branchId = :branchId AND s.removedAt IS NULL', { branchId })
    .andWhere('COALESCE(l.dateTo, l.date) >= :since', { since })
    .orderBy('l.id', 'ASC')
    .getMany();
  return {
    plans: plans.map(({ branchId: _branch, createdAt: _created, ...plan }) => plan),
    staff: staff.map(({ uid, planId, penaltyEnabled }) => ({ uid, planId, penaltyEnabled })),
    leaves: leaves.map(({ staff: person, type, dateFrom, dateTo, date, timeFrom, timeTo, comment }) => ({
      uid: person!.uid,
      type,
      dateFrom,
      dateTo,
      date,
      timeFrom,
      timeTo,
      comment,
    })),
  };
}

export function planRow(
  plan: Omit<HrImportDto['plans'][number], 'ref'>,
  branchId: string | null,
  now: Date,
): HrPlan {
  return {
    id: newId('hpl'),
    branchId,
    name: plan.name.trim(),
    shift: plan.shift,
    payType: plan.payType,
    checkIn: plan.checkIn ?? null,
    checkOut: plan.checkOut ?? null,
    breakStart: plan.breakStart ?? null,
    breakEnd: plan.breakEnd ?? null,
    overtimeIn: plan.overtimeIn ?? null,
    overtimeOut: plan.overtimeOut ?? null,
    checkPenalty: plan.checkPenalty ?? false,
    breakPenalty: plan.breakPenalty ?? false,
    overtimePenalty: plan.overtimePenalty ?? false,
    workDays: [...plan.workDays].sort((a, b) => a - b),
    createdAt: now,
  };
}

/** Hech qanday oylik ma'lumoti yo'q — ko'chiradigan narsa yo'q. */
const isEmptyImport = ({ plans, penalties, leaves, payments, terms }: HrImportDto): boolean =>
  [plans, penalties, leaves, payments].every((rows) => rows.length === 0) &&
  terms.every(({ salary, overtimeRate }) => salary === 0 && overtimeRate === 0);

type PersonName = { firstName: string; lastName: string; middleName?: string | null };

/** So'zlar tartibi va katta-kichik harfidan qat'i nazar. */
const words = (...parts: (string | null | undefined)[]): string =>
  parts.filter(Boolean).join(' ').toLowerCase().split(/\s+/).filter(Boolean).sort().join(' ');

/**
 * Qayta o'rnatilgan dasturdagi o'sha odammi. Xodimlar terminaldan qayta olingan bo'lsa ism so'z bo'yicha boshqacha
 * bo'linadi ("Abdul Aziz" + "Karimov" → "Abdul" + "Aziz" + "Karimov"), otasining ismi yo'qoladi, uzuni esa kesiladi.
 */
function samePerson(old: PersonName, row: PersonName): boolean {
  const full = (person: PersonName) => words(person.firstName, person.lastName, person.middleName);
  // ikkalasida ham otasining ismi bor — faqat to'liq mos kelsa (ismdosh boshqa odam bo'lmasin)
  if (old.middleName && row.middleName) return full(old) === full(row);
  const incoming = [words(row.firstName, row.lastName), full(row)];
  return [
    words(old.firstName, old.lastName),
    full(old),
    words(`${old.firstName} ${old.lastName}`.slice(0, DEVICE_NAME)),
  ].some((name) => incoming.includes(name));
}

/** Oyligi (oldingisi ham), rejasi, o'tishi, ruxsati va to'lovi yo'q — yo'qotadigan narsasi yo'q. */
async function isBlank(em: EntityManager, { id, salary, planId }: HrStaff): Promise<boolean> {
  if (salary > 0 || planId) return false;
  for (const entity of [HrPayment, HrLeave, HrEvent, HrPastTerms])
    if (await em.existsBy(entity, { staffId: id })) return false;
  return true;
}

async function insertChunks<T extends object>(
  em: EntityManager,
  target: new () => T,
  rows: T[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await em.insert(target, rows.slice(i, i + CHUNK) as never);
}
