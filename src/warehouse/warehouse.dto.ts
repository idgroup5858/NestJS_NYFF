import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MOVEMENT_KINDS, PURCHASE_STATUSES, STOCK_UNITS } from '../common/enums';
import type { MovementKind, PurchaseStatus, StockUnit } from '../common/enums';
import { LocalizedTextDto } from '../common/localized.dto';
import { PageQuery } from '../common/pagination';

/** Ombor guruhi (faqat admin, 2026-11-23): tahrirda ham to'liq yuboriladi. */
export class SaveIngredientGroupDto {
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  name: LocalizedTextDto;

  /** ikonka manzili (`/images/icons/bread.png`); bo'sh satr — ikonkasiz */
  @IsString()
  @MaxLength(255)
  icon: string;

  /** `false` — guruhdagi mahsulotlar kioskdagi taom tarkibida ko'rinmaydi (qadoq, yog', ziravor) */
  @IsBoolean()
  inComposition: boolean;
}

/** Normadagi chiqish: chiqqan mahsulot va namunadan chiqqan miqdori (uning ombor birligida, qadoqsiz: kg / l / dona). */
export class YieldOutputDto {
  @IsString()
  @MaxLength(40)
  ingredientId: string;

  /** > 0 — servisda `invalid_qty` */
  @IsNumber()
  qty: number;
}

/** Norma namunasi: [qty] butun mahsulotdan (ombor birligida, qadoqsiz) [outputs] chiqadi. */
export class YieldNormDto {
  /** > 0 — servisda `invalid_qty` */
  @IsNumber()
  qty: number;

  /** 1…10 ta, takrorsiz, mahsulotning o'zi emas — servisda `invalid_input` */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => YieldOutputDto)
  outputs: YieldOutputDto[];
}

/** Qo'shish va tahrirlashda umumiy maydonlar (birlik — har birida o'zicha). */
class IngredientFieldsDto {
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  name: LocalizedTextDto;

  /** mavjud guruh id'si (`GET /ingredient-groups`) — aks holda servisda `invalid_input` */
  @IsString()
  @MaxLength(40)
  group: string;

  @IsBoolean()
  active: boolean;

  /**
   * 1 birlik (qadoq bo'lsa — 1 dona, aks holda kg / l / dona) narxi, so'm (butun ≥ 0 — servisda `invalid_price`). Admin
   * va ta'minotchi; berilmasa — o'zgarmaydi (qadoq hajmi o'zgarsa — yangi birlikka qayta hisoblanadi), `null` — narxsiz.
   * Kirim formasida oldindan yoziladi, har kirimda kirim narxiga yangilanadi.
   */
  @IsOptional()
  @IsNumber()
  lastPrice?: number | null;

  /**
   * Qadoq hajmi asosiy birlikda (g / ml / dona), butun 1–1 000 000 (servisda `invalid_qty`): 600 — 1 dona = 600 g.
   * Berilmasa — o'zgarmaydi (yangi mahsulotda — qadoqsiz), `null` — qadoqsiz.
   */
  @IsOptional()
  @IsNumber()
  packSize?: number | null;

  /**
   * Sarf materiali — yangi partiya kelganda eski qoldiq "Sarflandi" bo'ladi (admin va ta'minotchi). Berilmasa —
   * o'zgarmaydi (yangi mahsulotda — `false`).
   */
  @IsOptional()
  @IsBoolean()
  consumable?: boolean;

  /**
   * Norma — namuna: [qty] shu mahsulotdan [outputs] chiqadi (faqat admin; boshqa qiymat yuborgan ta'minotchi —
   * `forbidden`). Berilmasa — o'zgarmaydi, `null` — normasiz. Kirimda mahsulot o'zi emas, chiqqanlari omborga qo'shiladi.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => YieldNormDto)
  yieldNorm?: YieldNormDto | null;

  /**
   * Pishganda chiqishi: 1000 g xomdan necha g pishgan, butun 1…10 000 (faqat admin, faqat kg / l mahsulotda). Berilmasa
   * — o'zgarmaydi, `null` — yo'q. Berilgan bo'lsa retseptdagi son pishgan miqdor, sotuvda xomi ayriladi.
   */
  @IsOptional()
  @IsNumber()
  cookYield?: number | null;
}

export class UpdateIngredientDto extends IngredientFieldsDto {
  /**
   * Berilmasa yoki o'sha birlik — o'zgarmaydi. Boshqa birlik — faqat admin (`forbidden`). Qoldiq, chegara, retseptlar,
   * qadoq hajmi va hujjatlardagi sonlar o'zgarmaydi — endi yangi birlikda o'qiladi (kg / l ↔ dona: 5950 g → 5950 dona;
   * kg ↔ l — sonlar to'g'ri qoladi). kg / l ↔ dona: narx yuborilmasa bo'shatiladi, mahsulot tasdiq kutayotgan eski
   * kirimda bo'lsa — `pending_purchase`.
   */
  @IsOptional()
  @IsIn(STOCK_UNITS)
  unit?: StockUnit;
}

