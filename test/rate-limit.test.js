const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');
const { LOGIN_PER_KEY, createLimiter } = require('../rate_limit');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('the limiter counts inside a window and forgets after it', () => {
  const limiter = createLimiter({ windowMs: 50 });
  for (let i = 0; i < 3; i += 1) { assert.strictEqual(limiter.check('k', 3).allowed, true); limiter.hit('k'); }
  const blocked = limiter.check('k', 3);
  assert.strictEqual(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);
  return new Promise((resolve) => setTimeout(() => {
    assert.strictEqual(limiter.check('k', 3).allowed, true);
    resolve();
  }, 60));
});

test('a wrong password is answered normally until the limit, then 429', async () => {
  const user = await newUser(ctx.base);
  for (let i = 0; i < LOGIN_PER_KEY; i += 1) {
    const r = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'wrong' });
    assert.strictEqual(r.code, 200, `attempt ${i + 1} should still be answered`);
    assert.strictEqual(r.body.status, false);
  }
  const blocked = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'wrong' });
  assert.strictEqual(blocked.code, 429);
  assert.strictEqual(blocked.body.status, false);
  assert.ok(blocked.headers.get('retry-after'));
  const evenCorrect = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
  assert.strictEqual(evenCorrect.code, 429);
});

test('a normal sign-in is not limited', async () => {
  const user = await newUser(ctx.base);
  for (let i = 0; i < 5; i += 1) {
    const r = await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
    assert.strictEqual(r.code, 200);
    assert.strictEqual(r.body.status, true);
  }
});
