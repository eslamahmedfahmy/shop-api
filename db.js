const { DatabaseSync } = require('node:sqlite');
const path = process.env.DB_PATH || path_default();
function path_default() { return require('node:path').join(__dirname, 'data.sqlite'); }
const db = new DatabaseSync(path);
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, phone TEXT, pass TEXT, salt TEXT, image TEXT DEFAULT '', points INTEGER DEFAULT 0, credit INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS tokens(token TEXT PRIMARY KEY, user_id INTEGER, issued_at TEXT);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE IF NOT EXISTS banners(id INTEGER PRIMARY KEY, title TEXT, color TEXT);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, category_id INTEGER, name TEXT, description TEXT, price REAL, old_price REAL, color TEXT);
CREATE TABLE IF NOT EXISTS favorites(id INTEGER PRIMARY KEY, user_id INTEGER, product_id INTEGER, UNIQUE(user_id,product_id));
CREATE TABLE IF NOT EXISTS carts(id INTEGER PRIMARY KEY, user_id INTEGER, product_id INTEGER, quantity INTEGER, UNIQUE(user_id,product_id));
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id INTEGER, payment_method INTEGER, cost REAL, vat REAL, discount REAL, points REAL, total REAL, status TEXT DEFAULT 'New', date TEXT);
CREATE TABLE IF NOT EXISTS complaints(id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, phone TEXT, email TEXT, message TEXT);
`);
// Older databases were created without issued_at; add it in place so an
// existing data.sqlite keeps working.
const tokenColumns = db.prepare('PRAGMA table_info(tokens)').all().map((c) => c.name);
if (!tokenColumns.includes('issued_at')) db.exec('ALTER TABLE tokens ADD COLUMN issued_at TEXT');

if (db.prepare('SELECT COUNT(*) c FROM categories').get().c === 0) {
  const cats = ['Electronics', 'Clothes', 'Sports', 'Lighting', 'Books'];
  cats.forEach((n, i) => db.prepare('INSERT INTO categories(id,name) VALUES(?,?)').run(i + 1, n));
  ['Big sale', 'New arrivals', 'Free shipping'].forEach((t, i) => db.prepare('INSERT INTO banners(id,title,color) VALUES(?,?,?)').run(i + 1, t, ['#0d6efd', '#e8590c', '#2f9e44'][i]));
  const items = [
    [1, 'Wireless Headphones', 'Over-ear Bluetooth headphones with 30 hour battery.', 1200, 1500],
    [1, 'Smart Watch', 'Fitness tracker with heart rate and sleep tracking.', 2500, 3000],
    [1, 'Laptop Stand', 'Adjustable aluminium stand for laptops up to 17 inch.', 450, 450],
    [2, 'Cotton T-Shirt', 'Soft 100% cotton t-shirt, regular fit.', 250, 300],
    [2, 'Denim Jacket', 'Classic denim jacket with brass buttons.', 900, 1100],
    [3, 'Yoga Mat', 'Non-slip 6mm mat with carry strap.', 300, 350],
    [3, 'Running Shoes', 'Lightweight running shoes with breathable mesh.', 1400, 1800],
    [4, 'Desk Lamp', 'LED desk lamp with three brightness levels.', 350, 400],
    [4, 'Floor Lamp', 'Tall floor lamp with warm light.', 800, 800],
    [5, 'The C Programming Language', 'The classic C book by Kernighan and Ritchie, 2nd edition.', 600, 650],
    [5, 'Natural Language Processing with Python', 'Analyzing text with the Natural Language Toolkit.', 500, 500],
    [1, 'Power Bank 20000mAh', 'Fast charging power bank with two USB ports.', 650, 800],
  ];
  const cols = ['#4263eb', '#f76707', '#37b24d', '#ae3ec9', '#1098ad', '#e03131'];
  items.forEach((p, i) => db.prepare('INSERT INTO products(id,category_id,name,description,price,old_price,color) VALUES(?,?,?,?,?,?,?)').run(i + 1, ...p.slice(0, 1), p[1], p[2], p[3], p[4], cols[i % cols.length]));
}
module.exports = db;
