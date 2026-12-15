const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('adding the same product twice toggles it off again', async () => {
  const user = await newUser(ctx.base);
  const first = await call(ctx.base, 'POST', '/carts', { product_id: 1 }, user.token);
  assert.strictEqual(first.body.status, true);
  assert.strictEqual(first.body.data.quantity, 1);
  const second = await call(ctx.base, 'POST', '/carts', { product_id: 1 }, user.token);
  assert.strictEqual(second.body.status, true);
  assert.match(second.body.message, /Removed/);
  const cart = await call(ctx.base, 'GET', '/carts', undefined, user.token);
  assert.strictEqual(cart.body.data.cart_items.length, 0);
});

test('cart totals add up and quantity can be updated', async () => {
  const user = await newUser(ctx.base);
  const added = await call(ctx.base, 'POST', '/carts', { product_id: 1 }, user.token);
  const cartItemId = added.body.data.id;
  await call(ctx.base, 'POST', '/carts', { product_id: 4 }, user.token);
  const updated = await call(ctx.base, 'PUT', `/carts/${cartItemId}`, { quantity: 3 }, user.token);
  assert.strictEqual(updated.body.status, true);
  assert.strictEqual(updated.body.data.cart.quantity, 3);
  const cart = await call(ctx.base, 'GET', '/carts', undefined, user.token);
  assert.strictEqual(cart.body.data.cart_items.length, 2);
  assert.strictEqual(cart.body.data.total, 3 * 1200 + 250);
  assert.strictEqual(cart.body.data.sub_total, cart.body.data.total);
});

test('quantity below 1 is clamped to 1, unknown cart item is status:false', async () => {
  const user = await newUser(ctx.base);
  const added = await call(ctx.base, 'POST', '/carts', { product_id: 5 }, user.token);
  const id = added.body.data.id;
  const zero = await call(ctx.base, 'PUT', `/carts/${id}`, { quantity: 0 }, user.token);
  assert.strictEqual(zero.body.data.cart.quantity, 1);
  const unknown = await call(ctx.base, 'PUT', '/carts/9999', { quantity: 2 }, user.token);
  assert.strictEqual(unknown.code, 200);
  assert.strictEqual(unknown.body.status, false);
});

test('deleting a cart item returns the emptied cart', async () => {
  const user = await newUser(ctx.base);
  const added = await call(ctx.base, 'POST', '/carts', { product_id: 3 }, user.token);
  const del = await call(ctx.base, 'DELETE', `/carts/${added.body.data.id}`, undefined, user.token);
  assert.strictEqual(del.body.status, true);
  assert.strictEqual(del.body.data.cart_items.length, 0);
});

test('adding an unknown product is status:false, not a crash', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/carts', { product_id: 999 }, user.token);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, false);
  const fav = await call(ctx.base, 'POST', '/favorites', { product_id: 999 }, user.token);
  assert.strictEqual(fav.body.status, false);
});

test('favorites toggle and list the product object', async () => {
  const user = await newUser(ctx.base);
  const add = await call(ctx.base, 'POST', '/favorites', { product_id: 1 }, user.token);
  assert.strictEqual(add.body.data.product.in_favorites, true);
  const list = await call(ctx.base, 'GET', '/favorites', undefined, user.token);
  assert.strictEqual(list.body.data.data.length, 1);
  assert.strictEqual(list.body.data.data[0].product.id, 1);
  const remove = await call(ctx.base, 'POST', '/favorites', { product_id: 1 }, user.token);
  assert.match(remove.body.message, /Removed/);
});
