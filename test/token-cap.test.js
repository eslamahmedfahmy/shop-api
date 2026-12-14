process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const server = require('../server');
const db = require('../db');
const { start, call, newUser } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

const rows = (id) => db.prepare('SELECT token, issued_at FROM tokens WHERE user_id=?').all(id);

test('signing in still leaves exactly one token', async () => {
  const user = await newUser(ctx.base);
  await call(ctx.base, 'POST', '/login', { email: user.email, password: 'pw123456' });
  assert.strictEqual(rows(user.id).length, 1);
});

test('the cap keeps the newest tokens and drops the rest', async () => {
  const user = await newUser(ctx.base);
  db.prepare('DELETE FROM tokens WHERE user_id=?').run(user.id);
  const now = Date.now();
  for (let i = 0; i < server.MAX_TOKENS_PER_USER + 3; i++) {
    db.prepare('INSERT INTO tokens(token,user_id,issued_at) VALUES(?,?,?)')
      .run(`seed-${user.id}-${i}`, user.id, new Date(now - i * 1000).toISOString());
  }
  const kept = server.pruneUserTokens(user.id);
  assert.strictEqual(kept, server.MAX_TOKENS_PER_USER);
  assert.strictEqual(rows(user.id).length, server.MAX_TOKENS_PER_USER);
  const tokens = rows(user.id).map((r) => r.token);
  assert.ok(tokens.includes(`seed-${user.id}-0`), 'the newest token survives');
  assert.ok(!tokens.includes(`seed-${user.id}-${server.MAX_TOKENS_PER_USER + 2}`), 'the oldest is dropped');
});

test('pruning also drops expired tokens', async () => {
  const user = await newUser(ctx.base);
  const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('UPDATE tokens SET issued_at=? WHERE user_id=?').run(old, user.id);
  assert.strictEqual(server.pruneUserTokens(user.id), 0);
  assert.strictEqual(rows(user.id).length, 0);
});
