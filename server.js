const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const PAY = { 1: 'Cash', 2: 'Online payment' };
const payName = (v) => PAY[v] || String(v || 'Cash');
const db = require('./db');
const { createLimiter, LOGIN_PER_KEY, LOGIN_PER_IP, REGISTER_PER_IP } = require('./rate_limit');

const limiter = createLimiter();

// One request id per request: reuse the caller's when it looks like an id, so a
// client or proxy can follow one request through the log.
const LOG_REQUESTS = process.env.LOG_REQUESTS !== '0';
const requestId = (req) => {
  const incoming = String(req.headers['x-request-id'] || '').trim();
  return /^[A-Za-z0-9._-]{1,100}$/.test(incoming) ? incoming : crypto.randomUUID();
};

// Product images are small and never change between deploys, so keep the bytes
// in memory instead of reading the file for every request. The stat check keeps
// a replaced file from being served stale.
const IMAGE_CACHE_LIMIT = Number(process.env.IMAGE_CACHE_LIMIT || 64);
const imageCache = new Map();
function readImage(file) {
  const st = fs.statSync(file);
  const hit = imageCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.buf;
  const buf = fs.readFileSync(file);
  if (imageCache.size >= IMAGE_CACHE_LIMIT) imageCache.delete(imageCache.keys().next().value);
  imageCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, buf });
  return buf;
}

// Tokens live long enough that ordinary use never notices them expiring, but
// they are not permanent: a leaked token stops working eventually, and a user
// gets one live token instead of one per sign-in.
const TOKEN_TTL_DAYS = Number(process.env.TOKEN_TTL_DAYS || 90);
// Sign-in replaces the previous token, so a user normally holds one row. The cap
// is the guard for that table: however tokens get created, no user can pile up
// more than this many live ones.
const MAX_TOKENS_PER_USER = Number(process.env.MAX_TOKENS_PER_USER || 5);
function pruneUserTokens(userId) {
  const rows = db.prepare('SELECT token, issued_at FROM tokens WHERE user_id=? ORDER BY issued_at DESC, rowid DESC').all(userId);
  const keep = [];
  for (const row of rows) {
    if (keep.length < MAX_TOKENS_PER_USER && !tokenExpired(row.issued_at)) keep.push(row.token);
    else db.prepare('DELETE FROM tokens WHERE token=?').run(row.token);
  }
  return keep.length;
}
const tokenExpired = (issuedAt) => {
  if (!issuedAt) return false; // rows written before issued_at existed
  const age = Date.now() - Date.parse(issuedAt);
  return Number.isFinite(age) && age > TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
};
function issueToken(userId) {
  db.prepare('DELETE FROM tokens WHERE user_id=?').run(userId);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO tokens(token,user_id,issued_at) VALUES(?,?,?)').run(token, userId, new Date().toISOString());
  pruneUserTokens(userId);
  return token;
}
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
const tooMany = (res, retryAfter) => {
  res.setHeader('Retry-After', String(retryAfter));
  return send(res, 429, fail('Too many attempts. Try again later.'));
};

const ok = (data, message = null) => ({ status: true, message, data });
const fail = (message) => ({ status: false, message, data: null });
const hash = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');
// Compare the derived hashes without leaking where they differ. timingSafeEqual
// throws on unequal lengths, so the length check comes first.
function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const passwordMatches = (user, password) => Boolean(user && user.salt) && safeEqual(hash(String(password || ''), user.salt), user.pass);

const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' };
function writeHead(res, code, headers = {}) {
  res.writeHead(code, { ...CORS_HEADERS, ...(res.requestId ? { 'X-Request-Id': res.requestId } : {}), ...headers });
}
function send(res, code, body, type = 'application/json') {
  writeHead(res, code, { 'Content-Type': type + '; charset=utf-8' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } });
  });
}

