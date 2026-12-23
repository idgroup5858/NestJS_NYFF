import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Public, Roles } from '../auth/decorators';
import { HrBranchId, HrGuard } from '../faceid/hr.guard';
import { ConnectBotDto } from '../telegram/telegram.dto';
import { HrBotLinkDto, HrBotSettingsDto, HrBotSyncDto } from './hr-bot.dto';
import { HrBotService } from './hr-bot.service';

/** Filiallar HR boti sozlamasi (admin "AI → Telegram → HR boti"). Token javobda qaytmaydi. */
@Roles('admin')
@Controller('telegram/hr')
export class HrBotController {
  constructor(private readonly bot: HrBotService) {}

  @Get()
  status() {
    return this.bot.status();
  }

  @Put('token')
  connect(@Body() dto: ConnectBotDto) {
    return this.bot.connect(dto.token);
  }

  @Delete('token')
  @HttpCode(204)
  async disconnect() {
    await this.bot.disconnect();
  }

  @Patch('settings')
  settings(@Body() dto: HrBotSettingsDto) {
    return this.bot.updateSettings(dto);
  }

  /** Yangi rahbar havolasi: `branchId` — shu filialniki, bo'lmasa — umumiysi. */
  @Post('link')
  @HttpCode(200)
  regenerateLink(@Body() dto: HrBotLinkDto) {
    return this.bot.regenerateLink(dto.branchId ?? null);
  }

  @Delete('managers/:id')
  @HttpCode(204)
  async removeManager(@Param('id', ParseIntPipe) id: number) {
    await this.bot.removeManager(id);
  }

  @Post('test')
  @HttpCode(200)
  test() {
    return this.bot.sendTest();
  }
}

/** Filial HR dasturi uchun (`X-Hr-Key`) — bot sozlamalari va xodimlarning Start / Stop so'rovlari. */
@Public()
@UseGuards(HrGuard)
@Controller('hr/bot')
export class HrBotSyncController {
  constructor(private readonly bot: HrBotService) {}

  @Post('sync')
  @HttpCode(200)
  sync(@HrBranchId() branchId: string, @Body() dto: HrBotSyncDto) {
    return this.bot.sync(branchId, dto);
  }
}
