import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ombor mahsulotlarini admin guruh ichida suradi (2026-11-24): `ingredients.sortOrder`. Borlari — har guruhda hozir
 * webda ko'ringan tartibda (o'zbekcha nom bo'yicha alifbo) 1, 2, 3… — ro'yxat o'zgarmaydi.
 */
export class IngredientSortOrder1793950000000 implements MigrationInterface {
  name = 'IngredientSortOrder1793950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingredients" ADD "sortOrder" integer NOT NULL DEFAULT 0`);
    const rows: { id: string; group: string; uz: string }[] = await queryRunner.query(
      `SELECT "id", "group", COALESCE("name"->>'uz', '') AS "uz" FROM "ingredients"`,
    );
    // web shu tartibda ko'rsatardi: `localeCompare` (SQL ORDER BY tutuq belgisi va harf katta-kichikligini boshqacha saralaydi)
    rows.sort((a, b) => a.uz.localeCompare(b.uz) || (a.id < b.id ? -1 : 1));
    const positions = new Map<string, number>();
    const ids: string[] = [];
    const orders: number[] = [];
    for (const row of rows) {
      const position = (positions.get(row.group) ?? 0) + 1;
      positions.set(row.group, position);
      ids.push(row.id);
      orders.push(position);
    }
    if (ids.length === 0) return;
    await queryRunner.query(
      `UPDATE "ingredients" AS i SET "sortOrder" = v.position
       FROM unnest($1::varchar[], $2::int[]) AS v(id, position) WHERE i."id" = v.id`,
      [ids, orders],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingredients" DROP COLUMN "sortOrder"`);
  }
}
