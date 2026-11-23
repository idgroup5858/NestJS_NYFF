import { MigrationInterface, QueryRunner } from 'typeorm';

/** Kodda qattiq yozilgan 8 ta guruh (2026-11-23 gacha): nomlari — web i18n dan, ikonkalari — `lib/groupIcons.ts` dan. */
const GROUPS: [id: string, uz: string, ru: string, en: string, icon: string, inComposition: boolean][] = [
  ['bread', 'Non', 'Хлеб', 'Bread', 'bread', true],
  ['meat', "Go'sht va tuxum", 'Мясо и яйца', 'Meat & eggs', 'cut-of-meat', true],
  ['vegetables', 'Sabzavotlar', 'Овощи', 'Vegetables', 'tomato', true],
  ['sauces', 'Souslar', 'Соусы', 'Sauces', 'canned-food', true],
  ['drinks', 'Ichimliklar', 'Напитки', 'Drinks', 'cup-with-straw', true],
  ['coffee', 'Kofe va choy', 'Кофе и чай', 'Coffee & tea', 'hot-beverage', true],
  ['cleaning', "Xo'jalik va tozalash", 'Хозтовары и уборка', 'Cleaning & supplies', 'sponge', false],
  ['other', 'Boshqa', 'Прочее', 'Other', 'basket', false],
];

/**
 * Ombor guruhlarini admin boshqaradi (2026-11-23): `ingredient_groups` jadvali, hozirgi 8 tasi **o'sha id lar bilan**
 * (mahsulotlardagi `group` o'zgarmaydi), `ingredients.group` — FK. Kioskdagi tarkibda ko'rinmaydiganlar (`cleaning`,
 * `other`) — `inComposition: false`. Ro'yxatda bo'lmagan qiymat (bo'lmasligi kerak — DTO tekshirardi) — `other` ga.
 */
export class IngredientGroups1793940000000 implements MigrationInterface {
  name = 'IngredientGroups1793940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "ingredient_groups" ("id" character varying(40) NOT NULL, "name" jsonb NOT NULL, "icon" character varying(255) NOT NULL DEFAULT '', "sortOrder" integer NOT NULL, "inComposition" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_282ce6ef65c31729329bfb8b438" PRIMARY KEY ("id"))`,
    );
    for (const [index, [id, uz, ru, en, icon, inComposition]] of GROUPS.entries()) {
      await queryRunner.query(
        `INSERT INTO "ingredient_groups" ("id", "name", "icon", "sortOrder", "inComposition") VALUES ($1, $2, $3, $4, $5)`,
        [id, JSON.stringify({ uz, ru, en }), `/images/icons/${icon}.png`, index + 1, inComposition],
      );
    }
    await queryRunner.query(`ALTER TABLE "ingredients" ALTER COLUMN "group" TYPE character varying(40)`);
    await queryRunner.query(
      `UPDATE "ingredients" SET "group" = 'other' WHERE "group" NOT IN (SELECT "id" FROM "ingredient_groups")`,
    );
    await queryRunner.query(
      `ALTER TABLE "ingredients" ADD CONSTRAINT "FK_9f2bc192ce8930de92156769047" FOREIGN KEY ("group") REFERENCES "ingredient_groups"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingredients" DROP CONSTRAINT "FK_9f2bc192ce8930de92156769047"`);
    // admin qo'shgan guruhlar qaytmaydi — ulardagi mahsulotlar `other` ga (eski 8 tadan biri bo'lsin)
    await queryRunner.query(
      `UPDATE "ingredients" SET "group" = 'other' WHERE "group" NOT IN (${GROUPS.map(([id]) => `'${id}'`).join(', ')})`,
    );
    await queryRunner.query(`ALTER TABLE "ingredients" ALTER COLUMN "group" TYPE character varying(20)`);
    await queryRunner.query(`DROP TABLE "ingredient_groups"`);
  }
}
