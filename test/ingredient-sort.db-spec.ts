import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Ingredient } from '../src/warehouse/ingredient.entity';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN } from './fixtures/demo-data';
import { createTestApp } from './test-app';

/**
 * Ombor mahsulotlari tartibi (2026-11-24): admin guruh ichida ↑ / ↓ suradi; yangi mahsulot va boshqa guruhga
 * o'tgani — guruh oxiriga; o'chirilgan guruhdagilar — "Boshqa" oxiriga, o'z tartibida.
 */
describe('Ombor mahsulotlari tartibi', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const as = (user: 'admin' | 'supplier') => ({ Authorization: `Bearer ${tokens[user]}` });
  const name = (uz: string) => ({ uz, ru: '', en: '' });
  /** guruhdagi mahsulot id lari — server qaytargan tartibda */
  const groupOrder = async (group: string) =>
    ((await http().get('/api/ingredients').set(as('supplier')).expect(200)).body as Ingredient[])
      .filter((i) => i.group === group)
      .map((i) => i.id);
  const move = (id: string, direction: number, user: 'admin' | 'supplier' = 'admin') =>
    http().post(`/api/ingredients/${id}/move`).set(as(user)).send({ direction });

  beforeEach(async () => {
    app ??= await createTestApp();
    await seedDemo(app, { activity: false });
    tokens.admin = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body.token;
    tokens.supplier = (
      await http().post('/api/auth/login').send({ userId: 'usr_supplier', pin: '5555' }).expect(200)
    ).body.token;
  });

  afterAll(() => app.close());

  it("surish — faqat admin, guruh ichida qo'shni bilan almashadi, chetda o'zgarmaydi", async () => {
    expect((await groupOrder('vegetables')).slice(0, 4)).toEqual(['tomato', 'cucumber', 'pickles', 'onion']);
    expect((await move('onion', -1, 'supplier').expect(403)).body.code).toBe('forbidden');

    expect((await move('onion', -1).expect(204)).text).toBe('');
    expect((await groupOrder('vegetables')).slice(0, 4)).toEqual(['tomato', 'cucumber', 'onion', 'pickles']);
    await move('cucumber', 1).expect(204);
    expect((await groupOrder('vegetables')).slice(0, 4)).toEqual(['tomato', 'onion', 'cucumber', 'pickles']);

    // chetda — o'zgarmaydi; boshqa guruhga o'tib ketmaydi
    const before = await groupOrder('vegetables');
    await move('tomato', -1).expect(204);
    await move('jalapeno', 1).expect(204);
    expect(await groupOrder('vegetables')).toEqual(before);
    expect((await groupOrder('sauces'))[0]).toBe('ketchup');

    await move('onion', 2).expect(400);
    await move('ing_none', 1).expect(404);
  });

  it("yangi mahsulot va boshqa guruhga o'tgani — guruh oxiriga; nomi o'zgargani — joyida", async () => {
    const created = await http()
      .post('/api/ingredients')
      .set(as('supplier'))
      .send({ name: name('Brokkoli'), group: 'vegetables', unit: 'kg', active: true })
      .expect(201);
    expect(created.body.sortOrder).toBe(10);
    expect((await groupOrder('vegetables')).at(-1)).toBe(created.body.id);

    await http()
      .patch('/api/ingredients/tomato')
      .set(as('supplier'))
      .send({ name: name('Pomidor (qizil)'), group: 'vegetables', active: true })
      .expect(200);
    expect((await groupOrder('vegetables'))[0]).toBe('tomato');

    const moved = await http()
      .patch('/api/ingredients/tomato')
      .set(as('supplier'))
      .send({ name: name('Pomidor'), group: 'sauces', active: true })
      .expect(200);
    expect(moved.body.sortOrder).toBe(9);
    expect((await groupOrder('sauces')).at(-1)).toBe('tomato');
  });

  it('guruh o\'chirilsa — mahsulotlari "Boshqa" oxiriga, o\'z tartibida', async () => {
    await move('onion', -1).expect(204);
    const vegetables = await groupOrder('vegetables');
    const other = await groupOrder('other');
    await http().delete('/api/ingredient-groups/vegetables').set(as('admin')).expect(204);
    expect(await groupOrder('other')).toEqual([...other, ...vegetables]);
  });

  it('teng sortOrder lilar ham suriladi — guruh 1, 2, 3… qilib qayta raqamlanadi', async () => {
    const db = app.get(DataSource).manager;
    // bir paytda qo'shilgan ikki mahsulot bir xil qiymat olgan bo'lsa
    await db.update(Ingredient, 'onion', { sortOrder: 3 });
    expect((await groupOrder('vegetables')).slice(0, 4)).toEqual(['tomato', 'cucumber', 'onion', 'pickles']);

    await move('pickles', -1).expect(204);
    expect((await groupOrder('vegetables')).slice(0, 4)).toEqual(['tomato', 'cucumber', 'pickles', 'onion']);
    const orders = (
      await db.find(Ingredient, { where: { group: 'vegetables' }, order: { sortOrder: 'ASC' } })
    ).map((i) => i.sortOrder);
    expect(orders).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
