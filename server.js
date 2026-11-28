const http = require('node:http');
const crypto = require('node:crypto');
const db = require('./db');

const ok = (data, message = null) => ({ status: true, message, data });
const fail = (message) => ({ status: false, message, data: null });
const hash = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } });
  });
}
const svg = (label, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${color}"/><text x="200" y="210" font-family="sans-serif" font-size="30" fill="#fff" text-anchor="middle">${label.replace(/[<&>]/g, '')}</text></svg>`;

function productJson(p, uid, base) {
  const fav = uid ? !!db.prepare('SELECT 1 FROM favorites WHERE user_id=? AND product_id=?').get(uid, p.id) : false;
  const cart = uid ? !!db.prepare('SELECT 1 FROM carts WHERE user_id=? AND product_id=?').get(uid, p.id) : false;
  const discount = p.old_price > p.price ? Math.round(((p.old_price - p.price) / p.old_price) * 100) : 0;
  return { id: p.id, price: p.price, old_price: p.old_price, discount, image: `${base}/images/product/${p.id}.svg`, name: p.name, description: p.description, images: [`${base}/images/product/${p.id}.svg`], in_favorites: fav, in_cart: cart };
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
  if ((m = p.match(/^\/images\/product\/(\d+)\.svg$/))) {
    const pr = db.prepare('SELECT * FROM products WHERE id=?').get(+m[1]);
    return send(res, 200, svg(pr ? pr.name : 'Item', pr ? pr.color : '#888'), 'image/svg+xml');
  }
  if ((m = p.match(/^\/images\/banner\/(\d+)\.svg$/))) {
    const b = db.prepare('SELECT * FROM banners WHERE id=?').get(+m[1]);
    return send(res, 200, svg(b ? b.title : 'Banner', b ? b.color : '#888'), 'image/svg+xml');
  }
  if ((m = p.match(/^\/images\/category\/(\d+)\.svg$/))) {
    const c = db.prepare('SELECT * FROM categories WHERE id=?').get(+m[1]);
    return send(res, 200, svg(c ? c.name : 'Category', '#495057'), 'image/svg+xml');
  }
  if (!p.startsWith('/api/')) return send(res, 404, fail('Not found'));
  const r = p.slice(4);
  const body = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : {};

  if (req.method === 'POST' && r === '/register') {
    const { name, email, phone, password } = body;
    if (!name || !email || !password) return send(res, 200, fail('Name, email and password are required'));
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return send(res, 200, fail('The email has already been taken.'));
    const salt = crypto.randomBytes(8).toString('hex');
    const info = db.prepare('INSERT INTO users(name,email,phone,pass,salt) VALUES(?,?,?,?,?)').run(name, email, phone || '', hash(password, salt), salt);
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO tokens VALUES(?,?)').run(token, Number(info.lastInsertRowid));
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
    return send(res, 200, ok(userJson(u, token), 'Registration done successfully'));
  }
  if (req.method === 'POST' && r === '/login') {
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(body.email || '');
    if (!u || hash(body.password || '', u.salt) !== u.pass) return send(res, 200, fail('Invalid email or password'));
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO tokens VALUES(?,?)').run(token, u.id);
    return send(res, 200, ok(userJson(u, token), 'Login done successfully'));
  }

  // public reads (the original API served these without a login too)
  const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const t = tok && db.prepare('SELECT user_id FROM tokens WHERE token=?').get(tok);
  const uid = t ? t.user_id : null;
  const need = () => { if (!uid) { send(res, 401, fail('Unauthenticated')); return false; } return true; };

  if (req.method === 'GET' && r === '/home') {
    const banners = db.prepare('SELECT * FROM banners').all().map((b) => ({ id: b.id, image: `${base}/images/banner/${b.id}.svg` }));
    const products = db.prepare('SELECT * FROM products ORDER BY id').all().map((x) => productJson(x, uid, base));
    return send(res, 200, ok({ banners, products, ad: '' }));
  }
  if (req.method === 'GET' && r === '/categories') {
    const cats = db.prepare('SELECT * FROM categories').all().map((c) => ({ id: c.id, name: c.name, image: `${base}/images/category/${c.id}.svg` }));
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
    db.prepare('UPDATE users SET name=?, phone=?, email=? WHERE id=?').run(body.name || u.name, body.phone || u.phone, body.email || u.email, uid);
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
      return send(res, 200, ok({ payment_method: body.payment_method || 1, cost: cart.sub_total, vat, discount: 0, points: 0, total, id: Number(info.lastInsertRowid) }, 'Order added successfully'));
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
    return send(res, 200, ok({ id: o.id, cost: o.cost, vat: o.vat, discount: o.discount, points: o.points, total: o.total, payment_method: o.payment_method, status: o.status }, 'Order cancelled'));
  }
  if (req.method === 'POST' && r === '/complaints') {
    const info = db.prepare('INSERT INTO complaints(user_id,name,phone,email,message) VALUES(?,?,?,?,?)').run(uid, body.name || '', body.phone || '', body.email || '', body.message || '');
    return send(res, 200, ok({ id: Number(info.lastInsertRowid), name: body.name, phone: body.phone, email: body.email, message: body.message }, 'Complaint sent'));
  }
  return send(res, 404, fail('Not found'));
}

const server = http.createServer((req, res) => route(req, res).catch((e) => { console.error(e); send(res, 500, fail('Server error')); }));
if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log('shop-api on', process.env.PORT || 3000));
module.exports = server;
