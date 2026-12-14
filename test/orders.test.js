const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('an order is created from the cart, priced, and the cart is emptied', async () => {
  const user = await newUser(ctx.base);
  await call(ctx.base, 'POST', '/carts', { product_id: 1 }, user.token);
  await call(ctx.base, 'POST', '/carts', { product_id: 4 }, user.token);
  const order = await call(ctx.base, 'POST', '/orders', { address_id: 35, payment_method: 1, use_points: false }, user.token);
  assert.strictEqual(order.body.status, true);
  assert.strictEqual(order.body.data.total, 1450);
  assert.strictEqual(order.body.data.payment_method, 'Cash');
  const cart = await call(ctx.base, 'GET', '/carts', undefined, user.token);
  assert.strictEqual(cart.body.data.cart_items.length, 0);
  const list = await call(ctx.base, 'GET', '/orders', undefined, user.token);
  assert.strictEqual(list.body.data.data.length, 1);
});

test('an empty cart cannot be ordered', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/orders', { payment_method: 1 }, user.token);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, false);
  assert.match(r.body.message, /empty/i);
});

test('payment method 2 comes back as the online label', async () => {
  const user = await newUser(ctx.base);
  await call(ctx.base, 'POST', '/carts', { product_id: 2 }, user.token);
  const r = await call(ctx.base, 'POST', '/orders', { payment_method: 2 }, user.token);
  assert.strictEqual(r.body.data.payment_method, 'Online payment');
});

test('cancelling an order sets the status and keeps the shape', async () => {
  const user = await newUser(ctx.base);
  await call(ctx.base, 'POST', '/carts', { product_id: 3 }, user.token);
  const created = await call(ctx.base, 'POST', '/orders', { payment_method: 1 }, user.token);
  const id = created.body.data.id;
  const cancel = await call(ctx.base, 'GET', `/orders/${id}/cancel`, undefined, user.token);
  assert.strictEqual(cancel.body.status, true);
  assert.strictEqual(cancel.body.data.status, 'Cancelled');
  assert.strictEqual(cancel.body.data.payment_method, 'Cash');
});

test('cancelling an order that does not exist is status:false', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'GET', '/orders/9999/cancel', undefined, user.token);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, false);
  assert.match(r.body.message, /not found/i);
});
