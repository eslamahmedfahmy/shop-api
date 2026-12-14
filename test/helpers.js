process.env.DB_PATH = ':memory:';
const server = require('../server');

async function start() {
  await new Promise((resolve) => server.listen(0, resolve));
  const root = `http://127.0.0.1:${server.address().port}`;
  const base = `${root}/api`;
  return { root, base, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function call(base, method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { code: res.status, headers: res.headers, body: json };
}

let seq = 0;
async function newUser(base, email) {
  const address = email || `user${++seq}.${Date.now()}@example.com`;
  const r = await call(base, 'POST', '/register', { name: 'T', email: address, phone: '1', password: 'pw123456' });
  if (!r.body || !r.body.status) throw new Error('register failed: ' + JSON.stringify(r.body));
  return { email: address, token: r.body.data.token, id: r.body.data.id };
}

module.exports = { start, call, newUser };
