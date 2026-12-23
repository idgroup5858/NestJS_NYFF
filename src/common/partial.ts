import type { Type } from '@nestjs/common';
import { getMetadataStorage, ValidateIf } from 'class-validator';

/**
 * PATCH tanasi: [Base] DTO sining hamma maydoni ixtiyoriy — yuborilmagani tekshirilmaydi va o'zgarmaydi. `null` — faqat
 * asl DTO da ruxsat berilgan (`@IsOptional`) maydonlarda.
 */
export function PartialDto<T extends object>(Base: Type<T>): Type<Partial<T>> {
  class Partial extends (Base as Type<object>) {}
  const fields = getMetadataStorage()
    .getTargetValidationMetadatas(Base, '', false, false)
    .map((meta) => meta.propertyName);
  for (const field of new Set(fields)) {
    ValidateIf((_dto, value) => value !== undefined)(Partial.prototype, field);
  }
  return Partial as Type<never>;
}
