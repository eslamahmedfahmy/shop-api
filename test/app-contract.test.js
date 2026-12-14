// The calls e_commerce-app (the Flutter client) makes, in the order it makes
// them, asserted against the exact fields its models read. If one of these
// fails, the app breaks even if the rest of the suite is green.
const test = require('node:test');
const assert = require('node:assert');
const { start, call } = require('./helpers');

let ctx;
test.before(async () => { ctx = await start(); });
test.after(async () => { await ctx.close(); });

const has = (obj, keys, label) => {
  for (const k of keys) assert.ok(Object.prototype.hasOwnProperty.call(obj, k), `${label} is missing "${k}"`);
};

test('the whole app flow keeps every field the client models read', async () => {
  // sign_up.dart / login_screen.dart -> auth.dart -> AuthModel
  const reg = await call(ctx.base, 'POST', '/register', { name: 'App User', email: 'app@example.com', phone: '0100', password: 'pw123456' });
  assert.strictEqual(reg.body.status, true);
  has(reg.body.data, ['id', 'name', 'email', 'phone', 'image', 'points', 'credit', 'token'], 'register data');

  const login = await call(ctx.base, 'POST', '/login', { email: 'app@example.com', password: 'pw123456' });
  assert.strictEqual(login.body.status, true);
  const token = login.body.data.token;

  // home_remote_data_source.dart -> BannerModel + ProductModel
  const home = await call(ctx.base, 'GET', '/home', undefined, token);
  assert.strictEqual(home.body.status, true);
  has(home.body.data, ['banners', 'products'], 'home data');
  has(home.body.data.banners[0], ['id', 'image'], 'banner');
  const product = home.body.data.products[0];
  has(product, ['id', 'price', 'old_price', 'discount', 'image', 'name', 'description', 'images', 'in_favorites', 'in_cart'], 'product');

  // categories -> CategoriesModel
  const cats = await call(ctx.base, 'GET', '/categories');
  has(cats.body.data, ['current_page', 'data'], 'categories data');
  has(cats.body.data.data[0], ['id', 'name', 'image'], 'category');

  // categories details -> ProductModel list
  const cat = await call(ctx.base, 'GET', '/categories/1', undefined, token);
  assert.ok(cat.body.data.data.length > 0);

  // product details -> ProductDetailsModel
  const details = await call(ctx.base, 'GET', `/products/${product.id}`, undefined, token);
  assert.strictEqual(details.body.status, true);
  has(details.body.data, ['id', 'name', 'description', 'price', 'old_price', 'images'], 'product details');

  // search -> ProductModel list
  const search = await call(ctx.base, 'POST', '/products/search', { text: 'watch' }, token);
  assert.ok(Array.isArray(search.body.data.data));

  // favorites: add -> AddFavoriteModel reads data.product
  const fav = await call(ctx.base, 'POST', '/favorites', { product_id: product.id }, token);
  assert.strictEqual(fav.body.status, true);
  has(fav.body.data.product, ['id', 'in_favorites'], 'favorite product');

  // favorites: list -> GetFavoriteModel reads data.data[].product
  const favList = await call(ctx.base, 'GET', '/favorites', undefined, token);
  has(favList.body.data.data[0], ['id', 'product'], 'favorite row');

  // cart: add -> AddCartModel reads data.product
  const addCart = await call(ctx.base, 'POST', '/carts', { product_id: product.id }, token);
  assert.strictEqual(addCart.body.status, true);
  has(addCart.body.data.product, ['id', 'in_cart'], 'cart product');

  // cart: get -> GetCartModel reads data.cart_items / sub_total / total
  const cart = await call(ctx.base, 'GET', '/carts', undefined, token);
  has(cart.body.data, ['cart_items', 'sub_total', 'total'], 'cart data');
  has(cart.body.data.cart_items[0], ['id', 'quantity', 'product'], 'cart item');

  // cart: update -> UpdateCartModel reads data.cart
  const updated = await call(ctx.base, 'PUT', `/carts/${cart.body.data.cart_items[0].id}`, { quantity: 2 }, token);
  has(updated.body.data, ['cart'], 'update cart data');
  has(updated.body.data.cart, ['id', 'quantity', 'product'], 'updated cart item');

  // order -> AddOrderModel reads data.payment_method / cost / vat / discount / points / total / id
  const order = await call(ctx.base, 'POST', '/orders', { address_id: 35, payment_method: 1, use_points: false }, token);
  assert.strictEqual(order.body.status, true);
  has(order.body.data, ['payment_method', 'cost', 'vat', 'discount', 'points', 'total', 'id'], 'order data');
  assert.strictEqual(typeof order.body.data.payment_method, 'string');

  // orders list -> GetOrderModel reads id / total / date / status
  const orders = await call(ctx.base, 'GET', '/orders', undefined, token);
  has(orders.body.data.data[0], ['id', 'total', 'date', 'status'], 'order row');

  // cancel -> reads status
  const cancel = await call(ctx.base, 'GET', `/orders/${order.body.data.id}/cancel`, undefined, token);
  has(cancel.body.data, ['status'], 'cancel data');

  // profile -> ProfileModel
  const profile = await call(ctx.base, 'GET', '/profile', undefined, token);
  has(profile.body.data, ['id', 'name', 'email', 'phone', 'image', 'points', 'credit'], 'profile data');

  // update profile -> ProfileModel
  const upd = await call(ctx.base, 'PUT', '/update-profile', { name: 'App User 2', phone: '0101', email: 'app@example.com' }, token);
  assert.strictEqual(upd.body.status, true);
  has(upd.body.data, ['id', 'name', 'email', 'phone'], 'updated profile');

  // notifications -> NotificationModel list inside data.data
  const notes = await call(ctx.base, 'GET', '/notifications', undefined, token);
  assert.ok(Array.isArray(notes.body.data.data));

  // complaint -> reads id / message fields back
  const complaint = await call(ctx.base, 'POST', '/complaints', { name: 'A', phone: '1', email: 'a@e.com', message: 'hi' }, token);
  assert.strictEqual(complaint.body.status, true);
  has(complaint.body.data, ['id'], 'complaint data');

  // logout -> LogOutModel reads data.id and data.token
  const out = await call(ctx.base, 'POST', '/logout', undefined, token);
  assert.strictEqual(out.body.status, true);
  has(out.body.data, ['id', 'token'], 'logout data');
});

test('the error envelope the client parses on failure is unchanged', async () => {
  const bad = await call(ctx.base, 'POST', '/login', { email: 'app@example.com', password: 'wrong' });
  assert.strictEqual(bad.code, 200);
  has(bad.body, ['status', 'message', 'data'], 'error envelope');
  assert.strictEqual(bad.body.status, false);
  const unauth = await call(ctx.base, 'GET', '/profile');
  assert.strictEqual(unauth.code, 401);
  has(unauth.body, ['status', 'message', 'data'], '401 envelope');
});
