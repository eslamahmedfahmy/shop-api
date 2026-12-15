const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('home returns banners and the 12 seeded products', async () => {
  const r = await call(ctx.base, 'GET', '/home');
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.data.banners.length, 3);
  assert.strictEqual(r.body.data.products.length, 12);
  assert.match(r.body.data.products[0].image, /\/images\/product-1\.jpg$/);
});

test('home marks favorites and cart items for a signed-in user', async () => {
  const user = await newUser(ctx.base);
  await call(ctx.base, 'POST', '/favorites', { product_id: 1 }, user.token);
  await call(ctx.base, 'POST', '/carts', { product_id: 2 }, user.token);
  const r = await call(ctx.base, 'GET', '/home', undefined, user.token);
  const one = r.body.data.products.find((p) => p.id === 1);
  const two = r.body.data.products.find((p) => p.id === 2);
  assert.strictEqual(one.in_favorites, true);
  assert.strictEqual(two.in_cart, true);
});

test('categories and a category listing are paged objects', async () => {
  const cats = await call(ctx.base, 'GET', '/categories');
  assert.strictEqual(cats.body.data.data.length, 5);
  assert.strictEqual(cats.body.data.current_page, 1);
  const one = await call(ctx.base, 'GET', '/categories/1');
  assert.ok(one.body.data.data.length > 0);
  assert.ok(one.body.data.data.every((p) => typeof p.name === 'string'));
});

test('product details and a missing product', async () => {
  const r = await call(ctx.base, 'GET', '/products/2');
  assert.strictEqual(r.body.status, true);
  assert.ok(Array.isArray(r.body.data.images));
  const missing = await call(ctx.base, 'GET', '/products/999');
  assert.strictEqual(missing.code, 200);
  assert.strictEqual(missing.body.status, false);
});

test('search matches name and description, and an empty query returns everything', async () => {
  const lamp = await call(ctx.base, 'POST', '/products/search', { text: 'lamp' });
  assert.strictEqual(lamp.body.data.data.length, 2);
  const all = await call(ctx.base, 'POST', '/products/search', { text: '' });
  assert.strictEqual(all.body.data.data.length, 12);
});

test('an unknown api route is 401 without a token and 404 with one', async () => {
  const anon = await call(ctx.base, 'GET', '/nope');
  assert.strictEqual(anon.code, 401);
  const user = await newUser(ctx.base);
  const authed = await call(ctx.base, 'GET', '/nope', undefined, user.token);
  assert.strictEqual(authed.code, 404);
  assert.strictEqual(authed.body.status, false);
});
