import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * HR davomat (2026-12-25): avvalgi haq shartlari (`hr_past_terms` — stavka o'zgarsa o'tgan kunlar eskisida qoladi) va
 * o'tishlarni qo'lda tuzatish (`hr_events.manual`, `ignored`, `editedBy`).
 */
export class HrPayroll1798208479732 implements MigrationInterface {
  name = 'HrPayroll1798208479732';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "hr_past_terms" ("staffId" character varying(40) NOT NULL, "to" date NOT NULL, "salary" bigint NOT NULL, "overtimeRate" bigint NOT NULL, "overtimeType" character varying(10) NOT NULL, "planId" character varying(40), "penaltyEnabled" boolean NOT NULL, CONSTRAINT "PK_805f3f54753560325885154a69a" PRIMARY KEY ("staffId", "to"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_9be73fecd3b65ccc832908f295" ON "hr_past_terms" ("planId") `);
    await queryRunner.query(`ALTER TABLE "hr_events" ADD "manual" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "hr_events" ADD "ignored" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "hr_events" ADD "editedBy" character varying(40)`);
    await queryRunner.query(
      `ALTER TABLE "hr_past_terms" ADD CONSTRAINT "FK_b5e9eb23dda9b09aa4e371360b0" FOREIGN KEY ("staffId") REFERENCES "hr_staff"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_past_terms" ADD CONSTRAINT "FK_9be73fecd3b65ccc832908f2951" FOREIGN KEY ("planId") REFERENCES "hr_plans"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "hr_past_terms" DROP CONSTRAINT "FK_9be73fecd3b65ccc832908f2951"`);
    await queryRunner.query(`ALTER TABLE "hr_past_terms" DROP CONSTRAINT "FK_b5e9eb23dda9b09aa4e371360b0"`);
    await queryRunner.query(`ALTER TABLE "hr_events" DROP COLUMN "editedBy"`);
    await queryRunner.query(`ALTER TABLE "hr_events" DROP COLUMN "ignored"`);
    await queryRunner.query(`ALTER TABLE "hr_events" DROP COLUMN "manual"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9be73fecd3b65ccc832908f295"`);
    await queryRunner.query(`DROP TABLE "hr_past_terms"`);
  }
}
