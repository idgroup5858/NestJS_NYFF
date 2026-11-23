import { IsString, MaxLength } from 'class-validator';
import { fail } from './errors';
import type { LocalizedText } from './types';

/** Uch tildagi nom. O'zbekchasi majburiy (servisda `name_required`); ruscha / inglizcha bo'sh bo'lishi mumkin. */
export class LocalizedTextDto {
  @IsString()
  @MaxLength(200)
  uz: string;

  @IsString()
  @MaxLength(200)
  ru: string;

  @IsString()
  @MaxLength(200)
  en: string;
}

/** O'zbekcha nom majburiy (`name_required`); ruscha / inglizcha bo'sh qolsa ekranda o'zbekchasi ko'rinadi. */
export function cleanName(name: LocalizedText): LocalizedText {
  const clean = { uz: name.uz.trim(), ru: name.ru.trim(), en: name.en.trim() };
  if (!clean.uz) fail('name_required');
  return clean;
}
