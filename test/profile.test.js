const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('profile returns the signed-in user with the token it was called with', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.data.email, user.email);
  assert.strictEqual(r.body.data.token, user.token);
  assert.ok('points' in r.body.data && 'credit' in r.body.data);
});

test('update-profile changes name, phone and email', async () => {
  const user = await newUser(ctx.base);
  const newEmail = `changed.${Date.now()}@example.com`;
  const r = await call(ctx.base, 'PUT', '/update-profile', { name: 'New Name', phone: '99', email: newEmail }, user.token);
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.data.name, 'New Name');
  assert.strictEqual(r.body.data.email, newEmail);
  const login = await call(ctx.base, 'POST', '/login', { email: newEmail, password: 'pw123456' });
  assert.strictEqual(login.body.status, true);
});

test('update-profile to an email another account owns is a normal status:false, not a 500', async () => {
  const owner = await newUser(ctx.base);
  const other = await newUser(ctx.base);
  const r = await call(ctx.base, 'PUT', '/update-profile', { email: owner.email }, other.token);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, false);
  assert.match(r.body.message, /already been taken/);
  const unchanged = await call(ctx.base, 'GET', '/profile', undefined, other.token);
  assert.strictEqual(unchanged.body.data.email, other.email);
});

test('notifications is an empty paged list', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'GET', '/notifications', undefined, user.token);
  assert.strictEqual(r.body.status, true);
  assert.deepStrictEqual(r.body.data.data, []);
});
