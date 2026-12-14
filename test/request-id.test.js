process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { start, call } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('every response carries a request id', async () => {
  const r = await call(ctx.base, 'GET', '/home');
  const id = r.headers.get('x-request-id');
  assert.ok(id && id.length >= 8, 'a generated id is echoed back');
});

test('a caller-supplied request id is kept', async () => {
  const res = await fetch(`${ctx.base}/home`, { headers: { 'X-Request-Id': 'client-trace-123' } });
  assert.strictEqual(res.headers.get('x-request-id'), 'client-trace-123');
});

test('a junk request id is replaced instead of trusted', async () => {
  const res = await fetch(`${ctx.base}/home`, { headers: { 'X-Request-Id': 'bad id with spaces' } });
  const id = res.headers.get('x-request-id');
  assert.notStrictEqual(id, 'bad id with spaces');
  assert.match(id, /^[A-Za-z0-9._-]+$/);
});
