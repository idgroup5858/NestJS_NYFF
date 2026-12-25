/** HR boti tili — hamma filial uchun bitta (admin "AI → Telegram → HR boti"). */
export const HR_BOT_LANGUAGES = ['uz', 'ru'] as const;
export type HrBotLanguage = (typeof HR_BOT_LANGUAGES)[number];

/**
 * Kelib-ketish xabarlari (filial HR dasturidagi bilan bir xil): `all` — har bir hodisa, `check` — faqat Kirish va
 * Chiqish (tushlik va qo'shimcha ishsiz), `daily` — xodimning shu kundagi birinchi Kirishi va birinchi Chiqishi.
 */
export const HR_EVENT_MODES = ['all', 'check', 'daily'] as const;
export type HrEventMode = (typeof HR_EVENT_MODES)[number];

/**
 * Markaz yozadigan javoblar (rahbarlar ulanishi, yordam). Kelib-ketish, to'lov va ruxsat xabarlarini hamda xodimning
 * "obuna bo'ldingiz" javobini filial HR dasturi o'zi yuboradi (`NestJS_HR_System_NYFF/src/telegram`). Rahbar menyusi
 * matnlari — `hr/hr-bot-menu.texts.ts`.
 */
const TEXT = {
  uz: {
    managerAll:
      "✅ Siz rahbar sifatida ulandingiz: hamma filial xodimlarining kelib-ketishi va to'lov xabarlari shu yerga keladi.{menu}\n\nBekor qilish: /stop",
    managerBranch:
      "✅ Siz rahbar sifatida ulandingiz: {branch} — xodimlarning kelib-ketishi va to'lov xabarlari shu yerga keladi.{menu}\n\nBekor qilish: /stop",
    already: 'ℹ️ Siz allaqachon ulangansiz ({scope}).{menu}\n\nBekor qilish: /stop',
    /** faqat shaxsiy chatda — guruhda menyu yo'q */
    menuHint: '\n\n📋 Kim ishda, qancha ishladi va puli — /menu',
    menuCommand: 'Kim ishda va bugungi hisob',
    stopCommand: 'Obunani bekor qilish',
    menuFailed: "⚠️ Ma'lumotni olib bo'lmadi. Birozdan keyin qayta urinib ko'ring.",
    allBranches: 'hamma filial',
    invalidLink: "⚠️ Havola noto'g'ri yoki eskirgan. Administratordan yangi havola so'rang.",
    queued:
      "⏳ So'rovingiz qabul qilindi. {branch} dasturi hozir aloqada emas — kompyuter yoqilib, internetga ulangach shu yerga tasdiq keladi.",
    stopped: '🔕 Obuna bekor qilindi — xabarlar endi kelmaydi.',
    help: "Bu bot filiallardagi xodimlarning kelib-ketishi, to'lov va ruxsat xabarlarini yuboradi. Ulanish uchun administrator bergan havolani oching.",
    test: '✅ Sinov xabari. HR boti ishlayapti.',
    unlinked: '🔕 Administrator bu chatni HR botidan uzdi. Qayta ulanish uchun havola kerak.',
  },
  ru: {
    managerAll:
      '✅ Вы подключены как руководитель: сюда будут приходить приходы/уходы сотрудников всех филиалов и уведомления о выплатах.{menu}\n\nОтключиться: /stop',
    managerBranch:
      '✅ Вы подключены как руководитель: {branch} — сюда будут приходить приходы/уходы сотрудников и уведомления о выплатах.{menu}\n\nОтключиться: /stop',
    already: 'ℹ️ Вы уже подключены ({scope}).{menu}\n\nОтключиться: /stop',
    menuHint: '\n\n📋 Кто на работе, сколько отработал и заработал — /menu',
    menuCommand: 'Кто на работе и расчёт за сегодня',
    stopCommand: 'Отменить подписку',
    menuFailed: '⚠️ Не удалось получить данные. Попробуйте чуть позже.',
    allBranches: 'все филиалы',
    invalidLink: '⚠️ Ссылка неверная или устарела. Попросите у администратора новую.',
    queued:
      '⏳ Запрос принят. Программа филиала {branch} сейчас не на связи — подтверждение придёт сюда, когда компьютер включат и появится интернет.',
    stopped: '🔕 Подписка отменена — уведомления больше не придут.',
    help: 'Этот бот присылает уведомления о приходах и уходах сотрудников филиалов, выплатах и отгулах. Чтобы подключиться, откройте ссылку от администратора.',
    test: '✅ Тестовое сообщение. HR-бот работает.',
    unlinked: '🔕 Администратор отключил этот чат от HR-бота. Для повторного подключения нужна ссылка.',
  },
} as const;

export type HrBotTextKey = keyof (typeof TEXT)['uz'];

export function hrBotText(
  lang: HrBotLanguage,
  key: HrBotTextKey,
  params: Record<string, string> = {},
): string {
  return TEXT[lang][key].replace(/\{(\w+)\}/g, (match: string, name: string) => params[name] ?? match);
}
