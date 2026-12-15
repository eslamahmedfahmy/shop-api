process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { start, call } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('health answers 200 with the database state', async () => {
  const r = await call(ctx.root, 'GET', '/health');
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.status, true);
  assert.strictEqual(r.body.data.status, 'ok');
  assert.strictEqual(r.body.data.db, 'ok');
  assert.ok(Number.isInteger(r.body.data.uptime_seconds));
  assert.ok(Date.parse(r.body.data.time) > Date.now() - 60 * 1000);
});

test('health is also reachable under /api and needs no token', async () => {
  const r = await call(ctx.base, 'GET', '/health');
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.data.db, 'ok');
});
