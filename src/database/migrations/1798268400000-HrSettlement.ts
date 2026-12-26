import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hisob-kitob (2026-12-26): `hr_payments.settledAt` — shu to'lov bilan xodimning hisobi yopilgan payt. Birinchi hisob
 * shu versiya o'rnatilgan kundan boshlanadi (`hr_balance_from`): undan oldingi kunlar puli tizimdan tashqarida berilgan.
 */
export class HrSettlement1798268400000 implements MigrationInterface {
  name = 'HrSettlement1798268400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "hr_payments" ADD "settledAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value")
       VALUES ('hr_balance_from', to_char(now() AT TIME ZONE 'UTC' + interval '5 hours', 'YYYY-MM-DD'))
       ON CONFLICT ("key") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "settings" WHERE "key" = 'hr_balance_from'`);
    await queryRunner.query(`ALTER TABLE "hr_payments" DROP COLUMN "settledAt"`);
  }
}
