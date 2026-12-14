process.env.DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const server = require('../server');
const { start } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('an image is served with a long cache header', async () => {
  const res = await fetch(`${ctx.root}/images/product-1.jpg`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'image/jpeg');
  assert.match(res.headers.get('cache-control') || '', /max-age=86400/);
  assert.ok((await res.arrayBuffer()).byteLength > 0);
});

test('the second read comes from memory and matches the first byte for byte', async () => {
  server.imageCache.clear();
  const a = Buffer.from(await (await fetch(`${ctx.root}/images/product-2.jpg`)).arrayBuffer());
  assert.strictEqual(server.imageCache.size, 1, 'the first read fills the cache');
  const b = Buffer.from(await (await fetch(`${ctx.root}/images/product-2.jpg`)).arrayBuffer());
  assert.strictEqual(server.imageCache.size, 1, 'the second read reuses the entry');
  assert.ok(a.equals(b));
});

test('an unknown image is still a 404', async () => {
  const res = await fetch(`${ctx.root}/images/product-999.jpg`);
  assert.strictEqual(res.status, 404);
});
