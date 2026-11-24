import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { fail } from '../common/errors';
import { newId } from '../common/ids';
import { cleanName } from '../common/localized.dto';
import { IngredientGroup, OTHER_GROUP_ID } from './ingredient-group.entity';
import { Ingredient } from './ingredient.entity';
import { SaveIngredientGroupDto } from './warehouse.dto';

/**
 * Ombor guruhlari (2026-11-23): ro'yxat — admin va ta'minotchi, qolgani — faqat admin. O'chirilgan guruhdagi
 * mahsulotlar "Boshqa" ga o'tadi (foydalanuvchi tanladi — taqiqlash emas); "Boshqa" ning o'zi o'chirilmaydi.
 */
@Injectable()
export class IngredientGroupsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  list() {
    return this.dataSource.manager.find(IngredientGroup, { order: { sortOrder: 'ASC' } });
  }

  /** Yangisi ro'yxat oxiriga qo'shiladi. */
  async save(input: SaveIngredientGroupDto & { id?: string }): Promise<IngredientGroup> {
    const em = this.dataSource.manager;
    const fields = { name: cleanName(input.name), icon: input.icon.trim(), inComposition: input.inComposition };
    if (input.id) {
      await this.get(em, input.id);
      await em.update(IngredientGroup, input.id, fields);
      return this.get(em, input.id);
    }
    const row = await em
      .createQueryBuilder(IngredientGroup, 'g')
      .select('MAX(g.sortOrder)', 'max')
      .getRawOne<{ max: number | null }>();
    const group: IngredientGroup = { id: newId('grp'), ...fields, sortOrder: Math.max(0, row?.max ?? 0) + 1 };
    await em.insert(IngredientGroup, group);
    return group;
  }

  /**
   * Guruhni o'chirish: ichidagi mahsulotlar (faol bo'lmaganlari ham) "Boshqa" ning oxiriga, o'z tartibida o'tadi — web
   * buni tasdiqlash oynasida oldindan aytadi. "Boshqa" — `invalid_input`. Guruh qatori qulflanadi: shu paytda
   * saqlanayotgan mahsulot (u ham guruhni qulflab tekshiradi) o'tmay qolmasin.
   */
  async remove(id: string): Promise<void> {
    if (id === OTHER_GROUP_ID) fail('invalid_input', OTHER_GROUP_ID);
    await this.dataSource.transaction(async (em) => {
      await this.get(em, id, true);
      const [row] = await em.query<{ max: number | null }[]>(
        `SELECT MAX("sortOrder") AS max FROM ingredients WHERE "group" = $1`,
        [OTHER_GROUP_ID],
      );
      const offset = Math.max(0, row?.max ?? 0);
      await em.update(Ingredient, { group: id }, { group: OTHER_GROUP_ID, sortOrder: () => `"sortOrder" + ${offset}` });
      await em.delete(IngredientGroup, { id });
    });
  }

  /** Bir pog'ona yuqoriga (-1) yoki pastga (+1); chetda bo'lsa o'zgarmaydi. */
  async move(id: string, direction: -1 | 1): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await this.get(em, id);
      const groups = await em.find(IngredientGroup, { order: { sortOrder: 'ASC' }, lock: { mode: 'pessimistic_write' } });
      const index = groups.findIndex((group) => group.id === id);
      const target = groups[index];
      const other = groups[index + direction];
      if (!target || !other) return;
      await em.update(IngredientGroup, target.id, { sortOrder: other.sortOrder });
      await em.update(IngredientGroup, other.id, { sortOrder: target.sortOrder });
    });
  }

  private async get(em: EntityManager, id: string, lock = false): Promise<IngredientGroup> {
    const group = await em.findOne(IngredientGroup, { where: { id }, ...(lock && { lock: { mode: 'pessimistic_write' } }) });
    return group ?? fail('not_found', `ingredient group ${id}`);
  }
}
