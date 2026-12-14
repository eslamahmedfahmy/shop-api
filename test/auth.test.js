const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('register returns a user and a token', async () => {
  const r = await call(ctx.base, 'POST', '/register', { name: 'A', email: 'a@example.com', phone: '1', password: 'pw123456' });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.data.email, 'a@example.com');
  assert.ok(r.body.data.token);
});

test('register rejects a missing field and a taken email with status:false', async () => {
  const missing = await call(ctx.base, 'POST', '/register', { email: 'b@example.com' });
  assert.strictEqual(missing.body.status, false);
  assert.match(missing.body.message, /required/);
  const first = await call(ctx.base, 'POST', '/register', { name: 'C', email: 'c@example.com', password: 'pw123456' });
  assert.strictEqual(first.body.status, true);
  const again = await call(ctx.base, 'POST', '/register', { name: 'C', email: 'c@example.com', password: 'pw123456' });
  assert.strictEqual(again.body.status, false);
  assert.match(again.body.message, /already been taken/);
});

test('login succeeds with the right password and fails with a wrong one', async () => {
  const user = await newUser(ctx.base, 'login@example.com');
  const ok = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
  assert.strictEqual(ok.body.status, true);
  assert.ok(ok.body.data.token);
  const bad = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'nope' });
  assert.strictEqual(bad.code, 200);
  assert.strictEqual(bad.body.status, false);
  const unknown = await call(ctx.base, 'POST', '/login', { email: 'nobody@example.com', password: 'x' });
  assert.strictEqual(unknown.body.status, false);
});

test('protected routes answer 401 without a token and 200 with one', async () => {
  for (const path of ['/profile', '/favorites', '/carts', '/orders', '/notifications']) {
    const anon = await call(ctx.base, 'GET', path);
    assert.strictEqual(anon.code, 401, path);
    assert.strictEqual(anon.body.status, false, path);
  }
  const user = await newUser(ctx.base);
  const authed = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(authed.code, 200);
  assert.strictEqual(authed.body.status, true);
});

test('logout invalidates the token it was called with', async () => {
  const user = await newUser(ctx.base);
  const out = await call(ctx.base, 'POST', '/logout', undefined, user.token);
  assert.strictEqual(out.body.status, true);
  const after = await call(ctx.base, 'GET', '/profile', undefined, user.token);
  assert.strictEqual(after.code, 401);
});
