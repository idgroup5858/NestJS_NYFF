import { Module } from '@nestjs/common';
import { FaceIdModule } from '../faceid/faceid.module';
import { TelegramModule } from '../telegram/telegram.module';
import { HrBotController, HrBotSyncController } from './hr-bot.controller';
import { HrBotService } from './hr-bot.service';

/** Filiallar HR boti (2026-12-22) — hamma filial uchun bitta Telegram bot. */
@Module({
  imports: [FaceIdModule, TelegramModule],
  controllers: [HrBotController, HrBotSyncController],
  providers: [HrBotService],
  exports: [HrBotService],
})
export class HrBotModule {}