export class CreateIngredientDto extends IngredientFieldsDto {
  @IsIn(STOCK_UNITS)
  unit: StockUnit;
}

export class SetMinQtyDto {
  /** asosiy birlikda (g / ml / dona), butun son; 0 — kuzatilmaydi */
  @IsNumber()
  minQty: number;
}

export class SetStockQtyDto {
  /** yangi qoldiq, asosiy birlikda (g / ml / dona), butun 0…1 000 000 000 — servisda `invalid_qty` */
  @IsNumber()
  qty: number;
}

export class StockQuery {
  @IsOptional()
  @IsString()
  warehouseId?: string;
}

export class MovementsQuery extends PageQuery {
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @IsOptional()
  @IsString()
  ingredientId?: string;

  @IsOptional()
  @IsIn(MOVEMENT_KINDS)
  kind?: MovementKind;

  @IsOptional()
  @IsString()
  refId?: string;
}

export class DocumentLineDto {
  @IsString()
  @MaxLength(40)
  ingredientId: string;

  /** ombor birligida (kg / l / dona; qadoq hajmi berilgan mahsulotda — donada), > 0 — servisda `invalid_qty` */
  @IsNumber()
  qty: number;
}

export class PurchaseLineDto extends DocumentLineDto {
  /**
   * 1 birlik (qadoq bo'lsa — 1 dona, aks holda kg / l / dona) narxi, so'm — ta'minotchi kiritadi (butun ≥ 0, servisda
   * `invalid_price`). Mahsulotning "oxirgi narxi" shunga yangilanadi. Berilmasa — oxirgi narx; u ham yo'q — `invalid_price`.
   */
  @IsOptional()
  @IsNumber()
  price?: number;
}

export class CreatePurchaseDto {
  @IsString()
  @MaxLength(40)
  warehouseId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineDto)
  items: PurchaseLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** Faqat eski (2026-11-08 gacha yozilgan, tasdiq kutayotgan) kirim uchun. */
export class ApprovePurchaseDto {
  /** mahsulot id → 1 birlik (qatorda qadoq bo'lsa — 1 dona) narxi; berilmaganlari kirimdagi (oldingi) narxida qoladi */
  @IsOptional()
  @IsObject()
  prices?: Record<string, number>;
}

export class PurchasesQuery extends PageQuery {
  @IsOptional()
  @IsIn(PURCHASE_STATUSES)
  status?: PurchaseStatus;

  @IsOptional()
  @IsString()
  warehouseId?: string;
}

export class CreateTransferDto {
  @IsString()
  @MaxLength(40)
  fromWarehouseId: string;

  @IsString()
  @MaxLength(40)
  toWarehouseId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DocumentLineDto)
  items: DocumentLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class TransfersQuery extends PageQuery {
  /** shu ombordan chiqqan yoki kirgan ko'chirishlar */
  @IsOptional()
  @IsString()
  warehouseId?: string;
}

/** Tayyorlashda sarflangan mahsulot. */
export class ProductionLineDto {
  @IsString()
  @MaxLength(40)
  ingredientId: string;

  /**
   * qadoqsiz birlikda — kg / l / dona (qadoqli tuxum ham donada), > 0 — servisda `invalid_qty`; "chelak bilan" —
   * qadoqli kg / l mahsulot (Mayonez Milter) qadoqda
   */
  @IsNumber()
  qty: number;
}

/** Tayyorlash — doim markaziy omborda (2026-11-18). */
export class CreateProductionDto {
  /** tayyor mahsulot (katlet) */
  @IsString()
  @MaxLength(40)
  ingredientId: string;

  /** chiqqan miqdor, qadoqsiz birlikda — kg / l / dona, > 0 — servisda `invalid_qty`; "chelak bilan" — qadoqda */
  @IsNumber()
  qty: number;

  /**
   * "Chelak (qadoq) bilan" (2026-11-24): [qty] — qadoq (chelak) soni, kasr ham (4,5); qadoqli kg / l sarflangan ham
   * qadoqda. 1 qadoq og'irligi — sarflangan kg / l lar jami ÷ [qty], tayyor mahsulotning qadoq hajmi shunga yangilanadi.
   * Faqat qadoqli kg / l tayyor mahsulotda (aks holda `invalid_input`, `detail: packed`). Berilmasa — qadoqsiz.
   */
  @IsOptional()
  @IsBoolean()
  packed?: boolean;

  /** sarflanganlar; bo'sh — `empty_order`, tayyor mahsulotning o'zi — `invalid_input` */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionLineDto)
  items: ProductionLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ProductionsQuery extends PageQuery {
  /** shu mahsulot tayyorlanganlari (yangisi birinchi) */
  @IsOptional()
  @IsString()
  ingredientId?: string;
}
