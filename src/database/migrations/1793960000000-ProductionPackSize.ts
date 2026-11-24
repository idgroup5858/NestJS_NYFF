import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Chelak (qadoq) bilan" tayyorlash (2026-11-24): 4 chelak Mayonez Milter + soya, chili, ko'kat, chesnok → 5 chelak
 * Chesnok sousi — 1 chelak og'irligi (sarflanganlar jami ÷ chelak soni) hujjatda saqlanadi. Eski tayyorlashlar —
 * `null` (qadoqsiz), o'zgarmaydi.
 */
export class ProductionPackSize1793960000000 implements MigrationInterface {
  name = 'ProductionPackSize1793960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "productions" ADD "packSize" integer`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "productions" DROP COLUMN "packSize"`);
  }
}
