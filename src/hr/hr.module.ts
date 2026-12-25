import { Module } from '@nestjs/common';
import { FaceIdModule } from '../faceid/faceid.module';
import { HrBotModule } from '../hr-bot/hr-bot.module';
import { HrBotMenu } from './hr-bot-menu';
import { HrManageService } from './hr-manage.service';
import { HrSyncService } from './hr-sync.service';
import { HrAdminController, HrSyncController } from './hr.controller';
import { HrService } from './hr.service';

/** HR davomat (2026-12-22): xodimlar davomati va oyligi bitta joyda — ma'lumotni filial HR dasturlari yuboradi. */
@Module({
  imports: [FaceIdModule, HrBotModule],
  controllers: [HrAdminController, HrSyncController],
  providers: [HrService, HrManageService, HrSyncService, HrBotMenu],
})
export class HrModule {}