function productJson(p, uid, base) {
  const fav = uid ? !!db.prepare('SELECT 1 FROM favorites WHERE user_id=? AND product_id=?').get(uid, p.id) : false;
  const cart = uid ? !!db.prepare('SELECT 1 FROM carts WHERE user_id=? AND product_id=?').get(uid, p.id) : false;
  const discount = p.old_price > p.price ? Math.round(((p.old_price - p.price) / p.old_price) * 100) : 0;
  return { id: p.id, price: p.price, old_price: p.old_price, discount, image: `${base}/images/product-${p.id}.jpg`, name: p.name, description: p.description, images: [`${base}/images/product-${p.id}.jpg`], in_favorites: fav, in_cart: cart };
}
function userJson(u, token) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, image: u.image || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}`, points: u.points, credit: u.credit, token };
}
function cartJson(uid, base) {
  const rows = db.prepare('SELECT c.id cid, c.quantity, p.* FROM carts c JOIN products p ON p.id=c.product_id WHERE c.user_id=? ORDER BY c.id').all(uid);
  const items = rows.map((r) => ({ id: r.cid, quantity: r.quantity, product: productJson(r, uid, base) }));
  const total = rows.reduce((s, r) => s + r.price * r.quantity, 0);
  return { cart_items: items, sub_total: total, total };
}
const page = (arr, extra = {}) => ({ current_page: 1, data: arr, first_page_url: '', from: 1, last_page: 1, last_page_url: '', next_page_url: null, path: '', per_page: 100, prev_page_url: null, to: arr.length, total: arr.length, ...extra });

async function route(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const base = process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  const url = new URL(req.url, base);
  const p = url.pathname.replace(/\/+$/, '');
  let m;
  if (p === '' || p === '/') return send(res, 200, { status: true, message: 'shop-api running' });
  if (req.method === 'GET' && (p === '/health' || p === '/api/health')) {
    let dbOk = true;
    try { db.prepare('SELECT 1 AS ok').get(); } catch { dbOk = false; }
    return send(res, dbOk ? 200 : 503, ok({
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk ? 'ok' : 'error',
      uptime_seconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    }));
  }
  if ((m = p.match(/^\/images\/((?:product|banner|category)-\d+)\.jpg$/))) {
    const f = path.join(__dirname, 'public', 'images', m[1] + '.jpg');
    if (!fs.existsSync(f)) return send(res, 404, fail('Not found'));
    const bytes = readImage(f);
    writeHead(res, 200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(bytes.length), 'Cache-Control': 'public, max-age=86400' });
    return res.end(bytes);
  }
  if (!p.startsWith('/api/')) return send(res, 404, fail('Not found'));
  const r = p.slice(4);
  const body = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : {};

  if (req.method === 'POST' && r === '/register') {
    const ipKey = `register:${clientIp(req)}`;
    const regLimit = limiter.check(ipKey, REGISTER_PER_IP);
    if (!regLimit.allowed) return tooMany(res, regLimit.retryAfter);
    limiter.hit(ipKey);
    const { name, email, phone, password } = body;
    if (!name || !email || !password) return send(res, 200, fail('Name, email and password are required'));
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return send(res, 200, fail('The email has already been taken.'));
    const salt = crypto.randomBytes(8).toString('hex');
    const info = db.prepare('INSERT INTO users(name,email,phone,pass,salt) VALUES(?,?,?,?,?)').run(name, email, phone || '', hash(password, salt), salt);
    const token = issueToken(Number(info.lastInsertRowid));
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
    return send(res, 200, ok(userJson(u, token), 'Registration done successfully'));
  }
  if (req.method === 'POST' && r === '/login') {
    const ip = clientIp(req);
    const key = `login:${ip}:${String(body.email || '').toLowerCase()}`;
    for (const [k, max] of [[key, LOGIN_PER_KEY], [`login-ip:${ip}`, LOGIN_PER_IP]]) {
      const limit = limiter.check(k, max);
      if (!limit.allowed) return tooMany(res, limit.retryAfter);
    }
    limiter.hit(key);
    limiter.hit(`login-ip:${ip}`);
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(body.email || '');
    if (!u || !passwordMatches(u, body.password)) return send(res, 200, fail('Invalid email or password'));
    limiter.reset(key);
    const token = issueToken(u.id);
    return send(res, 200, ok(userJson(u, token), 'Login done successfully'));
  }

  // public reads (the original API served these without a login too)
  const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const t = tok && db.prepare('SELECT user_id, issued_at FROM tokens WHERE token=?').get(tok);
  if (t && tokenExpired(t.issued_at)) db.prepare('DELETE FROM tokens WHERE token=?').run(tok);
  const uid = t && !tokenExpired(t.issued_at) ? t.user_id : null;
  const need = () => { if (!uid) { send(res, 401, fail('Unauthenticated')); return false; } return true; };

  if (req.method === 'GET' && r === '/home') {
    const banners = db.prepare('SELECT * FROM banners').all().map((b) => ({ id: b.id, image: `${base}/images/banner-${b.id}.jpg` }));
    const products = db.prepare('SELECT * FROM products ORDER BY id').all().map((x) => productJson(x, uid, base));
    return send(res, 200, ok({ banners, products, ad: '' }));
  }
  if (req.method === 'GET' && r === '/categories') {
    const cats = db.prepare('SELECT * FROM categories').all().map((c) => ({ id: c.id, name: c.name, image: `${base}/images/category-${c.id}.jpg` }));
    return send(res, 200, ok(page(cats)));
  }
  if (req.method === 'GET' && (m = r.match(/^\/categories\/(\d+)$/))) {
    const arr = db.prepare('SELECT * FROM products WHERE category_id=?').all(+m[1]).map((x) => productJson(x, uid, base));
    return send(res, 200, ok(page(arr)));
  }
  if (req.method === 'GET' && (m = r.match(/^\/products\/(\d+)$/))) {
    const pr = db.prepare('SELECT * FROM products WHERE id=?').get(+m[1]);
    return send(res, 200, pr ? ok(productJson(pr, uid, base)) : fail('Product not found'));
  }
  if (req.method === 'POST' && r === '/products/search') {
    const q = `%${String(body.text || '').toLowerCase()}%`;
    const arr = db.prepare('SELECT * FROM products WHERE lower(name) LIKE ? OR lower(description) LIKE ?').all(q, q).map((x) => productJson(x, uid, base));
    return send(res, 200, ok(page(arr)));
  }

  if (!need()) return;

  if (req.method === 'GET' && r === '/profile') return send(res, 200, ok(userJson(db.prepare('SELECT * FROM users WHERE id=?').get(uid), tok)));
  if (req.method === 'PUT' && r === '/update-profile') {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    const email = body.email || u.email;
    const taken = db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(email, uid);
    if (taken) return send(res, 200, fail('The email has already been taken.'));
    db.prepare('UPDATE users SET name=?, phone=?, email=? WHERE id=?').run(body.name || u.name, body.phone || u.phone, email, uid);
    return send(res, 200, ok(userJson(db.prepare('SELECT * FROM users WHERE id=?').get(uid), tok), 'Profile updated'));
  }
  if (req.method === 'POST' && r === '/logout') {
    db.prepare('DELETE FROM tokens WHERE token=?').run(tok);
    return send(res, 200, ok({ id: uid, token: tok }, 'Logged out successfully'));
  }
  if (req.method === 'GET' && r === '/notifications') return send(res, 200, ok(page([])));

  if (r === '/favorites') {
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT f.id fid, p.* FROM favorites f JOIN products p ON p.id=f.product_id WHERE f.user_id=? ORDER BY f.id').all(uid);
      return send(res, 200, ok(page(rows.map((x) => ({ id: x.fid, product: productJson(x, uid, base) })))));
    }
    if (req.method === 'POST') {
      const pr = db.prepare('SELECT * FROM products WHERE id=?').get(+body.product_id);
      if (!pr) return send(res, 200, fail('Product not found'));
      const ex = db.prepare('SELECT id FROM favorites WHERE user_id=? AND product_id=?').get(uid, pr.id);
      if (ex) { db.prepare('DELETE FROM favorites WHERE id=?').run(ex.id); return send(res, 200, ok({ id: ex.id, product: productJson(pr, uid, base) }, 'Removed successfully')); }
      const info = db.prepare('INSERT INTO favorites(user_id,product_id) VALUES(?,?)').run(uid, pr.id);
      return send(res, 200, ok({ id: Number(info.lastInsertRowid), product: productJson(pr, uid, base) }, 'Added successfully'));
    }
  }
  if (r === '/carts') {
    if (req.method === 'GET') return send(res, 200, ok(cartJson(uid, base)));
    if (req.method === 'POST') {
      const pr = db.prepare('SELECT * FROM products WHERE id=?').get(+body.product_id);
      if (!pr) return send(res, 200, fail('Product not found'));
      const ex = db.prepare('SELECT id FROM carts WHERE user_id=? AND product_id=?').get(uid, pr.id);
      if (ex) { db.prepare('DELETE FROM carts WHERE id=?').run(ex.id); return send(res, 200, ok({ id: ex.id, quantity: 0, product: productJson(pr, uid, base) }, 'Removed successfully')); }
      const info = db.prepare('INSERT INTO carts(user_id,product_id,quantity) VALUES(?,?,1)').run(uid, pr.id);
      return send(res, 200, ok({ id: Number(info.lastInsertRowid), quantity: 1, product: productJson(pr, uid, base) }, 'Added successfully'));
    }
  }
  if (req.method === 'PUT' && (m = r.match(/^\/carts\/(\d+)$/))) {
    // the original API takes the cart item id here
    const c = db.prepare('SELECT * FROM carts WHERE id=? AND user_id=?').get(+m[1], uid);
    if (!c) return send(res, 200, fail('Cart item not found'));
    const q = Math.max(1, parseInt(body.quantity, 10) || 1);
    db.prepare('UPDATE carts SET quantity=? WHERE id=?').run(q, c.id);
    return send(res, 200, ok({ cart: { id: c.id, quantity: q, product: productJson(db.prepare('SELECT * FROM products WHERE id=?').get(c.product_id), uid, base) }, sub_total: cartJson(uid, base).sub_total, total: cartJson(uid, base).total }, 'Cart updated'));
  }
  if (req.method === 'DELETE' && (m = r.match(/^\/carts\/(\d+)$/))) {
    db.prepare('DELETE FROM carts WHERE id=? AND user_id=?').run(+m[1], uid);
    return send(res, 200, ok(cartJson(uid, base), 'Deleted successfully'));
  }
  if (r === '/orders') {
    if (req.method === 'POST') {
      const cart = cartJson(uid, base);
      if (!cart.cart_items.length) return send(res, 200, fail('Cart is empty'));
      const vat = 0; const total = cart.total;
      const info = db.prepare("INSERT INTO orders(user_id,payment_method,cost,vat,discount,points,total,date) VALUES(?,?,?,?,0,0,?,?)").run(uid, body.payment_method || 1, cart.sub_total, vat, total, new Date().toISOString().slice(0, 10));
      db.prepare('DELETE FROM carts WHERE user_id=?').run(uid);
      return send(res, 200, ok({ payment_method: payName(body.payment_method || 1), cost: cart.sub_total, vat, discount: 0, points: 0, total, id: Number(info.lastInsertRowid) }, 'Order added successfully'));
    }
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(uid);
      return send(res, 200, ok(page(rows.map((o) => ({ id: o.id, total: o.total, date: o.date, status: o.status })))));
    }
  }
  if ((req.method === 'GET' || req.method === 'POST') && (m = r.match(/^\/orders\/(\d+)\/cancel$/))) {
    db.prepare("UPDATE orders SET status='Cancelled' WHERE id=? AND user_id=?").run(+m[1], uid);
    const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(+m[1], uid);
    if (!o) return send(res, 200, fail('Order not found'));
    return send(res, 200, ok({ id: o.id, cost: o.cost, vat: o.vat, discount: o.discount, points: o.points, total: o.total, payment_method: payName(o.payment_method), status: o.status }, 'Order cancelled'));
  }
  if (req.method === 'POST' && r === '/complaints') {
    const info = db.prepare('INSERT INTO complaints(user_id,name,phone,email,message) VALUES(?,?,?,?,?)').run(uid, body.name || '', body.phone || '', body.email || '', body.message || '');
    return send(res, 200, ok({ id: Number(info.lastInsertRowid), name: body.name, phone: body.phone, email: body.email, message: body.message }, 'Complaint sent'));
  }
  return send(res, 404, fail('Not found'));
}

const server = http.createServer((req, res) => {
  res.requestId = requestId(req);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (!LOG_REQUESTS) return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(JSON.stringify({
      level: 'info', msg: 'request', id: res.requestId, method: req.method,
      path: String(req.url || '').split('?')[0], status: res.statusCode, ms: Math.round(ms * 10) / 10,
    }));
  });
  route(req, res).catch((e) => { console.error(e); send(res, 500, fail('Server error')); });
});
if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log('shop-api on', process.env.PORT || 3000));
module.exports = server;
// exported for the tests
server.pruneUserTokens = pruneUserTokens;
server.MAX_TOKENS_PER_USER = MAX_TOKENS_PER_USER;
server.imageCache = imageCache;
