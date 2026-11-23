import { Column, Entity, PrimaryColumn } from 'typeorm';
import { ID_LENGTH } from '../common/columns';
import type { LocalizedText } from '../common/types';

/**
 * "Boshqa" guruhi — o'chirilmaydi: o'chirilgan guruhdagi mahsulotlar shunga o'tadi (2026-11-23). Nomi, ikonkasi
 * tahrirlanadi.
 */
export const OTHER_GROUP_ID = 'other';

/**
 * Ombor mahsulotlari guruhi (2026-11-23 gacha kodda qattiq yozilgan 8 ta edi — migratsiya `IngredientGroups` ularni
 * o'sha id lar bilan yozdi). Faqat admin qo'shadi, tahrirlaydi, o'chiradi va suradi; omborda saralash, guruh ikonkasi
 * va kioskdagi taom tarkibi uchun — qoldiq, retsept va sotuvga ta'sir qilmaydi.
 */
@Entity('ingredient_groups')
export class IngredientGroup {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id: string;

  @Column({ type: 'jsonb' })
  name: LocalizedText;

  /** ikonka manzili (web ilovadagi to'plamdan: `/images/icons/bread.png`); bo'sh satr — ikonkasiz */
  @Column({ length: 255, default: '' })
  icon: string;

  /** omborda guruhlar shu tartibda chiqadi */
  @Column({ type: 'int' })
  sortOrder: number;

  /**
   * `false` — guruhdagi mahsulotlar kioskdagi taom tarkibida ko'rinmaydi: mijozga "tarkibi: quti, yog', ziravor" deb
   * chiqmasin (avvalgi `NON_COMPOSITION_GROUPS` — `cleaning`, `other`).
   */
  @Column({ default: true })
  inComposition: boolean;
}
