import type { Lang, MobilePlatform, OnlinePayment, PaymentMethod } from './enums';

/** Uch tildagi matn (taom, kategoriya, ombor mahsuloti nomlari). */
export type LocalizedText = Record<Lang, string>;

/** Xaritadagi nuqta (WGS84, gradusda). */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Filialning ish vaqti (`HH:MM`, mahalliy vaqt). `close < open` — yarim tundan o'tadi (18:00–03:00). */
export interface WorkHours {
  open: string;
  close: string;
}

export interface RecipeLine {
  ingredientId: string;
  /** asosiy birlikda: g / ml / dona */
  qty: number;
}

export interface PurchaseItem {
  ingredientId: string;
  /** ombor birligida (kg / l / dona); [packSize] bo'lsa — donada (qadoqda) */
  qty: number;
  /** 1 birlik ([packSize] bo'lsa — 1 dona) narxi — kirituvchi yozadi; eski (tasdiq kutayotgan) kirimda `null` bo'lishi mumkin */
  price: number | null;
  /** hujjat yozilgan paytdagi qadoq hajmi (asosiy birlikda) — mahsulotniki keyin o'zgarsa ham shu bilan hisoblanadi */
  packSize: number | null;
  /**
   * Normasi bor mahsulot (butun tovuq, 2026-11-19): omborga o'zi emas, shular qo'shilgan — har biri **asosiy birlikda**
   * (g / ml / dona), o'sha paytdagi norma bo'yicha. Oddiy qatorda yo'q.
   */
  outputs?: { ingredientId: string; qty: number }[];
}

export interface TransferItem {
  ingredientId: string;
  /** ombor birligida (kg / l / dona); [packSize] bo'lsa — donada (qadoqda) */
  qty: number;
  /** hujjat yozilgan paytdagi qadoq hajmi (asosiy birlikda) */
  packSize: number | null;
}

/**
 * Tayyorlashda sarflangan mahsulot. Miqdor **qadoqsiz** birlikda — kg / l / dona (oshpaz "20 ta tuxum" deydi, "0,67
 * qadoq" emas). "Chelak bilan" tayyorlashda (2026-11-24) qadoqli kg / l mahsulot (Mayonez Milter) — qadoqda: shunda
 * [packSize] — o'sha paytdagi qadoq hajmi (asosiy birlikda); qadoqsiz qatorda (va eski hujjatlarda) yo'q.
 */
export interface ProductionItem {
  ingredientId: string;
  qty: number;
  packSize?: number;
}

export interface OrderItem {
  productId: string;
  /** sotilgan paytdagi nom va narx — keyin menyu o'zgarsa ham chek o'zgarmaydi */
  name: LocalizedText;
  price: number;
  qty: number;
}

/** Aralash to'lov: tur bo'yicha summalar (yig'indisi = buyurtma summasi). */
export type PaymentSplit = Partial<Record<PaymentMethod, number>>;

/** Mobil ilovadan kelgan buyurtma: mijoz, telefon, manzil (faqat dostavkada), to'lovi va joylashuvi. */
export interface OnlineInfo {
  platform: MobilePlatform;
  name: string;
  phone: string;
  address: string;
  payment: OnlinePayment;
  /** mijoz belgilagan joy (GPS) — dostavkada majburiy, filial shu bo'yicha tanlanadi */
  location: LatLng | null;
}
