# NYFF backend — API ma'lumotnomasi

NestJS 11 · PostgreSQL · Socket.IO 4. Kod bilan tekshirilgan holat: **2026-11-03**. API o'zgarsa — shu fayl ham
yangilanadi (`CLAUDE.md`).

Kimlar uchun: **Android ilova** (Kotlin + Jetpack Compose — mijoz ilovasi, [5-bo'lim](#5-mobil-ilova-oqimi-android)),
**kuryer ilovasi** (Android, [12-bo'lim](#12-kuryer-ilovasi-android)) va **web ilova** (`ReactJS_NYFF` — kassa, oshxona,
TV, kiosk, ombor, admin; [9-bo'lim](#9-web-ilovani-ulash)).

## Mundarija

1. [Server](#1-server)
2. [Kelishuvlar](#2-kelishuvlar)
3. [Xatolar](#3-xatolar)
4. [Kirish va huquqlar](#4-kirish-va-huquqlar)
5. [Mobil ilova oqimi (Android)](#5-mobil-ilova-oqimi-android)
6. [Ma'lumot turlari](#6-malumot-turlari)
7. [Endpointlar](#7-endpointlar)
8. [Socket.IO](#8-socketio)
9. [Web ilovani ulash](#9-web-ilovani-ulash)
10. [Yangi baza (birinchi ishga tushirish)](#10-yangi-baza-birinchi-ishga-tushirish)
11. [Cheklovlar va noaniq joylar](#11-cheklovlar-va-noaniq-joylar)
12. [Kuryer ilovasi (Android)](#12-kuryer-ilovasi-android)
13. [AI yordamchi va Telegram bot](#13-ai-yordamchi-va-telegram-bot)
14. [Offline kassa (internet yo'q paytda)](#14-offline-kassa-internet-yoq-paytda)
15. [FaceID (filial HR tizimi)](#15-faceid-filial-hr-tizimi)
16. [HR davomat](#16-hr-davomat)

---

## 1. Server

| | |
|---|---|
| REST | `http://<server>:3000/api/...` (global prefiks `api`) |
| Rasmlar | `http://<server>:3000/images/...` — prefikssiz. Menyudagi `image` / `icon` — `/images/...` bilan boshlanadigan yo'l yoki bo'sh satr; to'liq URL = `http://<server>:3000` + yo'l. Taom va kategoriya rasmlari (`/images/products/...`, `/images/categories/...`) — backendning `uploads` papkasidan (`IMAGES_DIR`, server ishga tushganda yo'q bo'lsa yaratiladi). Kategoriya ikonkalari (`/images/icons/...`) — web ilovaning o'zida: server tayyor web ilovani bersa (`UI_DIST`) — shu manzildan (web `/shorva/` ga ko'chgach ham ildizda), aks holda yo'q (404). Admin ro'yxati va yuklash — `GET` / `POST /api/images` ([7.3](#73-menyu)) |
| Socket.IO | shu port, standart yo'l `/socket.io`, standart namespace `/` (`api` prefiksi socket'ga tegishli emas) |
| Web sahifalar (2026-11-03) | domen ildizi `/` — **alohida sahifa** (`SITE_DIR`, hozircha vaqtinchalik bosh sahifa: logo); xodimlar tizimi (kassa, oshxona, ombor, TV, kiosk, admin) — **`/shorva/...`** (`UI_BASE`; `/shorva` → `/shorva/`). Eski `/kassa`, `/admin` va boshqa ildiz yo'llari — bosh sahifa (yo'naltirilmaydi — xodimlar tizimi manzili oshkor bo'lmasin). `/api`, `/socket.io`, `/images` — ildizda, o'zgarmagan (mobil ilovalar shu bilan) |
| Tinglash | `0.0.0.0` — lokal tarmoqdagi kassa, TV, kiosk va telefonlar ulanadi |
| Tekshirish | `GET /api/health` → `{ "ok": true }` (bazani tekshirmaydi) |

Android emulyatoridan kompyuterdagi server — `http://10.0.2.2:3000`. Server `http` (TLS yo'q) — Android'da cleartext
ruxsati kerak (`android:usesCleartextTraffic="true"` yoki `network_security_config`).

### Sozlamalar (`.env`)

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `PORT` | `3000` | |
| `TZ` | `Asia/Tashkent` | kunlik buyurtma raqami, ish vaqti, hisobot kunlari va soatlari shu zonada |
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | `localhost` `5432` `postgres` — `nyff` | baza bo'lmasa o'zi yaratiladi, migratsiyalar ishga tushganda bajariladi |
| `JWT_SECRET` | bo'sh | bo'sh bo'lsa birinchi ishga tushishda yaratilib bazada (`settings`) saqlanadi — qayta ishga tushganda tokenlar amal qilaveradi |
| `CORS_ORIGIN` | bo'sh — hammasi | vergul bilan ro'yxat. Socket.IO'da CORS doim ochiq |
| `ONLINE_REQUIRE_KASSA` | `1` | `0` — filial ochiqligi uchun "kassa ekrani ulangan" sharti o'chiq ([8.4](#84-kassa-ulangan-va-filial-online-holati)) |
| `JOBS` | yoqilgan | `off` — fon ishi (mobil buyurtmaning 5 daqiqalik qabul muddati) ishlamaydi |
| `THROTTLE` | yoqilgan | `off` — IP bo'yicha urinishlar chegarasi o'chiq (testlar) |
| `TRUST_PROXY` | `loopback` | proksi (Apache / nginx shu serverda) ortida mijoz IP si `X-Forwarded-For` dan — faqat shu kompyuterdan kelgan so'rovda (3000-portga to'g'ridan-to'g'ri ulangan mijoz IP sini soxtalashtira olmaydi). `off` — o'chiq; son — proksilar soni; boshqa — Express `trust proxy` (IP / tarmoqlar) |
| `IMAGES_DIR` | `uploads` | taom va kategoriya rasmlari papkasi, admin yuklaganlari ham (nisbiy — ishga tushirilgan papkaga nisbatan; git'ga kirmaydi) |
| `UI_DIST` | `../ReactJS_NYFF/dist` | tayyor web ilova (xodimlar tizimi); papka bo'lmasa — faqat API |
| `UI_BASE` | `/shorva` | xodimlar tizimi yo'li; web ilova ham shu bilan build qilinadi (`ReactJS_NYFF`: `UI_BASE=/... npm run build`, standart o'sha `/shorva`) — ikkalasi bir xil bo'lsin |
| `SITE_DIR` | `../ReactJS_NYFF/site` | domen ildizidagi sahifa papkasi (`index.html`, web loyihada — UI fayllari backendda saqlanmaydi); bo'lmasa — ildizda hech narsa (404). Serverda Apache ortida ishlatilmaydi — sahifani Apache `/var/www/newyork24` dan beradi |
| `GEMINI_API_KEY` | bo'sh | Google AI Studio kaliti; bo'sh — AI o'chiq (`ai_not_configured`, [13](#13-ai-yordamchi-va-telegram-bot)) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini modeli (javob, shevaga o'girish, ovozli savolni matnga o'girish) |
| `TELEGRAM` | yoqilgan | `off` — Telegram bot tinglanmaydi (testlar; token saqlanadi, lekin polling yo'q) |
| `PG_DUMP` | PATH dagi `pg_dump` | oylik zaxira nusxa uchun `pg_dump` yo'li; Windows'da PATH da bo'lmasa `C:\Program Files\PostgreSQL\<eng yangi>\bin\pg_dump.exe` ([13](#13-ai-yordamchi-va-telegram-bot)) |
| `NBU_API_KEY` `NBU_SECRET_KEY` `NBU_USERNAME` `NBU_PASSWORD` | bo'sh | Milliy Ecom (NBU) kalitlari; test sahifasi (`/shorva/nbu/test`) ham shulardan. Mobil ilovada karta ([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu)) — shu to'rttasi va `NBU_CALLBACK_*` **hammasi** yozilgan serverda yoqiladi; bittasi bo'sh bo'lsa o'chiq (qisman yozilgan bo'lsa — logda qaysi biri yo'q) |
| `NBU_BASE_URL` | `https://ecom.nbu.uz/epgate/api/v1` | bank API manzili |
| `NBU_SIGNATURE_ENCODING` | `hex` | `X-SIGNATURE` kodlash: `hex` yoki `base64` |
| `NBU_CALLBACK_USERNAME` `NBU_CALLBACK_PASSWORD` | bo'sh | bank callback'i (`POST /api/callback`) shu Basic login / parol bilan keladi |
| `PUBLIC_URL` | bo'sh | **ixtiyoriy.** Bank to'lovdan keyin mijozni `<domen>/api/mobile/payments/return` ga qaytaradi; domen — ilova murojaat qilgan manzil (Android'da qattiq yozilgan server; Apache ortida — `X-Forwarded-Host`; haqiqiy domen doim `https`). Yozilsa — shu domen ishlatiladi |
| `NBU_SESSION_TIMEOUT` | `900` | bank sahifasi necha soniya ochiq turadi (300 … 3600) |

---

## 2. Kelishuvlar

- **JSON**: so'rov va javob `application/json`, UTF-8.
- **Vaqt** (`createdAt`, `readyAt`, …): ISO-8601 UTC satr, millisoniya bilan — `"2026-10-27T05:12:33.123Z"` (Kotlin:
  `Instant.parse`). So'rovdagi oraliq filtrlari (`from`, `to`) ham ISO-8601.
- **Mahalliy sana** (`Expense.date`, hisobot `from` / `to`): `"YYYY-MM-DD"`, `Asia/Tashkent` bo'yicha.
- **Ish vaqti** (`workHours.open` / `close`): `"HH:MM"`, `Asia/Tashkent` bo'yicha.
- **Pul**: so'm, butun son (bazada `bigint`, JSON'da oddiy son; Kotlin'da `Long`).
- **Ombor miqdorlari**: qoldiq, retsept, chegara (`minQty`) va harakatlar — **asosiy birlikda**, butun son: g / ml /
  dona. Hujjatlar (kirim, ko'chirish qatorlari) va narxlar — **ombor birligida**: kg / l / dona, kasr bo'lishi mumkin
  (`12.5` kg → qoldiqqa `12500` g). Mahsulot birligi `Ingredient.unit`: `kg` → g, `l` → ml, `pcs` → dona.
  **Qadoq** (2026-11-04): `Ingredient.packSize` berilgan bo'lsa (600 — 1 dona ketchup = 600 g), hujjatlar va narx —
  **donada** (`10` dona → qoldiqqa `6000` g), retsept va qoldiq baribir grammda; qoldiq ekranda — to'liq donalar va
  ochilgani: 5950 g → "9 dona + 550 g". Hujjat qatorida yozilgan paytdagi hajm (`items[].packSize`) saqlanadi —
  mahsulotniki keyin o'zgarsa ham qator o'sha hajm bilan hisoblanadi.
  **Donali qadoq** (2026-11-18): `unit: 'pcs'` + `packSize` (tuxum — 1 qadoq = 30 dona) — kirim / ko'chirish `qty` si
  baribir **qadoqda**, qadoqdan tashqari dona — kasr: 1 qadoq + 20 dona → `qty: (1 * 30 + 20) / 30` (1,6666…), faqat
  50 dona → `50 / 30`, faqat 7 dona → `7 / 30`. Server `Math.round(qty * packSize)` qiladi — qoldiqqa aniq `50` / `7`
  dona tushadi (kasrni yaxlitlab yubormang: `1.67` → 50, lekin `1.6` → 48). Narx — 1 qadoq uchun, qator summasi
  `qty * price` (50 / 30 × 50 000 = 83 333). Ko'rsatishda qatorni `qty * packSize` donaga o'girib, qoldiq kabi
  bo'ling: "1 qadoq + 20 dona" (web, Telegram, AI shunday). Ketchup kabi `kg` / `l` qadog'i — avvalgidek bitta son.
- **ID**: satr, prefiks + 16 ta hex: `ord_3f2a9c1b7e4d8a05` (`br_`, `usr_`, `cat_`, `prd_`, `ing_`, `pur_`,
  `trf_`, `mov_`, `shf_`, `exp_`, `wh_`). Eski va sinov id'lari boshqacha (`br_chilonzor`, `burger-classic`) — id'ni hech qachon
  tahlil qilmang, faqat solishtiring.
- **Uch tildagi matn** — `LocalizedText = { uz: string, ru: string, en: string }`. `uz` majburiy, `ru` / `en` bo'sh
  satr bo'lishi mumkin — bo'sh bo'lsa `uz` ko'rsating.
- **Sahifalash** (ro'yxatda belgilangan joylarda): `?page=1&limit=50` (`page` ≥ 1, `limit` 1–500; standart `limit` —
  50, harakatlarda 100). Javob: `{ items: T[], total: number, page: number, limit: number }`.
- **`null`**: ixtiyoriy qiymat yo'q bo'lsa javobda `null` keladi (maydonning o'zi tushib qolmaydi).
- **Noma'lum maydonlar** so'rov tanasidan jimgina tashlanadi (xato emas). Shuning uchun `cashierId`, `createdBy`,
  `adminId`, `userId`, `decidedBy`, `source`, `status`, `number`, `total`, qatordagi `price`, kassada `branchId`
  — **yuborilsa ham e'tiborga olinmaydi**: xodim — tokendan, filial — tokendan, narx — bazadan. Kiosk va TV da esa
  filial — so'rovdagi `branchId` (majburiy; shu filialning TV / kiosk kodi bilan).
- **HTTP statuslar** — bitta qoida: yangi yozuv yaratish (`POST /orders`, `/kiosk/orders`, `/mobile/orders`,
  `/purchases`, `/transfers`, `/productions`, `/branches`, `/categories`, `/products`, `/ingredients`, `/ingredient-groups`,
  `/users`, `/expenses`) — `201`; amal (`login`, `admin-login`, `courier-login`, `unlock`, `confirm` / `ready` / `reopen` / `cancel`, smenani ochish / yopish, eski kirimni
  tasdiqlash / rad etish) va `GET` / `PATCH` / `PUT` — `200`; tanasiz natija — `204`: `PUT /auth/pin`, `PUT /auth/password`,
  `POST /categories/:id/move`, `POST /products/:id/move`, `POST /ingredient-groups/:id/move`, `POST /ingredients/:id/move`, barcha `DELETE` (`/branches`,
  `/categories`, `/products`, `/ingredients`, `/ingredient-groups`, `/users`, `/expenses`).
- **Bo'sh tana yo'q**: `200` javobda tana doim JSON obyekt — "yo'q" qiymat ichida keladi: `GET /shifts/current` →
  `{ shift: Shift | null }` (Retrofit / Moshi bo'sh tanada yiqilmasin).

---

## 3. Xatolar

Barcha biznes xatolari bir xil ko'rinishda:

```json
{ "statusCode": 409, "code": "branch_closed", "message": "Filial hozir buyurtma qabul qilmayapti", "detail": "br_chilonzor" }
```

- `code` — UI matnni shu bo'yicha o'z tilida ko'rsatadi (asosiy maydon).
- `message` — o'zbekcha standart matn (loglar, tarjimasiz mijozlar uchun).
- `detail` — ixtiyoriy texnik izoh (qaysi taom, qaysi id, `"287s"`); foydalanuvchiga to'g'ridan-to'g'ri ko'rsatmang.
- `invalid_input` da `detail` — DTO xatolari `; ` bilan: `"items.0.qty: qty must be a number conforming to the
  specified constraints"`.

NestJS / Express'ning o'z xatolari **`code` maydonisiz** keladi — mavjud bo'lmagan yo'l (`404 { message: "Cannot GET
/api/x", error: "Not Found" }`), buzilgan JSON (`400`), kutilmagan server xatosi (`500 { message: "Internal server
error" }`). `code` bo'lmasa — umumiy "Xatolik yuz berdi" ko'rsating.

### Kodlar

"Backend" ustunida ✔ — kod faqat serverda bor, web ilova i18n'iga (`src/i18n/*` → `errors`) qo'shilishi kerak.

| `code` | HTTP | Backend | `message` | Qachon |
|---|---|---|---|---|
| `not_found` | 404 | | Topilmadi | id bo'yicha yozuv yo'q; noto'g'ri `trackingToken`; buyurtma berilgan filial faol emas (`detail`: `branch … inactive`); TV navbatida (kod to'g'ri) filial faol emas; zaxira filial filialning o'zi (`PUT /branches/:id/delivery`) |
| `wrong_pin` | 401 | ✔ | PIN noto'g'ri | login / unlock / PIN almashtirish (`detail` — 2026-11-04 dan: blokkacha qolgan urinishlar, `"4"` … `"1"`; web kassa `"1"` da "1 ta urinish qoldi" deb ogohlantiradi). Offline kassa (`/api/offline/login`) — xuddi shunday |
| `invalid_pin` | 400 | | PIN 4 tadan 8 tagacha raqamdan iborat bo'lishi kerak | yangi PIN formati |
| `user_inactive` | 403 | | Bu xodim bloklangan | login / unlock |
| `empty_order` | 400 | | Ro'yxat bo'sh | buyurtma, kirim yoki ko'chirish qatorsiz |
| `product_unavailable` | 400 | | Bu taom hozir sotuvda yo'q | taom faol emas / shu filialda vaqtincha sotilmaydi (`detail`: productId) |
| `dine_in_only` | 400 | | Bu taom faqat zalda beriladi — olib ketish va dostavkaga yo'q | `dineInOnly` taom olib ketish / dostavka buyurtmasida (`detail`: productId) |
| `invalid_qty` | 400 | | Miqdor noto'g'ri | buyurtmada qty butun ≥ 1 emas; hujjatda qty ≤ 0; retseptda / chegarada butun emas |
| `invalid_price` | 400 | | Narx kiritilmagan | taom narxi butun ≥ 0 emas (0 — bepul taom); kirim qatorida narx manfiy / kasr yoki narx ham, `lastPrice` ham yo'q (`detail`: ingredientId); eski kirimni tasdiqlashda narx yo'q / manfiy |
| `invalid_status` | 409 | | Holat allaqachon o'zgargan | buyurtma holati o'tishga mos emas; mobil `dine_in` (`detail`: `mobile dine_in`) |
| `already_decided` | 409 | | Bu kirim allaqachon ko'rib chiqilgan | kirim qabul qilingan / tasdiqlangan / rad etilgan (yangi kirim — doim qabul qilingan) |
| `same_warehouse` | 400 | | Bir xil omborga ko'chirib bo'lmaydi | |
| `shift_not_open` | 409 | | Smena ochilmagan | kassirning shu filialda ochiq smenasi yo'q; smena allaqachon yopilgan |
| `shift_open_elsewhere` | 409 | ✔ | Boshqa filialda ochiq smenangiz bor — avval o'sha yerda topshiring yoki adminga ayting | kassir bir nechta filialda ishlaydi va boshqa filialda smenasi ochiq qolgan: `POST /auth/login`, `POST /shifts/current` (`detail`: **o'sha filial nomi** — ekranda ko'rsatiladi, `"Chilonzor"`). Kassirda bir vaqtda bitta ochiq smena ([7.5](#75-smenalar-shifts)) |
| `pending_purchase` | 409 | ✔ | Bu mahsulot tasdiq kutayotgan eski kirimda bor — avval «Kirimlar» da tasdiqlang yoki rad eting | `PATCH /ingredients/:id`: birlik kg / l ↔ dona o'zgarmoqda, mahsulot eski `pending` kirimda bor — tasdiqlanganda miqdor yangi birlikda hisoblanib qoldiqqa noto'g'ri son qo'shilardi (2026-11-08) |
| `name_required` | 400 | | Nomini kiriting | nom (o'zbekchasi) bo'sh |
| `insufficient_stock` | 409 | | Omborda yetarli mahsulot yo'q | ko'chirish qoldiqdan ko'p (`detail`: ingredientId). Sotuv qoldiqni manfiyga tushirishi mumkin — xato bermaydi |
| `branch_required` | 400 | | Filialni tanlang | admin `branchId` bermadi; kassir / oshpaz filialsiz (`branchIds: []`); bir nechta filialli xodim `POST /auth/login` da `branchId` bermadi; mobil olib ketishda `branchId` yo'q; `GET /tv/queue` da `branchId` yo'q |
| `invalid_amount` | 400 | | Summa noto'g'ri | to'lov turi yo'q; aralash to'lov noto'g'ri; summa / narx butun > 0 emas; chiqim sanasi formati (`detail`: `date`) |
| `self_action` | 403 | | O'zingizni bloklay olmaysiz va o'z rolingizni o'zgartira olmaysiz | |
| `recipe_required` | 400 | | Retseptga kamida bitta mahsulot qo'shing | |
| `phone_required` | 400 | | Telefon raqamini kiriting | mobil: telefonda 9 tadan kam raqam |
| `address_required` | 400 | | Yetkazib berish manzilini kiriting | mobil dostavkada `online.address` ham, `online.location` ham yo'q |
| `zone_too_small` | 400 | | Hudud kamida 3 ta nuqtadan iborat bo'lishi kerak | |
| `invalid_location` | 400 | | Xaritadagi nuqta noto'g'ri | \|lat\| > 90 yoki \|lng\| > 180 |
| `forbidden` | 403 | | Bu amal sizning rolingiz uchun emas | rol mos emas; boshqa filial buyurtmasi; admin yoki kuryer PIN yo'lida (`/auth/login`, `/auth/unlock`, `/auth/pin`); `POST /auth/login` da xodim ishlamaydigan filial (`detail`: `branch <id>`) |
| `invalid_image` | 400 | | Rasm JPG, PNG, WEBP yoki AVIF bo'lishi va 5 MB dan oshmasligi kerak | `POST /images`: fayl yo'q, turi ruxsatsiz, ichi aytilgan turga mos emas, 5 MB dan katta (20 MB dan kattasini multer o'zi `413` bilan qaytaradi — `code` siz) |
| `image_in_use` | 409 | | Bu rasm menyuda yoki kioskda ishlatilgan — avval u yerda boshqa rasmni tanlang | `DELETE /images/...`: rasm taomda, kategoriyada yoki kiosk ekranida (`detail` — qayerda) |
| `unauthorized` | 401 | ✔ | Avval tizimga kiring | token yo'q / eskirgan / xodim bloklangan / tokendagi filialdan olib tashlangan |
| `invalid_input` | 400 | ✔ | So'rov ma'lumotlari noto'g'ri | DTO tekshiruvi (tur, majburiy maydon, ruxsat etilgan qiymat, uzunlik); `workHours.open = close` |
| `too_many_attempts` | 429 | ✔ | Ko'p marta xato kiritildi — birozdan keyin urinib ko'ring | PIN bloki (`detail`: qolgan soniya, `"287s"` — 2026-11-04 dan blokni qo'ygan 5-xatoning o'zida ham, `"300s"`; offline kassada ham) yoki IP chegarasi (`detail` yo'q, `Retry-After` sarlavhasi, soniya). Web PIN pad blok paytida o'chadi va `detail` bo'yicha "4:59 dan keyin" sanaydi (`detail` siz — 1 daqiqa). TV / kiosk kodi uchun blok yo'q ([4.4](#44-tv-va-kiosk)) |
| `branch_closed` | 409 | ✔ | Filial hozir buyurtma qabul qilmayapti | mobil: tanlangan filial yopiq (`detail`: branchId) yoki dostavka uchun ochiq filial yo'q |
| `location_required` | 400 | ✔ | Yetkazib berish joyini xaritada belgilang (GPS) | mobil dostavkada `online.location` yo'q |
| `card_declined` | 402 | ✔ | Kartadan pul yechilmadi — boshqa kartani tanlang yoki bir martalik to'lov qiling | `POST /mobile/payments` saqlangan karta bilan: bank rad etdi (`FAILED`, mablag' yetmaydi va h.k.; `detail` — bank xabari), pul yechilmagan ([5.8](#58-boglangan-kartalar)) |
| `card_unavailable` | 503 | ✔ | Karta bilan to'lov hozir ishlamayapti — naqd to'lovni tanlang | `POST /mobile/payments`: serverda karta sozlanmagan (NBU sozlamalari to'liq emas) yoki bank to'lov ochmadi / javob bermadi ([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu)) |
| `off_duty` | 409 | ✔ | Avval «Ishdaman» ni yoqing | kuryer "Ishdaman" o'chiq holda buyurtma olmoqchi |
| `already_taken` | 409 | ✔ | Bu buyurtmani boshqa kuryer oldi | |
| `other_branch` | 409 | ✔ | Qo'lingizda boshqa filial buyurtmalari bor | kuryer bir vaqtda faqat bitta filialdan oladi (`detail`: qo'ldagi filial) |
| `courier_busy` | 409 | ✔ | Avval yo'ldagi buyurtmalarni yetkazing | yo'lga chiqqan kuryer yangi buyurtma ololmaydi |
| `not_ready` | 409 | ✔ | Hamma buyurtma hali tayyor emas | "Yo'lga chiqdim" — qo'ldagilarning biri hali tayyorlanmoqda (`detail`: raqamlar, `"12,15"`) |
| `wrong_login` | 401 | ✔ | Email yoki parol noto'g'ri | admin / kuryer kirishi: email yo'q yoki parol noto'g'ri (ikkalasida bir xil javob) |
| `wrong_password` | 401 | ✔ | Joriy parol noto'g'ri | `PUT /auth/password` — joriy parol mos emas |
| `invalid_email` | 400 | ✔ | Email noto'g'ri — masalan: ism@gmail.com | admin / kuryer qo'shish, tahrirlash, "Profil" (shakli `x@y.z`, ≤ 100) |
| `invalid_password` | 400 | ✔ | Parol 8 tadan 64 tagacha belgidan iborat bo'lishi kerak | yangi admin / kuryer, PIN'li roldan ularga o'tkazish, yangi parol |
| `email_taken` | 409 | ✔ | Bu email boshqa xodimda — boshqasini kiriting | email katta-kichik harfni farqlamaydi |
| `wrong_tv_code` | 401 | ✔ | TV kodi noto'g'ri — admin panel → Filiallar → «TV kodi» | `GET /tv/queue` va TV socket'i: kod yo'q, noto'g'ri, boshqa filialniki yoki admin yangilagan; noma'lum filial ham shu kod bilan ([4.4](#44-tv-va-kiosk)) |
| `wrong_kiosk_code` | 401 | ✔ | Kiosk kodi noto'g'ri — admin panel → Filiallar → «Kiosk kodi» | `POST /kiosk/orders`, `GET /kiosk/check`: kod yo'q, noto'g'ri, boshqa filialniki, TV kodi yoki admin yangilagan; noma'lum filial ham shu kod bilan ([4.4](#44-tv-va-kiosk)) |
| `surname_required` | 400 | ✔ | Familiyani kiriting | xodim qo'shish / tahrirlash, "Profil" |
| `in_use` | 409 | ✔ | Tizimda ishlatilgan — o'chirib bo'lmaydi, uning o'rniga faolsizlantiring | `DELETE` — yozuv ishlatilgan (`detail`: qayerda — `orders`, `shifts`, `products`, `recipes`, …; [7](#7-endpointlar)) |
| `ai_not_configured` | 503 | ✔ | AI sozlanmagan — serverning .env faylida GEMINI_API_KEY yo'q | `POST /ai/messages` |
| `ai_failed` | 502 | ✔ | AI hozir javob bera olmadi — birozdan keyin qayta urinib ko'ring | Gemini xatosi / limit / 60 s dan ortiq (`detail`: Gemini xabari) yoki model 6 bosqichdan ko'p tool chaqirdi |
| `telegram_token_invalid` | 400 | ✔ | Bot tokeni noto'g'ri — @BotFather bergan tokenni to'liq nusxalang | `PUT /telegram/token`: shakli `123456789:AA…` emas yoki Telegram rad etdi |
| `telegram_unreachable` | 502 | ✔ | Telegram serveriga ulanib bo'lmadi — internetni tekshiring | tokenni tekshirishda tarmoq xatosi |
| `telegram_not_connected` | 409 | ✔ | Avval bot tokenini kiriting | `POST /telegram/link` — bot yo'q |
| `telegram_bot_taken` | 409 | ✔ | Bu bot boshqa vazifaga ulangan — @BotFather'da yangi bot yarating | `PUT /telegram/token`, `PUT /telegram/stock/token`: shu bot ikkinchi joyga (asosiy / ombor boti) ulangan |
| `faceid_checkin_required` | 409 | ✔ | Terminalda «Kirish» ni bosib, yuzingizni ko'rsating | FaceID filiali ([15](#15-faceid-filial-hr-tizimi)): `POST /auth/login` (yangi smena — «Kirish» 10 daqiqa ichida; ochiq smena — oxirgi o'tishi shu filialda «Kirish», 16 soat ichida), `POST /auth/unlock`, `POST /shifts/current` (yangi smena). PIN to'g'ri bo'lgandan keyin |
| `faceid_checkout_required` | 409 | ✔ | Terminalda «Chiqish» ni bosib, yuzingizni ko'rsating | FaceID filiali: `POST /shifts/current/close` — oxirgi o'tishi shu filialda «Chiqish», 10 daqiqa ichida |
| `employee_no_taken` | 409 | ✔ | Bu tabel raqami shu filialda boshqa xodimda | `POST /users`, `PATCH /users/:id` — `employeeNos` dagi raqam shu filialda boshqa kassirda (`detail`: o'sha kassir "Ism Familiya") |
| `invalid_period` | 400 | | Sana yoki vaqt oralig'i noto'g'ri | HR davomat ([16](#16-hr-davomat)): mavjud bo'lmagan sana, boshlanishi tugashidan keyin, oraliq 400 kundan uzun, rejada kelish = ketish yoki ish kuni yo'q |
| `invalid_employee_no` | 400 | ✔ | Tabel raqami — 1 dan 999 999 999 gacha butun son | `employeeNos` qiymati butun son emas / chegaradan tashqari (`detail`: filial id) |
| `faceid_request_unavailable` | 503 | ✔ | Telegram bot ulanmagan yoki javob bermadi — ruxsat so'rab bo'lmaydi, adminga qo'ng'iroq qiling | `POST /auth/faceid-request`, `POST /shifts/current/faceid-request`: bot yo'q / faol admin chati yo'q / hech biriga yetmadi |

---

## 4. Kirish va huquqlar

### 4.1 Uch xil mijoz

| Kim | Qanday | Sarlavha |
|---|---|---|
| Xodim (kassa, oshxona, ombor — PIN; admin, kuryer — email va parol) | kirish → JWT (24 soat) | `Authorization: Bearer <token>` |
| TV | filial so'rovda (`branchId`) + filial **TV kodi** (8 raqam, admin beradi; [4.4](#44-tv-va-kiosk)) | `X-Tv-Code: <kod>` |
| Kiosk | filial so'rovda (`branchId`) + filial **kiosk kodi** (8 raqam, admin beradi; [4.4](#44-tv-va-kiosk)); menyu — ochiq | `X-Kiosk-Code: <kod>` |
| Mobil ilova mijozi | kirishsiz; o'z buyurtmasini kuzatish tokeni bilan ko'radi | `X-Order-Token: <token>` (faqat `GET /mobile/orders/:id`) |

Guard qoidalari (`src/auth/auth.guard.ts`):

- `@Public()` endpoint (menyu, filiallar, TV navbati, kiosk va mobil buyurtma, …) — xodim tokeni tekshirilmaydi (TV
  navbati va kiosk buyurtmasida o'rniga filialning TV / kiosk kodi tekshiriladi).
- Qolganlari — Bearer token; yo'q / noto'g'ri / eskirgan / xodim bloklangan yoki o'chirilgan — `401 unauthorized`;
  rol mos emas — `403 forbidden`. Xodim har so'rovda bazadan qayta olinadi: bloklansa yoki roli o'zgarsa — darhol
  kuchga kiradi.

### 4.2 Rollar

| Rol | Filial | Nima qila oladi |
|---|---|---|
| `admin` | yo'q | hammasi, bundan tashqari: kassa buyurtmasi (`POST /orders`), qabul qilish (`/confirm`), "Tayyor" / "Qaytarish", `/shifts/current*`. Filial ro'yxatlarida `?branchId=` majburiy |
| `cashier` (kassir) | bitta yoki bir nechta | joriy filialida (kirishda tanlangan, tokenda): buyurtma yaratish, kiosk / mobil buyurtmani qabul qilish, bekor qilish, ishdagi buyurtmalar; o'z smenasi (bir vaqtda bitta); "Tayyor" / "Qaytarish" — faqat filialda `cashierMarksReady` yoqilgan bo'lsa (oshpaz yordamchisi yo'q filial, 2026-11-13) |
| `kitchen` (oshpaz yordamchisi) | bitta yoki bir nechta | joriy filialida: ishdagi buyurtmalar, "Tayyor", "Qaytarish" |
| `supplier` (ta'minotchi) | yo'q | ombor bo'limi: mahsulotlar (narxi bilan, 2026-11-15), qoldiq, chegara, harakatlar, kirim kiritish (narxi bilan, darhol omborga), ko'chirish, qoldiqni qo'lda yozish (2026-11-15). Yo'q: birlikni o'zgartirish, mahsulot qayerda ishlatilgani, qoldiqni 0 ga tushirish, eski kirimni tasdiqlash / rad etish |
| `courier` (kuryer) | yo'q | faqat `/courier/*` ([12](#12-kuryer-ilovasi-android)): istalgan filialning mobil dostavkasini oladi — bir vaqtda bitta filialdan |

Kirgan har qanday xodim: `GET /auth/me`; PIN bilan kiradiganlar — `POST /auth/unlock`, `PUT /auth/pin`; admin —
`PUT /auth/profile`, `PUT /auth/password`.
TV (`GET /tv/queue`) va kiosk (`POST /kiosk/orders`) — rol talab qilinmaydi (xodim uchun ham tokensiz, `branchId`
majburiy); TV navbati — faqat filial TV kodi, kiosk buyurtmasi — faqat filial kiosk kodi bilan.

### 4.3 Xodim kirishi

1. `GET /api/branches` — filiallar (kirish ekranida filial tanlash).
2. `GET /api/auth/staff?branchId=br_chilonzor&role=cashier` — shu filialda ishlaydigan faol xodimlar `StaffMember[]`
   (PINsiz; bir nechta filialda ishlaydigan xodim — har birining ro'yxatida). Ta'minotchi (filialsiz) —
   `?role=supplier`, `branchId` siz. Admin va kuryerlar bu ro'yxatda **chiqmaydi** (`?role=admin`, `?role=courier` —
   `[]`): ular email va parol bilan kiradi (pastda). `branchId` bilan so'ralganda kassirlarda `openShiftAt` — shu
   filialdagi ochiq smenasi ochilgan vaqt (yo'q — `null`; 2026-11-17): kassa kirish ekrani "smena yopilmagan" deb
   ogohlantiradi — kassir topshirmay ketgan, boshqa kassir kirsa u yopiladi (3-qadam).
3. `POST /api/auth/login` `{ "userId": "usr_cashier_c1", "pin": "1234", "branchId": "br_chilonzor" }` →
   `{ token, user: AuthUser, shift: Shift | null }`. `branchId` — kassa turgan filial (1-qadamda tanlangan); u
   tokenga yoziladi va sessiyaning **joriy filiali** bo'ladi (`user.branchId`): buyurtma, smena, socket xonasi —
   shu filialniki. Xodim shu filialda ishlamasa — `403 forbidden`; `branchId` yuborilmasa — xodimning yagona filiali
   (bir nechta bo'lsa — `400 branch_required`); ta'minotchida e'tiborga olinmaydi. Kassirga shu filialda smena
   ochiladi yoki ochig'i davom etadi (`shift`); boshqa rollarda `shift: null`. **Kassirda bir vaqtda bitta ochiq
   smena**: boshqa filialda ochiq qolgan bo'lsa — `409 shift_open_elsewhere` (`detail` — o'sha filial nomi; PIN
   to'g'ri — xato urinish sanalmaydi): avval o'sha filialda "Smenani topshirish" yoki admin yopadi
   (`POST /shifts/:id/close`). Filialda FaceID yoqilgan bo'lsa (2026-11-04) — kassir avval terminaldan «Kirish» bilan
   o'tadi, aks holda `409 faceid_checkin_required` (PIN to'g'ri bo'lgandan keyin; terminal ishlamasa — admindan Telegram
   orqali ruxsat, [15](#15-faceid-filial-hr-tizimi)). **Topshirilmagan smena** (2026-11-17): kassir kirdi (o'z
   smenasi ochildi yoki davom etdi) — shu filialda **boshqa** kassirlarning ochiq smenalari shu payt bilan yopiladi
   (kassir brauzerni yopib ketgan), har biriga Telegram'ga "avtomatik yopildi" hisoboti ([13](#13-ai-yordamchi-va-telegram-bot)).
   Kirish rad etilsa (PIN, FaceID, `shift_open_elsewhere`) — hech narsa yopilmaydi; oshpaz yordamchisi kirishi,
   `POST /auth/unlock` va `POST /shifts/current` — yopmaydi. Bir filialda bir vaqtda ikki kassada ishlansa, kirgan
   kassir ikkinchisining smenasini ham yopadi (uning kassasi keyingi sotuvda `POST /shifts/current` bilan yangisini
   ochadi) — himoya hali yo'q ([11](#11-cheklovlar-va-noaniq-joylar)).
4. Keyingi so'rovlarda `Authorization: Bearer <token>`. Token 24 soat amal qiladi; yangilash — `POST /auth/unlock`
   (kassa blokdan chiqishi; amaldagi token kerak, yangisi o'sha filial bilan). Token eskirsa (`401`) — qaytadan
   kirish. Admin xodimni tokendagi filialdan olib tashlasa — o'sha token `401` (boshqa filialdagi sessiyasi ishlayveradi).
   2026-11-04 dan oldingi tokenlarda filial yo'q: xodimning bitta filiali bo'lsa — o'shanisi, bir nechta bo'lsa — `401`.
5. Sahifa yangilanganda: `GET /api/auth/me` → `{ user, shift }` (kassirda shu filialdagi ochiq smena yoki `null`).

**Admin** (2026-11-02) — PIN'siz, faqat email va parol: web'da `/admin` manzilida (umumiy kirish ekranida "Admin
panel" yo'q). `POST /api/auth/admin-login` `{ "email": "admin@gmail.com", "password": "123456789" }` →
`{ token, user, shift: null }`.

**Kuryer** (mijoz ilovasi ichidagi yashirin oyna — "NY" belgisiga 10 marta bosiladi): `POST /api/auth/courier-login`
`{ "email": "bobur@gmail.com", "password": "bobur2222" }` → `{ token, user, shift: null }`.

Admin va kuryerning emaili va parolini admin "Xodimlar" da ochadi (`POST /users`); email katta-kichik harfni
farqlamaydi. Email topilmasa ham, parol noto'g'ri bo'lsa ham — `wrong_login` (qaysi email borligi bilinmasin);
bloklanish va IP chegarasi PIN'dagidek. Ikkala yo'l o'z roli uchun: kuryer emaili `admin-login` da (va aksincha) —
`wrong_login`. Admin va kuryer PIN yo'llarida (`POST /auth/login`, `/auth/unlock`, `PUT /auth/pin`) — `403 forbidden`
(rol PIN'dan oldin tekshiriladi — parol PIN sifatida sinab ko'rilmaydi).

**Admin paroli unutilsa**: boshqa admin "Xodimlar" da yangisini beradi (`PATCH /users/:id`, `password`) yoki Telegram
botda `/parol` ([13](#13-ai-yordamchi-va-telegram-bot)).

**Kassir (xodim) PIN'i unutilsa**: admin "Xodimlar" da yangi PIN beradi (`PATCH /users/:id`, `pin`) — blok va xato
urinishlar hisobi ham tozalanadi, xodim darhol yangi PIN bilan kiradi (2026-11-04; avval blok tugashini kutardi).
Offline kassaga yangi PIN keyingi nusxa bilan yetadi (internet kerak).

**PIN / parol bloki**: bir xodimga ketma-ket 5 marta noto'g'ri PIN (parol) → 5 daqiqa blok. 5-urinishning o'zi
`too_many_attempts` qaytaradi; blok paytida to'g'ri PIN ham `too_many_attempts` (`detail`: qolgan soniya). To'g'ri PIN
hisoblagichni nollaydi. Tekshiruv tartibi: `not_found` → `user_inactive` → blok → `wrong_pin` (`wrong_login`).

**IP chegarasi** (bir IP'dan, 60 soniyada): `POST /auth/login` — 20, `POST /auth/admin-login` — 20, `POST /auth/courier-login` — 20, `PUT /auth/password` — 20, `POST /auth/unlock` — 20, `POST /kiosk/orders` —
30, `POST /mobile/orders` — 20. Oshsa — `429 too_many_attempts` + `Retry-After`. Proksi (Apache) ortida IP —
har bir mijozning o'zi (`X-Forwarded-For`, `TRUST_PROXY`), aks holda chegara hamma foydalanuvchiga birga qo'llanardi.

### 4.4 TV va kiosk

Web ilovada kirish ekranida "Navbat ekrani" / "Kiosk" → filial tanlanadi → `/tv/<branchId>` yoki `/kiosk/<branchId>`.
Menyu (`GET /api/menu?branchId=<id>`) — ochiq (mobil ilova bilan umumiy). Filial yo'q yoki faol emas — `404 not_found`.
(Avvalgi ulash kodi va `X-Device-Key` 2026-10-27 da olib tashlangan.)

**TV kodi va kiosk kodi** (2026-11-03). Har filialda ikkita alohida kod — **8 raqam** (`48217390`): TV kodi navbatni,
kiosk kodi kiosk buyurtmasini ochadi. Markaz o'zi yaratadi va bazada saqlaydi (`settings`, `tv_code:<branchId>`,
`kiosk_code:<branchId>`; `.env` da emas); admin "Filiallar" → filial → "TV kodi" / "Kiosk kodi" da ko'radi, nusxalaydi
va "Yangilash" qiladi ([7.2](#72-filiallar-va-yetkazib-berish)). Kodlar bir-biridan va offline kassa kalitidan
([14.1](#141-filial-kaliti)) **alohida**: TV kodi kioskni ochmaydi (va aksincha), birini yangilash boshqasiga tegmaydi.
Kiosk kodsiz bo'lsa — filial id'sini bilgan har kim (kiosk manzilini rasmga olgan ham) uyidan buyurtma yubora olardi.

- Ekran birinchi ochilganda kodni so'raydi, to'g'ri bo'lsa — qurilmada saqlaydi (`localStorage`, muddatsiz) va boshqa
  so'ramaydi (brauzer ma'lumoti o'chsa, yashirin rejim yoki boshqa manzil — domen, `https` — bo'lsa yana so'raydi).
- Admin "Filiallar" → "Navbat ekrani" / "Kiosk" — **kodsiz**: admin panel bosilganda joriy kodni
  (`GET /branches/:id/tv-code`, `/kiosk-code`) shu brauzerga yozib, ekranni yangi tabda ochadi (kod yangilangan bo'lsa ham).
- **TV**: `GET /api/tv/queue?branchId=<id>` + sarlavha `X-Tv-Code: <kod>`; socket — `auth: { tvBranchId, tvCode }`
  ([8.1](#81-ulanish-auth)).
- **Kiosk**: `POST /api/kiosk/orders` (`branchId` tanada) + sarlavha `X-Kiosk-Code: <kod>`; kodni tekshirish —
  `GET /api/kiosk/check?branchId=<id>` + `X-Kiosk-Code` → `200 { ok: true }`. Kiosk kodni ochilganda, har yangi mijoz
  boshlaganda va har mijozdan keyin tekshiradi — admin yangilagan bo'lsa mijoz to'lovgacha kutib qolmasin.
- Bo'sh joy va chiziqcha e'tiborga olinmaydi (`4821 7390`, `4821-7390`).
- Kod yo'q, noto'g'ri, boshqa filialniki yoki boshqa ekranniki (TV kodi kioskda), filial noma'lum — `401 wrong_tv_code` /
  `wrong_kiosk_code` (qaysi filial borligi bilinmaydi); kod to'g'ri, lekin filial faol emas — `404 not_found`. Kiosk
  buyurtmasida forma xatosi (`invalid_input`) kod tekshiruvidan oldin.
- **Yangilansa** — eski kod darhol ishlamaydi: shu filialning ulangan TV socket'lari `auth_error { code:
  "wrong_tv_code" }` bilan uziladi, keyingi so'rov — `401`. Ekran yana kod so'raydi (kioskda — keyingi tekshiruvda).
- **Noto'g'ri kod uchun blok yo'q** (2026-11-03, egasining qarori — filialning hamma qurilmalari bitta IP dan chiqadi,
  xodim adashsa ekranlar kutib qolmasin): har noto'g'ri kod — faqat `401 wrong_tv_code` / `wrong_kiosk_code`, to'g'ri
  kod darhol ishlaydi. `POST /kiosk/orders` dagi umumiy IP chegarasi (30 / 60 s) qoladi.
- Filial o'chirilsa — kodlari ham o'chadi.

---

## 5. Mobil ilova oqimi (Android)

Ilova hech narsani o'zi hisoblamaydi: filialni tanlash, narx, hudud narxi, ochiq / yopiq — hammasi serverda. Ilova
natijani ko'rsatadi. Barcha mobil endpointlar ochiq (token yo'q).

**Telegram mini app** (2026-11-20) — web ilovaning `/shorva/telegram` sahifasi (`ReactJS_NYFF/src/telegram`, rejasi —
`ReactJS_NYFF/docs/TELEGRAM.md`) shu bo'limdagi endpointlarni o'zgarishsiz ishlatadi, `online.platform: "telegram"`.
Serverda alohida kod yo'q: bot tokeni kerak emas, Telegram akkauntiga bog'lanmaydi (kartalar — 5.8 dagidek `X-Client-Key`,
brauzer xotirasida). Bank sahifasi Telegram ilovasida mini appning o'z oynasida ochiladi (Telegram Web va oddiy
brauzerda — alohida oynada), natija 5.7 dagidek so'raladi. Qaytish: mini app ketishdan oldin shu domenning
`sessionStorage` iga `nyt.return.<id>` = o'z sahifasi yo'li (`/…`) yozadi; `GET /mobile/payments/return?id=<id>` kalitni
topsa — mijozni o'sha yo'lga o'tkazadi (`location.replace`, faqat shu domendagi yo'l), topmasa — odatdagi matn. Shuning
uchun `PUBLIC_URL` bo'sh yoki mini app domeni bilan bir xil bo'lishi kerak.

### 5.1 Filiallar

`GET /api/branches` → `Branch[]` ([6.1](#61-filial-va-yetkazib-berish)). Har birida `onlineState` (hozirgi holat) va
`workHours`.

| `onlineState` | Ma'nosi | Ko'rsatish (tavsiya) |
|---|---|---|
| `open` | buyurtma qabul qiladi | "Ochiq" |
| `off_hours` | ish vaqtidan tashqari | "Yopiq · {workHours.open} da ochiladi" (ROADMAP 2) |
| `paused` | admin vaqtincha to'xtatgan | "Hozir buyurtma qabul qilmayapti" |
| `no_shift` | ochiq smena yo'q | "Hozir yopiq" |
| `no_kassa` | smena ochiq, lekin kassa ekrani ulanmagan | "Hozir yopiq" |
| `inactive` | filial faol emas | ro'yxatda ko'rsatmang |

Tekshiruv tartibi: `inactive` → `paused` → `off_hours` → `no_shift` → `no_kassa` → `open`. `workHours: null` — 24/7
(`off_hours` bo'lmaydi). `close < open` — yarim tundan o'tadi (`18:00`–`03:00`); ochilish daqiqasi kiradi, yopilishi
kirmaydi. Holat — so'rov paytidagi surat: buyurtma berishda server yana tekshiradi.

### 5.2 Buyurtma turi va filial

**Yetkazib berish (`delivery`)** — mijoz filial tanlamaydi:

1. Joylashuv: GPS yoki xaritada pin.
2. `GET /api/delivery/route?lat=41.282&lng=69.2045` → `{ branchId, zoneBranchId, fee, redirected }`:
   - `branchId: null` — hech bir filial ochiq emas: "Hozir buyurtma qabul qilmayapmiz", rasmiylashtirishni o'chiring;
   - `fee` — son: hudud narxi (`0` — "Bepul"); `null` — hech qaysi hududga tushmadi: "Yetkazish narxini kuryer aytadi";
   - `redirected: true` — hudud egasi (`zoneBranchId`) yopiq, buyurtmani boshqa filial (`branchId`) oladi.
3. Menyu — `route.branchId` filialiniki.

Server tanlash qoidasi: (1) nuqta ochiq filial hududida — o'sha filial (hududlar ustma-ust bo'lsa eng yaqini), hudud
narxi bilan; (2) hudud egasi yopiq — uning zaxira filiali (`fallbackBranchId`), u ham yopiq bo'lsa eng yaqin ochiq
filial, narx — hudud narxi; (3) hech qaysi hududda emas — eng yaqin ochiq filial (to'g'ri chiziq bo'yicha), `fee: null`.

> **Hozircha yetkazish narxi buyurtmaga yozilmaydi**: `order.total` — faqat taomlar. `fee` ni ma'lumot sifatida
> alohida ko'rsating ("Yetkazib berish: 10 000 so'm"). Summaga qo'shish — rejada (PLAN 10, ROADMAP 2).

**Olib ketish (`takeaway`)** — mijoz filialni tanlaydi; faqat `onlineState === "open"` filialni tanlash mumkin.
Menyu — tanlangan filialniki.

**Zalda (`dine_in`)** — mobil ilovada yo'q (`409 invalid_status`).

### 5.3 Menyu

`GET /api/menu?branchId=br_chilonzor` →

```json
{
  "branchId": "br_chilonzor",
  "categories": [
    { "id": "burgers", "name": { "uz": "Burgerlar", "ru": "Бургеры", "en": "Burgers" },
      "image": "/images/categories/burgers.jpg", "icon": "/images/icons/hamburger.png", "sortOrder": 1, "active": true }
  ],
  "products": [
    { "id": "burger-classic", "categoryId": "burgers",
      "name": { "uz": "Klassik burger", "ru": "Классический бургер", "en": "Classic burger" },
      "image": "/images/products/burger-classic.jpg", "sortOrder": 1, "price": 32000,
      "composition": [ { "uz": "Burger noni", "ru": "Булочка для бургера", "en": "Burger bun" }, "…" ], "kitchen": true,
      "truck": false, "dineInOnly": false }
  ]
}
```

- **`dineInOnly: true` — taom faqat zalda beriladi** (choynakdagi choy, idishdagi taom). Mobil ilovada zal yo'q —
  bunday taomni **menyuda ko'rsatmang** (savatga ham qo'shilmasin). Buyurtmada kelsa — `400 dine_in_only`.

- Faqat faol kategoriyalar va shu filialda sotuvdagi faol taomlar (filialda vaqtincha sotuvdan olinganlari chiqmaydi);
  sotuvdagi taomi yo'q kategoriya chiqmaydi. Tartib — `sortOrder` bo'yicha (javobda tartiblangan).
- `composition` — tarkib (retseptdagi mahsulot nomlari; tarkibda ko'rinmaydigan ombor guruhlaridagilarsiz — qadoq, yog', ziravor chiqmasin: `IngredientGroup.inComposition: false`, boshida `cleaning` va `other`, 2026-11-23 dan admin belgilaydi). Grammlar berilmaydi.
- Narx barcha filiallarda bir xil, lekin taomlar ro'yxati filialga bog'liq (biror taom bitta filialda vaqtincha
  sotilmasligi mumkin) — filial o'zgarsa menyuni qayta oling.
- Savatdagi jami — faqat ko'rsatish uchun; haqiqiy summa — javobdagi `order.total`.

### 5.4 Buyurtma berish

`POST /api/mobile/orders` — maydonlar [7.4](#74-buyurtmalar-kassa-oshxona-kiosk-tv-mobil) da. Dostavka:

```json
{
  "type": "delivery",
  "items": [
    { "productId": "burger-classic", "qty": 2 },
    { "productId": "fries", "qty": 1 }
  ],
  "note": "Burger piyozsiz. Eshik oldida qo'ng'iroq qiling",
  "online": {
    "platform": "android",
    "name": "Aziza",
    "phone": "+998 90 123 45 67",
    "address": "Bunyodkor ko'chasi 5, 12-xonadon, mo'ljal: maktab",
    "payment": "cash",
    "location": { "lat": 41.282, "lng": 69.2045 }
  }
}
```

Olib ketish (`branchId` majburiy, `address` va `location` shart emas):

```json
{
  "type": "takeaway",
  "branchId": "br_yunusobod",
  "items": [ { "productId": "burger-cheese", "qty": 1 } ],
  "online": { "platform": "android", "name": "Aziza", "phone": "901234567", "payment": "click" }
}
```

Javob `201`:

```json
{ "order": { "id": "ord_3f2a9c1b7e4d8a05", "branchId": "br_chilonzor", "number": 17, "status": "pending", "…": "…" },
  "trackingToken": "q9Vx…(32 belgi)" }
```

- `order` — `CustomerOrder` ([6.2](#62-buyurtma)). `payment` — `null` (kassir qabul qilganda `online.payment` dan
  yoziladi).
- **`order.id` va `trackingToken` ni darhol doimiy saqlang** (DataStore / Room). Token faqat shu javobda beriladi —
  yo'qolsa buyurtmani kuzatib bo'lmaydi.
- Dostavkada filialni server tanlaydi — yuborilgan `branchId` e'tiborga olinmaydi; natija `route` ko'rsatgandan farq
  qilishi mumkin (shu orada holat o'zgargan bo'lsa). Taomlar server tanlagan filialda sotuvda bo'lishi shart.
- So'rov idempotent emas: tarmoq xatosida avtomatik qayta yubormang (ikki buyurtma bo'lishi mumkin) — foydalanuvchidan
  so'rang.
- `online.payment`: `cash` — kuryerga / filialda naqd; `click` — "ilovada to'langan" belgisi (**Click hali ulanmagan** —
  pul olinmaydi); `card` — bu endpointda **qabul qilinmaydi** (`400 invalid_input`): karta bilan avval to'lov,
  buyurtma to'langandan keyin — `POST /mobile/payments` ([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu)).

Tekshiruvlar (shu tartibda; birinchi xato qaytadi):

| # | Shart | Xato |
|---|---|---|
| 1 | DTO: `type`, `items[]`, `online` (`platform`, `name`, `phone`, `payment`) turlari / uzunliklari | `400 invalid_input` |
| 2 | `items` bo'sh | `400 empty_order` |
| 3 | `type = dine_in` | `409 invalid_status` |
| 4 | telefonda 9 tadan kam raqam (faqat raqamlar sanaladi) | `400 phone_required` |
| 5 | dostavkada `address` bo'sh va `location` yo'q (xaritadan joy tanlangan bo'lsa manzil matni ixtiyoriy) | `400 address_required` |
| 6 | koordinata chegaradan tashqari (\|lat\| > 90, \|lng\| > 180) | `400 invalid_location` |
| 7 | dostavka: `online.location` yo'q | `400 location_required` |
| 7 | dostavka: ochiq filial yo'q | `409 branch_closed` |
| 7 | olib ketish: `branchId` yo'q / filial topilmadi / yopiq | `400 branch_required` / `404 not_found` / `409 branch_closed` |
| 8 | har qator uchun ketma-ket: qty butun ≥ 1 emas | `400 invalid_qty` (`detail`: productId) |
| 8 | taom topilmadi | `404 not_found` |
| 8 | taom faol emas / shu filialda vaqtincha sotilmaydi | `400 product_unavailable` (`detail`: productId) |
| 8 | taom faqat zalda beriladi (`dineInOnly`) | `400 dine_in_only` (`detail`: productId) |

Mijoz o'zi tuzata oladigan forma xatolari (2–6) filial tanlashdan **oldin** qaytadi.

`name` bo'sh bo'lishi mumkin (server tekshirmaydi) — ilovada o'zingiz majburiy qiling. Telefon serverda tozalanmaydi
(faqat `trim`) — qanday yuborsangiz shunday saqlanadi.

### 5.5 Holatni kuzatish

**REST**: `GET /api/mobile/orders/{id}` + sarlavha `X-Order-Token: <trackingToken>` (yoki `?token=`) →
`CustomerOrder`. Token noto'g'ri yoki yo'q — `404 not_found` (buyurtma umuman yo'qdek).

**Socket.IO** (darhol yangilanish):

```kotlin
// build.gradle.kts
implementation("io.socket:socket.io-client:2.1.0") { exclude(group = "org.json", module = "json") }

val options = IO.Options.builder()
    .setAuth(mapOf("orderId" to orderId, "orderToken" to trackingToken))
    .build()
val socket = IO.socket("http://192.168.1.10:3000", options)   // /api emas — server ildizi
socket.on(Socket.EVENT_CONNECT) { refetchOrder() }             // har ulanish va qayta ulanishda REST'dan qayta oling
socket.on("ready") { /* { rooms: ["order:ord_…"] } — obuna tasdiqlandi */ }
socket.on("order") { args -> val json = args[0] as JSONObject /* CustomerOrder */ }
socket.on("auth_error") { /* { code: "unauthorized" } — server uzadi, qayta ulanmang */ }
socket.connect()
```

- `io.socket:socket.io-client` 2.x Socket.IO v3/v4 server bilan mos (server — 4.8).
- Callback'lar asosiy oqimda emas — UI holatini `Dispatchers.Main` / `StateFlow` orqali yangilang.
- `EVENT_CONNECT` kelgani hali ruxsat degani emas — server tekshirib `ready` yoki `auth_error` yuboradi.
- Uzilish paytidagi xabarlar yo'qoladi: **har qayta ulanishda va ilova oldingi planga qaytganda `GET
  /mobile/orders/:id` bilan qayta oling**. Socket ulanmagan paytda 10–15 soniyada so'rov (polling) — zaxira (tavsiya).
- Push (FCM) hali yo'q — ilova yopiq bo'lsa xabar kelmaydi.

### 5.6 Holat → UI matni

| `status` | Shart | Matn |
|---|---|---|
| `pending` | | "Qabul kutilmoqda" |
| `pending` | `transferCount = 1` | "Qabul kutilmoqda" + "Buyurtma {filial nomi} filialiga o'tkazildi" |
| `preparing` | | "Tayyorlanmoqda" |
| `ready` | `type = delivery`, `departedAt = null` | "Tayyor — kuryer olib ketadi" |
| `ready` | `departedAt` bor | "Kuryer yo'lda" (kuryer kimligi va navbati ko'rsatilmaydi — kelishilgan) |
| `ready` | `deliveredAt` bor | "Yetkazildi" |
| `ready` | `returnedAt` bor | "Kuryer yetkaza olmadi — filial siz bilan bog'lanadi" (filial telefoni — `Branch.phone`) |
| `ready` | `type = takeaway` | "Tayyor! Filialdan oling" |
| `cancelled` | `cancelReason = null` | "Buyurtma bekor qilindi" — filial (kassir / admin) bekor qildi; filial telefoni — `Branch.phone` |
| `cancelled` | `timeout` | olib ketish: "Filial javob bermadi — boshqa filialni tanlang" (ROADMAP 2); dostavka: "Filial javob bermadi" (tavsiya) |
| `cancelled` | `branch_closed` | olib ketish: "Filial yopildi — boshqa filialni tanlang"; dostavka: "Filial yopildi" (tavsiya) |
| `cancelled` | `no_branch` | "Hozir buyurtma qabul qilmayapmiz" (ROADMAP 2) |

Oqim: `pending` → `preparing` (kassir qabul qildi) → `ready` (oshpaz yordamchisi "Tayyor" bosdi; filialda
`cashierMarksReady` yoqilgan bo'lsa — kassir ham). Dostavkada `status`
`ready` da qoladi, kuryer bosqichlari — vaqt maydonlarida: `departedAt` ("Kuryer yo'lda") → `deliveredAt` ("Yetkazildi")
yoki `returnedAt` ("Yetkazib bo'lmadi"; kassir buyurtmani kuryerdan olsa — `departedAt` / `returnedAt` yana `null`,
boshqa kuryer olib ketadi). Kamdan-kam: `ready` → `preparing` (adashib bosilgan "Tayyor" qaytarildi; kuryer yo'lga
chiqqandan keyin — yo'q). `cancelled` istalgan bosqichdan (yetkazilgandan keyin — yo'q). Ekran ochiq ekan, `ready` dan
keyin ham tinglashda davom eting.

**Qabul muddati** (server fon ishi, har 30 soniyada): `pending` mobil buyurtma filialga tushganidan 5 daqiqa ichida
qabul qilinmasa (amalda 5:00–5:30) yoki shu orada filial yopilsa (holati `open` emas):

| Tur | `transferCount` | Natija |
|---|---|---|
| dostavka | 0 | boshqa ochiq filialga o'tadi (zaxira filial, u ham yopiq — eng yaqin ochiq; eski filial hisobga olinmaydi); ochiq filial yo'q — `cancelled`, `no_branch` |
| dostavka | 1 | `cancelled`, `timeout` (muddat o'tdi) yoki `branch_closed` (filial yopildi) |
| olib ketish | 0 | `cancelled`, `timeout` yoki `branch_closed` (mijoz filialni o'zi tanlagan — boshqa joyga yuborilmaydi) |

O'tkazilganda o'zgaradi: `branchId` (yangi filial), **`number` (yangi filialning navbatdagi raqami — ekrandagi raqamni
yangilang)**, `fromBranchId` (oldingi filial), `transferCount: 1`, `routedAt` (yangi 5 daqiqa shundan). Holat
`pending` qoladi. Taomlar narxi va `total` o'zgarmaydi (mijoz shu summaga rozi bo'lgan). Yangi filial buyurtmadagi
**hamma** taomni sotishi shart — sotmasa o'tkazilmaydi, `cancelled`, `no_branch`. Buyurtma ko'pi bilan 1 marta
o'tkaziladi.

Qabul kutish vaqti: `routedAt` + 5 daqiqa (masalan "Filial javobini kutyapmiz · 3:12").

### 5.7 Karta bilan to'lov (Milliy Ecom / NBU)

2026-11-18. Buyurtma **to'lovdan keyin** yaratiladi: to'lanmagan buyurtmani filial, oshxona, TV va kuryer umuman
ko'rmaydi. Kod hamma serverda bir xil, karta faqat `.env` da NBU sozlamalari va callback login / paroli
to'liq bo'lgan serverda yoqiladi ([1](#1-server)); boshqasida `GET /mobile/payments/methods` → `card: false` — ilovada "Karta" — "Tez
kunda", buyurtmalar avvalgidek naqd.

1. `GET /api/mobile/payments/methods` → `{ "cash": true, "card": true }`.
2. `POST /api/mobile/payments` — tana `POST /mobile/orders` niki ([5.4](#54-buyurtma-berish)), faqat
   `online.payment: "card"`. Server buyurtmani o'sha tartibda tekshiradi (forma, filial, taomlar — xatolar 5.4
   jadvalidagidek), summani hisoblaydi (taomlar; **yetkazish narxi kirmaydi** — kuryerga alohida) va bankda to'lov
   ochadi. Javob `201`:

   ```json
   { "payment": { "id": "01a1eea2-b52c-7720-a682-72033d3f3754", "status": "waiting", "total": 79000,
                  "expiresAt": "2026-11-18T12:15:00.000Z", "orderId": null, "error": null },
     "paymentUrl": "https://ecom.nbu.uz/…",
     "returnUrl": "https://fast.newyork24.uz/api/mobile/payments/return",
     "trackingToken": "q9Vx…(32 belgi)" }
   ```

   **`payment.id` va `trackingToken` ni darhol saqlang** — ilova yopilib qolsa ham keyin buyurtmani topish uchun.
   Bank to'lov ochmasa / javob bermasa — `503 card_unavailable` (pul yechilmagan, qayta urinish xavfsiz).
3. `paymentUrl` ni WebView'da oching (JavaScript va DOM storage yoqiq). Mijoz karta va SMS kodni **bank sahifasida**
   kiritadi. Bank tugagach brauzerni `<returnUrl>?result=success|failure&id=<payment.id>` ga yo'naltiradi — shu bilan
   boshlanadigan manzilni ochmasdan ushlab, oynani yoping (`result` — faqat taxmin, natija serverdan).
4. `GET /api/mobile/payments/{id}` + `X-Order-Token: <trackingToken>` — har 2 soniyada: server kerak bo'lsa bankdan
   ham so'raydi (5 soniyada ko'pi bilan bir marta), shuning uchun bank callback'i kechiksa ham natija tez ko'rinadi.

   | `status` | Shart | Ilova |
   |---|---|---|
   | `waiting` | | bank tasdiqlamagan — so'rashda davom eting (≈1,5 daqiqa), keyin "Tasdiq kechikmoqda" |
   | `paid` | `orderId` bor | buyurtma yaratildi — `GET /mobile/orders/{orderId}` **shu `trackingToken` bilan** ([5.5](#55-holatni-kuzatish)), keyin oddiy kuzatish |
   | `paid` | `orderId: null`, `error` bor | pul yechildi, lekin buyurtma yaratilmadi (filial o'chirilgan va h.k.) — "Filial bog'lanadi, pulni qaytaradi" |
   | `paid` | ikkalasi `null` | buyurtma bir lahzada yaratiladi — so'rashda davom eting |
   | `failed` / `expired` | | pul yechilmagan — "Qayta urinish" |

To'langan buyurtma: `source: "mobile"`, `status: "pending"`, `online.payment: "card"` — kassir oddiy mobil buyurtmadek
qabul qiladi (5 daqiqalik muddat, boshqa filialga o'tkazish — [5.6](#56-holat--ui-matni)), smenaga va hisobotga
**`card`** bo'lib yoziladi. Narxlar — to'lov ochilgandagi (oradagi daqiqalarda menyu o'zgarsa ham mijoz to'lagan
summa). Kuryer `card` buyurtmadan taom pulini olmaydi (faqat yetkazish narxi). **Pul qaytarish tizimda yo'q**: to'langan
buyurtma bekor bo'lsa (kassir, admin, qabul muddati) admin pulni o'zi qaytaradi — admin ro'yxatida bunday buyurtma
qizil "Karta" va "pulni qaytaring" yozuvi bilan.

Server tomoni: to'lov `mobile_payments` jadvalida (bankka `orderId` = `payment.id`, UUID v7). Bank callback'i —
`POST /api/callback` (Basic login / parol); bizda yo'q `orderId` (test sahifasidagi to'lov) — e'tiborsiz, tana to'liq
logga yoziladi. Fon ishi (har 30 s): callback kelmay qolgan to'lovni har daqiqada bankdan so'raydi; muddati o'tgani
(`expiresAt` + 1 daqiqa) — bank "to'lanmagan" desa `expired`, bankka ulanib bo'lmasa — 30 daqiqagacha kutadi. Muddati
o'tgandan keyin kelgan "to'landi" ham buyurtma bo'ladi.

### 5.8 Bog'langan kartalar

2026-11-19. Mijoz kartasini bir marta bog'laydi (bank sahifasi, **pul yechilmaydi**), keyin shu kartadan bank
sahifasisiz, darhol to'laydi. **Login yo'q — karta telefonga bog'lanadi**: ilova birinchi ishga tushganda maxfiy kalit
yaratadi (32 tasodifiy bayt, base64url — 43 belgi) va saqlaydi; kartalar so'rovlarida `X-Client-Key: <kalit>`
(32–128 belgi `A–Z a–z 0–9 _ -`; yo'q / noto'g'ri — `401 unauthorized`). Serverda kalitning faqat sha256 xeshi, bankka —
undan yasalgan `clientId` (`cl_…`). **Bank tokeni (`cardToken`) faqat serverda** — ilovaga berilmaydi; ilova kartani
`id` va yashirin raqam (`maskedPan`) bilan ko'radi. Boshqa telefon kartani ko'rmaydi va ishlata olmaydi (`not_found`).
Ilova qayta o'rnatilsa — yangi kalit, karta qayta qo'shiladi. Kartalar faqat karta to'lovi yoqiq serverda ishlaydi
([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu)).

**Bog'lash:**
1. `POST /api/mobile/cards/bind` (`X-Client-Key`) → `201 { binding: { id, status: "pending", card: null }, paymentUrl,
   returnUrl }`. `paymentUrl` ni WebView'da oching — to'lovdagidek, `returnUrl` bilan boshlanadigan manzil ushlanadi.
2. Bank tokenni callback bilan yuboradi (`purpose: CARD_BINDING`, `cardToken`, `maskedPan` — `9860********4764`).
3. `GET /api/mobile/cards/bind/{id}` (`X-Client-Key`) — har 2 s: `{ id, status: pending | active | failed, card }`.
   `active` — `card: { id, maskedPan, createdAt }`. Bank bir xil kartani qayta bog'lasa — ro'yxatda bitta.

**Ro'yxat va o'chirish:** `GET /api/mobile/cards` → `[{ id, maskedPan, createdAt }]` (yangisi birinchi);
`DELETE /api/mobile/cards/{id}` → `204` — bankda uziladi (bank xato qaytarsa ham bazadan o'chadi), boshqa ishlatilmaydi.

**Saqlangan kartadan to'lov:** `POST /api/mobile/payments` ([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu)) tanasiga
`"cardId": "<karta id>"` va `X-Client-Key` sarlavhasi. Server `/payment/charge` bilan darhol yechadi:

| Natija | Javob |
|---|---|
| to'landi | `201`, `payment.status: "paid"`, `orderId` bor, `paymentUrl` / `returnUrl` — `null`. Buyurtma o'sha zahoti filialda; ilova `GET /mobile/orders/{orderId}` (shu `trackingToken`) |
| bank rad etdi (mablag' yetmaydi va h.k.) | `402 card_declined` — pul yechilmagan |
| bank javob bermadi | `201`, `payment.status: "waiting"` — natija noma'lum, `GET /mobile/payments/{id}` bilan so'rang (server bankdan so'raydi) |

Eng kam summa — 1 000 so'm (bank: 100 000 tiyin).

---

## 6. Ma'lumot turlari

TypeScript ko'rinishida. Javobdagi maydon doim bor (`| null` — qiymati `null` bo'lishi mumkin); `?` — faqat
`PaymentSplit` kalitlarida (bo'lmasligi mumkin).

### 6.1 Filial va yetkazib berish

```ts
type LatLng = { lat: number; lng: number }            // WGS84, saqlashda 6 xonagacha yaxlitlanadi
type WorkHours = { open: string; close: string }      // "HH:MM"

interface Branch {
  id: string; name: string; address: string; phone: string
  active: boolean
  createdAt: string
  location: LatLng | null          // xaritadagi joyi (eng yaqin filialni topish uchun)
  deliveryZone: LatLng[]           // hudud poligoni; [] — chizilmagan (≥ 3 nuqta bo'lsa hisobga olinadi)
  deliveryFee: number              // hudud ichida yetkazish narxi, so'm
  fallbackBranchId: string | null  // yopiq bo'lsa hududidagi buyurtmalar shu filialga; null — eng yaqin ochiq
  onlineEnabled: boolean           // false — admin online qabulni to'xtatgan
  workHours: WorkHours | null      // online qabul vaqti; null — 24/7
  faceIdRequired: boolean          // FaceID tekshiruvi (2026-11-04, standart false) — 15-bo'lim
  cashierMarksReady: boolean       // kassir ham "Tayyor" / "Qaytarish" bosadi (oshpaz yordamchisi yo'q filial; 2026-11-13, standart false)
  stockFromCentral: boolean        // sotuv markaziy ombordan ayriladi (markazga juda yaqin filial; 2026-11-17, standart false); yoqilganda filial qoldig'i markazga qo'shiladi — 7.2
  hrSeenAt: string | null          // filial HR tizimi oxirgi marta murojaat qilgan vaqt; null — hali ulanmagan
  onlineState: BranchOnlineState   // faqat GET /branches va GET /branches/:id javobida
}
type BranchOnlineState = 'open' | 'inactive' | 'paused' | 'off_hours' | 'no_shift' | 'no_kassa'

interface DeliveryRoute {
  branchId: string | null      // buyurtmani oladigan filial; null — ochiq filial yo'q
  zoneBranchId: string | null  // nuqta tushgan hudud egasi; null — hech qaysi hududda emas
  fee: number | null           // hudud narxi; null — hududdan tashqarida (narxni kuryer aytadi)
  redirected: boolean          // hudud egasi yopiq — boshqa filialga yo'naltirildi
}

interface Warehouse { id: string; name: string; kind: 'central' | 'branch'; branchId: string | null }
```

### 6.2 Buyurtma

```ts
type OrderType = 'dine_in' | 'takeaway' | 'delivery'
type OrderSource = 'cashier' | 'kiosk' | 'mobile'
type OrderStatus = 'pending' | 'preparing' | 'ready' | 'cancelled'
type PaymentMethod = 'cash' | 'card' | 'click'
type PaymentSplit = { cash?: number; card?: number; click?: number }   // faqat aralash to'lovda, nolsiz qismlar
type CancelReason = 'timeout' | 'branch_closed' | 'no_branch'
type ReturnReason = 'no_answer' | 'wrong_address' | 'refused' | 'other'   // kuryer: "Yetkazib bo'lmadi" sababi

interface OrderItem {
  productId: string
  name: LocalizedText   // sotilgan paytdagi nom (surat)
  price: number         // sotilgan paytdagi 1 dona narxi
  qty: number
  // taomga izoh yo'q (2026-10-27) — izoh faqat butun buyurtmaga (`Order.note`); eski buyurtmalarda `note` qolgan bo'lishi mumkin
}

interface OnlineInfo {            // faqat mobil buyurtmada
  platform: 'android' | 'ios' | 'telegram'   // telegram — Telegram mini app (web, 5-bo'limdagi oqim bilan bir xil)
  name: string
  phone: string
  address: string                 // olib ketishda ""; dostavkada ham "" bo'lishi mumkin (joy xaritadan tanlangan)
  payment: 'click' | 'cash' | 'card'   // card — ilovada karta bilan oldindan to'langan (5.7)
  location: LatLng | null         // dostavkada doim bor
}

/** Xodim ko'rinishi (REST va socket `branch:<id>`). */
interface Order {
  id: string; branchId: string
  number: number                  // filialda har kuni 1 dan (Asia/Tashkent); chek va TV da shu
  type: OrderType; source: OrderSource
  items: OrderItem[]; note: string
  total: number                   // Σ price × qty (yetkazish narxisiz)
  payment: PaymentMethod | null   // to'lanmagan kiosk / qabul qilinmagan mobil — null; aralashda — eng katta qism
  split: PaymentSplit | null
  online: OnlineInfo | null
  status: OrderStatus
  cashierId: string | null        // kassa — kassir; kiosk / mobil — qabul qilgan kassir (qabulgacha va kioskda oldindan to'langanda null)
  shiftId: string | null
  createdAt: string
  preparingAt: string | null      // to'langan / qabul qilingan
  readyAt: string | null
  cancelledAt: string | null
  cancelledBy: string | null      // server o'zi bekor qilganda null
  cancelReason: CancelReason | null   // faqat server bekor qilganda
  routedAt: string                // shu filialga tushgan vaqt (5 daqiqa shundan)
  transferCount: number           // 0 yoki 1
  fromBranchId: string | null     // o'tkazilgan bo'lsa — oldingi filial
  deliveryFee: number | null      // mobil dostavka: buyurtma berilgandagi hudud narxi (summaga kirmaydi, kuryerga naqd); hududdan tashqarida / dostavka emas — null
  // ── kuryer (faqat mobil dostavka; `status` ready da qoladi) ──
  courierId: string | null        // olgan kuryer
  takenAt: string | null          // "Olaman"
  departedAt: string | null       // "Yo'lga chiqdim"
  deliveredAt: string | null      // "Yetkazildi"
  returnedAt: string | null       // "Yetkazib bo'lmadi" — filialga qaytadi
  returnReason: ReturnReason | null
  returnNote: string              // kuryer izohi; bo'lmasa ""
  courierSeq: number | null       // kuryer yo'lidagi navbati (1, 2, …) — server taklif qilgan tartib
  courierLegKm: number | null     // oldingi nuqtadan (filial / oldingi mijoz) shu manzilgacha, km, to'g'ri chiziq
  syncedAt: string | null         // offline kassada olingan — markazga yetib kelgan vaqti (14); oddiy buyurtmada null
}

/** Mijoz ko'rinishi (mobil va kiosk javobi, socket `order:<id>`) — xodim va kuryer ma'lumotisiz. */
type CustomerOrder = Pick<Order, 'id' | 'branchId' | 'number' | 'type' | 'items' | 'note' | 'total' | 'payment'
  | 'online' | 'status' | 'createdAt' | 'preparingAt' | 'readyAt' | 'cancelledAt' | 'cancelReason'
  | 'routedAt' | 'transferCount' | 'fromBranchId' | 'deliveryFee' | 'departedAt' | 'deliveredAt' | 'returnedAt'>

/** TV ko'rinishi (REST `GET /tv/queue` va socket `tv:<id>`) — mijoz ma'lumotisiz. */
type TvOrder = Pick<Order, 'id' | 'branchId' | 'number' | 'type' | 'status' | 'preparingAt' | 'readyAt'>

/** Mobil ilovada karta bilan to'lov (5.7). */
interface MobilePayment {
  id: string                      // UUID v7 — bankka orderId bo'lib ketadi
  status: 'waiting' | 'paid' | 'failed' | 'expired'
  total: number                   // taomlar summasi, so'm (yetkazish narxisiz); bankka — tiyinda (×100)
  expiresAt: string               // bank sahifasi shu vaqtgacha ochiq
  orderId: string | null          // to'langandan keyin yaratilgan buyurtma
  error: string | null            // to'langan, lekin buyurtma yaratilmadi — xato kodi
}

/** Telefonga bog'langan karta (5.8) — bank tokenisiz. */
interface MobileCard {
  id: string
  maskedPan: string | null        // "9860********4764"
  createdAt: string
}
```

Holatlar: `pending` (kiosk — kassada to'lanmagan; mobil — qabul qilinmagan) → `preparing` (to'langan / qabul qilingan;
mahsulotlar filial omboridan retsept bo'yicha ayriladi; filialda `stockFromCentral` yoqilgan bo'lsa — markaziy
ombordan) → `ready`. `cancelled` — istalgan bosqichdan; ayrilgan mahsulotlar aynan o'sha miqdorda, ayrilgan omborga
qaytadi. Kassa buyurtmasi va kioskda karta / Click bilan to'langani darhol
`preparing`.

**Tannarx (2026-11-18).** Buyurtma yaratilganda (kassa, kiosk, mobil; offline kassa buyurtmasi — markazga yetib
kelganda) har qatorning 1 dona tannarxi bazaga yoziladi: taom retsepti × ombor mahsulotlarining o'sha paytdagi oxirgi
narxi (`lastPrice`). Keyin narx o'zgarsa ham o'tgan sotuvniki o'zgarmaydi; retseptdagi biror mahsulotning narxi yo'q
bo'lsa — o'sha qator noma'lum, bundan oldingi buyurtmalar — hammasi noma'lum. Tannarx **hech qaysi buyurtma
ko'rinishida yo'q** (`Order`, `CustomerOrder`, kuryer, TV, socket) — faqat admin hisobotida
([7.9](#79-hisobotlar-reports--admin), `GET /reports/products`).

### 6.3 Menyu

```ts
interface Category { id: string; name: LocalizedText; image: string; icon: string; sortOrder: number; active: boolean }
interface Product {                // admin ro'yxati (retsept bilan)
  id: string; categoryId: string; name: LocalizedText; image: string
  recipe: { ingredientId: string; qty: number }[]   // bitta taomga, asosiy birlikda; mahsulotda cookYield bo'lsa — pishgan miqdor (6.5)
  price: number                    // so'm — barcha filiallarda bir xil
  unavailableBranchIds: string[]   // taom vaqtincha sotilmaydigan filiallar; yangi filial — hamma taomni sotadi
  sortOrder: number; active: boolean
  kitchen: boolean                 // false — oshxona chekiga chiqmaydi (tayyor ichimlik: kola, suv; choy, qahva — true)
  truck: boolean                   // true — truck chekiga chiqadi (kitchen dan mustaqil: ikkalasi true — ikkala chekda)
  dineInOnly: boolean              // true — faqat zalda beriladi (choynakdagi choy): olib ketish / dostavkaga yo'q
}
interface MenuProduct {            // GET /menu
  id: string; categoryId: string; name: LocalizedText; image: string; sortOrder: number
  price: number | null             // taom narxi; null — faqat `all=true` da: shu filialda vaqtincha sotilmaydi
  composition: LocalizedText[]
  kitchen: boolean                 // kassa uchun: false — oshxona chekiga chiqmaydi (mobil ilovaga kerak emas)
  truck: boolean                   // kassa uchun: true — truck chekiga chiqadi (mobil ilovaga kerak emas)
  dineInOnly: boolean              // true — faqat zalda: mobil ilova ko'rsatmaydi, kiosk / kassa olib ketishda qo'shmaydi
}
```

### 6.4 Xodim va smena

```ts
type Role = 'admin' | 'cashier' | 'kitchen' | 'supplier' | 'courier'
// ekranda — "Ism Familiya"; surname 2026-11-02 dan oldingi xodimlarda bo'sh ("") bo'lishi mumkin
// email — admin va kuryerning kirish emaili (kichik harfda); PIN bilan kiradiganlarda null
// branchIds — kassir va oshpaz yordamchisi ishlaydigan filiallar (kamida bitta, bir nechta bo'lishi mumkin —
//   2026-11-04); admin, ta'minotchi, kuryer — []
// branchId (faqat AuthUser) — joriy filial: kirishda tanlangan (tokenda); `/auth/staff` da — so'ralgan filial;
//   filialsiz rollarda null
interface AuthUser {
  id: string; name: string; surname: string; role: Role
  branchId: string | null; branchIds: string[]; email: string | null
}
// `GET /auth/staff` — `branchId` bilan so'ralganda kassirlarda openShiftAt: shu filialdagi ochiq smenasi ochilgan
//   vaqt yoki null (2026-11-17); boshqa rollarda va `branchId` siz — maydon yo'q
interface StaffMember extends AuthUser { openShiftAt?: string | null }
// PIN / parol hech qachon qaytmaydi; 2026-11-04 dan `branchId` o'rniga `branchIds`
// employeeNos — kassirning tabel raqamlari (FaceID): filial id → filial HR'idagi / terminaldagi raqam; boshqa rollarda {}
interface User extends Omit<AuthUser, 'branchId'> {
  active: boolean; onDuty: boolean; createdAt: string
  employeeNos: Record<string, number>
}

interface Shift { id: string; branchId: string; cashierId: string; openedAt: string; closedAt: string | null }
interface ShiftSummary {
  orderCount: number               // to'langan (preparing / ready) buyurtmalar
  cancelledCount: number
  total: number                    // to'langanlar summasi
  byPayment: { cash: number; card: number; click: number }   // aralashda — qismlari
}
type ShiftWithSummary = Shift & { summary: ShiftSummary }
```

### 6.5 Ombor va chiqimlar

```ts
type StockUnit = 'kg' | 'l' | 'pcs'
// Ombor guruhi (2026-11-23 dan admin boshqaradi; avval qattiq yozilgan 8 tasi o'sha id lar bilan qoldi: bread, meat,
// vegetables, sauces, drinks, coffee, cleaning, other). "other" ("Boshqa") o'chirilmaydi — o'chirilgan guruh mahsulotlari shunga o'tadi
interface IngredientGroup {
  id: string; name: LocalizedText
  icon: string                     // ikonka manzili (web ilovadagi to'plamdan: '/images/icons/bread.png'); '' — ikonkasiz
  sortOrder: number                // omborda guruhlar shu tartibda
  inComposition: boolean           // false — guruhdagi mahsulotlar kioskdagi taom tarkibida (composition) ko'rinmaydi
}
interface Ingredient {
  id: string; name: LocalizedText
  group: string                    // IngredientGroup.id
  unit: StockUnit                  // tahrirda faqat admin o'zgartiradi; qoldiq, retsept, hujjatlardagi sonlar o'zgarmaydi
  packSize: number | null          // qadoq hajmi asosiy birlikda (600 — 1 dona = 600 g); null — qadoqsiz. O'zgartirsa bo'ladi
  lastPrice: number | null         // oxirgi kirimdagi 1 kg / l / dona narxi (qadoqli — 1 dona narxi)
  consumable: boolean              // sarf materiali (2026-11-18): yangi partiya kelganda eski qoldiq "Sarflandi" (pastda)
  yieldNorm: YieldNorm | null      // norma (2026-11-19): kirimda mahsulot o'zi emas, chiqqanlari omborga (7.6, pastda)
  cookYield: number | null         // pishganda chiqishi (2026-11-19): 1000 g xomdan necha g pishgan — retseptdagi son pishgan
  sortOrder: number                // guruh ichidagi tartib (2026-11-24, admin suradi); teng bo'lsa — id bo'yicha
  active: boolean
}
// 64 kg tovuqdan 34,5 kg yarim tayyor go'sht va 5 kg qanot: { qty: 64, outputs: [{ go'sht, 34.5 }, { qanot, 5 }] };
// miqdorlar — har mahsulotning ombor birligida, qadoqsiz (kg / l / dona)
interface YieldNorm { qty: number; outputs: { ingredientId: string; qty: number }[] }
interface StockItem { warehouseId: string; ingredientId: string; qty: number; minQty: number }   // asosiy birlikda; qty manfiy bo'lishi mumkin
// minQty — ogohlantirish chegarasi: qoldiq shundan kam — "Kam" va Telegram xabari. Web'dagi "To'ldirish" — minQty × 2 gacha, 0 — 10 birlik
// targetQty (norma, 2026-11-08) olib tashlandi (2026-11-18): chegara bilan adashtirishdi
type MovementKind = 'purchase' | 'transfer_in' | 'transfer_out' | 'sale' | 'sale_cancel' | 'adjust' | 'production' | 'consume'
// adjust — qoldiqni tuzatish ("Tuzatish"): 0 ga tushirish (2026-11-10; qty — o'sha paytdagi qoldiqning teskarisi)
//          yoki qo'lda yozish (2026-11-15; qty — yangi qoldiq − hozirgisi)
// production — tayyorlash (2026-11-18): sarflangan — manfiy, tayyor mahsulot — musbat (ikkalasi markaziy omborda)
// consume — "Sarflandi" (2026-11-18): sarf materialiga yangi partiya kelganda eski qoldiq; refId — o'sha kirim yoki
//           ko'chirish (`pur_…` / `trf_…`), cost — qiymati
interface StockMovement {
  id: string; warehouseId: string; ingredientId: string
  qty: number                      // asosiy birlikda: + kirim, − chiqim
  kind: MovementKind
  refId: string                    // buyurtma / kirim / ko'chirish / tuzatish / tayyorlash id'si
  createdAt: string
  cost: number | null              // faqat consume: qoldiq × o'sha paytdagi oxirgi narx, so'm; narxsiz yoki boshqa tur — null
}
interface StockAdjustment { id: string; number: number; warehouseId: string; createdBy: string; createdAt: string }   // "Tuzatish №N"
interface Production {             // "Tayyorlash №N" (2026-11-18): go'sht, tuxum, yog' → katlet
  id: string; number: number
  warehouseId: string              // doim markaziy ombor
  ingredientId: string             // tayyor mahsulot
  qty: number                      // chiqqan miqdor — qadoqsiz: kg / l / dona; packSize bor — qadoq (chelak) soni
  packSize: number | null          // 2026-11-24 "chelak bilan": shu safargi 1 chelak og'irligi, asosiy birlikda; qadoqsiz — null
  items: { ingredientId: string; qty: number; packSize?: number }[]
  // sarflanganlar — qadoqsiz: kg / l / dona (qadoqli tuxum ham donada); packSize bor — qty qadoqda (chelak bilan, Milter)
  cost: number | null              // tannarx, so'm: sarflanganlar × oxirgi narxi; birortasi narxsiz — null
  note: string; createdBy: string; createdAt: string
}
interface Purchase {
  id: string; number: number; warehouseId: string
  items: {
    ingredientId: string; qty: number; price: number | null; packSize: number | null
    outputs?: { ingredientId: string; qty: number }[]   // normasi bor mahsulot (2026-11-19): omborga o'zi emas, shular — asosiy birlikda
  }[]
  // ombor birligida (packSize bo'lsa — donada); narx — 1 birlik (1 dona); packSize — yozilgan paytdagi qadoq hajmi
  note: string; status: 'pending' | 'approved' | 'rejected'
  // 2026-11-08 dan yangi kirim darhol `approved` (omborga qo'shilgan, decidedBy / decidedAt — null);
  // `pending` / `rejected` — undan oldin yozilgan eski kirimlar
  createdBy: string; createdAt: string; decidedBy: string | null; decidedAt: string | null
}
interface Transfer {
  id: string; number: number; fromWarehouseId: string; toWarehouseId: string
  items: { ingredientId: string; qty: number; packSize: number | null }[]   // ombor birligida (packSize bo'lsa — donada)
  note: string; createdBy: string; createdAt: string
}
type ExpenseKind = 'electricity' | 'gas' | 'water' | 'internet' | 'other' | 'ingredient'
// ingredient — ombor mahsulotiga to'lov (2026-11-18): qaysi mahsulot — ingredientId; qoldiq o'zgarmaydi (u kirim orqali)
interface Expense {
  id: string; branchId: string; kind: ExpenseKind; amount: number
  ingredientId: string | null      // faqat kind: 'ingredient' da, boshqalarida null
  date: string                     // "YYYY-MM-DD"
  note: string; createdBy: string; createdAt: string
}
```

---

## 7. Endpointlar

Yo'llar `/api` siz yozilgan. "Kim" ustuni: **ochiq** — tokensiz (TV va kiosk — tokensiz, lekin filial kodi bilan); rollar — Bearer token. Hamma
joyda: DTO xatosi — `invalid_input`, tokensiz — `unauthorized`, rol mos emas — `forbidden` (alohida yozilmaydi).

### 7.1 Kirish (`/auth`)

| Metod va yo'l | Kim | So'rov | Javob | Xatolar |
|---|---|---|---|---|
| `GET /auth/staff` | ochiq | query: `branchId?`, `role?` | `StaffMember[]` (faollari, ism bo'yicha; kuryerlarsiz; `branchId` berilsa — shu filialda ishlaydiganlar, kassirlarda `openShiftAt`) | |
| `POST /auth/login` | ochiq | `{ userId: string ≤40, pin: string ≤8, branchId?: string ≤40 }` — kassir, oshpaz yordamchisi, ta'minotchi; `branchId` — kassa turgan filial ([4.3](#43-xodim-kirishi)) | `200 { token, user: AuthUser, shift: Shift \| null }` | `not_found`, `user_inactive`, `wrong_pin`, `too_many_attempts`, `forbidden` (admin / kuryer; xodim bu filialda ishlamaydi), `branch_required` (bir nechta filial, `branchId` yo'q), `shift_open_elsewhere`, `faceid_checkin_required` (FaceID filiali, [15](#15-faceid-filial-hr-tizimi)) |
| `POST /auth/admin-login` | ochiq | `{ email: string ≤100, password: string ≤64 }` | `200 { token, user: AuthUser, shift: null }` | `wrong_login`, `user_inactive`, `too_many_attempts` |
| `POST /auth/courier-login` | ochiq | `{ email: string ≤100, password: string ≤64 }` | `200 { token, user: AuthUser, shift: null }` | `wrong_login`, `user_inactive`, `too_many_attempts` |
| `GET /auth/me` | xodim | | `{ user: AuthUser, shift: Shift \| null }` (`shift` — kassirning ochiq smenasi) | |
| `POST /auth/unlock` | PIN bilan kiradigan xodim | `{ pin: string ≤8 }` — shu xodimning PIN'i | `200 { token }` — yangi 24 soatlik token (o'sha joriy filial bilan) | `wrong_pin`, `user_inactive`, `too_many_attempts`, `forbidden` (admin / kuryer), `faceid_checkin_required` (kassir, FaceID filiali) |
| `POST /auth/faceid-request` | ochiq (IP chegarasi — login'dagidek) | `{ userId: string ≤40, pin: string ≤8, branchId: string ≤40 }` — kassir terminaldan o'tolmadi, admindan Telegram orqali ruxsat ([15.4](#154-telegram-orqali-ruxsat)) | `200 FaceIdRequest` (javob kutilayotgan so'rov bo'lsa — o'sha) | `not_found`, `forbidden` (kassir emas — rol PIN'dan oldin; bu filialda ishlamaydi), `wrong_pin`, `user_inactive`, `too_many_attempts`, `shift_open_elsewhere`, `faceid_request_unavailable` |
| `GET /auth/faceid-request/:id` | ochiq | | `FaceIdRequest` — kassa javobni kutadi (har 3 s) | `not_found` |
| `PUT /auth/pin` | PIN bilan kiradigan xodim | `{ oldPin: string ≤8, newPin: string ≤8 }` | `204` | `wrong_pin`, `too_many_attempts`, `invalid_pin`, `forbidden` (admin / kuryer) |
| `PUT /auth/profile` | admin | `{ name: string ≤100, surname: string ≤100, email: string ≤100 }` — o'zi | `AuthUser` | `name_required`, `surname_required`, `invalid_email`, `email_taken` |
| `PUT /auth/password` | admin | `{ oldPassword: string ≤64, newPassword: string ≤64 }` — o'zi | `204` | `wrong_password`, `too_many_attempts`, `invalid_password` |

### 7.2 Filiallar va yetkazib berish

| Metod va yo'l | Kim | So'rov | Javob | Xatolar |
|---|---|---|---|---|
| `GET /branches` | ochiq | | `Branch[]` (`onlineState` bilan; yaratilgan vaqti bo'yicha) | |
| `GET /branches/:id` | ochiq | | `Branch` (`onlineState` bilan) | `not_found` |
| `POST /branches` | admin | `BranchFields` | `201 Branch` (`onlineState` siz) | `name_required`, `invalid_input` |
| `PATCH /branches/:id` | admin | `BranchFields` (`workHours` dan tashqari hammasi majburiy) | `Branch` | `not_found`, `name_required`, `invalid_input` |
| `PUT /branches/:id/delivery` | admin | `{ location: LatLng \| null, zone: LatLng[], fee: number, fallbackBranchId: string \| null, onlineEnabled: boolean }` | `Branch` | `not_found`, `zone_too_small`, `invalid_location`, `invalid_amount` (fee butun ≥ 0 emas) |
| `PUT /branches/:id/online` | admin | `{ enabled: boolean }` | `Branch` | `not_found` |
| `PUT /branches/:id/faceid` | admin | `{ enabled: boolean }` — FaceID tekshiruvi (kartochkadan bir bosishda; terminal buzilsa o'chiriladi) | `Branch` | `not_found`, `invalid_input` |
| `PUT /branches/:id/cashier-ready` | admin | `{ enabled: boolean }` — kassir ham "Tayyor" / "Qaytarish" bosadi (oshpaz yordamchisi yo'q filial); oshpaz yordamchisining huquqi o'zgarmaydi. Kassa yangi qiymatni filiallar ro'yxatini qayta olganda ko'radi (socket xabari yo'q), server esa har bosishda tekshiradi | `Branch` | `not_found`, `invalid_input` |
| `PUT /branches/:id/stock-from-central` | admin | `{ enabled: boolean }` — filial sotuvi (kassa, kiosk, mobil, offline sync) retsept bo'yicha filial omboridan emas, **markaziy ombordan** ayriladi (markazga juda yaqin filial). **Yoqilganda** (o'chiq → yoqiq) shu so'rovda filial ombori markazga qo'shiladi: **minus** qoldiqlar 0 ga — "Tuzatish №N" (`StockAdjustment`, harakat `adjust`; markazga tegmaydi), **plus** qoldiqlar markaziy omborga — "Ko'chirish №N" (`Transfer` filial → markaz, `note` — "‹filial›: sotuv markaziy ombordan", qatorlar ombor birligida, qadoqlida donada — kasr bo'lishi mumkin); 0 dagilar, chegara / norma o'zgarmaydi, faolsiz mahsulot ham, "kam qoldi" xabari ketmaydi. Allaqachon yoqiq bo'lsa yoki **o'chirilganda** — qoldiqqa tegilmaydi (o'chirilgach filial 0 dan boshlaydi). Shu paytdagi sotuv kutadi va markazdan ayriladi. Bekor qilingan buyurtma qaysi ombordan ayrilgan bo'lsa, o'shanga qaytadi. Ko'chirish / kirim cheklanmaydi. Hujjatlar muallifi — so'rov yuborgan admin | `Branch` | `not_found`, `invalid_input` |
| `GET /branches/:id/hr-key` | admin | | `{ key }` — filial HR tizimi ("NYFF HR") kaliti `br_….<maxfiy qism>`; hali yo'q bo'lsa yaratiladi (offline kalitdan alohida) ([15](#15-faceid-filial-hr-tizimi)) | `not_found` |
| `POST /branches/:id/hr-key` | admin | | `200 { key }` — yangi kalit, eskisi bilan HR endi ulana olmaydi | `not_found` |
| `DELETE /branches/:id` | admin | | `204` — ombori (qoldiq yozuvlari), offline va HR kalitlari, TV va kiosk kodlari, FaceID o'tishlari va so'rovlari ham; boshqa filiallarning zaxirasi bo'lsa — `null` ga, taomlarning `unavailableBranchIds` idan chiqariladi | `not_found`, `in_use` — HR davomatda xodimi bor ([16](#16-hr-davomat)), buyurtma (`orders`, o'tkazilganlari ham), smena (`shifts`), chiqim (`expenses`), xodim (`users`), omborida kirim / ko'chirish / harakat (`purchases`, `transfers`, `movements`) bor — faolsizlantiring |
| `GET /branches/:id/offline-key` | admin | | `{ key }` — filial offline kassasi (Electron ilova) kaliti `br_….<maxfiy qism>`; hali yo'q bo'lsa yaratiladi (bazada, `settings`) ([14](#14-offline-kassa-internet-yoq-paytda)) | `not_found` |
| `POST /branches/:id/offline-key` | admin | | `200 { key }` — yangi kalit, eskisi bilan kassa kompyuteri endi ulana olmaydi | `not_found` |
| `GET /branches/:id/tv-code` | admin | | `{ code }` — filial TV kodi, 8 raqam (`"48217390"`); hali yo'q bo'lsa yaratiladi (bazada, `settings`) ([4.4](#44-tv-va-kiosk)) | `not_found` |
| `POST /branches/:id/tv-code` | admin | | `200 { code }` — yangi kod; shu filialning ulangan TV lari darhol uziladi (`auth_error wrong_tv_code`), eski kod endi ishlamaydi | `not_found` |
| `GET /branches/:id/kiosk-code` | admin | | `{ code }` — filial kiosk kodi, 8 raqam; hali yo'q bo'lsa yaratiladi (TV kodidan alohida) ([4.4](#44-tv-va-kiosk)) | `not_found` |
| `POST /branches/:id/kiosk-code` | admin | | `200 { code }` — yangi kod; eskisi bilan kiosk buyurtma bera olmaydi (keyingi tekshiruvda kod so'raydi) | `not_found` |
| `GET /delivery/route` | ochiq | query: `lat: number`, `lng: number` | `DeliveryRoute` | `invalid_input`, `invalid_location` |

`BranchFields = { name: string ≤100, address: string ≤255, phone: string ≤30, active: boolean, workHours?: { open:
"HH:MM", close: "HH:MM" } | null }` — `name`, `address`, `phone`, `active` majburiy. `workHours`: `PATCH` da
yuborilmasa — **o'zgarmaydi**, `null` — 24/7 (cheklovsiz); `POST` da yuborilmasa — `null`. `open = close` —
`invalid_input`.

`POST /branches`: filial ombori (qoldiq 0) avtomatik ochiladi; menyudagi hamma faol taom darhol shu filialda ham
sotuvda (narx bir xil); `location: null`, `deliveryZone: []`, `deliveryFee: 0`, `onlineEnabled: true`. `PUT …/delivery` — to'liq almashtiradi: `location` / `fallbackBranchId` berilmasa `null` bo'ladi; `zone: []` —
hudud o'chiriladi; 1–2 nuqta — `zone_too_small`; `fallbackBranchId` filialning o'zi — `not_found`.

### 7.3 Menyu

| Metod va yo'l | Kim | So'rov | Javob | Xatolar |
|---|---|---|---|---|
| `GET /menu` | ochiq | query: `branchId` (majburiy), `all?: 'true'` — kassa uchun: shu filialda vaqtincha sotilmaydigan faol taomlar ham (`price: null`, "Sotilmaydi") va taomsiz faol kategoriyalar ham | `{ branchId, categories: Category[], products: MenuProduct[] }` ([5.3](#53-menyu)) | `not_found` (filial yo'q yoki faol emas) |
| `GET /categories` | admin | | `Category[]` (hammasi, `sortOrder` bo'yicha) | |
| `POST /categories` | admin | `{ name: LocalizedText, image: string ≤255, icon: string ≤255, active: boolean }` | `201 Category` (oxiriga qo'shiladi) | `name_required` |
| `PATCH /categories/:id` | admin | xuddi shunday (to'liq) | `Category` | `not_found`, `name_required` |
| `DELETE /categories/:id` | admin | | `204` | `not_found`, `in_use` (`products` — ichida taom bor, faol bo'lmagani ham) |
| `POST /categories/:id/move` | admin | `{ direction: -1 \| 1 }` (−1 — yuqoriga) | `204`; chetda bo'lsa o'zgarmaydi | `not_found` |
| `GET /products` | admin | | `Product[]` | |
| `POST /products` | admin | `{ categoryId, name: LocalizedText, image: string ≤255, recipe: { ingredientId, qty }[], price: number, unavailableBranchIds: string[], active: boolean, kitchen?: boolean, truck?: boolean, dineInOnly?: boolean }` (`kitchen` berilmasa — `true`, `truck` va `dineInOnly` — `false`) | `201 Product` | `name_required`, `invalid_price` (narx butun ≥ 0 emas; `0` — bepul taom), `not_found` (kategoriya / mahsulot / filial), `invalid_qty` (qty butun ≥ 1 emas), `recipe_required` |
| `PATCH /products/:id` | admin | xuddi shunday (to'liq; `kitchen`, `truck`, `dineInOnly` berilmasa — o'zgarmaydi) | `Product` | xuddi shunday |
| `DELETE /products/:id` | admin | | `204` (rasm fayli qoladi — galereyada boshqasi ham ishlatishi mumkin) | `not_found`, `in_use` (`orders` — biror buyurtmada bor, bekor qilingani ham) |
| `POST /products/:id/move` | admin | `{ direction: -1 \| 1 }` — o'z kategoriyasi ichida | `204` | `not_found` |
| `GET /images` | admin | | `ImageFile[]` — `IMAGES_DIR` (`uploads`) dagi `products`, `categories` va `ads` (kiosk reklamasi) papkalaridagi rasmlar (qo'lda tashlanganlari ham), eng yangisi birinchi | |
| `POST /images` | admin | `multipart/form-data`: `file` (bitta rasm), `folder: 'products' \| 'categories' \| 'ads'` | `201 ImageFile` — nom tozalanadi (`Cola Zero (1).PNG` → `cola-zero-1.png`), band bo'lsa `-2`, `-3`; kengaytma faylning haqiqiy turidan | `invalid_image`, `invalid_input` (`folder`) |
| `DELETE /images/:folder/:name` | admin | `folder: products \| categories \| ads`, `name` — fayl nomi (URL-kodlangan) | `204` — fayl papkadan o'chadi | `not_found` (papka / fayl yo'q, nomda `/` yoki `..`, rasm emas), `image_in_use` (taom, kategoriya — faol bo'lmagani ham —, kiosk ekranida yoki kiosk reklamasida; `detail`: `products: 2, categories: 1, kiosk, kiosk_ads`) |
| `GET /kiosk/images` | ochiq | | `{ images: string[] }` — kiosk bosh ekranidagi 3 ta rasm: o'rtadagi katta, tepadagi, pastdagi; admin tanlamagan bo'lsa — standart 3 ta (`uploads/products` dagi) | |
| `PUT /kiosk/images` | admin | `{ images: string[] }` — aniq 3 ta, har biri `/images/products/<fayl>`, `/images/categories/<fayl>` yoki `''` (doirada ikonka) | `{ images }` (`settings`: `kiosk_images`) | `invalid_input` |
| `GET /kiosk/ads` | ochiq | | `KioskAds` — kiosk menyusi tepasidagi reklama; saqlanmagan / buzilgan — `{ slides: [], intervalSec: 5 }` (rasm yo'q — kiosk o'zining "Ilovani yuklab oling" QR bannerini ko'rsatadi) | |
| `PUT /kiosk/ads` | admin | `KioskAds`: `slides` — ko'pi bilan 10 ta, `image` — `/images/ads/<fayl>` (yoki `products` / `categories`), `fit`, `position`; `intervalSec` — butun, 2–60 | `KioskAds` (faqat ma'lum maydonlar; `settings`: `kiosk_ads`) | `invalid_input` |

`ImageFile`: `{ path: string, folder: 'products' | 'categories' | 'ads', name: string, size: number, modifiedAt: string }` —
`path` (`/images/products/cola.png`) taom / kategoriyaning `image` iga yoziladi.

`KioskAds`: `{ slides: { image: string, fit: 'cover' | 'contain' | 'fill', position: 'top' | 'center' | 'bottom' }[], intervalSec: number }` —
rasmlar ro'yxatdagi tartibda, bittadan ko'p bo'lsa `intervalSec` soniyada almashadi. `fit`: `cover` — bannerni to'ldiradi
(ortig'i kesiladi, `position` — qaysi qismi ko'rinadi), `contain` — rasm butun ko'rinadi (bo'sh joyda o'sha rasm xira),
`fill` — bannerga cho'ziladi. Tavsiya etilgan o'lcham — 1080×420 (tik kiosk ekrani).

`LocalizedText` da uchala kalit majburiy (≤ 200 belgi), `uz` bo'sh bo'lmasin. Retseptda bir mahsulot ikki qatorda
bo'lsa — qo'shiladi. Taom narxi barcha filiallarda bir xil; `unavailableBranchIds` — taom vaqtincha sotilmaydigan
filiallar (masalan, mahsuloti tugagan; bo'sh — hamma filialda sotuvda, takrorlari olib tashlanadi). Filial bo'yicha
alohida narx yo'q (2026-10-29 dan; oldingi `GET` / `PUT /prices` olib tashlandi).

### 7.4 Buyurtmalar (kassa, oshxona, kiosk, TV, mobil)

Umumiy qator: `OrderLine = { productId: string ≤40, qty: number }` (taomga izoh yo'q — qatordagi `note` jimgina
tashlanadi); buyurtma izohi `note?: string ≤500`. Narx, nom — bazadan (taom narxi).

| Metod va yo'l | Kim | So'rov | Javob | Xatolar |
|---|---|---|---|---|
| `POST /orders` | cashier | `{ id?: "ord_" + 16 hex, type: OrderType, items: OrderLine[], note?, payment: PaymentMethod, split?: PaymentSplit \| null }` — `id` kassa o'zi beradi: javob kelmay qolsa (internet uzildi) shu id bilan qayta yuborilgani ikkinchi marta yozilmaydi, birinchisi qaytadi. `type: 'delivery'` — faqat chekdagi belgi (telefon orqali buyurtma, o'z yetkazuvchisi): `online` / `deliveryFee` yo'q (`null`), kuryer ro'yxatlariga (`/courier/*`, `GET /orders/delivery`) va TV ga chiqmaydi, oshxonada bor | `201 Order` (`preparing`, kassir smenasiga) | `empty_order`, `invalid_amount`, `invalid_qty`, `not_found`, `product_unavailable`, `dine_in_only` (zaldan boshqa turda), `shift_not_open`, `invalid_input` (id shakli; id boshqa kassir / filial buyurtmasiniki) |
| `GET /orders/active` | cashier, kitchen, admin | query: `branchId` (faqat admin, majburiy) | `Order[]` — `pending` + `preparing`, eskisi birinchi | `branch_required` |
| `GET /orders/ready` | cashier, kitchen, admin | query: `branchId` (admin) | `Order[]` — so'nggi 5 daqiqada `ready` bo'lganlar, yangisi birinchi | `branch_required` |
| `GET /orders/delivery` | cashier, admin | query: `branchId` (admin) | `Order[]` — kuryer ishidagi mobil dostavkalar (kassaning "Yetkazish" ro'yxati): `preparing` / `ready`, hali yetkazilmagan (`deliveredAt: null`), oxirgi 12 soatda yaratilgan — kuryer kutayotgan, olingan, yo'ldagi va "Yetkazib bo'lmadi" bilan qaytganlar; eskisi birinchi | `branch_required` |
| `GET /orders` | admin | query: `branchId?`, `status?`, `source?`, `type?`, `shiftId?`, `payment?` (aralash to'lovda o'sha qismi bori ham), `cashierId?`, `courierId?`, `number?`, `from?`, `to?` (ISO; `createdAt`: `from` kiradi, `to` kirmaydi), `page?`, `limit?` | `Page<Order> & { summary: { count, paid: { count, amount }, cancelled: { count, amount }, pending: { count, amount } } }` — yangisi birinchi; `summary` — filtrlangan **hamma** buyurtmalar bo'yicha (sahifadan qat'i nazar) | |
| `GET /orders/:id` | cashier, kitchen, admin | | `Order` (filial xodimi — faqat o'z filialiniki) | `not_found`, `forbidden` |
| `POST /orders/:id/confirm` | cashier | kiosk: `{ payment: PaymentMethod, split? }`; mobil: `{}` (to'lov — `online.payment`) | `200 Order` (`pending` → `preparing`) | `not_found`, `forbidden` (boshqa filial), `invalid_status`, `shift_not_open`, `invalid_amount` |
| `POST /orders/:id/ready` | kitchen (o'z filiali); cashier (o'z filiali, filialda `cashierMarksReady`) | | `200 Order` (`preparing` → `ready`) | `not_found`, `forbidden` (kassir — filialda o'chiq), `invalid_status` |
| `POST /orders/:id/reopen` | kitchen (o'z filiali); cashier (o'z filiali, filialda `cashierMarksReady`) | | `200 Order` (`ready` → `preparing`) | `not_found`, `forbidden` (kassir — filialda o'chiq), `invalid_status` |
| `POST /orders/:id/cancel` | cashier (o'z filiali), admin | | `200 Order` (`cancelled`, `cancelReason: null`) | `not_found`, `forbidden`, `invalid_status` (allaqachon bekor; kuryer yetkazgan) |
| `POST /orders/:id/release-courier` | cashier (o'z filiali), admin | | `200 Order` — kuryer maydonlari tozalanadi (`courierId`, `departedAt`, `returnedAt`, … `null`), dostavka yana kuryerlarning "Yangi" ro'yxatida. "Yetkazib bo'lmadi" bilan qaytgan yoki kuryer olib qolib ketgan buyurtma uchun | `not_found`, `forbidden`, `invalid_status` (kuryeri yo'q, yetkazilgan yoki bekor) |
| `POST /kiosk/orders` | kiosk kodi: `X-Kiosk-Code` ([4.4](#44-tv-va-kiosk)); IP: 30 / 60 s | `{ branchId: string ≤40, type: 'dine_in' \| 'takeaway', items, note?, payment?: 'card' \| 'click' \| null }` | `201 CustomerOrder` | `wrong_kiosk_code` (kod yo'q / noto'g'ri / yangilangan, filial noma'lum), `empty_order`, `invalid_qty`, `not_found` (kod to'g'ri, filial faol emas; taom), `product_unavailable`, `dine_in_only` (olib ketishda), `too_many_attempts` |
| `GET /kiosk/check` | kiosk kodi: `X-Kiosk-Code` | query: `branchId` (majburiy) | `{ ok: true }` — kod to'g'ri (kiosk kod kiritilganda va har mijozdan oldin tekshiradi) | `branch_required`, `wrong_kiosk_code` |
| `GET /tv/queue` | TV kodi: `X-Tv-Code` ([4.4](#44-tv-va-kiosk)) | query: `branchId` (majburiy) | `{ preparing: TvOrder[], ready: TvOrder[] }` | `branch_required`, `wrong_tv_code` (kod yo'q / noto'g'ri / yangilangan, filial noma'lum), `not_found` (kod to'g'ri, filial faol emas) |
| `POST /mobile/orders` | ochiq | [5.4](#54-buyurtma-berish) | `201 { order: CustomerOrder, trackingToken: string }` | [5.4](#54-buyurtma-berish) jadvali |
| `GET /mobile/orders/:id` | ochiq + `X-Order-Token` / `?token=` | | `CustomerOrder` | `not_found` |
| `GET /mobile/payments/methods` | ochiq | | `{ cash: true, card: boolean }` | |
| `POST /mobile/payments` | ochiq; IP: 20 / 60 s; saqlangan kartada — `X-Client-Key` | `MobileOrderDto`, `online.payment: 'card'`, `cardId?` ([5.7](#57-karta-bilan-tolov-milliy-ecom--nbu), [5.8](#58-boglangan-kartalar)) | `201 { payment: MobilePayment, paymentUrl, returnUrl, trackingToken }` (saqlangan kartada `paymentUrl` / `returnUrl` — `null`) | `card_unavailable`, `card_declined`, `invalid_input`, `unauthorized`, `not_found` (karta), [5.4](#54-buyurtma-berish) jadvali |
| `GET /mobile/cards` | `X-Client-Key` | | `[{ id, maskedPan, createdAt }]` | `unauthorized` |
| `POST /mobile/cards/bind` | `X-Client-Key`; IP: 10 / 60 s | | `201 { binding: { id, status, card }, paymentUrl, returnUrl }` | `unauthorized`, `card_unavailable` |
| `GET /mobile/cards/bind/:id` | `X-Client-Key` | | `{ id, status: 'pending' \| 'active' \| 'failed', card }` | `unauthorized`, `not_found` |
| `DELETE /mobile/cards/:id` | `X-Client-Key` | | `204` (bankda uziladi) | `unauthorized`, `not_found` |
| `GET /mobile/payments/:id` | ochiq + `X-Order-Token` / `?token=` | | `MobilePayment` | `not_found` |
| `GET /mobile/payments/return` | ochiq | query: `result=success\|failure`, `id` | HTML (bank qaytaradigan sahifa — ilova uni ochmasdan ushlaydi; Telegram mini app — o'z sahifasiga o'tkaziladi, 5-bo'lim kirish) | |
| `POST /callback` | bank: Basic `NBU_CALLBACK_USERNAME` / `NBU_CALLBACK_PASSWORD` | bank to'lov natijasi (`orderId`, `status`, `amount`, `transactionId`, …) | `200 { status: "accepted" }` | `401` |

Tafsilotlar:

- **Filial**: kassir / oshpaz — doim joriy filiali (tokendagi, kirishda tanlangan; `branchId` query e'tiborga
  olinmaydi); admin — `?branchId=`
  majburiy. TV — query `branchId` (hamma uchun majburiy, token bo'lsa ham); kiosk — tanadagi `branchId` (yo'q —
  `400 invalid_input`).
- **To'lov**: `payment` kassa buyurtmasida va kiosk buyurtmasini tasdiqlashda **har doim majburiy** (`split`
  berilganda ham). Aralash to'lov (`split`): kamida 2 ta nolga teng bo'lmagan qism, butun ≥ 0, yig'indisi aynan
  `total`; aks holda `invalid_amount`. Aralashda `payment` — eng katta qism (tengida `cash` → `card` → `click`
  tartibida birinchisi).
- **Kiosk**: `payment: null` / berilmasa — "kassada to'layman": `pending`, kassir `confirm` qiladi. `card` / `click` —
  darhol `preparing`, `cashierId` va `shiftId` — `null`. Naqd — yo'q.
- **Tasdiqlash**: kassirning shu filialda ochiq smenasi bo'lishi shart; buyurtma uning smenasiga yoziladi, mahsulotlar
  ombordan ayriladi.
- **TV navbati**: faqat kassa va kiosk buyurtmalari, zalda / olib ketish (mobil va dostavka TV ga chiqmaydi).
  `preparing` — `preparingAt` bo'yicha eskisi birinchi; `ready` — so'nggi 5 daqiqadagilar, yangisi birinchi. 5 daqiqa
  o'tgani haqida socket xabari kelmaydi — ekran `readyAt + 5 daqiqa` da o'zi olib tashlaydi.
- **Raqam** (`number`): filial bo'yicha har kuni (Asia/Tashkent) 1 dan.

### 7.5 Smenalar (`/shifts`)

| Metod va yo'l | Kim | So'rov | Javob | Xatolar |
|---|---|---|---|---|
| `GET /shifts/current` | cashier | | `{ shift: Shift \| null }` | |
| `POST /shifts/current` | cashier | | `200 Shift` — ochig'i bo'lsa o'sha (FaceID tekshiruvisiz — kassa har sotuvdan oldin chaqiradi), bo'lmasa yangi (masalan boshqa tabda topshirilgan) | `shift_open_elsewhere` (boshqa filialda ochiq — `detail`: filial nomi), `faceid_checkin_required` (yangi smena, FaceID filiali) |
| `POST /shifts/current/close` | cashier | | `200 ShiftWithSummary` — "Smenani topshirish" | `shift_not_open`, `faceid_checkout_required` (FaceID filiali) |
| `POST /shifts/current/faceid-request` | cashier | | `200 FaceIdRequest` — ochiq kassadan ruxsat so'rash ("Smenani topshirish" uchun; smena yo'q bo'lsa — ochish uchun) ([15.4](#154-telegram-orqali-ruxsat)) | `faceid_request_unavailable` |
| `GET /shifts` | admin | query: `branchId?`, `cashierId?`, `open?: 'true' \| 'false'`, `from?`, `to?` (ISO — oraliq bilan **kesishgan** smenalar: `to` dan oldin ochilgan va `from` dan keyin yopilgan yoki hali ochiq), `page?`, `limit?` | `Page<ShiftWithSummary> & { summary: { count, open, revenue, cash } }` — ochiqlari tepada, keyin yangisi; `summary` — filtrlangan hammasi bo'yicha | |
| `GET /shifts/:id` | admin, cashier (faqat o'ziniki) | | `ShiftWithSummary & { orders: Order[] }` | `not_found`, `forbidden` |
| `POST /shifts/:id/close` | admin | | `200 ShiftWithSummary` — kassir yopmay ketgan smena | `not_found`, `shift_not_open` (allaqachon yopilgan) |

Kassirda bir vaqtda bittadan ortiq ochiq smena bo'lmaydi — bir nechta filialda ishlasa ham (2026-11-04; avval — har
filialda bittadan): boshqa filialda ochiq qolgan bo'lsa `POST /auth/login` va `POST /shifts/current` —
`409 shift_open_elsewhere` (`detail` — o'sha filial nomi), naqd pul hisobi aralashmasin. Unutilgan smenani kassir
o'sha filialda topshiradi yoki admin yopadi (`POST /shifts/:id/close`); shu filialga boshqa kassir PIN bilan kirsa —
avtomatik yopiladi (2026-11-17, [4.3](#43-xodim-kirishi)). Smena yopilsa filial `no_shift` bo'lishi
mumkin (boshqa ochiq smena bo'lmasa) — mobil buyurtma olmaydi. Smena summasiga faqat shu smenaga yozilgan buyurtmalar
kiradi (kioskda karta / Click bilan to'langanlar — kirmaydi, [11](#11-cheklovlar-va-noaniq-joylar)).
Smena yopilgach (ikkala endpoint) Telegram botga hisobot ketadi — [13](#13-ai-yordamchi-va-telegram-bot); javob
uni kutmaydi.

### 7.6 Ombor

Hammasi — `admin` va `supplier`; faqat `admin`: birlikni o'zgartirish, norma va pishganda chiqishi (2026-11-19),
`GET /ingredients/:id/usage`, qoldiqni 0 ga tushirish, eski kirimni tasdiqlash / rad etish, guruhlarni boshqarish (2026-11-23; o'qish — ikkalasi ham), mahsulotlarni guruh ichida surish (2026-11-24). Narx (`lastPrice`) va qoldiqni qo'lda yozish — ikkalasi ham (2026-11-15). 2026-11-08 dan kirim **tasdiqsiz**:
narxi bilan darhol omborga qo'shiladi va admin Telegram chatlariga (2026-11-25 dan — ombor botiga, u ulanmagan bo'lsa
asosiy botga, [13](#13-ai-yordamchi-va-telegram-bot)) "📦 Yangi kirim" xabari ketadi (mahsulot,
miqdor, 1 birlik narxi, qator summasi, kirim summasi, ombor, kim kiritdi; normasi bor mahsulotda — "omborga: Go'sht
34,5 kg, Qanot 5 kg").

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /warehouses` | | `Warehouse[]` (markaziy birinchi) | |
| `GET /ingredient-groups` | | `IngredientGroup[]` (`sortOrder` bo'yicha) | |
| `POST /ingredient-groups` | faqat admin: `{ name: LocalizedText, icon: string ≤255, inComposition: boolean }` | `201 IngredientGroup` (oxiriga qo'shiladi, id — `grp_…`) | `name_required`, `invalid_input` |
| `PATCH /ingredient-groups/:id` | faqat admin, xuddi shunday (to'liq) | `IngredientGroup` | `not_found`, `name_required`, `invalid_input` |
| `DELETE /ingredient-groups/:id` | faqat admin | `204` — ichidagi mahsulotlar (faol bo'lmaganlari ham) `other` ning oxiriga, o'z tartibida o'tadi (web buni tasdiqlash oynasida aytadi) | `not_found`, `invalid_input` (`detail: other` — "Boshqa" o'chirilmaydi) |
| `POST /ingredient-groups/:id/move` | faqat admin: `{ direction: -1 \| 1 }` (−1 — yuqoriga) | `204`; chetda bo'lsa o'zgarmaydi | `not_found` |
| `GET /ingredients` | | `Ingredient[]` (guruh, `sortOrder`, id bo'yicha) | |
| `POST /ingredients/:id/move` | faqat admin (2026-11-24): `{ direction: -1 \| 1 }` (−1 — yuqoriga) | `204` — guruh ichidagi qo'shnisi bilan almashadi (guruh 1, 2, 3… qilib qayta raqamlanadi); chetda bo'lsa o'zgarmaydi | `not_found`, `invalid_input` (`direction` −1 / 1 emas) |
| `POST /ingredients` | `{ name: LocalizedText, group: string (IngredientGroup.id), unit: StockUnit, active: boolean, packSize?: number \| null, lastPrice?: number \| null, consumable?: boolean, yieldNorm?: YieldNorm \| null, cookYield?: number \| null }` (`consumable` berilmasa — `false`, `yieldNorm` / `cookYield` — `null`; guruh oxiriga qo'shiladi) | `201 Ingredient` | `name_required`, `invalid_price`, `invalid_qty` (`packSize`, `cookYield`, `yieldNorm`), `invalid_input` (`consumable` boolean emas; norma yoki pishish noto'g'ri — pastda; guruh yo'q — `detail: group`), `forbidden` (ta'minotchi norma / pishish yubordi), `not_found` (normadagi mahsulot) |
| `PATCH /ingredients/:id` | `{ name, group, active, unit?: StockUnit, packSize?: number \| null, lastPrice?: number \| null, consumable?: boolean, yieldNorm?: YieldNorm \| null, cookYield?: number \| null }` — `unit` / `consumable` / `yieldNorm` / `cookYield` berilmasa (yoki o'sha qiymat) — o'zgarmaydi (pastda); boshqa guruhga o'tsa — o'sha guruh oxiriga | `Ingredient` | `not_found`, `name_required`, `invalid_price`, `invalid_qty` (`packSize`, `cookYield`, `yieldNorm`), `forbidden` (ta'minotchi boshqa birlik / norma / pishish yubordi), `pending_purchase`, `invalid_input` (`unit` ro'yxatda yo'q; norma yoki pishish noto'g'ri; boshqa normada chiqish bo'lgan mahsulot birligi kg / l ↔ dona — `detail: yieldNorm`; guruh yo'q — `detail: group`) |
| `GET /ingredients/:id/usage` | faqat admin | `{ products: { id, name: LocalizedText, qty }[], stock: { warehouseId, qty, minQty }[], purchases, pendingPurchases, transfers, productions }` — retseptida bor taomlar (`qty` — 1 porsiyaga, asosiy birlikda; nom bo'yicha), qoldig'i ≠ 0 yoki chegarasi bor omborlar (asosiy birlikda), kirim / eski kutayotgan kirim / ko'chirish / tayyorlashlar soni (`productions` — 2026-11-18: tayyorlangan yoki sarflangan) | `not_found` |
| `DELETE /ingredients/:id` | | `204` — qoldiq yozuvlari ham (harakatsiz — 0) | `not_found`, `in_use` — retseptda (`recipes`), boshqa mahsulot normasida (`norms`, 2026-11-19), kirimda (`purchases`), ko'chirishda (`transfers`), tayyorlashda (`productions`), qoldiq harakatida (`movements`), chiqimda (`expenses`) |
| `GET /stock` | query: `warehouseId?` | `StockItem[]` (yozuvi yo'q mahsulot — qoldiq 0) | |
| `GET /stock/low` | query: `warehouseId?` | `StockItem[]` — to'ldirish kerak: `minQty > 0` va `qty < minQty`, **yoki** `qty < 0` (2026-11-08 dan chegarasiz ham — qoldiq kiritilmasdan sotilgan; chegarasiz `0` — yo'q). Sarf materiallari — yo'q (2026-11-18) | |
| `PUT /stock/:warehouseId/:ingredientId/min-qty` | `{ minQty: number }` — asosiy birlikda, butun ≥ 0 (0 — kuzatilmaydi) | `StockItem` | `not_found`, `invalid_qty` |
| `PUT /stock/:warehouseId/:ingredientId/qty` | 2026-11-15, admin va ta'minotchi: `{ qty: number }` — **yangi qoldiq** (sanab chiqilgani), asosiy birlikda, butun 0…1 000 000 000 | `200 { adjustment: StockAdjustment \| null; count: number }` — farqi (yangi − hozirgi) `adjust` harakati va "Tuzatish №N" hujjati bo'lib yoziladi (raqamlash 0 ga tushirish bilan umumiy); qator qulflanadi — shu paytdagi sotuv yangi qoldiqdan ayriladi; qoldiq yozuvi bo'lmasa — ochiladi; chegara / norma o'zgarmaydi, "kam qoldi" xabari ketmaydi. Hozirgisi bilan bir xil — `{ adjustment: null, count: 0 }`, hech narsa yozilmaydi | `not_found`, `invalid_qty`, `invalid_input` (`qty` son emas) |
| `POST /stock/:warehouseId/reset` | faqat admin; tanasiz | `200 { adjustment: StockAdjustment \| null; count: number }` — ombordagi 0 dan farqli **hamma** qoldiq (minus ham, plus ham, faolsiz mahsulot ham) 0 ga: har biriga `adjust` harakati, bitta "Tuzatish" hujjati; chegara / norma o'zgarmaydi, "kam qoldi" Telegram xabari ketmaydi. Hammasi allaqachon 0 — `{ adjustment: null, count: 0 }`, hech narsa yozilmaydi | `not_found`, `forbidden` |
| `POST /stock/:warehouseId/:ingredientId/reset` | faqat admin; tanasiz | xuddi yuqoridagidek, bitta mahsulot (`count` — 0 yoki 1) | `not_found`, `forbidden` |
| `GET /movements` | query: `warehouseId?`, `ingredientId?`, `kind?`, `refId?`, `page?`, `limit?` (standart 100) | `Page<StockMovement & { refNumber: number \| null; refWarehouseId: string \| null; refBy: string \| null }>` (yangisi birinchi) — `refNumber`: buyurtma / kirim / ko'chirish / tuzatish / tayyorlash raqami ("Sarflandi" da — yangi partiyani olib kelgan kirim yoki ko'chirish raqami, `refBy` — uni yozgan); `refWarehouseId`: ko'chirishda ikkinchi ombor (kirimda — qayerdan, chiqimda — qayerga); `refBy` (2026-11-10): kirim / ko'chirish / tuzatish / tayyorlashni yozgan xodim id'si, buyurtmada — `null` | |
| `GET /purchases` | query: `status?`, `warehouseId?`, `page?`, `limit?` | `Page<Purchase>` | |
| `GET /purchases/:id` | | `Purchase` | `not_found` |
| `POST /purchases` | `{ warehouseId, items: { ingredientId, qty, price? }[], note?: string ≤1000 }` — `qty` ombor birligida (qadoqli — donada; donali qadoqda qadoq + dona — kasr, 1-bo'lim), > 0; `price` — 1 birlik (qadoqli — 1 dona) narxi, so'm, butun ≥ 0 (berilmasa — `lastPrice`) | `201 Purchase` (`approved`) — darhol qoldiqqa qo'shiladi, har mahsulotning `lastPrice` i shu narxga yangilanadi, `packSize` — mahsulotning hozirgisi; normasi bor mahsulot — o'zi emas, chiqqanlari (`items[].outputs`, pastda); Telegram'ga "Yangi kirim" | `empty_order`, `not_found`, `invalid_qty`, `invalid_price` (manfiy / kasr, yoki narx yo'q va `lastPrice` ham yo'q), `invalid_input` (`price` son emas) |
| `POST /purchases/:id/approve` | faqat eski `pending` kirim; admin: `{ prices?: { [ingredientId]: number } }` — 1 birlik (qatorda qadoq bo'lsa — 1 dona) narxi (so'm, butun ≥ 0); berilmagani kirimdagi narxida qoladi | `200 Purchase` (`approved`) — qoldiqqa qatordagi `packSize` bilan qo'shiladi, `lastPrice` yangilanadi; normasi bor mahsulot — hozirgi norma bo'yicha (`outputs`) | `not_found`, `already_decided` (yangi kirim — doim), `invalid_price` |
| `POST /purchases/:id/reject` | faqat eski `pending` kirim; admin | `200 Purchase` (`rejected`) | `not_found`, `already_decided` |
| `GET /transfers` | query: `warehouseId?` (chiqqan yoki kirgan), `page?`, `limit?` | `Page<Transfer>` | |
| `POST /transfers` | `{ fromWarehouseId, toWarehouseId, items: { ingredientId, qty }[] (ombor birligida, qadoqli — donada, donali qadoqda qadoq + dona — kasr, > 0), note?: string ≤1000 }` | `201 Transfer` — bitta tranzaksiyada chiqim + kirim (sarf materialida qabul qilgan ombordagi eski qoldiq avval "Sarflandi" — pastda) | `same_warehouse`, `empty_order`, `not_found`, `invalid_qty`, `insufficient_stock` |
| `GET /productions` | query: `ingredientId?` (shu mahsulot **tayyorlanganlari**), `page?`, `limit?` | `Page<Production>` (yangisi birinchi) — web oxirgisini (`limit=1`) formadagi "sarflandi" ro'yxatini oldindan to'ldirishga va "chelak bilan" switchini tiklashga (`packSize` bor — yoqiq) oladi | |
| `POST /productions` | 2026-11-18: `{ ingredientId, qty, items: { ingredientId, qty }[], note?: string ≤1000, packed?: boolean }` — tayyor mahsulot va chiqqan miqdor, sarflanganlar; hamma miqdor **qadoqsiz** (kg / l / dona), > 0. **`packed: true`** (2026-11-24, "chelak bilan") — faqat qadoqli kg / l tayyor mahsulotda: `qty` — qadoq (chelak) soni, kasr ham (4,5); qadoqli kg / l sarflangan (Mayonez Milter, 1 dona = 3 000 g) ham **qadoqda** (`4` → 12 000 g), qolganlari qadoqsiz, tuxum kabi donali qadoq — donada | `201 Production` — doim **markaziy** omborda, bitta tranzaksiyada: sarflanganlar ayriladi (qoldiqdan oshmaydi, bir mahsulot ikki qatorda — jami), tayyor mahsulot qo'shiladi (`production` harakatlari, "Tayyorlash №N"); hammasining narxi bo'lsa — tayyor mahsulotning `lastPrice` = `cost` ÷ chiqqan miqdor (uning hisob birligida), aks holda `cost: null` va narx o'zgarmaydi. `packed` da: `packSize` = sarflangan kg / l lar jami (1 ml = 1 g, donali kirmaydi) ÷ `qty`, butun g (13 300 g ÷ 5 = 2 660); omborga `qty × packSize` qo'shiladi, **tayyor mahsulotning `packSize` i shunga yangilanadi**, narx — 1 yangi qadoqqa (`cost` ÷ `qty`; `cost: null` bo'lsa eski narx yangi qadoqqa o'giriladi); qadoqda yozilgan qatorlarda `items[].packSize` | `empty_order`, `not_found`, `invalid_qty` (≤ 0 yoki asosiy birlikda 0 ga yaxlitlanadi — 0,0001 kg; `packed` da og'irlik yo'q — faqat donali sarflangan — `detail: packSize`), `invalid_input` (tayyor mahsulot sarflanganlar orasida — `detail: items`; `packed` qadoqsiz yoki donali tayyor mahsulotga — `detail: packed`), `insufficient_stock` |

`lastPrice` — 1 birlik (kg / l / dona; qadoqli — 1 dona) narxi, so'm, butun ≥ 0; admin ham, ta'minotchi ham yuboradi
(2026-11-15 gacha — faqat admin, ta'minotchiga `403 forbidden` edi). Yuborilmasa — o'zgarmaydi, `null` — narxsiz.
Kirim formasida oldindan yoziladi va har kirimda kiritilgan narxga yangilanadi; eski kirim tasdiqlanganda ham (qator
boshqa qadoq hajmi bilan yozilgan bo'lsa — mahsulotning hozirgi birligiga o'giriladi).

**Sarf materiali** (`consumable`, 2026-11-18) — salfetka, yuvish vositalari, gubka: sarfini o'lchab bo'lmaydi. Omborga
yangi partiya kelganda — kirim (`POST /purchases`, eski kirim tasdiqlanganda ham) **o'sha omborda**, ko'chirish
(`POST /transfers`) **qabul qilgan omborda** — undagi eski **musbat** qoldiq avval `consume` harakati ("Sarflandi") bilan
0 ga tushadi, keyin yangi partiya qo'shiladi. `refId` — o'sha kirim / ko'chirish; `cost` — qoldiq × o'sha paytdagi oxirgi
narx (kirimda — **yangi narx yozilishidan oldingi**), narxsiz — `null`. Jo'natgan omborda — oddiy `transfer_out`; 0 /
minus qoldiq, filial omborini markazga qo'shish (`stockFromCentral`) — tegilmaydi. Switch o'zgartirilsa qoldiqqa
tegilmaydi — keyingi partiyadan ishlaydi. "Kam qoldi" ga kirmaydi: `GET /stock/low`, `overview.lowStock`, Telegram
(darhol xabar va smena hisoboti), AI `stock` holati (`ok`). Luchvoy kabi markazdan sotadigan filialning sarfi —
markaziy omborda (yangi kirim kelganda).

`packSize` — qadoq hajmi **asosiy birlikda** (g / ml / dona), butun 1…1 000 000 (aks holda `invalid_qty`, `detail`:
`packSize`): ketchup `unit: 'kg'`, `packSize: 600` — 1 dona = 600 g; salfetka `unit: 'pcs'`, `packSize: 100` — 1 qadoq
= 100 dona. Yuborilmasa — o'zgarmaydi (yangisida — qadoqsiz), `null` — qadoqsiz; ta'minotchi ham o'zgartiradi. Qadoq
hajmi o'zgarib `lastPrice` **yuborilmasa** — narx yangi birlikka proporsional qayta hisoblanadi (28 000 / kg → 600 g
lik dona — 16 800; 600 g → 500 g — 18 000 → 15 000); yuborilgan `lastPrice` — yangi birlikda, o'zgarishsiz.
Qoldiq, retsept, chegara, harakatlar — asosiy birlikda (o'zgarmaydi); eski kutayotgan kirim — o'zining `packSize` i bilan.

`unit` (2026-11-08) — tahrirda **faqat admin** o'zgartiradi (ta'minotchi boshqa birlik yuborsa `403 forbidden`; o'sha
birlikni yuborishi mumkin). Mahsulot ishlatilgan bo'lsa ham o'zgaradi, lekin **hech qanday son o'zgarmaydi** — qoldiq,
chegara, retseptlar, qadoq hajmi, kirim / ko'chirish qatorlari va harakatlar endi yangi birlikda o'qiladi: kg → dona
bo'lsa 5950 g qoldiq — 5950 dona, retseptdagi 50 g — 50 dona, eski kirimdagi 12,5 kg — 12,5 dona. Shuning uchun mijoz
avval `GET /ingredients/:id/usage` bilan qayerlarni qayta tekshirish kerakligini ko'rsatadi (web — ogohlantirish oynasi).
**kg / l ↔ dona**: `lastPrice` yuborilmasa — `null` (28 000 / kg dan "28 / dona" ma'nosiz; admin yangi birlikda yozadi);
mahsulot tasdiq kutayotgan eski kirimda bo'lsa — `409 pending_purchase` (avval tasdiqlash / rad etish kerak).
**kg ↔ l** — ikkalasi ×1000: sonlar va narx to'g'ri qoladi, faqat birlik almashadi (qadoq hajmi bilan narx odatdagidek
o'giriladi).

**Tayyorlash** (2026-11-18) — markaziy omborda bir nechta mahsulotdan yangisi: 50 kg go'sht, 5 qadoq tuxum (30 talik)
kirim qilingan; oshpaz katlet yasab "48 kg go'sht, 20 ta tuxum, 1 l yog' ketdi" deydi, ta'minotchi chiqqan katlet sonini
(498) yozadi. Oldindan "tarkib" yo'q — har safar haqiqatda sarflangani yoziladi (yo'qotish ham, qoldiq ham aniq).
Miqdorlar qadoqsiz: qadoqli tuxum ham **donada** (`20`, "0,67 qadoq" emas). Katlet — oddiy ombor mahsuloti (`pcs`):
filialga ko'chirish bilan yuboriladi, burger retseptida "katlet — 1". Telegram "kam qoldi" faqat filial omborlari
bo'yicha — tayyorlash (markazda) xabar yubormaydi.

**Chelak bilan** (2026-11-24, `packed: true`) — sous kabi qadoqli kg / l mahsulot: "4 chelak Mayonez Milter (3 kg lik),
soya 500 ml, chili 200 g, ko'kat 200 g, chesnok 400 g → 5 chelak Chesnok sousi". Chiqqani chelak sonida, Milter ham
chelakda; server 1 chelak og'irligini hisoblaydi — 13 300 g ÷ 5 = **2 660 g** — va Chesnok sousining qadog'ini shunga
yangilaydi: filialga ko'chirishda 1 chelak = 2 660 g, taom retseptida grammda (30 g). Har partiyada qadoq shu safargi
og'irlikka o'zgaradi (oldingi partiyadan qolgan chelak — grammda o'zgarmaydi, ko'rinishi "6 dona + 20 g" bo'lishi
mumkin). Katlet kabi qadoqsiz mahsulotda switch yo'q — avvalgidek.

**Norma** (`yieldNorm`, 2026-11-19, faqat admin) — bir marta o'lchangan namuna: 20 ta tovuq, 64 kg → 34,5 kg yarim
tayyor go'sht + 5 kg qanot (24,5 kg suyak). `{ qty, outputs: { ingredientId, qty }[] }`, miqdorlar — har mahsulotning
ombor birligida, **qadoqsiz**, > 0. Kirimda (`POST /purchases`, eski kirim tasdiqlanganda ham) normasi bor mahsulot
**o'zi omborga qo'shilmaydi** — shu nisbatda chiqqanlari qo'shiladi, har biri asosiy birlikda butun songa yaxlitlanib
(70 kg → 37 734 g go'sht + 5 469 g qanot), qatorga `outputs` (asosiy birlikda) yoziladi, harakatlar — `purchase`
(chiqqanlarga). Chiqqanlarning `lastPrice` — kirim narxidan, **og'irligi bo'yicha teng** (chiqindi narxi ham ularga
tushadi): 30 000 so'm / kg × 64 ÷ 39,5 = 48 608 so'm / kg; shu kirimda o'zining alohida qatori bo'lsa — o'sha qator
narxi qoladi. Butun mahsulotning `lastPrice` i odatdagidek kirim narxi. Cheklovlar (`invalid_input`, `detail:
yieldNorm`): chiqishlar 1…10 ta, takrorsiz, mahsulotning o'zi emas; butun mahsulot bilan bir o'lchamda (kg / l yoki
dona); chiqqan mahsulotning o'z normasi yo'q va normasi bor mahsulot boshqa normada chiqish bo'lmaydi (zanjir yo'q).
Namuna ≤ 0, chiqish ≤ 0 yoki jami namunadan ko'p — `invalid_qty`. Ta'minotchi o'sha normani yuborsa — mumkin, boshqasini
— `403 forbidden`. Birlik kg / l ↔ dona o'zgarsa norma o'chadi; normada chiqish bo'lgan mahsulotning birligi bunday
o'zgarmaydi (`invalid_input`), o'chmaydi (`in_use`, `detail: norms`).

**Pishganda chiqishi** (`cookYield`, 2026-11-19, faqat admin) — 1000 g xomdan necha g pishgan: yarim tayyor go'sht
1000 g → 655 g. Butun 1…10 000 (aks holda `invalid_qty`, `detail: cookYield`), faqat kg / l mahsulotda (dona —
`invalid_input`; birlik donaga o'tsa — o'chadi). Berilgan bo'lsa taom retseptidagi son — **pishgan** miqdor: sotuvda
(kassa, kiosk, mobil, offline sync) ombordan xomi ayriladi — 1 porsiyaga `round(qty × 1000 ÷ cookYield)` (kamida 1),
keyin soniga ko'paytiriladi: shaurmada 100 g pishgan go'sht — 153 g, 2 ta — 306 g. Tannarx (`orders.itemCosts`,
"Taomlar foydasi") ham xom miqdordan. Bekor qilingan buyurtma — harakatlar bo'yicha aynan qaytadi. Ta'minotchi o'sha
qiymatni yuborsa — mumkin, boshqasini — `forbidden`.

`createdBy`, `decidedBy` — tokendan. Ko'chirish va tayyorlash qoldiqdan oshmaydi (bir mahsulot ikki qatorda bo'lsa —
jami); sotuv esa qoldiqni manfiyga tushirishi mumkin. Filial omborida qoldiq chegaradan pastga tushsa — Telegram botga darhol
xabar ([13](#13-ai-yordamchi-va-telegram-bot), "Kam qoldi").

### 7.7 Xodimlar (`/users`) — admin

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /users` | admin, supplier (kirim / ko'chirish muallifi ismi uchun) | `User[]` (qo'shilgan vaqti bo'yicha) | |
| `GET /users/couriers` | admin, cashier (kassaning "Yetkazish" ro'yxati — kuryer ismi va ishdagilar soni; admin "Xodimlar" — kuryerlar holati) | `CourierStatus[]` (bloklanganlari ham, ism bo'yicha): `{ id, name, surname, active, onDuty, orders, branchId, departed }` — `onDuty` — ilovada "Ishdaman"; `orders` — qo'ldagi (olgan, hali yetkazmagan / qaytarmagan) buyurtmalar soni; `branchId` — ular qaysi filialdan (bo'sh qo'l — `null`); `departed` — "Yo'lga chiqdim" bosgan | |
| `POST /users` | `{ name: string ≤100, surname: string ≤100, role: Role, branchIds?: string[] (har biri ≤40), employeeNos?: Record<string, number>, pin?: string ≤8, email?: string ≤100, password?: string ≤64, active: boolean }` — admin va kuryer: `email` + `password` (PIN'siz), boshqalar: `pin` | `201 User` | `name_required`, `surname_required`, `branch_required`, `not_found` (filial), `invalid_pin`, `invalid_email`, `invalid_password`, `email_taken`, `invalid_employee_no`, `employee_no_taken` |
| `PATCH /users/:id` | xuddi shunday (to'liq); `pin: ""` / `password: ""` — eskisi qoladi; PIN'li rol ↔ admin / kuryer o'tishida yangisi majburiy (eski PIN parol bo'lib qolmasin); yangi PIN / parol berilsa — blok va xato urinishlar hisobi ham tozalanadi (2026-11-04: PIN'ni unutgan kassir darhol kiradi, 5 daqiqani kutmaydi) | `User` | yuqoridagilar + `not_found`, `self_action` (o'zini bloklash / o'z rolini o'zgartirish) |
| `DELETE /users/:id` | | `204` — Telegram chatlari va AI xotirasi ham | `not_found`, `self_action` (o'zini), `in_use` — buyurtma (`orders`, `deliveries`, `cancellations`), smena (`shifts`), kirim (`purchases`), ko'chirish (`transfers`), chiqim (`expenses`) — bloklang |

`cashier` / `kitchen` uchun `branchIds` — kamida bitta filial (bir nechtasi ham mumkin: xodim har birining kirish
ro'yxatida chiqadi, kirishda kassa turgan filial tanlanadi; takrorlari olib tashlanadi); `admin` / `supplier` /
`courier` da yuborilsa ham `[]` saqlanadi. 2026-11-04 gacha bitta `branchId` edi — endi yuborilsa e'tiborga
olinmaydi (`whitelist`). Xodim filiallaridan biri olib tashlansa — faqat o'sha filialdagi sessiyasi (token va socket)
bekor bo'ladi; bloklansa yoki roli o'zgarsa — hammasi.
PIN bilan kiradiganlarda `email` yuborilsa ham `null` saqlanadi. Izi bor xodimni o'chirib bo'lmaydi — `active: false`
(eski token darhol ishlamaydi).

`employeeNos` (FaceID, [15](#15-faceid-filial-hr-tizimi)) — faqat kassirda: filial id → o'sha filial HR'idagi /
terminaldagi tabel raqami (butun son 1 … 999 999 999, aks holda `invalid_employee_no`). `branchIds` da yo'q filial va
bo'sh qiymat (`null`, `""`) — tashlanadi; filialdan olib tashlansa — raqami ham. Bir filialda bitta raqam — bitta kassirda
(`employee_no_taken`, `detail` — kimda); boshqa filialda o'sha raqam bo'lishi mumkin (HR har filialda alohida).
Yuborilmasa (`PATCH`) — o'zgarmaydi; boshqa rollarda — `{}`.

### 7.8 Chiqimlar (`/expenses`) — admin

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /expenses` | query: `branchId?`, `from?`, `to?` (`YYYY-MM-DD`, ikkalasi kiradi) | `Expense[]` (sahifalashsiz, sanasi bo'yicha yangisi birinchi) | |
| `POST /expenses` | `{ branchId, kind: ExpenseKind, ingredientId?: string (faqat va majburiy — kind: 'ingredient'; nofaol mahsulot ham bo'ladi), amount: number (butun > 0), date: "YYYY-MM-DD", note?: string ≤500 }` | `201 Expense` | `not_found` (filial yoki mahsulot), `invalid_amount` (summa yoki sana formati), `invalid_input` (`detail`: `ingredientId` — `ingredient` turida yo'q yoki boshqa turda bor) |
| `DELETE /expenses/:id` | | `204` | `not_found` |

### 7.9 Hisobotlar (`/reports`) — admin

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /reports/sales` | query: `from`, `to` (`YYYY-MM-DD`, majburiy, ikkalasi kiradi), `branchId?` (berilmasa / bo'sh — butun tarmoq) | `SalesReport` | `invalid_input` (format yoki mavjud bo'lmagan sana, `detail`: `from: 2026-02-30`) |
| `GET /reports/products` | `sales` bilan bir xil | `ProductProfit[]` — taomlar foydasi (pastda) | `sales` bilan bir xil |
| `GET /reports/consumption` | `sales` bilan bir xil | `ConsumptionStat[]` — xo'jalik sarflari (pastda) | `sales` bilan bir xil |
| `GET /reports/overview` | | `{ liveOrders: { branchId: string; count: number }[], lowStock: number, pendingPurchases: number, firstOrderDate: "YYYY-MM-DD" \| null }` — `firstOrderDate`: birinchi buyurtma kuni (undan oldingi davr bilan solishtirish ma'nosiz) | |

`SalesReport` — web ilovadagi `salesReport()` (`ReactJS_NYFF/src/domain/logic/reports.ts`) bilan bir xil shakl va
natija:

```ts
type Tally = { orders: number; revenue: number }
interface SalesReport extends Tally {      // orders / revenue — to'langan (preparing / ready) buyurtmalar
  cancelled: number; cancelledAmount: number
  avgCheck: number                         // round(revenue / orders), buyurtma yo'q — 0
  byPayment: { cash: number; card: number; click: number }     // aralashda — qismlari
  byType: Record<OrderType, Tally>
  bySource: Record<OrderSource, Tally>
  byHour: number[]                         // 24 ta: soat bo'yicha tushum (mahalliy)
  days: { date: string; orders: number; revenue: number; expenses: number }[]   // oraliqdagi har kun, bo'shlari 0 bilan
  topProducts: { productId: string; name: LocalizedText; qty: number; revenue: number }[]   // tushum bo'yicha kamayish
  byBranch: { branchId: string; orders: number; revenue: number; expenses: number }[]
  expenses: number
  expensesByKind: Record<ExpenseKind, number>
  net: number                              // revenue − expenses
}
```

- Kun va soat — buyurtma `createdAt` ining mahalliy (`TZ`) sanasi / soati; `pending` buyurtmalar umuman kirmaydi;
  bekor qilinganlar — faqat `cancelled` / `cancelledAmount` da. Hammasi bitta suratdan (REPEATABLE READ).
- `from > to` — xato emas, bo'sh hisobot (`days: []`, nollar). Oraliq ko'pi bilan 400 kun — undan keyingi kunlar
  kirmaydi.
- `byBranch` — barcha filiallar (faol bo'lmaganlari ham; `branchId` berilsa — faqat o'sha), yaratilgan vaqti bo'yicha.
  Noma'lum `branchId` — xato emas, bo'sh hisobot.
- `topProducts[].name` — taom birinchi uchragan buyurtmadagi nom; tushum teng bo'lsa — birinchi uchragani oldin.

`ProductProfit` (web: "Hisobotlar" → "Taomlar foydasi") — `topProducts` bilan bir xil qatorlar, nom, soni, tushum va
tartib (davr, filial, 400 kun, `from > to` — `sales` dagidek), har biriga sotuv paytida yozilgan tannarx
([6.2](#62-buyurtma)):

```ts
interface ProductProfit {
  productId: string; name: LocalizedText
  qty: number; revenue: number             // hammasi (tannarxi noma'lumlari ham)
  costedQty: number; costedRevenue: number // ulardan tannarxi ma'lum qismi
  cost: number                             // o'sha qismning tannarxi: Σ (1 dona tannarx × soni)
}
// foyda = costedRevenue − cost; marja = foyda / costedRevenue; noma'lum = qty − costedQty
```

`ConsumptionStat` (web: "Taomlar foydasi" tabi pastida "Xo'jalik sarflari", 2026-11-18) — davrda "Sarflandi"
(`consume`) bo'lgan sarf materiallari ([7.6](#76-ombor)), summa bo'yicha kamayish tartibida. Kun — harakatning mahalliy
sanasi; davr / 400 kun / `from > to` — `sales` dagidek. `branchId` berilsa — filialning sotuv ombori: o'z ombori,
"Sotuv markaziy ombordan" yoqilgan bo'lsa — markaziy (hozirgi holat bo'yicha); berilmasa — hamma omborlar (markaziy ham);
noma'lum filial — `[]`. Taomlar foydasidan ayrilmaydi.

```ts
interface ConsumptionStat {
  ingredientId: string; name: LocalizedText      // nomi — hozirgisi
  qty: number                                    // asosiy birlikda (g / ml / dona)
  costedQty: number; cost: number                // qiymati ma'lum qismi va uning summasi (narxi yo'q edi — kirmaydi)
}
```

`overview` (admin bosh sahifasi): `liveOrders` — faol filiallar bo'yicha `pending` + `preparing` buyurtmalar soni
(buyurtmasiz filial — `0`); `lowStock` — `GET /stock/low` dagi yozuvlar soni (chegaradan kam yoki minus, sarf materiallarisiz, barcha
omborlar); `pendingPurchases` — tasdiq kutayotgan **eski** kirimlar soni (yangi kirim tasdiq kutmaydi — odatda `0`).

### 7.10 Holat

`GET /health` — ochiq → `{ "ok": true }`.

---

## 8. Socket.IO

Socket — faqat serverdan ekranlarga "o'zgardi" xabari. **Buyruqlar faqat REST orqali**; socket'ga yuborilgan
xabarlar e'tiborga olinmaydi. `pingInterval` / `pingTimeout` — 10 soniya.

### 8.1 Ulanish (`auth`)

| `auth` | Kim | Xona | Izoh |
|---|---|---|---|
| `{ token: "<JWT>" }` | `cashier`, `kitchen` | `branch:<branchId>` — tokendagi joriy filial | `Bearer ` siz. Admin, ta'minotchi tokeni — rad etiladi |
| `{ token: "<JWT>" }` | `courier` | `couriers`, `courier:<userId>` | [12](#12-kuryer-ilovasi-android) |
| `{ tvBranchId: "<branchId>", tvCode: "<8 raqam>" }` | TV (filial TV kodi bilan, [4.4](#44-tv-va-kiosk)) | `tv:<branchId>` | kod yo'q / noto'g'ri — `auth_error { code: "wrong_tv_code" }`; kod to'g'ri, filial faol emas — `unauthorized`. Kioskka socket kerak emas |
| `{ orderId: "ord_…", orderToken: "<trackingToken>" }` | mobil ilova | `order:<orderId>` | |

Tekshiruv `auth` maydonlari shu tartibida: `token` bor bo'lsa — faqat u; keyin `tvBranchId`; keyin `orderId` +
`orderToken`.

### 8.2 Hodisalar (server → mijoz)

| Hodisa | Tana | Qachon |
|---|---|---|
| `ready` | `{ rooms: string[] }` | ulanish tasdiqlandi |
| `auth_error` | `{ code }` — `"unauthorized"`; TV da `"wrong_tv_code"` (kod noto'g'ri yoki admin yangiladi) | ruxsat yo'q — darhol keyin server uzadi (`io server disconnect`); avtomatik qayta ulanmaydi |
| `order` | `branch:` — `Order`; `tv:` — `TvOrder`; `order:` — `CustomerOrder`; `couriers` — `CourierSignal`; `courier:` — `CourierOrder` | buyurtma yaratildi yoki o'zgardi (tranzaksiya tugagach) |

`order` qaysi xonalarga boradi:

- `branch:<order.branchId>` — har doim; mobil buyurtma boshqa filialga o'tkazilganda **eski filial xonasiga ham** (yangi
  `branchId` bilan) — eski filial ekrani uni ro'yxatdan olib tashlaydi;
- `tv:<branchId>` — faqat kassa / kiosk, zalda / olib ketish buyurtmalari, **har qanday holatda** (`pending`,
  `cancelled` ham) — TV faqat `preparing` va `ready` ni ko'rsatadi, qolganini olib tashlaydi;
- `order:<id>` — faqat mobil buyurtma;
- `couriers` — har bir mobil dostavka o'zgarishi (belgi, mijoz ma'lumotisiz); `courier:<courierId>` — olgan kuryerga
  to'liq ko'rinish.

Mijoz qoidasi: kelgan buyurtmani `id` bo'yicha almashtiring / qo'shing; `branchId` boshqa bo'lsa yoki holat ro'yxatga
mos bo'lmasa — olib tashlang. Uzilish paytidagi xabarlar yo'qoladi — **har (qayta) ulanishda ro'yxatni REST'dan qayta
oling** (`/orders/active`, `/orders/ready`, `/tv/queue`, `/mobile/orders/:id`). Huquq bekor bo'lsa — xodim
bloklansa, roli o'zgarsa yoki ulangan filialidan olib tashlansa (boshqa filialdagi ulanishi — tegilmaydi; yangi filial
qo'shilsa — hech kim uzilmaydi) — server `auth_error` yuborib socketni **darhol uzadi**; qayta ulanmang,
foydalanuvchini kirish ekraniga qaytaring. TV ulanishi ulanish paytida tekshiriladi (kod to'g'ri, filial faol);
admin TV kodini yangilasa — shu filial TV lari `auth_error { code: "wrong_tv_code" }` bilan darhol uziladi: TV kodni
qayta so'rasin.

### 8.3 Kim nima kutadi

| Ekran | REST (boshlanishda va qayta ulanishda) | Socket |
|---|---|---|
| Kassa | `/orders/active`, `/orders/ready` | `{ token }` — kassir |
| Oshxona | `/orders/active`, `/orders/ready` | `{ token }` — oshpaz yordamchisi |
| TV | `/tv/queue?branchId=` + `X-Tv-Code` | `{ tvBranchId, tvCode }` |
| Mobil ilova | `/mobile/orders/:id` | `{ orderId, orderToken }` |
| Kuryer ilovasi | `/courier/orders/available`, `/courier/orders` | `{ token }` — kuryer |
| Kiosk, admin, ombor | sahifa ochilganda yuklanadi | yo'q |

### 8.4 "Kassa ulangan" va filial online holati

Filial `open` bo'lishi uchun (`onlineState`): faol + admin to'xtatmagan + ish vaqti ichida + kamida bitta ochiq smena
+ **kamida bitta kassa ekrani ulangan**:

- faqat **kassir** tokeni bilan ulangan socket hisoblanadi (oshxona, TV, mobil — yo'q); smenaga bog'lanmagan;
- oxirgi kassa socketi uzilgandan keyin yana **60 soniya** "ulangan" hisoblanadi (Wi-Fi bir lahza uzilishi);
- server ishga tushgandan keyingi 60 soniyada barcha filiallar "ulangan" (kassalar qayta ulanib ulgurishi uchun);
- `ONLINE_REQUIRE_KASSA=0` — shart o'chiq (web ilova socket'ga ulanmaguncha shunday ishlating);
- holat server xotirasida — bitta server uchun (bir nechta server — keyin Redis adapter).

Kassa ekrani yopilsa / uzilsa ~1 daqiqadan keyin filial `no_kassa` bo'ladi; kutayotgan mobil buyurtmalar fon ishida
(≤ 30 s) o'tkaziladi yoki bekor qilinadi ([5.6](#56-holat--ui-matni)).

---

## 9. Web ilovani ulash

**Bajarildi (2026-10-27):** web ilova shu API'ga ulangan — `ReactJS_NYFF/src/api/` (`http.ts`, `query.ts`,
`queries.ts`, `index.ts`, `session.ts`, `realtime.ts`). Quyidagi jadval — eski localStorage buyruqlari
qaysi endpointga o'tganini ko'rsatadi (tarix uchun).

**Manzil (2026-11-03):** web ilova `/shorva/` bilan build qilinadi (`vite.config.ts` — `base`, `UI_BASE`; router
`basename` va `assetUrl` shundan) — server uni `/shorva/...` dan beradi, ishlab chiqishda — `http://localhost:5173/shorva/`.
API, Socket.IO, taom / kategoriya rasmlari — ildizdan (`/api`, `/socket.io`, `/images`). "NYFF Offline" o'z build'ini
`--base /` bilan oladi (offline kassa — `http://localhost:3100/offline`); xodimlar tizimi sahifasi `noindex`.

`ReactJS_NYFF/src/api/index.ts` dagi buyruqlar → endpointlar (xodim id'lari yuborilmaydi — tokendan):

| `api.*` | Endpoint |
|---|---|
| `orders.create(input)` | `POST /orders` (kassa); kiosk — `POST /kiosk/orders` (kiosk kodi bilan, `branchId` tanada); mobil demo — `POST /mobile/orders` |
| `orders.confirm(id, cashierId, payment, split)` | `POST /orders/:id/confirm` `{ payment, split }` |
| `orders.ready(id, userId)` / `orders.reopen(id, userId)` | `POST /orders/:id/ready` / `POST /orders/:id/reopen` |
| `orders.cancel(id, userId)` | `POST /orders/:id/cancel` |
| `shifts.openOrResume(cashierId, branchId)` | `POST /shifts/current` (kirishda — `POST /auth/login` ning o'zi ochadi) |
| `shifts.close(shiftId)` | kassir — `POST /shifts/current/close`; admin — `POST /shifts/:id/close` |
| `purchases.create` / `approve(id, prices, adminId)` / `reject(id, adminId)` | `POST /purchases` / `POST /purchases/:id/approve` `{ prices }` / `POST /purchases/:id/reject` |
| `transfers.create` | `POST /transfers` |
| `productions.create` / `productions.last(ingredientId)` | `POST /productions` / `GET /productions?ingredientId=&limit=1` (Ombor → "Tayyorlash") |
| `ingredientGroups.save` / `remove` / `move` | `POST` / `PATCH` / `DELETE /ingredient-groups`, `POST /ingredient-groups/:id/move` (admin, Mahsulotlar → «Guruhlar») |
| `ingredients.save(input)` | `POST /ingredients` (yangi) / `PATCH /ingredients/:id` |
| `ingredients.usage(id)` | `GET /ingredients/:id/usage` (birlikni o'zgartirishdan oldingi ogohlantirish) |
| `ingredients.move(id, direction)` | `POST /ingredients/:id/move` (admin, «Mahsulotlar» dagi ↑ / ↓) |
| `ingredients.setMinQty(w, i, minQty)` | `PUT /stock/:w/:i/min-qty` |
| `stock.reset(w)` / `stock.reset(w, i)` | `POST /stock/:w/reset` / `POST /stock/:w/:i/reset` (admin, qoldiqni 0 ga) |
| `stock.setQty(w, i, qty)` | `PUT /stock/:w/:i/qty` (admin va ta'minotchi, qoldiqni qo'lda yozish) |
| `users.changeOwnPin(userId, old, new)` | `PUT /auth/pin` |
| `users.save(input, actorId)` | `POST /users` / `PATCH /users/:id` |
| `branches.save(input)` | `POST /branches` / `PATCH /branches/:id` |
| `branches.saveDelivery(input)` | `PUT /branches/:id/delivery` |
| `branches.setOnline(id, enabled)` | `PUT /branches/:id/online` |
| `menu.saveCategory` / `saveProduct` | `POST` / `PATCH /categories`, `/products` |
| `menu.moveCategory` / `moveProduct` | `POST /categories/:id/move`, `POST /products/:id/move` |
| `expenses.create` / `delete` | `POST /expenses` / `DELETE /expenses/:id` |
| sessiya: `login` / `adminLogin` / `unlockSession` / `ensureCashierShift` | `POST /auth/login` / `POST /auth/admin-login` / `POST /auth/unlock` / `POST /shifts/current`; sahifa yangilanganda `GET /auth/me` |

O'qish (`useDb()` o'rniga): `GET /branches`, `/warehouses`, `/users`, `/auth/staff`, `/categories`, `/products`,
`/menu`, `/ingredients`, `/ingredient-groups`, `/stock`, `/stock/low`, `/movements`, `/purchases`, `/transfers`, `/productions`, `/orders`,
`/orders/active`, `/orders/ready`, `/shifts`, `/shifts/:id`, `/expenses`, `/reports/*`.

Frontend turlaridan farqlar:

- `Order`: `split`, `online` — `undefined` emas, `null`; yangi maydonlar `cancelReason`, `routedAt`, `transferCount`,
  `fromBranchId`, `online.location`.
- `Branch`: yangi `workHours`, `onlineState`; `BranchOnlineState` ga yangi qiymatlar `off_hours`, `no_kassa`
  (`OnlinePill` va matnlar).
- `User`: `pin` yo'q (hech qachon qaytmaydi).
- `Product`: `price` va `unavailableBranchIds` (2026-10-29); `BranchPrice` va «Narxlar» sahifasi yo'q.
- Yangi: `ShiftWithSummary`. TV / kiosk — kirish ekranida filial tanlanadi (`/tv/<branchId>`, `/kiosk/<branchId>`),
  PIN yo'q (avvalgi "Qurilmalar" sahifasi va ulash oynasi 2026-10-27 da olib tashlangan). TV va kiosk — birinchi
  ochilganda filial kodi (2026-11-03, [4.4](#44-tv-va-kiosk)): `localStorage` da `nyff:tv-code:<branchId>`,
  `nyff:kiosk-code:<branchId>` (`src/store/screenCodes.ts`), kod formasi — `ScreenCodeForm`; admin "Filiallar" da —
  "TV kodi" / "Kiosk kodi" oynasi (`ScreenCodeModal`).
- i18n'ga: backend xato kodlari ([3](#3-xatolar)), `cancelReason` matnlari, yangi `onlineState` matnlari.
- Token — `sessionStorage` (har tab alohida, hozirgidek); `401` → kirish ekrani.

---

## 10. Yangi baza (birinchi ishga tushirish)

2026-11-02 dan ilovada demo ma'lumot **yo'q** (`DEMO`, `npm run seed`, `POST /demo/reset` olib tashlandi) — hamma
narsa admin panelda qo'lda kiritiladi.

- Bo'sh bazada (xodim yo'q) server ishga tushganda **bitta admin** yaratiladi: **Admin Adminov**,
  `admin@gmail.com` / `123456789` (kirgach "Profil" da — `PUT /auth/profile`, `PUT /auth/password` — almashtiring).
  Markaziy ombor bo'lmasa — **"Markaziy ombor"** ham. Ma'lumoti bor bazaga tegilmaydi (`src/setup`). 8 ta ombor
  guruhi (Non … Boshqa) — migratsiya `IngredientGroups` yozadi; keyin admin Mahsulotlar → «Guruhlar» da o'zgartiradi.
- Keyin admin: filiallar (har biriga o'z ombori o'zi ochiladi) → ombor mahsulotlari → kategoriyalar va taomlar
  (retsept bilan) → xodimlar → ta'minotchi kirim bilan boshlang'ich qoldiqni kiritadi.
- Mavjud bazani yangilash (migratsiya `StaffEmailSurname`): kuryer emaili — `<eski login>@gmail.com` (paroli
  o'zgarmaydi); email'i yo'q adminlar — `admin@gmail.com`, `admin2@gmail.com`, … (paroli `123456789`); familiya —
  bo'sh (admin "Xodimlar" da to'ldiradi).

Testlar (`npm run test:db`) o'z sinov to'plamida ishlaydi — `test/fixtures` (avvalgi demo ma'lumot: 2 filial, 10 xodim,
menyu, ombor, 30 kunlik tarix), alohida `nyff_test` bazasida.

---

## 11. Cheklovlar va noaniq joylar

Kodning hozirgi xatti-harakati (o'zgarsa — shu yer yangilanadi):

- **Yetkazish narxi** summaga qo'shilmaydi (`total` — faqat taomlar); mobil dostavkada buyurtma berilgandagi hudud
  narxi `deliveryFee` da saqlanadi (2026-10-27 dan; undan oldingilarda `null`) — mijoz kuryerga naqd beradi.
- **Kuryer**: masofalar to'g'ri chiziq bo'yicha (bepul); kuryer haqi hisoblanmaydi; kuryer joylashuvi kuzatilmaydi;
  "Yangi" ro'yxatiga faqat oxirgi 12 soatda yaratilgan mobil dostavkalar chiqadi (kassada yaratilgan dostavka — yo'q,
  unda manzil yo'q).
- **Click** ulanmagan, **FCM push** yo'q.
- Mobil buyurtma o'tkazilganda narx va `total` o'zgarmaydi; tasdiqlanganda mahsulot yangi filial omboridan ayriladi.
- Kioskda karta / Click bilan to'langan buyurtma hech bir smenaga yozilmaydi (`shiftId: null`) — smena tushumiga
  kirmaydi (sana bo'yicha hisobotga kiradi). Frontenddagidek: bu pul kassa qutisidan o'tmaydi.
- Admin va ta'minotchi socket'ga ulana olmaydi — admin sahifalari ma'lumotni so'rov bilan yangilaydi (ROADMAP 0).
- **Kioskda karta / Click** bilan kelgan buyurtma kassir tasdiqlamasdan oshxonaga ketadi (haqiqiy to'lov ulanmagan —
  10-bosqich): kiosk yonidagi mijoz "Karta" ni bosib, to'lamay ketishi mumkin. 2026-11-03 dan kiosk buyurtmasi faqat
  filial kiosk kodi bilan ([4.4](#44-tv-va-kiosk)) — uydan (kodsiz) buyurtma bo'lmaydi, lekin bu muammoni kod yopmaydi.
- To'lanmagan ("kassada to'layman") kiosk buyurtmasi o'zi bekor bo'lmaydi — kassir bekor qilmaguncha "Kiosk" ro'yxatida.
- Ba'zi xato kodlari frontend bilan bir xil bo'lishi uchun shunday: mobil `dine_in` — `invalid_status` (409);
  zaxira filial filialning o'zi — `not_found`; chiqim sanasi — `invalid_amount`.
- PIN almashtirilganda eski tokenlar 24 soat amal qilaveradi (xodim bloklansa — darhol bekor).
- **Topshirilmagan smena** (2026-11-17) faqat shu filialga boshqa kassir PIN bilan kirganda yopiladi — o'zi (vaqt
  bo'yicha) yopilmaydi. Server kassirning kassasi hozir ochiqligini tekshirmaydi: bir filialda bir vaqtda ikki kassada
  ishlansa, kirgan kassir ikkinchisining smenasini ham yopadi (u keyingi sotuvda yangi smena bilan davom etadi, Telegram'ga
  "avtomatik yopildi" hisoboti ketadi). Ikkinchi kassa paydo bo'lganda — himoya (ROADMAP).

---

## 12. Kuryer ilovasi (Android)

Kuryer — xodim (`role: courier`, filialga bog'lanmagan). Kuryer qismi mijoz ilovasi (`Kotlin_NYFF`) ichida: "NY"
belgisiga 10 marta bosib ochiladi → email va parol (`POST /auth/courier-login`, [4.3](#43-xodim-kirishi); admin
"Xodimlar" da ochadi) → sessiya telefonda qoladi, ilova keyin to'g'ridan-to'g'ri kuryer ekranida ochiladi → "Ishdaman" →
filialni tanlab "Yangi" ro'yxatidan buyurtma olish → filialda kutish → "Yo'lga chiqdim" → server taklif qilgan tartibda
yetkazish. Kelishilgan qoidalar (2026-10-27):

- istalgan filialning **mobil dostavkasini** oladi, lekin **bir vaqtda faqat bitta filialnikini** (`other_branch`);
  soni cheklanmagan; yo'lga chiqqandan keyin yangisini ololmaydi (`courier_busy`) — hammasini tugatguncha;
- **naqd buyurtma**: kuryer pulni filialdan olayotganda **kassaga o'zidan to'laydi**, keyin mijozdan oladi (buyurtma
  summasi kassir qabul qilgan paytda uning smenasiga yozilgan); `click` — to'langan, mijozdan faqat yetkazish narxi;
- **tartib** — server taklif qiladi, kuryer o'zgartira olmaydi: mijozlar o'rtacha eng kam kutadigan tartib (har bir
  mijozga yetib borish masofalari yig'indisi eng kichigi), masofa — to'g'ri chiziq bo'yicha. Yo'lga chiqqanda — filialdan,
  har "Yetkazildi" / "Yetkazib bo'lmadi" dan keyin — shu manzildan qolganlari qayta tartiblanadi;
- **"Yetkazib bo'lmadi"** — sabab (`no_answer` mijoz javob bermadi, `wrong_address` manzil topilmadi, `refused` mijoz
  olmadi, `other`) va izoh; buyurtma filialga qaytadi, kuryer filial / admin bilan telefonda gaplashadi; kassir yoki admin
  `POST /orders/:id/release-courier` (yana "Yangi" ga) yoki `/cancel` qiladi. Kassada bular — "Yetkazish" ro'yxatida
  (`GET /orders/delivery`, qaytgani tepada), adminda — buyurtma tafsilotida;
- mijozga faqat holat ("Kuryer yo'lda", "Yetkazildi") — kuryer kimligi va navbati yo'q;
- kuryer haqi hisoblanmaydi, joylashuvi kuzatilmaydi (hozircha).

```ts
/** "Yangi" ro'yxati — mijoz ismi va telefonisiz (olgandan keyin ko'rinadi). */
interface AvailableOrder {
  id: string; branchId: string; number: number
  status: 'preparing' | 'ready'
  createdAt: string; preparingAt: string | null; readyAt: string | null
  items: OrderItem[]; total: number
  payment: 'cash' | 'click' | 'card' | null   // mijoz tanlagani; naqd faqat `cash` da olinadi
  deliveryFee: number | null         // hudud narxi; null — narxni kuryer aytadi
  address: string; location: LatLng | null
  distanceKm: number | null          // filialdan mijozgacha (to'g'ri chiziq)
  extraKm: number | null             // qo'ldagi buyurtmalar yo'liga qo'shilsa yo'l qancha uzayadi; qo'l bo'sh — null
  blocked: 'off_duty' | 'courier_busy' | 'other_branch' | null   // nega olib bo'lmaydi; null — olsa bo'ladi
}

/** Kuryer olgan buyurtma (REST va socket `courier:<id>`). */
type CourierOrder = Pick<Order, 'id' | 'branchId' | 'number' | 'items' | 'note' | 'total' | 'online' | 'status'
  | 'createdAt' | 'preparingAt' | 'readyAt' | 'cancelledAt' | 'deliveryFee' | 'courierId' | 'takenAt' | 'departedAt'
  | 'deliveredAt' | 'returnedAt' | 'returnReason' | 'returnNote' | 'courierSeq' | 'courierLegKm'>

/** Socket `couriers` xonasiga — faqat belgi: ro'yxatlarni REST'dan qayta oling. */
type CourierSignal = { id: string; branchId: string; number: number; status: OrderStatus; courierId: string | null }

/** Kuryerning buyurtmalari: qo'ldagilar (yo'lda — `courierSeq` bo'yicha, aks holda olingan vaqti) va bugun tugatganlari. */
type CourierOrders = { active: CourierOrder[]; done: CourierOrder[] }

type CourierState = { user: AuthUser; onDuty: boolean; branchId: string | null; departed: boolean }
```

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /courier/me` | | `CourierState` (`branchId` — qo'ldagi buyurtmalar filiali, `departed` — yo'ldami) | |
| `PUT /courier/duty` | `{ onDuty: boolean }` | `CourierState` | |
| `GET /courier/orders/available` | | `AvailableOrder[]` — hali hech kim olmagan (`preparing` / `ready`) mobil dostavkalar, oxirgi 12 soatdagi, eskisi birinchi | |
| `GET /courier/orders` | | `CourierOrders` | |
| `POST /courier/orders/:id/take` | | `200 CourierOrders`; o'zi olgan bo'lsa — takroriy bosish xato emas | `off_duty`, `already_taken`, `courier_busy`, `other_branch`, `invalid_status` (dostavka emas / tayyorlanmagan / bekor), `not_found` |
| `POST /courier/orders/:id/release` | | `200 CourierOrders` — yo'lga chiqmasdan qaytarib berish | `forbidden` (o'ziniki emas), `invalid_status` (yo'lga chiqqan) |
| `POST /courier/depart` | | `200 CourierOrders` — hammasi `departedAt`, `courierSeq` 1… , `courierLegKm` (filialdan) | `empty_order` (qo'l bo'sh), `not_ready` (`detail`: raqamlar) |
| `POST /courier/orders/:id/deliver` | | `200 CourierOrders` — `deliveredAt`; qolganlari shu manzildan qayta tartiblanadi (`courierSeq` davom etadi) | `forbidden`, `invalid_status` (yo'lga chiqmagan / tugagan / bekor) |
| `POST /courier/orders/:id/return` | `{ reason: ReturnReason, note?: string ≤300 }` | `200 CourierOrders` — `returnedAt`, sabab; qolganlari qayta tartiblanadi | `forbidden`, `invalid_status`, `invalid_input` |

Hamma `/courier/*` — faqat `courier` roli (boshqa xodimga `403 forbidden`). Kuryer ro'yxatidan buyurtma tushadi: yetkazilsa,
qaytarilsa yoki bekor qilinsa (`status: cancelled`).

**Xarita havolalari** (bepul, kalitsiz — ilova `CourierOrder.online.location` dan yasaydi; boshlanish — telefonning joriy
joyi):

- bitta manzil: `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>&travelmode=driving`,
  `https://yandex.uz/maps/?rtext=~<lat>,<lng>&rtt=auto`;
- hammasi tartib bilan: Google — `https://www.google.com/maps/dir//<lat1>,<lng1>/<lat2>,<lng2>/…` (boshida bo'sh —
  joriy joy; `api=1&waypoints=` formati Android'dagi Google Maps ilovasida oraliq nuqtalarni tashlab yuboradi —
  emulyatorda tekshirilgan); Yandex — `https://yandex.uz/maps/?rtext=~<lat1>,<lng1>~<lat2>,<lng2>~…&rtt=auto`.

**Socket** ([8](#8-socketio)): `auth: { token }` → `couriers` (har mobil dostavka o'zgarganda `CourierSignal`) va
`courier:<userId>` (o'z buyurtmasi — `CourierOrder`). Har xabarda va qayta ulanishda ro'yxatlarni REST'dan qayta oling.

---

## 13. AI yordamchi va Telegram bot

> Kelib-ketish (FaceID) xabarlari boshqa botda — "HR boti", sozlash joyi shu sahifada (AI → Telegram): 15.5.

Faqat **admin** (direktor) uchun (2026-10-29). Direktor savol yozadi ("Bugungi tushum qancha?", "Shu haftada dostavkadan
qancha tushdi?", "Qaysi mahsulotlar kam qoldi?", "Hozir qaysi filiallar ishlayapti?") — server Gemini'ga (`@google/genai`,
model — `GEMINI_MODEL`) yuboradi, model kerakli ma'lumotni **tool**'lar orqali so'raydi, server ularni bajaradi va natija
asosida model javob yozadi. Ikki kanal: admin paneldagi chat va Telegram bot — ikkalasi bitta `AiService`.

- **Tool'lar faqat o'qiydi** (hech narsani o'zgartirmaydi): `sales_report` (davr tushumi, to'lov / buyurtma turi / manba
  bo'yicha, chiqimlar va sof, filiallar, har taom sotuvi va sotilmaganlar, gavjum soatlar, kunlar yoki oylar),
  `current_status` (filiallar: ishlayaptimi — ochiq smena, kassirlar, faol buyurtmalar, online holati; ishdagi kuryerlar),
  `shifts` (smena jami — butun smena uchun, bir necha kunga cho'zilishi mumkin), `expenses` (kommunal va mahsulot to'lovlari — `item`: mahsulot nomi), `purchases` (masalliq xaridlari; donali qadoqda `qty` 3 xonagacha va `breakdown: "1 qadoq + 20 dona"`; normasi bor mahsulotda — `addedToStockAs: "Go'sht 34,5 kg, Qanot 5 kg"`),
  `stock` (qoldiq, kam qolganlar — o'z birligida; qadoqli mahsulot — donada, `unit: "dona (600 g)"` va
  `breakdown: "9 dona + 550 g"`; filial ombori — filialning hozirgi nomi bilan), `orders`, `menu`
  (kategoriyalar tartibida taomlar va narxlar, filialda sotilmaydiganlari, o'chirilganlari).
- Modelga **mijoz ismi, telefoni va manzili yuborilmaydi**; filial, kassir, mahsulot — nomi bilan.
- Javob — **oddiy matn** (Markdown belgilari olib tashlanadi, ro'yxat «•»), **doim Xorazm shevasida** (savol adabiy,
  shevada, ruscha yoki inglizcha bo'lishi mumkin). Ikki so'rov: tool'lar bilan adabiy javob → alohida so'rov uni direktor
  lug'ati (`src/ai/xorazm.ts`) bo'yicha shevaga o'giradi; o'girish xato bersa — adabiy javob. Bitta savol ≈ 3 ta Gemini
  so'rovi (bepul tarifda 15 ta / daqiqa).
- **Tarix saqlanmaydi va ko'rsatilmaydi** (2026-10-29): web chat har ochilganda (yangilanganda ham) yangi suhbat —
  oldingisi bazadan o'chadi, xabarlar faqat sahifada; Telegram'da yozishmani Telegram o'zi saqlaydi. Bazada
  (`ai_messages`) faqat AI xotirasi — har chatda oxirgi 20 ta xabar (suhbat ichida "kecha-chi?" kabi savollar uchun) va
  bugungi salom; eskilari har savoldan keyin o'chadi. Har adminning web chati va har Telegram chati alohida. Gemini xato
  bersa savol ham saqlanmaydi.
- **Salom** — "Assalomu aleykum og'a! Yaxshimisiz, sog'liqlariz yaxshimi? Nagapla?" (AI yozmaydi, doim shu matn): har
  chatda kunning birinchi savolida (Toshkent vaqti) javobdan oldin alohida xabar va yangi suhbat boshlanganda darhol
  (web'da — sahifa har ochilganda). Modelga yuborilmaydi.

```ts
interface AiMessage {
  id: string; userId: string
  chat: string            // 'web' | 'tg:<chatId>'
  role: 'user' | 'model'  // savol | javob
  text: string; createdAt: string
}

interface TelegramStatus {
  bot: { id: number; username: string; name: string } | null   // null — token kiritilmagan
  running: boolean        // server botni tinglayaptimi
  link: string | null     // shu adminning start linki: https://t.me/<bot>?start=<kod>
  chats: { chatId: string; userId: string; userName: string; username: string | null; name: string; linkedAt: string }[]
}
```

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `POST /ai/chat` | | `201 { configured: boolean, greeting: AiMessage }` — yangi web suhbat: sahifa har ochilganda va "Yangi suhbat" da; oldingisi o'chadi. `configured: false` — `GEMINI_API_KEY` yo'q | |
| `POST /ai/messages` | `{ text: string ≤4000 }` | `201 { question: AiMessage, greeting: AiMessage \| null, answer: AiMessage }` — odatda 2–5 s; `greeting` — shu chatda kunning birinchi savoli bo'lsa salom (alohida xabar, javobdan oldin) | `invalid_input` (bo'sh), `ai_not_configured`, `ai_failed` |
| `POST /ai/waiting` | `{ text: string ≤4000 }` | `200 { text: string }` — javob kutilayotganda ko'rsatiladigan xorazmcha ibora, savol turiga qarab (`src/ai/waiting.ts`: qoldiq → "Hozir og'a, sklata borib sonabarin…", ombor → "Hozir og'a, omborni qorabarin…", pul / tushum → "Hozir yisoplabarin og'a, ozg'ona sabr ating…", boshqasi — umumiy iboralardan tasodifiy). Kalit so'zlar bilan, darhol (AI'ga so'rov yo'q); UI `POST /ai/messages` bilan bir vaqtda so'raydi | `invalid_input` |
| `GET /telegram` | | `TelegramStatus` | |
| `PUT /telegram/token` | `{ token: string }` | `TelegramStatus` — token `getMe` bilan tekshiriladi, saqlanadi, bot qayta ishga tushadi. Boshqa bot bo'lsa ulangan chatlar va linklar o'chadi | `telegram_token_invalid`, `telegram_unreachable` |
| `DELETE /telegram/token` | | `204` — bot to'xtaydi, token, chatlar va linklar o'chadi | |
| `POST /telegram/link` | | `200 TelegramStatus` — yangi start link; eskisi ishlamaydi, ulangan chatlar qoladi | `telegram_not_connected` |
| `DELETE /telegram/chats/:chatId` | | `204` — chat uziladi (unga xabar boradi) | `not_found` |
| `GET /telegram/stock`, `PUT /telegram/stock/token`, `DELETE /telegram/stock/token`, `POST /telegram/stock/link`, `DELETE /telegram/stock/chats/:chatId` | yuqoridagidek | yuqoridagidek — **ombor boti** uchun (pastda) | yuqoridagidek; `PUT .../token` ga ikkinchi botning tokeni — `409 telegram_bot_taken` |

Hamma endpoint — faqat `admin` (boshqa rolga `403 forbidden`). Token javobda hech qachon qaytmaydi.

**Ikki bot** (2026-11-25). Har biri o'z tokeni, start linklari va chatlari bilan (bitta odam ikkalasiga ulansa — chat id
bir xil, kalit `telegram_chats (bot, chatId)`):

| Bot | Nima keladi |
|---|---|
| **Asosiy** (`/telegram/*`, `bot = 'main'`) | smena hisoboti, AI savollar (pastdagi jadval), FaceID ruxsati, oylik zaxira nusxa |
| **Ombor boti** (`/telegram/stock/*`, `bot = 'stock'`) | "📦 Yangi kirim" va "⚠️ Kam qoldi". Ulanmagan bo'lsa (token yo'q) — bu ikkisi **asosiy botga** (avvalgidek); ulangan, lekin chat yo'q — hech kimga |

Ombor boti savolga javob bermaydi: `/start <kod>` — "Ulandingiz, <ism>! Bu botga yangi kirimlar va filiallarda kam
qolgan mahsulotlar haqida xabar keladi."; ulangan chatdagi boshqa xabarga — "Bu bot faqat xabar beradi… Savollar va
smena hisobotlari — @<asosiy bot> da."; ulanmagan chatga — rad matni. Buyruqlar menyusi yo'q (ulashda
`deleteMyCommands`). Bitta botni ikkala joyga ulab bo'lmaydi (`telegram_bot_taken`). Ombor botini o'chirish — faqat
uning tokeni, chatlari va linklari o'chadi.

**Telegram oqimi.** Admin @BotFather'da bot ochadi → tokenni "AI → Telegram" ga kiritadi → panelda start link (QR bilan)
chiqadi, muddati yo'q → direktor linkni ochib "Start" bosadi → bot `/start <kod>` oladi va chatni shu adminga bog'laydi →
keyin istalgan savol yozadi. Server botni **long polling** bilan tinglaydi (`getUpdates`; webhook ochiq HTTPS manzil
talab qiladi). Faqat shaxsiy chatlar; guruh xabarlari e'tiborsiz.

| Xabar | Bot javobi |
|---|---|
| `/start <to'g'ri kod>` | salom, keyin "Ulandingiz, <ism>!" va savol namunalari (yangi suhbat) |
| `/start` (kodsiz) | ulangan bo'lsa — salom, aks holda rad matni |
| `/start <noto'g'ri / eski kod>` | "Link noto'g'ri yoki yangilangan…" |
| `/new` | yangi suhbat (tarix o'chadi) — salom |
| `/parol` | **admin panel parolini favqulodda tiklash** (2026-11-02): bot "yangi parolni yozing" deydi, keyingi matn (buyruq emas) — shu chat egasi adminning yangi paroli (8–64 belgi; joriy parol, kod, vaqt va urinishlar hisobi yo'q — chat adminga bog'langanining o'zi tasdiq). Yaroqsiz — qayta so'raydi; o'rnatilgach parol yozilgan xabar chatdan o'chiriladi (`deleteMessage`) va "Parol o'zgartirildi. Admin panelga kirish: <email>…". Parol AI'ga ham, xotiraga ham ketmaydi. `/bekor` — bekor; boshqa buyruq yoki ovoz ham kutishni bekor qiladi. Kutish holati xotirada — server qayta ishga tushsa unutiladi |
| `/tushum`, `/kecha`, `/hafta`, `/oy`, `/qoldiq`, `/filiallar`, `/smenalar`, `/yetkazish`, `/menyu` | «Menu» tugmasidagi tez savollar (`src/telegram/commands.ts`, token kiritilganda va server ishga tushganda `setMyCommands` bilan yuboriladi): buyruq tayyor savolni AI'ga yuboradi — keyin oddiy savoldagidek. `/buyruq@bot_nomi` ham |
| noma'lum buyruq (`/yordam` va h.k.) | buyruqlar ro'yxati |
| ovozli xabar | 20 soniyadan uzun — "Og'aaa, shuncha narsani nedan bilaman man, oddiyroq savol so'rivaring…". Aks holda Gemini matnga o'giradi (sheva → adabiy; direktorga ko'rsatilmaydi), kutish iborasi, keyin javob **matn** bilan (shevada; ovozli javob yo'q). Tushunarsiz — qayta yuborishni so'raydi. Bitta ovozli savol ≈ 4 ta Gemini so'rovi |
| boshqa matn | ulangan chat va xodim **faol admin** bo'lsa — darhol: salom (kunning birinchi savolida) va savolga qarab kutish xabari (`POST /ai/waiting` dagi ibora, chatda qoladi), keyin "yozmoqda…" va AI javobi; aks holda rad matni. Xodim bloklansa yoki roli o'zgarsa bot darhol javob bermay qo'yadi |

**Smena hisoboti.** Smena yopilganda (kassir "Smenani topshirish", admin `POST /shifts/:id/close` yoki 2026-11-17 dan —
avtomatik: kassir topshirmay ketgan, shu filialga boshqa kassir kirdi; sarlavha "Smena avtomatik yopildi — <filial>" va
"⚠️ Kassir smenani topshirmagan — <kirgan kassir> kirganda yopildi. Naqd pulni tekshiring" qatori) **asosiy** botga
ulangan hamma chatlarga (xodimi faol admin bo'lsa) oddiy matnli xabar yuboradi — AI'siz, adabiy tilda, AI xotirasiga yozilmaydi
(`src/telegram/shift-report.ts`): filial, kassir, admin yopgan bo'lsa — uning ismi, ochilgan va yopilgan vaqt (davomiyligi
bilan), to'langan buyurtmalar soni, tushum va to'lov turlari (kassadagi `ShiftWithSummary.summary` bilan bir xil), o'rtacha
chek, bekor qilinganlar (soni va summasi), buyurtma turi (soni va summa) va manba bo'yicha, eng ko'p sotilgan 5 taom,
oxirida (2026-11-04) — **"Omborda kam qolgan:"**: shu filial omborida hisobot paytida chegaradan (`minQty`) kam qolgan
faol mahsulotlarning hammasi, nomi bo'yicha ("Ketchup — 2 dona + 550 g (chegara: 3 dona · markazda: 12 dona)"; qoldiq
0 yoki manfiy — "tugadi"; markazda ham 0 yoki manfiy — "markazda: yo'q"). Nol qatorlar va bo'sh bo'limlar chiqmaydi. Bot ulanmagan yoki Telegram javob bermasa smena baribir yopiladi
(xato logga).

**Kam qoldi** (2026-11-04, `src/telegram/low-stock.ts`). **Filial** omborida mahsulot qoldig'i chegaradan pastga
tushgan zahoti (avval `qty ≥ minQty`, shu o'zgarish bilan `qty < minQty`; sotuv, filialdan ko'chirish, offline sync)
admin chatlariga (2026-11-25 dan — **ombor botiga**, u ulanmagan bo'lsa asosiy botga) oddiy matnli xabar — AI'siz, adabiy tilda:

```
⚠️ Luchvoy filialida kam qolgan mahsulotlar:
  • Ketchup — 2 dona + 550 g (chegara: 3 dona · markazda: 12 dona)
```

"markazda" (2026-11-08) — markaziy ombordagi qoldig'i (to'ldirish uchun bormi); 0 yoki manfiy — "markazda: yo'q".
Bir mahsulotga bir marta: keyingi sotuvlarda takrorlanmaydi; to'ldirilib chegaradan oshgach yana tushsa — yana xabar.
Bir tranzaksiyada (bitta buyurtma / ko'chirish) tushganlar — bitta xabarda. Xabar **tranzaksiya tugagach** ketadi
(`LowStockEvents` — TypeORM `afterTransactionCommit`; bekor bo'lgan tranzaksiyadan — yo'q), qoldiq shu paytda qayta
o'qiladi (orada to'ldirilgan bo'lsa — chiqmaydi). Markaziy ombor, chegarasi qo'yilmagan va faol bo'lmagan mahsulot,
chegaraning o'zgarishi — xabarsiz. Sotuv botni kutmaydi; bot ulanmagan bo'lsa — hech narsa.

**FaceID ruxsati** (2026-11-04, [15.4](#154-telegram-orqali-ruxsat)). Kassir terminaldan o'tolmasa — hamma admin
chatlariga so'rov (filial, kassir, amal, vaqt) "✅ Ruxsat berish" / "❌ Rad etish" tugmalari bilan. Bot `message` bilan
birga `callback_query` ni ham tinglaydi; tugmani faqat faol admin chati bosa oladi (boshqasiga — rad matni), birinchi
qaror amal qiladi va xabar hamma chatlarda natija bilan tahrirlanadi (tugmalarsiz).

**Oylik zaxira nusxa** (`src/backup`). Har oyning oxirgi kuni 23:00 dan keyin (fon ishi har 10 daqiqada tekshiradi)
bazaning to'liq nusxasi (`pg_dump -Fc`) bot ulangan hamma admin chatlariga fayl bo'lib yuboriladi, keyin serverdan
o'chadi — serverda nusxa saqlanmaydi, kunlik nusxa yo'q. Nusxa butun baza (boshidan shu kungacha), faqat shu oyniki emas.
Fayl — `nyff-2026-11.dump`; Bot API 50 MB dan katta fayl qabul qilmaydi — kattasi 45 MB lik bo'laklarga:
`nyff-2026-11.dump.001`, `.002`, … (izohida "1/3-qism"). Yuborilgan oy — `settings.backup_sent_month`. Bot ulanmagan,
`pg_dump` ishlamasa yoki Telegram javob bermasa — har soatda qayta (birinchi xatoda adminlarga bir marta ogohlantirish
matni); server o'sha paytda o'chiq bo'lsa — yoqilgach (nusxa o'sha paytdagi holat, izohda "Olingan: …"). Birinchi ishga
tushishda o'tgan oylar yuborilmaydi. `JOBS=off` — ishlamaydi.

Tiklash: hamma qismlar yuklab olinadi va bitta faylga birlashtiriladi (bitta fayl bo'lsa — kerak emas) — Windows
`copy /b nyff-2026-11.dump.001 + nyff-2026-11.dump.002 nyff-2026-11.dump`, Linux `cat nyff-2026-11.dump.* > nyff-2026-11.dump`;
keyin server to'xtatilib, bo'sh bazaga: `createdb -U postgres nyff` va
`pg_restore -U postgres -d nyff --no-owner nyff-2026-11.dump` (`pg_restore` — `pg_dump` yonida). Rasmlar (`uploads`)
nusxaga kirmaydi.

Bitta botni bir vaqtda faqat bitta server tinglay oladi — ikkinchisi ishga tushsa Telegram `409` beradi (logda
ogohlantirish, bot kutadi).


---


## 14. Offline kassa (internet yo'q paytda)

2026-11-03. Faqat **kassa**: internet (markaziy server) yo'q paytda kassir savdoni davom ettiradi, chek chiqadi, "Tayyor"
ni kassirning o'zi bosadi (oshxona ekrani, TV, kiosk, mobil buyurtma offline'da ishlamaydi). Internet qaytgach buyurtmalar
markazga o'zi yuboriladi. Online kassaning ishlashi o'zgarmagan — ustiga "Internet yo'q" oynasi qo'shilgan.

```
 online kassa (brauzer, markaziy sayt) ──"Internet yo'q"──▶ http://localhost:3100/offline (shu kompyuter)
                                                               │  "NYFF Offline" — Electron ilova (C:\BACKEND APPS\ElectronJS_NYFF),
                                                               │  fonda, tray'da; baza — kassa kompyuteridagi PostgreSQL (nyff)
 markaziy server  ◀── /api/sync/* (internet qaytgach) ─────────┘
```

Kassa kompyuteridagi qism — alohida loyiha `ElectronJS_NYFF` (o'rnatish, sozlash, offline kassa API —
o'sha loyihaning README'sida). Bu bo'limda — markaz tomoni.

### 14.1 Filial kaliti

Har filialning offline kassasi markazga **filial kaliti** bilan ulanadi: `br_….<maxfiy qism>` (filial id'si + tasodifiy
32 belgi). Markaz o'zi yaratadi va bazada saqlaydi (`settings`: `offline_key:<filial>`), `.env` da emas. Admin —
"Filiallar" → filial → **"Offline kalit"**: ko'rish va nusxalash, **"Yangilash"** (eskisi darhol ishlamay qoladi —
yangisini "NYFF Offline" sozlamalariga kiritish kerak). Filial o'chirilsa kaliti ham o'chadi. Filial id'sining o'zi
kalit bo'la olmaydi — u ochiq (TV manzili, kiosk, mobil ilova, kirish ekrani).

| Metod va yo'l | Kim | Javob |
|---|---|---|
| `GET /branches/:id/offline-key` | admin | `{ key }` — hali yo'q bo'lsa yaratiladi |
| `POST /branches/:id/offline-key` | admin | `200 { key }` — yangi kalit |

### 14.2 Sinxronlash (`/api/sync/*`)

Xodim tokeni emas — sarlavha `x-offline-key: br_….<maxfiy qism>`. Kalit yo'q / noto'g'ri / yangilangan — `401
unauthorized`. Kalit qaysi filialniki bo'lsa — so'rov o'sha filial nomidan.

| Metod va yo'l | So'rov | Javob |
|---|---|---|
| `GET /sync/snapshot` | query: `since?` (oldingi `version`) | `{ version, unchanged: false, branch: { id, name }, cashiers: { id, name, surname, pinHash }[], menu: Menu (kassa menyusi, `all=true`), images: { path, size, modifiedAt }[], uiBase: '/shorva/' (xodimlar tizimi yo'li — offline kassadan "Online rejimga qaytish" online kassadan o'tilmagan bo'lsa `<markaz><uiBase>kassa` ga), counter: { date, value } }`; `since` = joriy versiya bo'lsa — `{ version, unchanged: true, counter }` |
| `POST /sync/orders` | `{ orders: SyncOrder[] }` (≤ 200; so'rov tanasi ≤ 5 MB) | `200 { accepted: string[], rejected: { id, code, detail? }[] }`; tana 5 MB dan katta — `413` (`code` siz) |

So'rov tanasi chegarasi (2026-11-04): `/api/sync/*` da **5 MB**, qolgan hamma yo'lda — Express standarti **100 KB**
(kattasiga `413`, `code` siz). Avval sync ham 100 KB edi — 200 talik paket (taom nomlari 3 tilda) ~150 buyurtmadan
oshganda markaz har urinishga `413` qaytarib, offline kassa navbati qotib qolardi. Offline kassa `413` olsa paketni
yarmiga bo'lib darhol qayta yuboradi (eski markaz bilan ham ishlaydi).

```ts
interface SyncOrder {
  id: string                        // "ord_" + 16 hex (offline kassa beradi)
  number: number                    // offline berilgan raqam
  type: OrderType
  items: OrderItem[]                // sotilgan paytdagi nom va narx (offline menyudan)
  note: string
  total: number                     // server qaytadan hisoblaydi
  payment: PaymentMethod
  split: PaymentSplit | null
  status: 'preparing' | 'ready' | 'cancelled'
  cashierId: string
  createdAt: string                 // ISO; kelajakdagi vaqt (kassa soati oldinda) — hozirgi vaqt
  readyAt: string | null
  cancelledAt: string | null
  cancelledBy: string | null
}
```

`cashiers` — shu filialning faol kassirlari, PIN **xeshi** bilan (offline kassa PIN'ni shu bilan tekshiradi); `counter`
— filialning bugungi buyurtma raqami. `version` — kassirlar, menyu va rasmlar xeshi: o'zgarmagan bo'lsa ular qayta
yuborilmaydi. Offline kassa nusxani ishga tushganda va internet qaytib buyurtmalar yuborilgandan keyin oladi — internet
bor va hamma narsa yuborilgan paytda markazga so'rov ketmaydi.

Har buyurtma alohida tranzaksiyada:

- **takrorlanmaydi** — shu id bor bo'lsa, faqat holati oldinga siljiydi (tayyorlanmoqda → tayyor; istalgani → bekor,
  ombor qaytadi); markazda ilgarilab ketgan bo'lsa — markazniki qoladi. Ikkala holda ham `accepted`;
- `source: 'cashier'`, `syncedAt` — qabul qilingan vaqt ([6.2](#62-buyurtma)); narx va summa offline'dagidek (pul
  olingan — menyu keyin o'zgargan bo'lsa ham);
- **smena** — kassirning buyurtma vaqtida ochiq bo'lgan smenasi; topilmasa — hozir ochig'i; u ham yo'q — `null`;
- **ombor** — retsept bo'yicha buyurtma vaqti bilan ayriladi (bekor qilingani — tegmaydi); qaysi ombordan —
  markazga yetib kelgan paytdagi `stockFromCentral` bo'yicha ([7.2](#72-filiallar-va-yetkazib-berish));
- **raqam hisoblagichi** — o'sha kun uchun offline raqamlardan orqada qolmaydi (`GREATEST`);
- ma'lumot xatosi (`invalid_amount`, `invalid_qty`, `empty_order`, boshqa filial id'si — `forbidden`) — shu buyurtma
  `rejected`, qolganlari yoziladi; offline kassa uni qayta yubormaydi.

### 14.3 Web ilova

- **Online kassa** (`/shorva/kassa`): "Sozlamalar" → "Internet uzilsa offline rejimga o'tish" (shu kompyuter uchun, manzil
  standart `http://localhost:3100`). Jonli ulanish 10 soniyadan ko'p uzilsa — "Internet yo'q" oynasi, 10 soniyadan keyin
  (yoki tugma bilan) offline kassaga o'tadi; manzilning `#` qismida: kassir, oxirgi raqam, ochiq cheklar, menyu, qaytish
  manzili. Kassa bloklangan bo'lsa — offline'da PIN so'raladi. Ochiq cheklar brauzerda saqlanadi (sahifa yangilansa ham
  qoladi), to'lovdagi buyurtmaga kassa o'zi `id` beradi (`POST /orders`).
- **Offline kassa** (`/offline` — web ilovaning bir sahifasi, "NYFF Offline" uni o'z build'idan beradi): online
  kassadagidek menyu, savat, cheklar, to'lov va chek; tepada qizil "Offline" va holat qatori; "Buyurtmalar" — "Tayyor",
  chek, bekor qilish; internet qaytib hammasi yuborilgach — 5 soniyadan keyin o'zi (to'lov oynasi / buyurtmalar ochiq
  bo'lsa — yopilgach; kirish oynasidan ham) yoki "Online rejimga qaytish" bilan darhol (ochiq cheklar bilan) — online
  kassadan o'tilgan bo'lsa o'sha sahifaga (`…/shorva/kassa`), aks holda `<markaz manzili><uiBase>kassa` (nusxadagi
  `uiBase`, 14.2). `/offline` so'rov va rasmlarni doim o'zi ochilgan serverdan oladi (`VITE_API_URL` e'tiborga olinmaydi).
- **Admin** — "Filiallar" → "Offline kalit" (14.1).

---

## 15. FaceID (filial HR tizimi)

2026-11-04. Kassir smenani faqat ishxonada ochadi va topshiradi: filial terminalida «Kirish» (yoki «Chiqish») tugmasini
bosib yuzini ko'rsatadi, filialning **HR tizimi** ("NYFF HR" — `C:\BACKEND APPS\ElectronJS_HR_System_NYFF`, kassir
kompyuterida, lokal tarmoqda terminal bilan) o'tishni markazga yuboradi, kassa shunga qarab ruxsat beradi. Offline kassa
("NYFF Offline") bunga **aralashmaydi** — internet yo'q paytda kassir hozirgidek offline kassada ishlaydi (u yerda
smena ochilmaydi / yopilmaydi).

### 15.1 Sozlash

1. Admin "Filiallar" → filial → **"HR kaliti"** (`GET /branches/:id/hr-key`) → nusxalaydi → filialdagi "NYFF HR" →
   Sozlamalar → NYFF: server manzili va kalit. Kalit `br_….<maxfiy qism>` — offline kalitdan alohida, "Yangilash" —
   eskisi ishlamaydi.
2. Admin "Xodimlar" → kassir → har filial uchun **tabel raqami** (`employeeNos` — o'sha filial HR'idagi / terminaldagi
   `employeeNo`; HR har filialda alohida — raqam ham filialga xos).
3. Filial kartochkasida **"FaceID tekshiruvi"** (`PUT /branches/:id/faceid`) — standart o'chiq; yoqilganda tekshiruv
   boshlanadi. Kartochkada "HR: 3 daqiqa oldin" — `hrSeenAt` (HR har 5 daqiqada `ping` yuboradi; 15 daqiqadan eski —
   sariq).

### 15.2 HR → markaz (`/api/hr/*`, `X-Hr-Key`)

| Metod va yo'l | So'rov | Javob | Xatolar |
|---|---|---|---|
| `GET /hr/ping` | | `{ branch: { id, name } }` — HR "Sinov" va tiriklik (har 5 daqiqada); `hrSeenAt` yangilanadi | `unauthorized` (kalit yo'q / noto'g'ri / yangilangan) |
| `POST /hr/events` | `{ events: { employeeNo: string ≤32, occurredAt: ISO 8601, status: string ≤16, device?: string ≤200 }[] }` (≤ 200 ta) | `200 { saved, ignored }` | `unauthorized`, `invalid_input` (shakl) |

- Saqlanadi faqat `status` — `checkIn` / `checkOut` (Tushlik, Qo'shimcha ish, tugmasiz — yo'q) va tabel raqami **shu
  filialdagi faol kassirnikiga** mos kelgani (oshpaz, farrosh… — `ignored`). Bu yo'lda rasm va ism yo'q; hamma xodimning ism-familiyasi va o'tishlari davomat uchun
  alohida boradi — `POST /hr/sync` ([16](#16-hr-davomat)).
- Takrori — bir xil kassir, filial va vaqt bo'yicha tashlanadi (HR javobni olmay qayta yuborsa ham). Kelajakdagi vaqt
  (terminal soati oldinda) — qabul qilingan vaqt bilan.
- Internet yo'q paytda HR o'tishlarni navbatda ushlab turadi (24 soatgacha), keyin yuboradi.

### 15.3 Kassa qoidalari

Filialda `faceIdRequired: true` bo'lsa, faqat kassirga; hammasi kassirning **oxirgi** «Kirish» / «Chiqish» o'tishiga
qarab (qaysi filialda bo'lishidan qat'i nazar — `src/domain/faceid.ts`):

| Amal | Talab | Xato |
|---|---|---|
| Yangi smena (`POST /auth/login` ochiq smenasiz, `POST /shifts/current`) | oxirgisi — shu filialda «Kirish», 10 daqiqa ichida | `faceid_checkin_required` |
| Ochiq smenaga PIN bilan kirish (`POST /auth/login`), blokdan chiqish (`POST /auth/unlock`) | oxirgisi — shu filialda «Kirish» (16 soat ichida) yoki «Chiqish» (10 daqiqa ichida — topshirish uchun kassa ochilsin) | `faceid_checkin_required` |
| "Smenani topshirish" (`POST /shifts/current/close`) | oxirgisi — shu filialda «Chiqish», 10 daqiqa ichida | `faceid_checkout_required` |
| Ochiq kassada sotuv (`POST /shifts/current` ochiq smena bilan, buyurtmalar) | tekshirilmaydi (tushlikka «Chiqish» bosilsa ham sotuv to'xtamaydi) | |
| Admin smenani yopadi (`POST /shifts/:id/close`) | tekshirilmaydi | |

- Xato PIN to'g'ri bo'lgandan keyin (PIN xato bo'lsa — avval `wrong_pin`); `shift_open_elsewhere` undan oldin.
- "Chiqish" smenani o'zi yopmaydi — faqat ruxsat beradi (smena hisobotini kassir o'zi ko'radi).
- Boshqa filialda «Kirish» bosgan kassir bu filial kassasiga kira olmaydi (smenasi ochiq qolgan bo'lsa ham) — ochiq
  smenani o'sha filialga qaytib topshiradi yoki admin yopadi.
- `faceIdRequired: false` — hech narsa tekshirilmaydi (terminal yoki HR buzilsa admin kartochkadan o'chiradi;
  yoqilganda kassir keyingi kirishda terminaldan bir marta o'tadi).

### 15.4 Telegram orqali ruxsat

Terminal ishlamasa (buzilgan, HR o'chiq…), kassa xato ostida **"Admindan ruxsat so'rash"** ni ko'rsatadi:

- kirish / blok ekranidan — `POST /auth/faceid-request { userId, pin, branchId }` (amal: `open` yoki `resume`);
- ochiq kassadan — `POST /shifts/current/faceid-request` (amal: `close`, smena yo'q bo'lsa — `open`).

Javob — `FaceIdRequest`; kassa `GET /auth/faceid-request/:id` ni har 3 soniyada so'raydi:

```ts
interface FaceIdRequest {
  id: string                                        // fid_…
  action: 'open' | 'resume' | 'close'
  status: 'pending' | 'approved' | 'rejected' | 'expired'
  until: string | null   // pending — javob kutish muddati (10 daqiqa), approved — ruxsat tugash vaqti
}
```

Telegram'da hamma faol admin chatlariga tugmali xabar ketadi (13). "Ruxsat berish" — shu kassirga, shu filialda **10
daqiqa** hamma FaceID tekshiruvlari o'tadi (kirish, smena ochish, topshirish); "Rad etish" — yo'q. Javob kutilayotgan
so'rov bo'lsa — yangisi yuborilmaydi (o'sha qaytadi); 10 daqiqada javob bo'lmasa — `expired`. Bot ulanmagan / admin
chati yo'q / Telegram javob bermadi — `faceid_request_unavailable` (adminga qo'ng'iroq).

### 15.5 Umumiy HR boti (2026-12-22)

Hamma filialning kelib-ketish xabarlari (surati va filial nomi bilan) bitta Telegram botda. Token admin panelda bir marta
kiritiladi (AI → Telegram → "HR boti"); admin botidan alohida bot. Telegram bitta botni faqat bitta joyda tinglashga
ruxsat beradi — tinglash markazda (`src/hr-bot`), xabarni esa filial Telegram'ga **o'zi** yuboradi: surat markazdan
o'tmaydi, markaz ishlamay qolsa ham xabarlar boraveradi. Umumiy bot ulanmagan bo'lsa filial o'z eski boti bilan ishlaydi.

Admin (`/api/telegram/hr`, rol `admin`):

```ts
interface HrBotStatus {
  bot: { id: number; username: string; name: string } | null
  running: boolean
  language: 'uz' | 'ru'
  eventMode: 'all' | 'check' | 'daily'   // hammasi / faqat Kirish va Chiqish / kunning birinchi Kirishi va birinchi Chiqishi
  link: string | null            // rahbar havolasi — hamma filial
  branches: { id: ID; name: string; link: string | null; hrSeenAt: string | null; botSeenAt: string | null }[]
  managers: { id: number; chatId: string; username: string | null; name: string; branchId: ID | null; linkedAt: string }[]
}
```

| Metod va yo'l | Javob | Xatolar |
|---|---|---|
| `GET /telegram/hr` | `HrBotStatus` (token qaytarilmaydi) | |
| `PUT /telegram/hr/token { token }` · `DELETE` | `HrBotStatus` · `204` | `telegram_token_invalid`, `telegram_unreachable`, `telegram_bot_taken` (admin boti bilan bir xil) |
| `PATCH /telegram/hr/settings { language?, eventMode? }` | `HrBotStatus` | |
| `POST /telegram/hr/link { branchId? }` | `HrBotStatus` — yangi havola, eskisi ishlamaydi, ulangan rahbarlar qoladi | `telegram_not_connected`, `not_found` |
| `DELETE /telegram/hr/managers/:id` | `204` | `not_found` |
| `POST /telegram/hr/test` | `{ sent }` | `telegram_not_connected` |

**Rahbar menyusi** (2026-12-25, `src/hr/hr-bot-menu.ts`). Ulangan rahbar **shaxsiy chatda** istalgan narsa yozsa yoki `/menu`
bossa: filial → xodimlar (🔴 tugma bosilmagan, 🟢 hozir ishda, ✅ ketgan, ▫️ kelmagan; summasi bilan, 10 tadan) → xodimning kuni:
kelgan-ketgan vaqti, ishlagan soati va puli — ishda bo'lsa shu daqiqagacha, 12 soatdan ortig'i «pulga qo'shilmagan» deb, tugma
bosilmagan bo'lsa summa o'rniga «Chiqish bosilmagan». «Bugun» / «Kecha» almashtiriladi, o'sha xabarning o'zi yangilanadi. Bitta filialga ulangan rahbar to'g'ri xodimlarga
o'tadi. Ruxsat **har bosishda** qayta tekshiriladi (`hr_bot_managers`): boshqa filial yoki uzilgan rahbar hech narsa ko'rmaydi;
guruhlarda menyu ham, summa ham yo'q. Tugma ma'lumoti (64 baytgacha): `hr:b`, `hr:<l|a>:<filial>:<t|y>:<sahifa>` (xodimlar,
hammaga «Chiqish»), `hr:<s|p|o>:<xodim>:<t|y>:<sahifa>` (kuni, hisob-kitob, tugma qo'yish), tasdiqda oxirida `:<arg>`.
Summalar — `HrService` dan ([16](#16-hr-davomat)), admin paneldagi bilan bir xil. Buyruqlar ro'yxatida faqat `/menu`; `/stop`
(obunani bekor qilish) 2026-12-26 dan u yerda ko'rinmaydi, lekin yozilsa ishlaydi.

**Hisob-kitob** (2026-12-26). Xodim oynasida «Oxirgi hisob-kitob … · Shundan beri … · Berish kerak …» va «🧾 Hisob-kitob ·
summa» tugmasi. Rahbar pulni berib, «Ha, naqd berildi» yoki «Ha, kartaga berildi» ni bosadi — `salary` turidagi to'lov yoziladi
va hisob o'sha daqiqadan yana 0 dan boshlanadi; ishda turganniki ham (kun puli bo'linadi, 12 soatlik chegara buzilmaydi).
Hamma ulangan rahbar qila oladi — har kim o'z filialida. Tasdiq 10 daqiqa amal qiladi; orada summa o'zgarsa (ikkinchi marta
bosildi, boshqa rahbar berib qo'ydi, o'tish yoki avans keldi) hech narsa yozilmaydi, yangi summa ko'rsatiladi. Xodimga va
rahbarlarga xabar boradi. Xato qilingani admin panelda to'lovni o'chirish bilan qaytariladi.

**Bosilmagan tugmani qo'yish** (2026-12-26, svet o'chsa). Xodim oynasida — hozir ishda bo'lsa yoki kuni qizil bo'lsa:
«Chiqish» (yoki yetishmayotgani «Kirish» bo'lsa — o'sha): hozirgi vaqt, to'liq 12 soat to'ladigan vaqt (agar u o'tgan
bo'lsa) yoki yozib yuborilgan soat (`20:00`, `2000`, `20`; 15 daqiqa kutiladi). Filial oynasida «Hammaga chiqish» — hozir
ishda turganlarning hammasiga bitta vaqtda. O'tish `manual: true`, `hr_events.editedBy` = `tg:<chatId>`.

Filial (`X-Hr-Key`, har 5 soniyada): `POST /hr/bot/sync { done: number[], revision?: string }` →
`{ revision, config?, requests }`. `config` — faqat o'zgarganda: `{ bot: { token, username } | null, language, eventMode,
branchName, managers: chatId[] }`. `requests` — bajarilgach `done` da qaytariladi:

- `{ id, kind: 'start' | 'stop', chatId, token, name }` — xodim o'z havolasida (`?start=S-<filial>-<kod>`) Start bosdi /
  obunani bekor qildi yoki botni blokladi. Xodimlar obunasi filialda turadi;
- `{ id, kind: 'notice', uid, managers, text }` — admin to'lov yoki ruxsat kiritdi ([16](#16-hr-davomat)): `text`
  — tayyor matn (HTML) ikki tilda `{ uz, ru }`: filial o'zidagi bot tilidagisini shu xodimga, `managers` bo'lsa rahbarlarga ham
  yuboradi. Umumiy bot bo'lmasa — filialning o'z boti bilan.

Filial olib ketmagan so'rov 30 kundan keyin o'chadi. Bot o'chirilsa yoki almashsa — rahbarlar, havolalar va Start / Stop
so'rovlari tozalanadi, to'lov va ruxsat xabarlari qoladi. Guruhda boshqa botga aytilgan buyruq (`/stop@boshqa_bot`)
e'tiborsiz; guruh supergruppaga aylansa rahbar yangi raqami bilan qoladi. Filialda ishlab turgan botning tokenini umumiy
qilib qo'yishdan oldin hamma filialda yangi "NYFF HR" bo'lsin (eskisi botni tinglashni to'xtatmaydi).

## 16. HR davomat

Hamma filial xodimlarining davomati va oyligi — admin panelda bitta joyda (2026-12-22, `src/hr`). Kim nimaning egasi:

- **Filial ("NYFF HR")** — xodimning o'zi (tabel raqami, ism, familiya, holati), yuz rasmi, terminal, o'tishlar, Telegram
  obunasi. Markazga faqat ism-familiya va o'tish vaqtlari keladi — **rasm yuborilmaydi**.
- **Markaz (admin panel)** — oylik, qo'shimcha ish haqi, ish rejasi, jarima, ruxsat, to'lovlar. Filialga reja va ruxsatlar
  qaytadi (davomatni o'z ekranida ko'rsatishi uchun), **oylik summasi qaytmaydi**.

Ikki filialda ishlaydigan odam — ikkita alohida xodim; tabel raqami filiallarda bir xil bo'lishi mumkin. Hisob
(`src/domain/hr-attendance.ts`) — filial HR dasturidagi hisoblagich bilan bir xil (qoidalari — `NestJS_HR_System_NYFF`
`PLAN.md` 5-bo'lim), kunlik pul, stavka tarixi va qo'lda tuzatish esa faqat markazda (2026-12-25); natija saqlanmaydi, har
safar o'tishlardan qayta hisoblanadi. Sana va vaqt — doim Toshkent (UTC+5).

**Kunlik pul.** Kunlik (`daily`) stavka rejadagi ish soatiga bo'linadi: 150 000 so'm, 09:00–21:00 → soatiga 12 500. Pul
«Kirish» va «Chiqish» orasidagi haqiqiy vaqtga: 11,5 soat — 143 750. Hali chiqmaganniki shu daqiqagacha — alohida
(`openPay`), oylikka «Chiqish» dan keyin qo'shiladi. Tungi smena puli — kirgan kunida: 20:00 da kelib ertasiga 08:00 da
ketgan — o'sha kuni 12 soat, 150 000.

**Kunlik haq chegarasi.** Rejadagi soatdan (12) ortiq ishlaganiga pul qo'shilmaydi: 13 soat ham — 150 000. Ortig'i ishlagan
vaqtida ko'rinadi (`workSeconds`) va alohida beriladi (`unpaidSeconds`). Chegara smenaga, kalendar kuniga emas: ketib yana
kelgan bo'lsa, birinchi kirganidan 16 soat ichidagisi o'sha smena, sanasi boshqa bo'lib orada 3 soat va undan ko'p dam olgan
bo'lsa — yangi smena. Faqat `daily` rejada; soatbay, oylik va o'z tugmasi bosilgan qo'shimcha ishga tegishli emas.

**Bosilmagan tugma.** Kirgandan 16 soat o'tsa (reja 12 soatdan uzun bo'lsa — reja + 4 soat) smena yopilgan hisoblanmaydi:
keyin bosilgan «Chiqish» unga ulanmaydi. Bunday kun — `problem`: `noOut` («Chiqish» yo'q) yoki `noIn` («Kirish» yo'q), shu
qismiga pul yo'q, admin vaqtini qo'lda yozadi (`POST …/events`). Faqat oxirgi «Kirish» yopiladi. O'sha tugma 10 daqiqa ichida
yana bosilsa — takror, hisobga olinmaydi. Kunlik ruxsatda yoki dam olish kuni kelgani ham hisobga kirmaydi («Chiqish» i bilan
birga), lekin oldingi yopilmagan smena undan keyin yopilmaydi.

**Ortiqcha «Chiqish»** (2026-12-26) — kunni qizil qilmaydi va hisobga ta'sir qilmaydi: (1) smenani rahbar qo'lda yopgan, xodim
keyin o'zi ham bosgan (o'sha smena muddati ichida) yoki terminaldagisi kechikib kelgan (qo'lda yozilganidan 3 soatdan kam
oldin); (2) «Kirish» o'rniga adashib bosilib, 10 daqiqa ichida «Kirish» bosilgan. Ertasiga faqat «Kirish» bosiladi.

**Hisob-kitob qoldig'i** (2026-12-26). «Berish kerak» = `hr_balance_from` sozlamasidagi kundan beri ishlagani (hozir ishda
bo'lsa shu daqiqagacha) − o'sha kundan berilgan `advance` va `salary`. Sozlamani migratsiya o'rnatilgan kun qilib yozadi:
undan oldingi kunlar hisobga kirmaydi. Alohida «0 qilindi» holati yo'q — hisob-kitob oddiy to'lov (`hr_payments.settledAt` —
qaysi daqiqagacha hisoblangani), shuning uchun keyin tuzatilgan kunning farqi navbatdagi hisobga o'zi qo'shiladi. Hisob oy
almashganda qilinsa, to'lov oylarga bo'linadi: o'tgan oyniki o'sha oyning oxirgi kuni bilan yoziladi. Qarz ayrilmaydi, faqat
eslatiladi. Qat'iy oylikdagi (rejasiz) xodimda hisob-kitob yo'q.

**Erkin reja** — hamma kun ish kuni va kelish vaqti tekshirilmaydi (`checkPenalty: false`, `workDays` — 7 ta): ishlamagan kun
`absent` emas, `notWorked`.

**Haq shartlari tarixi.** Stavka, reja, qo'shimcha ish haqi va jarima belgisi tanlangan kundan o'zgaradi — oldingi kunlar
avvalgisi bo'yicha qoladi (`PATCH /hr-admin/staff/:id`, `from`). O'sha kundan keyin boshlangan shartlarda faqat yuborilgan
maydonlar almashadi: reja o'zgartirilsa, orada oshirilgan stavka o'z kunida qoladi (ish haqi turi boshqa kunlarga stavka reja
bilan birga o'tadi). Jarima qoidasi bitta ish haqi turidagi jami kechikishdan tanlanadi, har davr undan kechikishiga yarasha va
o'z stavkasi bo'yicha to'laydi. Rejaning o'zini tahrirlash esa o'tgan kunlarga ham ta'sir
qiladi — yangi qoida uchun yangi reja ochiladi.

### 16.1 Turlar

```ts
type HrShift = 'day' | 'night' | 'full'
type HrPayType = 'monthly' | 'daily' | 'hourly'
type HrOvertimeType = 'hourly' | 'bonus'
type HrPenaltyKind = 'fixed' | 'percent'
type HrLeaveType = 'days' | 'hours'
type HrPaymentType = 'advance' | 'salary' | 'bonus' | 'debt'
type HrPaymentMethod = 'cash' | 'card' | 'corporate'
type HrEventStatus = 'checkIn' | 'checkOut' | 'breakOut' | 'breakIn' | 'overtimeIn' | 'overtimeOut'
/** inactive — xodim qo'shilishidan oldingi / bo'shatilgandan keyingi kun; noPlan — rejasiz xodim kelmagan kun; notWorked — erkin rejada ishlamagan kun */
type HrDayStatus = 'present' | 'late' | 'absent' | 'notWorked' | 'leave' | 'dayOff' | 'future' | 'noPlan' | 'inactive'
type HrDayProblem = 'noOut' | 'noIn'                    // «Chiqish» / «Kirish» bosilmagan
type HrSegmentState = 'done' | 'open' | HrDayProblem    // open — hozir ishda

interface HrBranchLink {
  id: ID; name: string
  hasKey: boolean            // HR kaliti yaratilganmi (Filiallar → HR kaliti)
  hrSeenAt: string | null    // HR exe oxirgi murojaati (istalgan versiya)
  syncedAt: string | null    // davomat ma'lumoti oxirgi kelgan vaqt; null + hrSeenAt bor = exe eski, yangilash kerak
  importedAt: string | null  // exe'dagi oylik / to'lovlar ko'chirilgan vaqt; `null` — ko'chiradigan narsa bo'lmagan ham bo'lishi mumkin
  staffCount: number         // faol xodimlar
}
interface HrStaff {
  id: ID; branchId: ID; employeeNo: number
  firstName: string; lastName: string; middleName: string | null
  fullName: string           // "Familiya Ism Otasining ismi"
  status: 'active' | 'dismissed'; dismissedAt: DateKey | null
  addedAt: DateKey           // exe'ga qo'shilgan kun
  salary: number             // rejaga qarab oylik / kunlik / soatlik stavka; rejasiz — qat'iy oylik; 0 — belgilanmagan
  overtimeRate: number; overtimeType: HrOvertimeType
  planId: ID | null; penaltyEnabled: boolean   // rejasiz — doim false
}
interface HrPlan {
  id: ID; branchId: ID | null   // null — hamma filial uchun
  name: string; shift: HrShift; payType: HrPayType
  checkIn: string | null; checkOut: string | null   // null — filialdan ko'chgan eski reja (yangisida majburiy)
  breakStart: string | null; breakEnd: string | null; overtimeIn: string | null; overtimeOut: string | null
  checkPenalty: boolean; breakPenalty: boolean; overtimePenalty: boolean
  workDays: number[]          // 1 — Dushanba … 7 — Yakshanba
  staffCount: number          // faol xodimlar (faqat GET ro'yxatda aniq)
}
interface HrPenalty { id: ID; branchId: ID | null; payType: HrPayType; thresholdMinutes: number; amount: number; kind: HrPenaltyKind }
interface HrLeave {
  id: ID; staffId: ID; branchId: ID; staffName: string; employeeNo: number
  type: HrLeaveType; dateFrom: DateKey | null; dateTo: DateKey | null   // days
  date: DateKey | null; timeFrom: string | null; timeTo: string | null  // hours
  comment: string | null; createdAt: string
}
interface HrPayment {
  id: ID; staffId: ID; branchId: ID; staffName: string; employeeNo: number
  type: HrPaymentType; amount: number; method: HrPaymentMethod; comment: string | null
  date: DateKey; time: string; createdAt: string
}
interface HrSalary {
  mode: 'calculated' | 'fixed'   // fixed — rejasiz xodim, qat'iy oylik
  hourlyRate: number; earned: number; planAmount: number; normalAmount: number
  penaltyAmount: number; overtimeAmount: number
  total: number                  // earned − penaltyAmount + overtimeAmount
}
interface HrTotals {
  workSeconds: number; normalSeconds: number; overtimeSeconds: number; penaltySeconds: number; planSeconds: number
  unpaidSeconds: number          // workSeconds ning pulga kirmagan qismi (kunlik haq chegarasi)
  overtimeCount: number; workDays: number; presentDays: number; absentDays: number
  problemDays: number            // tugma bosilmagan kunlar
}
interface HrTodayItem {          // bitta xodimning bitta kuni; puli — pay + openPay
  date: DateKey; staffId: ID; branchId: ID; employeeNo: number; fullName: string
  planName: string | null; payType: HrPayType | null   // null — rejasiz (qat'iy oylik)
  salary: number; hourlyRate: number                   // shu kungi stavka; 0 — belgilanmagan
  status: HrDayStatus; segments: HrSegment[]           // ruxsat kunlari — bo'sh
  firstIn: string | null; lastOut: string | null; lateSeconds: number
  workSeconds: number            // faqat yopilgan vaqtlar
  openSeconds: number | null     // hozir ishda: oxirgi kirganidan beri; ishda emas — null
  pay: number | null             // workSeconds uchun, jarimasiz (u oy bo'yicha); rejasiz — null
  openPay: number                // openSeconds uchun, hozirgacha
  unpaidSeconds: number          // rejadagi soatdan ortig'i — pulga kirmagan; hozir ishda turganniki ham
  problem: HrDayProblem | null
}
interface HrToday {
  date: DateKey; total: number; present: number /* kech kelganlar ham */; late: number; absent: number; onLeave: number
  working: number                // hozir ishda
  problems: number               // tugma bosilmaganlar
  pay: number                    // hammasining shu kungi puli, ishlayotganlarniki ham (hozirgacha); qat'iy oylikdagilar yo'q
  openBefore: HrTodayItem[]      // faqat bugun: kecha kirgan, hali chiqmaganlar — puli kechagi kunda
  problemsBefore: number         // faqat bugun: kecha tugmasi bosilmaganlar soni (eslatma uchun)
  items: HrTodayItem[]
}
interface HrMonthRow {
  staff: HrStaff; planName: string | null; payType: HrPayType | null
  days: Record<DateKey, HrDayStatus>
  problems: DateKey[]  // tugma bosilmagan kunlar — pulga to'liq kirmagan
  presentDays: number /* kechikkan kunlar ham */; lateDays: number; absentDays: number; workDays: number
  workSeconds: number; overtimeSeconds: number; penaltySeconds: number
  salary: HrSalary
  paid: number       // shu oy avans + oylik
  bonus: number      // shu oy (oylikdan ayrilmaydi, qo'shilmaydi)
  debtTotal: number  // hamma vaqtdagi qarzlar
  toPay: number      // salary.total − paid; manfiy — ortiqcha berilgan (hozir ishda turganning smena o'rtasida olgani — 0)
}
interface HrMonth { month: string; days: DateKey[]; items: HrMonthRow[] }  // faol + shu oyda / keyin bo'shatilganlar; fullName bo'yicha
interface HrMark { date: DateKey; time: string; status: HrEventStatus; label: string | null; manual: boolean /* admin yozgan */ }
interface HrSegment {
  in: HrMark | null
  out: HrMark | null             // tungi smenada — keyingi kun
  state: HrSegmentState
  planIn: string | null; planOut: string | null
  lateSeconds: number; earlySeconds: number; workSeconds: number; isOvertime: boolean; isLeave: boolean
}
interface HrDay {
  date: DateKey; isWorkDay: boolean; status: HrDayStatus
  leave: { id: ID; type: HrLeaveType; comment: string | null } | null
  segments: HrSegment[]
  events: (HrMark & { occurredAt: string; ignored: boolean /* hisobdan chiqarilgan */ })[]
  firstIn: string | null; lastOut: string | null
  workSeconds: number; penaltySeconds: number; overtimeSeconds: number
  openSeconds: number | null; pay: number | null; openPay: number; unpaidSeconds: number; problem: HrDayProblem | null   // HrTodayItem dagidek
}
interface HrPastTerms {           // [to] kunigacha (shu kun ham) amal qilgan haq sharti
  to: DateKey; salary: number; overtimeRate: number; overtimeType: HrOvertimeType
  planId: ID | null; planName: string | null; payType: HrPayType | null; penaltyEnabled: boolean
}
interface HrAttendance {
  staff: HrStaff; plan: HrPlan | null
  pastTerms: HrPastTerms[]        // eskisi birinchi; hozirgisi — staff da
  days: HrDay[]; totals: HrTotals; salary: HrSalary
}
interface HrStaffMonth {
  month: string; salary: HrSalary; paid: number; bonus: number; debt: number; debtTotal: number; toPay: number
  payments: HrPayment[]   // shu oyniki, yangisi birinchi
}
interface HrEventRow { staffId: ID; branchId: ID; employeeNo: number; fullName: string; occurredAt: string; date: DateKey; time: string; status: HrEventStatus; label: string | null; manual: boolean; ignored: boolean }
```

### 16.2 Admin (`/api/hr-admin`, rol `admin`)

| So'rov | Javob |
|---|---|
| `GET /hr-admin/branches` | `HrBranchLink[]` (faol filiallar) |
| `POST /hr-admin/branches/:id/reset` (204) | filialning HR davomatdagi hamma ma'lumoti o'chadi, HR dasturi uni boshidan yuboradi; admin panelda to'lov, ruxsat, filial rejasi yoki qo'lda tuzatilgan o'tish (botdan qilingan hisob-kitob va qo'yilgan tugma ham) bo'lsa — `in_use` |
| `GET /hr-admin/today?branchId=&date=` | `HrToday` (`date` — standart bugun) |
| `GET /hr-admin/month?month=&branchId=` | `HrMonth` (sahifalanmaydi; qidiruv va sahifalash — ekranda) |
| `GET /hr-admin/staff?branchId=&status=` | `HrStaff[]` (`status` — standart `active`) |
| `GET /hr-admin/staff/:id/attendance?from=&to=&includeLeave=` | `HrAttendance` (`includeLeave=true` — ruxsat kunlari oylikka qo'shilgan hisob) |
| `GET /hr-admin/staff/:id/month?month=` | `HrStaffMonth` |
| `PATCH /hr-admin/staff/:id` `{salary?, overtimeRate?, overtimeType?, planId?, penaltyEnabled?, from?}` | `HrStaff`. `from` — qaysi kundan (`DateKey`, bugundan keyin emas): oldingi kunlar avvalgi shartda qoladi, keyingilarida faqat yuborilgan maydonlar almashadi. Shart o'zgarmay, `from` hozirgi shart boshlangan kundan keyin bo'lsa — uning boshlanish kuni surildi, oradagi kunlar avvalgi shartga o'tadi; `null` — hamma kunlarga (tarix o'chadi); berilmasa — hozirgi shartning o'zi tuzatiladi |
| `POST /hr-admin/staff/:id/events` `{date, time: 'HH:MM', status}` | `HrEventRow` (`manual: true`) — bosilmay qolgan tugma; kelgusi vaqt — `invalid_period` |
| `PATCH /hr-admin/staff/:id/events/:occurredAt` `{ignored}` | `HrEventRow` — adashib bosilganini hisobdan chiqarish / qaytarish (filial qayta yuborsa ham saqlanadi). `occurredAt` — ISO, URL'da kodlangan |
| `DELETE /hr-admin/staff/:id/events/:occurredAt` (204) | faqat qo'lda yozilgani; terminalniki — `forbidden` |
| `GET /hr-admin/plans` · `POST` · `PATCH /:id` · `DELETE /:id` (204) | `HrPlan[]` / `HrPlan`; tana — `HrPlan` maydonlari (`id`, `staffCount` siz). Xodimga hozir yoki avval biriktirilgan reja o'chirilmaydi — `in_use` |
| `GET /hr-admin/penalties` · `POST` · `PATCH /:id` · `DELETE /:id` (204) | `HrPenalty[]` / `HrPenalty`; `percent` > 100 — `invalid_amount` |
| `GET /hr-admin/leaves?branchId=&staffId=&search=&page=&limit=` | `Page<HrLeave>` (yangisi birinchi) |
| `POST /hr-admin/leaves` `{staffId}` yoki `{allStaff:true, branchId?}` + `{type, dateFrom, dateTo \| date, timeFrom, timeTo, comment?}` | `{created: number}` |
| `PATCH /hr-admin/leaves/:id` · `DELETE /:id` (204) | `HrLeave` |
| `GET /hr-admin/payments?month=&branchId=&staffId=` | `HrPayment[]` (yangisi birinchi) |
| `POST /hr-admin/payments` `{staffId, type, amount, method, comment?, date?, time?}` | `HrPayment` |
| `PATCH /hr-admin/payments/:id` · `DELETE /:id` (204) | `HrPayment` |
| `GET /hr-admin/events?branchId=&staffId=&from=&to=&search=&page=&limit=` | `Page<HrEventRow>` (yangisi birinchi) |

- Xatolar: `not_found`, `invalid_input`, `invalid_amount` (to'lov ≤ 0, foiz > 100), `name_required`, `in_use` (xodimga
  biriktirilgan reja), `invalid_period`.
- Reja va jarima `branchId: null` — hamma filialga. Xodimga faqat o'z filialining yoki umumiy rejasi biriktiriladi
  (`not_found`). Rejasiz xodim — qat'iy oylik, jarimasiz.
- To'lov kiritilsa yoki o'chirilsa — xodim va rahbarlarga, ruxsat berilsa / o'zgarsa / bekor qilinsa — xodimga Telegram xabari
  (15.5); to'lov tahriri — xabarsiz.
- Filialda butunlay o'chirilgan xodim bu yerda bo'shatilgan bo'lib qoladi (to'lov tarixi yo'qolmasin); hech narsasi
  bo'lmasa — o'chadi. HR dasturi qayta o'rnatilsa — tabel raqami va ismi bir xil xodim oyligi bilan qayta bog'lanadi
  (ism so'zlari tartibi, otasining ismi va terminal kesgani farq qilsa ham; o'chirilganiga 31 kundan oshgan bo'lsa — yangi
  xodim).
- Filial ko'rsatilmasa faqat faol filiallar; yopilgan filial xodimi oylik jadvalda faqat o'sha oyda o'tishi yoki to'lovi
  bo'lsa ko'rinadi. Bo'shatilgandan keyingi va qo'shilganidan oldingi
  oyda kelmagan xodimga qat'iy oylik hisoblanmaydi (to'lovi bo'lsa ko'rinadi).
- Davomatda xodimi bor filial o'chirilmaydi (`in_use`).

### 16.3 Filial → markaz (`X-Hr-Key`)

`POST /hr/sync` (body ≤ 5 MB) — yangi o'tishda darhol, aks holda daqiqada bir:

```ts
// so'rov
{ staffHash: string
  staff?: { uid, employeeNo, firstName, lastName, middleName, status, dismissedAt, addedAt }[]  // to'liq ro'yxat, faqat o'zgarganda
  events: { uid, occurredAt /* ISO */, status: HrEventStatus, label }[]                         // ≤ 500
  seq: number           // oldingi javobdagi `seq` (hali yo'q — 0)
  revision?: string }
// javob
{ needImport: boolean   // oylik ma'lumotlari hali ko'chirilmagan → POST /hr/import
  needStaff: boolean    // ro'yxat boshqa → keyingi so'rovda to'liq yuborilsin
  unknown: string[]     // markaz tanimagan uid'lar — ularning o'tishlari saqlanmadi
  needEvents: boolean   // markazda oldingi o'tishlar yo'q → hammasi qayta yuborilsin
  seq: number           // markaz o'tishlarni necha marta yozgan
  revision: string
  terms?: { plans, staff: { uid, planId, penaltyEnabled }[], leaves } }   // faqat o'zgarganda; oylik summasi yo'q
```

`uid` — filialdagi yozuvning doimiy belgisi (UUID). Bir xil xodim va vaqtdagi o'tish — bitta yozuv: qayta yuborish xavfsiz,
holati aniqlashgan (tugmasiz) o'tish yangilanadi. `seq` markazdagidan katta kelsa — markaz bazasi zaxira nusxadan tiklangan
yoki filial ma'lumoti tozalangan: `needEvents`.

`POST /hr/import` (body ≤ 20 MB) — bir marta: `{ staff, plans: ({ ref } & reja)[], penalties, terms: { uid, salary, overtimeRate,
overtimeType, planRef, penaltyEnabled }[], leaves: ({ uid } & ruxsat)[], payments: ({ uid, salarySnapshot, createdAt } &
to'lov)[] }` → `{ imported }`; ikkinchi marta yoki ko'chiradigan narsa bo'lmasa —
`imported: false`, hech narsa o'zgarmaydi. Admin panelda oyligi yoki rejasi allaqachon belgilangan xodimniki saqlanadi. Ko'chirilgan reja va jarimalar shu
filialga biriktiriladi.
