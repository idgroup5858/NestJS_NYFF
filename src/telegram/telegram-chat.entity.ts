import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { ID_LENGTH } from '../common/columns';
import { User } from '../users/user.entity';

/**
 * Qaysi bot: `main` — asosiy (AI savollar, smena hisoboti, FaceID ruxsati, zaxira nusxa), `stock` — ombor boti (yangi
 * kirim va "kam qoldi" xabarlari). Bitta odam ikkalasiga ulansa — chat id bir xil, shuning uchun kalit `(bot, chatId)`.
 */
export type BotSlot = 'main' | 'stock';
export const BOT_SLOTS: BotSlot[] = ['main', 'stock'];

/** Start link orqali ulangan Telegram chati — shu xodim nomidan AI'dan foydalanadi (asosiy bot) / xabar oladi. */
@Entity('telegram_chats')
export class TelegramChat {
  @PrimaryColumn({ type: 'varchar', length: 8, default: 'main' })
  bot: BotSlot;

  /** Telegram chat id (shaxsiy chatda — foydalanuvchining Telegram id'si) */
  @PrimaryColumn({ type: 'varchar', length: 32 })
  chatId: string;

  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  /** Telegram'dagi `@username` (bo'lmasligi mumkin) */
  @Column({ type: 'varchar', length: 64, nullable: true })
  username: string | null;

  /** Telegram'dagi ism-familiya */
  @Column({ type: 'varchar', length: 128, default: '' })
  name: string;

  @Column({ type: 'timestamptz' })
  linkedAt: Date;
}
