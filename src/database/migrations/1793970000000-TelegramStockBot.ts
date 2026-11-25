import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ikkinchi Telegram bot — "ombor boti" (2026-11-25): yangi kirim va "kam qoldi" xabarlari unga, asosiy botga — smena
 * hisoboti (AI, FaceID, zaxira ham o'sha yerda). Bitta odam ikkala botga ulansa chat id bir xil — kalit `(bot, chatId)`.
 * Eski chatlar — asosiy botniki (`main`). Ombor boti tokeni va start linklari — `settings` da (`telegram_stock_*`).
 */
export class TelegramStockBot1793970000000 implements MigrationInterface {
  name = 'TelegramStockBot1793970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "telegram_chats" ADD "bot" character varying(8) NOT NULL DEFAULT 'main'`);
    await queryRunner.query(`ALTER TABLE "telegram_chats" DROP CONSTRAINT "PK_1cd0e8e119f110578d356967864"`);
    await queryRunner.query(
      `ALTER TABLE "telegram_chats" ADD CONSTRAINT "PK_fae2ab0cda40f3c67542c8ea274" PRIMARY KEY ("bot", "chatId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "telegram_chats" WHERE "bot" <> 'main'`);
    await queryRunner.query(`ALTER TABLE "telegram_chats" DROP CONSTRAINT "PK_fae2ab0cda40f3c67542c8ea274"`);
    await queryRunner.query(
      `ALTER TABLE "telegram_chats" ADD CONSTRAINT "PK_1cd0e8e119f110578d356967864" PRIMARY KEY ("chatId")`,
    );
    await queryRunner.query(`ALTER TABLE "telegram_chats" DROP COLUMN "bot"`);
  }
}
