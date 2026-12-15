const test = require('node:test');
const assert = require('node:assert');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('a complaint is stored and echoed back', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/complaints', { name: 'A', phone: '1', email: 'a@example.com', message: 'hello' }, user.token);
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.message, 'Complaint sent');
  assert.ok(r.body.data.id > 0);
  assert.strictEqual(r.body.data.message, 'hello');
});

test('a complaint with an empty body still answers with the envelope', async () => {
  const user = await newUser(ctx.base);
  const r = await call(ctx.base, 'POST', '/complaints', {}, user.token);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, true);
});

test('a complaint needs a token', async () => {
  const r = await call(ctx.base, 'POST', '/complaints', { message: 'x' });
  assert.strictEqual(r.code, 401);
});
