process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');
const db = require('../db');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

const tokenRows = (userId) => db.prepare('SELECT token, issued_at FROM tokens WHERE user_id=?').all(userId);

test('a new token carries an issue date', async () => {
  const user = await newUser(ctx.base);
  const rows = tokenRows(user.id);
  assert.strictEqual(rows.length, 1);
  assert.ok(rows[0].issued_at);
  assert.ok(Date.parse(rows[0].issued_at) > Date.now() - 60 * 1000);
});

test('signing in again replaces the previous token instead of adding one', async () => {
  const user = await newUser(ctx.base);
  const first = user.token;
  const again = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
  const second = again.body.data.token;
  assert.notStrictEqual(first, second);
  assert.strictEqual(tokenRows(user.id).length, 1);
  const old = await call(ctx.base, 'GET', '/profile', undefined, first);
  assert.strictEqual(old.code, 401, 'the replaced token stops working');
  const fresh = await call(ctx.base, 'GET', '/profile', undefined, second);
  assert.strictEqual(fresh.code, 200);
});

test('a token past the TTL answers 401 and is dropped', async () => {
  const user = await newUser(ctx.base);
  const old = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('UPDATE tokens SET issued_at=? WHERE token=?').run(old, user.token);
  const r = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(r.code, 401);
  assert.strictEqual(r.body.status, false);
  assert.strictEqual(tokenRows(user.id).length, 0, 'the expired row is pruned');
});

test('a token inside the TTL keeps working, including on a public route', async () => {
  const user = await newUser(ctx.base);
  const recent = new Date(Date.now() - 89 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('UPDATE tokens SET issued_at=? WHERE token=?').run(recent, user.token);
  const profile = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(profile.code, 200);
  const home = await call(ctx.base, 'GET', '/home', undefined, user.token);
  assert.strictEqual(home.body.status, true);
});

test('a row written before issued_at existed is still accepted', async () => {
  const user = await newUser(ctx.base);
  db.prepare('UPDATE tokens SET issued_at=NULL WHERE token=?').run(user.token);
  const r = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(r.code, 200);
});
