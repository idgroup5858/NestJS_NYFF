import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AD_FITS,
  AD_INTERVAL_SEC,
  AD_POSITIONS,
  IMAGE_FOLDERS,
  MAX_AD_SLIDES,
  type AdFit,
  type AdPosition,
  type ImageFolder,
} from './images.service';

/** Yuklashdagi matn maydoni (multipart): qaysi papkaga. */
export class UploadImageDto {
  @IsIn(IMAGE_FOLDERS)
  folder: ImageFolder;
}

/** Kiosk bosh ekrani: 3 ta rasm yo'li (o'rtadagi, tepadagi, pastdagi). */
export class KioskImagesDto {
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  images: string[];
}

/** Kiosk reklamasining bitta rasmi: yo'li va bannerga qanday joylashishi. */
export class KioskAdSlideDto {
  @IsString()
  @MaxLength(255)
  image: string;

  @IsIn(AD_FITS)
  fit: AdFit;

  @IsIn(AD_POSITIONS)
  position: AdPosition;
}

/** Kiosk menyusi tepasidagi reklama: rasmlar (tartibi bilan) va almashish oralig'i. */
export class KioskAdsDto {
  @IsArray()
  @ArrayMaxSize(MAX_AD_SLIDES)
  @ValidateNested({ each: true })
  @Type(() => KioskAdSlideDto)
  slides: KioskAdSlideDto[];

  @IsInt()
  @Min(AD_INTERVAL_SEC.min)
  @Max(AD_INTERVAL_SEC.max)
  intervalSec: number;
}
