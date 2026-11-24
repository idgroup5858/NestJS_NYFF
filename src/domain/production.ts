import type { StockUnit } from '../common/enums';
import { unitSize } from './units';

/** Tayyorlashda sarflangan mahsulot: miqdor asosiy birlikda (g / ml / dona) va uning 1 birlik narxi. */
export interface CostLine {
  /** asosiy birlikda */
  qty: number;
  unit: StockUnit;
  packSize: number | null;
  /** 1 birlik (qadoqli — 1 dona) narxi, so'm; `null` — narxi yozilmagan */
  lastPrice: number | null;
}

/**
 * Sarflanganlar tannarxi, so'm (butun): har biri — miqdor × narx ÷ hisob birligi hajmi (48 kg go'sht × 90 000 / kg,
 * 20 dona tuxum × 45 000 / 30 talik qadoq). Birortasining narxi bo'lmasa — `null` (yarim tannarx noto'g'ri bo'lardi).
 */
export function productionCost(lines: CostLine[]): number | null {
  let total = 0;
  for (const line of lines) {
    if (line.lastPrice === null) return null;
    total += (line.qty * line.lastPrice) / unitSize(line.unit, line.packSize);
  }
  return Math.round(total);
}

/**
 * Tayyor mahsulotning 1 birlik (qadoqli — 1 dona) narxi, so'm: tannarx ÷ chiqqan miqdor. [baseQty] — asosiy birlikda,
 * > 0. 4 380 000 so'm, 498 dona katlet → 8 795 / dona.
 */
export function producedUnitPrice(cost: number, baseQty: number, unit: StockUnit, packSize: number | null): number {
  return Math.round((cost * unitSize(unit, packSize)) / baseQty);
}

/**
 * "Chelak (qadoq) bilan" tayyorlash (2026-11-24) mumkin bo'lgan mahsulot: kg / l va qadoq hajmi bor — Chesnok sousi
 * (1 dona = 2 700 g), Mayonez Milter (1 dona = 3 000 g). Shunday sarflangan qator ham qadoqda yoziladi: Milter "4" →
 * 12 000 g. Donali qadoq (tuxum, 30 talik) — yo'q: tuxum donada qoladi.
 */
export function packedLine(unit: StockUnit, packSize: number | null): boolean {
  return unit !== 'pcs' && packSize !== null;
}

/**
 * "Chelak bilan" tayyorlashda 1 qadoq og'irligi, asosiy birlikda (butun): sarflangan kg / l lar jami (1 ml = 1 g) ÷
 * chiqqan qadoq soni; donali sarflangan (tuxum) og'irlikka kirmaydi. [lines] — asosiy birlikda. Milter 12 000 g + soya
 * 500 ml + chili 200 g + ko'kat 200 g + chesnok 400 g = 13 300 g, 5 chelak → 2 660 g.
 */
export function packWeight(lines: { qty: number; unit: StockUnit }[], packs: number): number {
  const total = lines.reduce((sum, line) => sum + (line.unit === 'pcs' ? 0 : line.qty), 0);
  return Math.round(total / packs);
}
