import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { HR_BOT_LANGUAGES, HR_EVENT_MODES, type HrBotLanguage, type HrEventMode } from './hr-bot.texts';

export class HrBotSettingsDto {
  @IsOptional()
  @IsIn(HR_BOT_LANGUAGES)
  language?: HrBotLanguage;

  @IsOptional()
  @IsIn(HR_EVENT_MODES)
  eventMode?: HrEventMode;
}

export class HrBotLinkDto {
  /** qaysi filial havolasi; berilmasa yoki `null` — hamma filial uchun umumiysi */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  branchId?: string | null;
}

/** Filial HR dasturi (har 5 soniyada): bajarilgan so'rovlar va o'zidagi sozlamalar belgisi. */
export class HrBotSyncDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  done: number[];

  /** oxirgi olingan sozlamalar belgisi — o'zgarmagan bo'lsa javobda sozlamalar qaytarilmaydi */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  revision?: string;
}
