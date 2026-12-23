import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * HR davomat (admin panel, 2026-12-22): filial xodimlari va terminaldan o'tishlari (`hr_staff`, `hr_events` — filial HR
 * dasturi yuboradi), oylik ma'lumotlari — ish rejasi, jarima, ruxsat, to'lov (`hr_plans`, `hr_penalties`, `hr_leaves`,
 * `hr_payments`) va almashinuv holati (`hr_links`).
 */
export class HrDavomat1797970000000 implements MigrationInterface {
  name = 'HrDavomat1797970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "hr_links" ("branchId" character varying(40) NOT NULL, "importedAt" TIMESTAMP WITH TIME ZONE, "syncedAt" TIMESTAMP WITH TIME ZONE, "staffHash" character varying(64) NOT NULL DEFAULT '', "seq" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_ca349bcdb8d7f67185edca02c10" PRIMARY KEY ("branchId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_plans" ("id" character varying(40) NOT NULL, "branchId" character varying(40), "name" character varying(100) NOT NULL, "shift" character varying(10) NOT NULL, "payType" character varying(10) NOT NULL, "checkIn" character varying(5), "checkOut" character varying(5), "breakStart" character varying(5), "breakEnd" character varying(5), "overtimeIn" character varying(5), "overtimeOut" character varying(5), "checkPenalty" boolean NOT NULL DEFAULT false, "breakPenalty" boolean NOT NULL DEFAULT false, "overtimePenalty" boolean NOT NULL DEFAULT false, "workDays" integer array NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_5653acc45fe33f3dd35e86343b3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_penalties" ("id" character varying(40) NOT NULL, "branchId" character varying(40), "payType" character varying(10) NOT NULL, "thresholdMinutes" integer NOT NULL, "amount" bigint NOT NULL, "kind" character varying(10) NOT NULL, CONSTRAINT "PK_970271ac890faf618b3417b704e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_staff" ("id" character varying(40) NOT NULL, "branchId" character varying(40) NOT NULL, "uid" uuid NOT NULL, "employeeNo" integer NOT NULL, "firstName" character varying(100) NOT NULL, "lastName" character varying(100) NOT NULL, "middleName" character varying(100), "status" character varying(10) NOT NULL, "dismissedAt" date, "removedAt" TIMESTAMP WITH TIME ZONE, "addedAt" date NOT NULL, "salary" bigint NOT NULL DEFAULT '0', "overtimeRate" bigint NOT NULL DEFAULT '0', "overtimeType" character varying(10) NOT NULL DEFAULT 'hourly', "planId" character varying(40), "penaltyEnabled" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_224e7ca66e3361ce44ef3ed18bb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_8d4b4f1d8973942b1df2746bb6" ON "hr_staff" ("branchId", "uid") `,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_events" ("staffId" character varying(40) NOT NULL, "occurredAt" TIMESTAMP WITH TIME ZONE NOT NULL, "date" date NOT NULL, "time" character varying(8) NOT NULL, "status" character varying(16) NOT NULL, "label" character varying(64), CONSTRAINT "PK_bb7bd268ee2641c972b5c575a70" PRIMARY KEY ("staffId", "occurredAt"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_35da03dfd5acdc9712d7db1d6d" ON "hr_events" ("date") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_546ca160712b9c25fa1815e5be" ON "hr_events" ("staffId", "date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "hr_leaves" ("id" character varying(40) NOT NULL, "staffId" character varying(40) NOT NULL, "type" character varying(10) NOT NULL, "dateFrom" date, "dateTo" date, "date" date, "timeFrom" character varying(5), "timeTo" character varying(5), "comment" character varying(500), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_4405aa4f85e70e2ad1a857433b3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_988f9fce4829ae82eff7ca2b58" ON "hr_leaves" ("staffId") `);
    await queryRunner.query(
      `CREATE TABLE "hr_payments" ("id" character varying(40) NOT NULL, "staffId" character varying(40) NOT NULL, "type" character varying(10) NOT NULL, "amount" bigint NOT NULL, "method" character varying(10) NOT NULL, "comment" character varying(500), "date" date NOT NULL, "time" character varying(8) NOT NULL, "salarySnapshot" bigint NOT NULL DEFAULT '0', "createdBy" character varying(40), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_7b14c47c58b8ad44a86c340d926" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_86372a64459126f3413792705d" ON "hr_payments" ("date") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_abe39129719764edfb72870d3b" ON "hr_payments" ("staffId", "date") `,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_links" ADD CONSTRAINT "FK_ca349bcdb8d7f67185edca02c10" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_plans" ADD CONSTRAINT "FK_c06496bfed56ab5e9c61394ee33" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_penalties" ADD CONSTRAINT "FK_94c126dd8849426111a76ca241c" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_staff" ADD CONSTRAINT "FK_859a673c9dc175f174f14b8d182" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_staff" ADD CONSTRAINT "FK_387c3fa2b5ca44d22a14c5a016a" FOREIGN KEY ("planId") REFERENCES "hr_plans"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_events" ADD CONSTRAINT "FK_d76febb924375e904503fc03818" FOREIGN KEY ("staffId") REFERENCES "hr_staff"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_leaves" ADD CONSTRAINT "FK_988f9fce4829ae82eff7ca2b58b" FOREIGN KEY ("staffId") REFERENCES "hr_staff"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "hr_payments" ADD CONSTRAINT "FK_06cfedab51f3d1929bb15427c59" FOREIGN KEY ("staffId") REFERENCES "hr_staff"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "hr_payments" DROP CONSTRAINT "FK_06cfedab51f3d1929bb15427c59"`);
    await queryRunner.query(`ALTER TABLE "hr_leaves" DROP CONSTRAINT "FK_988f9fce4829ae82eff7ca2b58b"`);
    await queryRunner.query(`ALTER TABLE "hr_events" DROP CONSTRAINT "FK_d76febb924375e904503fc03818"`);
    await queryRunner.query(`ALTER TABLE "hr_staff" DROP CONSTRAINT "FK_387c3fa2b5ca44d22a14c5a016a"`);
    await queryRunner.query(`ALTER TABLE "hr_staff" DROP CONSTRAINT "FK_859a673c9dc175f174f14b8d182"`);
    await queryRunner.query(`ALTER TABLE "hr_penalties" DROP CONSTRAINT "FK_94c126dd8849426111a76ca241c"`);
    await queryRunner.query(`ALTER TABLE "hr_plans" DROP CONSTRAINT "FK_c06496bfed56ab5e9c61394ee33"`);
    await queryRunner.query(`ALTER TABLE "hr_links" DROP CONSTRAINT "FK_ca349bcdb8d7f67185edca02c10"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_abe39129719764edfb72870d3b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_86372a64459126f3413792705d"`);
    await queryRunner.query(`DROP TABLE "hr_payments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_988f9fce4829ae82eff7ca2b58"`);
    await queryRunner.query(`DROP TABLE "hr_leaves"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_546ca160712b9c25fa1815e5be"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_35da03dfd5acdc9712d7db1d6d"`);
    await queryRunner.query(`DROP TABLE "hr_events"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_8d4b4f1d8973942b1df2746bb6"`);
    await queryRunner.query(`DROP TABLE "hr_staff"`);
    await queryRunner.query(`DROP TABLE "hr_penalties"`);
    await queryRunner.query(`DROP TABLE "hr_plans"`);
    await queryRunner.query(`DROP TABLE "hr_links"`);
  }
}
