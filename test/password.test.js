process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('the right password signs in', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
  assert.strictEqual(r.body.status, true);
  assert.ok(r.body.data.token);
});

test('a wrong password of the same length is rejected', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123457' });
  assert.strictEqual(r.body.status, false);
  assert.strictEqual(r.body.message, 'Invalid email or password');
});

test('a password of a different length is rejected without throwing', async () => {
  const user = await newUser(ctx.base);
  for (const password of ['', 'short', 'x'.repeat(200)]) {
    const r = await call(ctx.base, 'POST', '/login', { email: user.email, password });
    assert.strictEqual(r.code, 200);
    assert.strictEqual(r.body.status, false);
  }
});

test('an unknown email is rejected the same way', async () => {
  const r = await call(ctx.base, 'POST', '/login', { email: 'nobody@example.com', password: 'pw123456' });
  assert.strictEqual(r.body.status, false);
  assert.strictEqual(r.body.message, 'Invalid email or password');
});
