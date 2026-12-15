import { HttpException } from '@nestjs/common';
import { access, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Repository } from 'typeorm';
import type { Setting } from '../database/setting.entity';
import type { Category } from '../menu/category.entity';
import type { Product } from '../menu/product.entity';
import {
  DEFAULT_KIOSK_ADS,
  DEFAULT_KIOSK_IMAGES,
  ImagesService,
  MAX_IMAGE_BYTES,
  slugName,
  type KioskAds,
  type UploadedImage,
} from './images.service';

/** Vaqtinchalik papkada (`IMAGES_DIR`): ro'yxat, nomni tozalash, band nom, rad etiladigan fayllar. */

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

const png = (originalname: string, buffer = PNG): UploadedImage => ({
  originalname,
  mimetype: 'image/png',
  size: buffer.length,
  buffer,
});

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return ((error as HttpException).getResponse() as { code?: string }).code;
  }
  return undefined;
}

/** Bazasiz: taom / kategoriya rasmlari va `settings` — xotirada. */
function fakeRepos() {
  const used = { products: [] as string[], categories: [] as string[] };
  const settings = new Map<string, string>();
  const countIn = (list: string[]) => ({
    countBy: ({ image }: { image: string }) => Promise.resolve(list.filter((src) => src === image).length),
  });
  const settingsRepo = {
    findOneBy: ({ key }: { key: string }) =>
      Promise.resolve(settings.has(key) ? { key, value: settings.get(key)! } : null),
    save: (row: { key: string; value: string }) => {
      settings.set(row.key, row.value);
      return Promise.resolve(row);
    },
  };
  return {
    used,
    settings,
    service: new ImagesService(
      countIn(used.products) as unknown as Repository<Product>,
      countIn(used.categories) as unknown as Repository<Category>,
      settingsRepo as unknown as Repository<Setting>,
    ),
  };
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe('rasmlar', () => {
  let { service, used, settings } = fakeRepos();
  let dir: string;
  const previous = process.env.IMAGES_DIR;

  beforeEach(async () => {
    ({ service, used, settings } = fakeRepos());
    dir = await mkdtemp(join(tmpdir(), 'nyff-images-'));
    process.env.IMAGES_DIR = dir;
  });

  afterEach(async () => {
    process.env.IMAGES_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });

  it("nom: lotin harflari, raqam va '-'; bo'sh qolsa — rasm", () => {
    expect(slugName('Cola Zero (1).PNG')).toBe('cola-zero-1');
    expect(slugName("Lavash go'shtli.jpeg")).toBe('lavash-go-shtli');
    expect(slugName('Café crème.png')).toBe('cafe-creme');
    expect(slugName('Бургер.png')).toBe('rasm');
  });

  it("ro'yxat: products va categories, faqat rasmlar, eng yangisi birinchi; papka yo'q — bo'sh", async () => {
    expect(await service.list()).toEqual([]);
    await mkdir(join(dir, 'products'));
    await mkdir(join(dir, 'categories'));
    await mkdir(join(dir, 'icons'));
    await writeFile(join(dir, 'products', 'old (1).png'), PNG);
    await writeFile(join(dir, 'products', 'notes.txt'), 'x');
    await writeFile(join(dir, 'categories', 'new.JPG'), JPG);
    await writeFile(join(dir, 'icons', 'pizza.png'), PNG);
    await utimes(join(dir, 'products', 'old (1).png'), new Date('2026-01-01'), new Date('2026-01-01'));

    const list = await service.list();
    expect(list.map((image) => image.path)).toEqual([
      '/images/categories/new.JPG',
      '/images/products/old (1).png',
    ]);
    expect(list[1]).toMatchObject({ folder: 'products', name: 'old (1).png', size: PNG.length });
  });

  it("yuklash: papka yaratiladi, nom tozalanadi, band bo'lsa — -2, -3", async () => {
    const first = await service.upload('products', png('Cola Zero.png'));
    const second = await service.upload('products', png('cola zero.png'));
    const third = await service.upload('products', png('COLA-ZERO.png'));
    expect([first.path, second.path, third.path]).toEqual([
      '/images/products/cola-zero.png',
      '/images/products/cola-zero-2.png',
      '/images/products/cola-zero-3.png',
    ]);
    expect(await readFile(join(dir, 'products', 'cola-zero.png'))).toEqual(PNG);
    expect((await service.list()).length).toBe(3);
  });

  it('kengaytma faylning haqiqiy turidan: .jpeg nomli JPG → .jpg', async () => {
    const image = await service.upload('categories', {
      originalname: 'Burger.JPEG',
      mimetype: 'image/jpeg',
      size: JPG.length,
      buffer: JPG,
    });
    expect(image.path).toBe('/images/categories/burger.jpg');
  });

  it("rad etiladi: fayl yo'q, ruxsatsiz tur, ichi boshqa tur, 5 MB dan katta", async () => {
    expect(await codeOf(service.upload('products', undefined))).toBe('invalid_image');
    expect(await codeOf(service.upload('products', { ...png('a.svg'), mimetype: 'image/svg+xml' }))).toBe(
      'invalid_image',
    );
    expect(await codeOf(service.upload('products', png('fake.png', JPG)))).toBe('invalid_image');
    expect(await codeOf(service.upload('products', { ...png('big.png'), size: MAX_IMAGE_BYTES + 1 }))).toBe(
      'invalid_image',
    );
    expect(await service.list()).toEqual([]);
  });

  it("o'chirish: ishlatilmagan rasm o'chadi; taomda, kategoriyada yoki kioskda bo'lsa — image_in_use", async () => {
    await mkdir(join(dir, 'products'));
    await mkdir(join(dir, 'categories'));
    for (const name of ['free.png', 'dish.png', 'kiosk.png']) await writeFile(join(dir, 'products', name), PNG);
    await writeFile(join(dir, 'categories', 'cat.png'), PNG);
    used.products.push('/images/products/dish.png');
    used.categories.push('/images/categories/cat.png');
    await service.setKioskImages(['/images/products/kiosk.png', '', '']);

    await service.remove('products', 'free.png');
    expect(await exists(join(dir, 'products', 'free.png'))).toBe(false);
    expect(await codeOf(service.remove('products', 'dish.png'))).toBe('image_in_use');
    expect(await codeOf(service.remove('categories', 'cat.png'))).toBe('image_in_use');
    expect(await codeOf(service.remove('products', 'kiosk.png'))).toBe('image_in_use');
    expect(await exists(join(dir, 'products', 'dish.png'))).toBe(true);
  });

  it("o'chirish: yo'q fayl, boshqa papka, '../' va rasm bo'lmagan fayl — not_found", async () => {
    await mkdir(join(dir, 'products'));
    await writeFile(join(dir, 'products', 'notes.txt'), 'x');
    expect(await codeOf(service.remove('products', 'nope.png'))).toBe('not_found');
    expect(await codeOf(service.remove('icons', 'pizza.png'))).toBe('not_found');
    expect(await codeOf(service.remove('products', '../secret.png'))).toBe('not_found');
    expect(await codeOf(service.remove('products', 'notes.txt'))).toBe('not_found');
    expect(await exists(join(dir, 'products', 'notes.txt'))).toBe(true);
  });

  it("kiosk rasmlari: tanlanmagan — standart 3 ta; saqlanadi; faqat uploads dagi rasm yo'li yoki bo'sh", async () => {
    expect(await service.kioskImages()).toEqual(DEFAULT_KIOSK_IMAGES);
    const chosen = ['/images/products/a.png', '/images/categories/b.jpg', ''];
    expect(await service.setKioskImages(chosen)).toEqual(chosen);
    expect(await service.kioskImages()).toEqual(chosen);
    expect(await codeOf(service.setKioskImages(['https://x.uz/a.png', '', '']))).toBe('invalid_input');
    expect(await codeOf(service.setKioskImages(['/images/products/../../a.png', '', '']))).toBe('invalid_input');
    expect(await codeOf(service.setKioskImages(['/images/products/a.png']))).toBe('invalid_input');
    settings.set('kiosk_images', 'buzilgan');
    expect(await service.kioskImages()).toEqual(DEFAULT_KIOSK_IMAGES);
  });

  it("kiosk reklamasi: saqlanmagan — rasmsiz, 5 soniya; saqlanadi (ortiqcha maydonlarsiz); buzilgan — standart", async () => {
    expect(await service.kioskAds()).toEqual(DEFAULT_KIOSK_ADS);
    const ads: KioskAds = {
      slides: [
        { image: '/images/ads/aksiya.png', fit: 'cover', position: 'top' },
        { image: '/images/products/burger.png', fit: 'contain', position: 'center' },
      ],
      intervalSec: 8,
    };
    const extra = { ...ads, slides: [{ ...ads.slides[0], link: 'https://x.uz' }, ads.slides[1]] };
    expect(await service.setKioskAds(extra as KioskAds)).toEqual(ads);
    expect(await service.kioskAds()).toEqual(ads);
    expect(await service.setKioskAds({ slides: [], intervalSec: 2 })).toEqual({ slides: [], intervalSec: 2 });
    settings.set('kiosk_ads', 'buzilgan');
    expect(await service.kioskAds()).toEqual(DEFAULT_KIOSK_ADS);
    settings.set('kiosk_ads', JSON.stringify({ slides: [{ image: 'https://x.uz/a.png', fit: 'cover', position: 'top' }], intervalSec: 5 }));
    expect(await service.kioskAds()).toEqual(DEFAULT_KIOSK_ADS);
  });

  it("kiosk reklamasi rad etiladi: boshqa sayt / '..' yo'li, noma'lum joylashuv, oraliq 2–60 dan tashqari, 10 tadan ko'p", async () => {
    const slide = { image: '/images/ads/a.png', fit: 'cover', position: 'center' } as const;
    const bad: unknown[] = [
      { slides: [{ ...slide, image: 'https://x.uz/a.png' }], intervalSec: 5 },
      { slides: [{ ...slide, image: '/images/ads/../../a.png' }], intervalSec: 5 },
      { slides: [{ ...slide, fit: 'stretch' }], intervalSec: 5 },
      { slides: [{ ...slide, position: 'left' }], intervalSec: 5 },
      { slides: [slide], intervalSec: 1 },
      { slides: [slide], intervalSec: 61 },
      { slides: [slide], intervalSec: 2.5 },
      { slides: Array.from({ length: 11 }, () => slide), intervalSec: 5 },
    ];
    for (const input of bad) expect(await codeOf(service.setKioskAds(input as KioskAds))).toBe('invalid_input');
    expect(await service.kioskAds()).toEqual(DEFAULT_KIOSK_ADS);
  });

  it("reklama rasmi: ads papkasiga yuklanadi, ro'yxatda bor; reklamada ishlatilgani o'chmaydi", async () => {
    const image = await service.upload('ads', png('Aksiya 1+1.png'));
    expect(image).toMatchObject({ path: '/images/ads/aksiya-1-1.png', folder: 'ads' });
    expect((await service.list()).map((file) => file.path)).toEqual(['/images/ads/aksiya-1-1.png']);
    await service.setKioskAds({ slides: [{ image: image.path, fit: 'cover', position: 'center' }], intervalSec: 5 });
    expect(await codeOf(service.remove('ads', 'aksiya-1-1.png'))).toBe('image_in_use');
    await service.setKioskAds({ slides: [], intervalSec: 5 });
    await service.remove('ads', 'aksiya-1-1.png');
    expect(await exists(join(dir, 'ads', 'aksiya-1-1.png'))).toBe(false);
  });
});
