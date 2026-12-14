const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

test('a seed image is served as jpeg and cached', async () => {
  const res = await fetch(`${ctx.root}/images/product-1.jpg`);
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /image\/jpeg/);
  assert.match(res.headers.get('cache-control'), /max-age/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.ok(bytes.length > 1000);
});

test('a missing image answers 404 json', async () => {
  const res = await fetch(`${ctx.root}/images/product-999.jpg`);
  assert.strictEqual(res.status, 404);
  const body = await res.json();
  assert.strictEqual(body.status, false);
});
