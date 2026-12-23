import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Branch } from '../branches/branch.entity';
import { ID_LENGTH } from '../common/columns';
import type { HrBotLanguage } from './hr-bot.texts';

/**
 * HR botiga ulangan rahbar chati: `branchId: null` — hamma filial xabarlari, aks holda faqat shu filialniki (bitta chat
 * bir nechta filialga ulanishi mumkin — har biriga bitta yozuv). Xabarlarni filial HR dasturi o'zi yuboradi — ro'yxatni
 * markazdan oladi.
 */
@Entity('hr_bot_managers')
@Index(['chatId', 'branchId'], { unique: true })
@Index(['chatId'], { unique: true, where: '"branchId" IS NULL' })
export class HrBotManager {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 32 })
  chatId: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId: string | null;

  @ManyToOne(() => Branch, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch | null;

  /** Telegram'dagi `@username` (bo'lmasligi mumkin) */
  @Column({ type: 'varchar', length: 64, nullable: true })
  username: string | null;

  /** Telegram'dagi ism-familiya (guruhda — guruh nomi) */
  @Column({ type: 'varchar', length: 128, default: '' })
  name: string;

  @Column({ type: 'timestamptz' })
  linkedAt: Date;
}

/**
 * `start` — xodim o'z havolasida Start bosdi, `stop` — obunani bekor qildi yoki botni blokladi, `notice` — admin
 * panelda to'lov yoki ruxsat kiritildi: tayyor matnni filial shu xodimga (va rahbarlarga) yuboradi.
 */
export type HrBotRequestKind = 'start' | 'stop' | 'notice';

/**
 * Filial HR dasturiga yetkaziladigan so'rov. Botni faqat markaz tinglaydi, xodimlar ro'yxati esa filialda — filial
 * so'rovni o'zi olib ketadi (`POST /hr/bot/sync`), bajargach shu yerdan o'chiriladi. Filial kompyuteri o'chiq bo'lsa —
 * yonguncha kutadi.
 */
@Entity('hr_bot_requests')
@Index(['branchId', 'id'])
export class HrBotRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId: string;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branchId' })
  branch?: Branch;

  @Column({ type: 'varchar', length: 10 })
  kind: HrBotRequestKind;

  /** `notice` da — bo'sh (kimga borishini filial biladi) */
  @Column({ type: 'varchar', length: 32, default: '' })
  chatId: string;

  /** `start` — xodim havolasidagi kod (kimniki ekanini filial biladi); `stop` — bo'sh */
  @Column({ type: 'varchar', length: 40, default: '' })
  token: string;

  /** Telegram'dagi ism va `@username` — filial obunachilar ro'yxatida ko'rsatadi */
  @Column({ type: 'varchar', length: 200, default: '' })
  name: string;

  /** `notice` — qaysi xodimga (`hr_staff.uid`) */
  @Column({ type: 'uuid', nullable: true })
  uid: string | null;

  /** `notice` — rahbarlarga ham */
  @Column({ default: false })
  managers: boolean;

  /** `notice` — xabar matni (HTML) ikkala tilda: qaysi birida yuborishni filial o'z boti tiliga qarab tanlaydi */
  @Column({ type: 'jsonb', nullable: true })
  text: Record<HrBotLanguage, string> | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
