import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Ingredient } from '../src/warehouse/ingredient.entity';
import { seedDemo } from './fixtures/demo';
import { ADMIN_LOGIN } from './fixtures/demo-data';
import { createTestApp } from './test-app';

type Group = { id: string; name: { uz: string; ru: string; en: string }; icon: string; sortOrder: number; inComposition: boolean };

/**
 * Ombor guruhlari (2026-11-23): qattiq yozilgan 8 ta o'rniga jadval — o'qish admin va ta'minotchi, boshqarish faqat
 * admin; o'chirilgan guruhdagi mahsulotlar "Boshqa" ga o'tadi; kioskdagi taom tarkibi guruhning belgisiga qaraydi.
 */
describe('Ombor guruhlari', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const as = (user: 'admin' | 'supplier') => ({ Authorization: `Bearer ${tokens[user]}` });
  const name = (uz: string) => ({ uz, ru: '', en: '' });
  const groups = async () => (await http().get('/api/ingredient-groups').set(as('admin')).expect(200)).body as Group[];
  const ingredient = (id: string) => app.get(DataSource).manager.findOneByOrFail(Ingredient, { id });
  /** Klassik burger tarkibi (uz nomlari): pomidor (sabzavot) bor, salfetka ("Boshqa") yo'q. */
  const burgerComposition = async () => {
    const menu = await http().get('/api/menu?branchId=br_chilonzor').expect(200);
    const burger = (menu.body.products as { id: string; composition: { uz: string }[] }[]).find((p) => p.id === 'burger-classic');
    return burger!.composition.map((item) => item.uz);
  };

  beforeEach(async () => {
    app ??= await createTestApp();
    await seedDemo(app, { activity: false });
    tokens.admin = (await http().post('/api/auth/admin-login').send(ADMIN_LOGIN).expect(200)).body.token;
    tokens.supplier = (await http().post('/api/auth/login').send({ userId: 'usr_supplier', pin: '5555' }).expect(200)).body.token;
  });

  afterAll(() => app.close());

  it("ro'yxat — ta'minotchi ham o'qiydi, tartib bo'yicha; boshqarish — faqat admin", async () => {
    const list = (await http().get('/api/ingredient-groups').set(as('supplier')).expect(200)).body as Group[];
    expect(list.map((g) => g.id)).toEqual(['bread', 'meat', 'vegetables', 'sauces', 'drinks', 'coffee', 'cleaning', 'other']);
    expect(list[0]).toEqual({
      id: 'bread',
      name: { uz: 'Non', ru: 'Хлеб', en: 'Bread' },
      icon: '/images/icons/bread.png',
      sortOrder: 1,
      inComposition: true,
    });
    const body = { name: name('Sut mahsulotlari'), icon: '', inComposition: true };
    expect((await http().post('/api/ingredient-groups').set(as('supplier')).send(body).expect(403)).body.code).toBe('forbidden');
    await http().patch('/api/ingredient-groups/bread').set(as('supplier')).send(body).expect(403);
    await http().delete('/api/ingredient-groups/bread').set(as('supplier')).expect(403);
    await http().post('/api/ingredient-groups/bread/move').set(as('supplier')).send({ direction: 1 }).expect(403);
  });

  it("qo'shish — oxiriga, nom tozalanadi; tahrir — to'liq; mahsulot yangi guruhga tushadi, yo'q guruh — invalid_input", async () => {
    const created = await http()
      .post('/api/ingredient-groups')
      .set(as('admin'))
      .send({ name: { uz: '  Sut mahsulotlari ', ru: 'Молочные', en: '' }, icon: '/images/icons/cheese-wedge.png', inComposition: true })
      .expect(201);
    expect(created.body).toMatchObject({ name: { uz: 'Sut mahsulotlari', ru: 'Молочные', en: '' }, sortOrder: 9 });
    expect(created.body.id).toMatch(/^grp_[0-9a-f]{16}$/);
    const empty = await http()
      .post('/api/ingredient-groups')
      .set(as('admin'))
      .send({ name: name('  '), icon: '', inComposition: true })
      .expect(400);
    expect(empty.body.code).toBe('name_required');
    expect((await http().post('/api/ingredient-groups').set(as('admin')).send({ name: name('X') }).expect(400)).body.code).toBe(
      'invalid_input',
    );

    const edited = await http()
      .patch(`/api/ingredient-groups/${created.body.id}`)
      .set(as('admin'))
      .send({ name: name('Sut va pishloq'), icon: '', inComposition: false })
      .expect(200);
    expect(edited.body).toMatchObject({ name: name('Sut va pishloq'), icon: '', inComposition: false, sortOrder: 9 });
    await http().patch('/api/ingredient-groups/grp_none').set(as('admin')).send({ name: name('X'), icon: '', inComposition: true }).expect(404);

    // ta'minotchi ham yangi guruhga mahsulot qo'shadi / o'tkazadi
    const milk = await http()
      .post('/api/ingredients')
      .set(as('supplier'))
      .send({ name: name('Sut'), group: created.body.id, unit: 'l', active: true })
      .expect(201);
    expect(milk.body.group).toBe(created.body.id);
    const wrong = await http()
      .post('/api/ingredients')
      .set(as('supplier'))
      .send({ name: name('Qaymoq'), group: 'dairy', unit: 'kg', active: true })
      .expect(400);
    expect(wrong.body).toMatchObject({ code: 'invalid_input', detail: 'group' });
    const moved = await http()
      .patch('/api/ingredients/tomato')
      .set(as('supplier'))
      .send({ name: name('Pomidor'), group: created.body.id, active: true })
      .expect(200);
    expect(moved.body.group).toBe(created.body.id);
    await http().patch('/api/ingredients/tomato').set(as('supplier')).send({ name: name('Pomidor'), group: 'dairy', active: true }).expect(400);
  });

  it("taom tarkibi guruh belgisiga qaraydi: tarkibda ko'rinmaydigan guruhdagi mahsulot chiqmaydi", async () => {
    expect(await burgerComposition()).toContain('Pomidor');
    expect(await burgerComposition()).not.toContain('Salfetka');
    const vegetables = (await groups()).find((g) => g.id === 'vegetables')!;
    await http()
      .patch('/api/ingredient-groups/vegetables')
      .set(as('admin'))
      .send({ name: vegetables.name, icon: vegetables.icon, inComposition: false })
      .expect(200);
    expect(await burgerComposition()).not.toContain('Pomidor');
    const other = (await groups()).find((g) => g.id === 'other')!;
    await http()
      .patch('/api/ingredient-groups/other')
      .set(as('admin'))
      .send({ name: other.name, icon: other.icon, inComposition: true })
      .expect(200);
    expect(await burgerComposition()).toContain('Salfetka');
  });

  it("o'chirish: mahsulotlar (faol bo'lmagani ham) \"Boshqa\" ga o'tadi; \"Boshqa\" o'chmaydi", async () => {
    await app.get(DataSource).manager.update(Ingredient, 'onion', { active: false });
    const before = (await http().get('/api/ingredients').set(as('admin')).expect(200)).body as Ingredient[];
    const vegetables = before.filter((i) => i.group === 'vegetables').map((i) => i.id);
    expect(vegetables).toEqual(expect.arrayContaining(['tomato', 'onion']));

    const removed = await http().delete('/api/ingredient-groups/vegetables').set(as('admin')).expect(204);
    expect(removed.text).toBe('');
    for (const id of vegetables) expect((await ingredient(id)).group).toBe('other');
    expect((await groups()).map((g) => g.id)).not.toContain('vegetables');
    // "Boshqa" tarkibda ko'rinmaydi — pomidor ham chiqmaydi
    expect(await burgerComposition()).not.toContain('Pomidor');

    const other = await http().delete('/api/ingredient-groups/other').set(as('admin')).expect(400);
    expect(other.body.code).toBe('invalid_input');
    await http().delete('/api/ingredient-groups/vegetables').set(as('admin')).expect(404);
    // bo'sh guruh ham o'chadi
    const empty = await http().post('/api/ingredient-groups').set(as('admin')).send({ name: name('Bo\'sh'), icon: '', inComposition: true });
    await http().delete(`/api/ingredient-groups/${empty.body.id}`).set(as('admin')).expect(204);
  });

  it("surish: qo'shnisi bilan almashadi, chetda o'zgarmaydi", async () => {
    await http().post('/api/ingredient-groups/meat/move').set(as('admin')).send({ direction: -1 }).expect(204);
    expect((await groups()).slice(0, 3).map((g) => g.id)).toEqual(['meat', 'bread', 'vegetables']);
    await http().post('/api/ingredient-groups/meat/move').set(as('admin')).send({ direction: -1 }).expect(204);
    await http().post('/api/ingredient-groups/other/move').set(as('admin')).send({ direction: 1 }).expect(204);
    const list = await groups();
    expect(list[0].id).toBe('meat');
    expect(list[list.length - 1].id).toBe('other');
    await http().post('/api/ingredient-groups/meat/move').set(as('admin')).send({ direction: 2 }).expect(400);
    await http().post('/api/ingredient-groups/grp_none/move').set(as('admin')).send({ direction: 1 }).expect(404);
  });
});
