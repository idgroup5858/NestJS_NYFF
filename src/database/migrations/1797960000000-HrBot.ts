import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Filiallar HR boti — hamma filial uchun bitta (2026-12-22): ulangan rahbar chatlari (`hr_bot_managers`, `branchId` bo'sh —
 * hamma filial) va filial HR dasturi olib ketadigan so'rovlar — Start / Stop va to'lov / ruxsat xabarlari
 * (`hr_bot_requests`). Token, til, rejim va havolalar — `settings` da (`telegram_hr_*`).
 */
export class HrBot1797960000000 implements MigrationInterface {
  name = 'HrBot1797960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "hr_bot_managers" ("id" SERIAL NOT NULL, "chatId" character varying(32) NOT NULL, "branchId" character varying(40), "username" character varying(64), "name" character varying(128) NOT NULL DEFAULT '', "linkedAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_6a9a8c52961825db8bfc8484b9b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_1a69965101d14757d3bd7fabf6" ON "hr_bot_managers" ("chatId") WHERE "branchId" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_28797ee711870291d1bbe6000e" ON "hr_bot_managers" ("chatId", "branchId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_bot_requests" ("id" SERIAL NOT NULL, "branchId" character varying(40) NOT NULL, "kind" character varying(10) NOT NULL, "chatId" character varying(32) NOT NULL DEFAULT '', "token" character varying(40) NOT NULL DEFAULT '', "name" character varying(200) NOT NULL DEFAULT '', "uid" uuid, "managers" boolean NOT NULL DEFAULT false, "text" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_45e315ea09b5e5d5387aceeb1f0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e0451914477c888051389ca71f" ON "hr_bot_requests" ("branchId", "id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_bot_managers" ADD CONSTRAINT "FK_9fa128018a0210107ba0432e368" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_bot_requests" ADD CONSTRAINT "FK_138a1a7d3e3bd35dc985adbfe03" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "hr_bot_requests" DROP CONSTRAINT "FK_138a1a7d3e3bd35dc985adbfe03"`);
    await queryRunner.query(`ALTER TABLE "hr_bot_managers" DROP CONSTRAINT "FK_9fa128018a0210107ba0432e368"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e0451914477c888051389ca71f"`);
    await queryRunner.query(`DROP TABLE "hr_bot_requests"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_28797ee711870291d1bbe6000e"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_1a69965101d14757d3bd7fabf6"`);
    await queryRunner.query(`DROP TABLE "hr_bot_managers"`);
  }
}
