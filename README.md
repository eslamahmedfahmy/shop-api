# shop-api

A small Node.js + SQLite backend for the [e_commerce-app](https://github.com/eslamahmedfahmy/e_commerce-app) Flutter client.
It mimics the response shapes of the old `student.valuxapps.com` ShopApp API, so the app only needs a new base URL.

- Zero dependencies. Needs **Node 22.13 or newer** (uses the built-in `node:sqlite`).
- Seeds 5 categories, 3 banners and 12 products on first start.
- Product, category and banner photos are served by the API itself (see [CREDITS.md](CREDITS.md)).

Companion Flutter app: [eslamahmedfahmy/e_commerce-app](https://github.com/eslamahmedfahmy/e_commerce-app)

Live demo (free tier, see caveats below): https://shop-api-rtk0.onrender.com/

## Quick start

```bash
git clone https://github.com/eslamahmedfahmy/shop-api
cd shop-api
npm start          # http://localhost:3000
npm test           # end-to-end API test, uses an in-memory database
```

| Env var | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data.sqlite` | SQLite file (`:memory:` for tests) |
| `PUBLIC_URL` | from request host | Base used for image URLs in responses |

To reset the data, stop the server and delete `data.sqlite`. Products are reseeded on the next start.

## Verification

Checked locally on Node 22.23.5:

- `npm test` runs the suite in `test/` with the Node test runner: **54 tests, all passing**. They cover
  auth (register, duplicate email, login, 401s, logout), the catalog (home, categories, product details,
  search, unknown routes), the images route, favorites, the cart (toggle, totals, quantity, delete),
  orders (create, empty cart, cancel), profile and update-profile (including the duplicate-email case),
  notifications, complaints, the rate limiter, the token lifecycle (issue, replace, expire, prune), the
  per-user token cap, timing-safe password checks (right, wrong, wrong length, unknown email), `/health`,
  the request id on every response, and the image cache.
- `test/app-contract.test.js` replays the calls the Flutter client makes, in the order it makes them, and
  asserts every field its models read. If a response shape changes in a way the app would notice, that test
  fails before the app does.
- `node --check` on `server.js`, `db.js`, `rate_limit.js` and every test file: no syntax errors.
- The live demo at `https://shop-api-rtk0.onrender.com/` answered today (its normal JSON 404 on `/api/`).

Not checked: a run against the hosted demo after the free tier wakes, and the Render deploy. The workflow in
`.github/workflows/ci.yml` runs `npm test` on Node 22 on the next push.

## Use with the Flutter app

The app reads its base URL from a compile-time define. Keep the trailing slash.

```bash
# local server (Android emulator: use http://10.0.2.2:3000/api/)
flutter run --dart-define=API_BASE_URL=http://localhost:3000/api/
# hosted demo
flutter run --dart-define=API_BASE_URL=https://shop-api-rtk0.onrender.com/api/
```

## Response format

Every JSON response is `{ "status": true|false, "message": string|null, "data": ... }`.
Send the token from `login`/`register` **as is** in the `Authorization` header (no `Bearer` prefix needed).
Lists are wrapped like the original API: `data.data` is the array (categories, search, favorites, orders, notifications).
Errors such as a bad login return HTTP 200 with `status: false`. A missing or invalid token on a protected route returns HTTP 401.

## Endpoints

Base path: `/api`. "Auth" means the `Authorization` header is required. `/health` also answers outside the
`/api` prefix, because that is where uptime checks look for it.

| Method | Path | Auth | Body | Result |
|---|---|---|---|---|
| POST | `/register` | no | `name, email, phone, password` | user + `token` |
| POST | `/login` | no | `email, password` | user + `token` |
| GET | `/home` | optional | | `data.banners`, `data.products` |
| GET | `/categories` | no | | `data.data` categories |
| GET | `/categories/:id` | optional | | `data.data` products in the category |
| GET | `/products/:id` | optional | | product details with `images` |
| POST | `/products/search` | optional | `text` | `data.data` matching products |
| GET | `/favorites` | yes | | `data.data` of `{id, product}` |
| POST | `/favorites` | yes | `product_id` | toggles a favorite |
| GET | `/carts` | yes | | `cart_items`, `sub_total`, `total` |
| POST | `/carts` | yes | `product_id` | toggles an item in the cart |
| PUT | `/carts/:cartItemId` | yes | `quantity` | updates quantity (id is the cart item id) |
| DELETE | `/carts/:cartItemId` | yes | | removes the item |
| GET | `/orders` | yes | | `data.data` orders |
| POST | `/orders` | yes | `address_id, payment_method, use_points` | creates an order from the cart and empties it |
| GET | `/orders/:id/cancel` | yes | | cancels the order |
| GET | `/profile` | yes | | current user |
| PUT | `/update-profile` | yes | `name, phone, email` | updated user |
| GET | `/notifications` | yes | | empty list |
| POST | `/complaints` | yes | `name, phone, email, message` | stores the complaint |
| POST | `/logout` | yes | | invalidates the token |
| GET | `/health` | no | | `status`, `db`, `uptime_seconds`, `time` (503 if the database fails) |

`payment_method` is `1` (Cash) or `2` (Online payment, no real payment is made); responses return it as a string.
Prices have no tax, and no payments are processed. This is a demo backend.

## Examples

One request and one (trimmed) response per endpoint. `$T` is the token from `login`. The full schemas
are in [openapi.yaml](openapi.yaml).

| Endpoint | Request | Response |
|---|---|---|
| `POST /register` | `{"name":"Demo","email":"demo@example.com","phone":"0100","password":"pw123456"}` | `{"status":true,"message":"Registration done successfully","data":{"id":1,"name":"Demo","email":"demo@example.com","phone":"0100","image":"https://ui-avatars.com/api/?name=Demo","points":0,"credit":0,"token":"3c7c…"}}` |
| `POST /login` | `{"email":"demo@example.com","password":"pw123456"}` | `{"status":true,"message":"Login done successfully","data":{"id":1,…,"token":"3c7c…"}}` — wrong password: `{"status":false,"message":"Invalid email or password","data":null}` |
| `POST /logout` | `Authorization: $T` | `{"status":true,"message":"Logged out successfully","data":{"id":1,"token":"3c7c…"}}` |
| `GET /home` | `Authorization: $T` (optional) | `{"status":true,"message":null,"data":{"banners":[{"id":1,"image":"…/images/banner-1.jpg"}],"products":[{"id":1,"price":1200,"old_price":1500,"discount":20,"image":"…/images/product-1.jpg","name":"Wireless Headphones","description":"…","images":["…/images/product-1.jpg"],"in_favorites":false,"in_cart":false}],"ad":""}}` |
| `GET /categories` | – | `{"status":true,"message":null,"data":{"current_page":1,"data":[{"id":1,"name":"Electronics","image":"…/images/category-1.jpg"}],"per_page":100,"total":5}}` |
| `GET /categories/1` | – | `{"status":true,"message":null,"data":{"current_page":1,"data":[{"id":1,"name":"Wireless Headphones","price":1200,…}],"total":4}}` |
| `GET /products/2` | – | `{"status":true,"message":null,"data":{"id":2,"name":"Smart Watch","price":2500,"old_price":3000,"discount":17,"images":["…/images/product-2.jpg"],"in_favorites":false,"in_cart":false}}` — unknown id: `{"status":false,"message":"Product not found","data":null}` |
| `POST /products/search` | `{"text":"lamp"}` | `{"status":true,"message":null,"data":{"current_page":1,"data":[{"id":8,"name":"Desk Lamp","price":350},{"id":9,"name":"Floor Lamp","price":800}],"total":2}}` |
| `GET /favorites` | `Authorization: $T` | `{"status":true,"message":null,"data":{"data":[{"id":1,"product":{"id":1,"name":"Wireless Headphones","in_favorites":true}}],"total":1}}` |
| `POST /favorites` | `{"product_id":1}` + `$T` | `{"status":true,"message":"Added successfully","data":{"id":1,"product":{"id":1,"in_favorites":true}}}` (same call again removes it) |
| `GET /carts` | `Authorization: $T` | `{"status":true,"message":null,"data":{"cart_items":[{"id":1,"quantity":2,"product":{"id":1,…}}],"sub_total":2400,"total":2400}}` |
| `POST /carts` | `{"product_id":1}` + `$T` | `{"status":true,"message":"Added successfully","data":{"id":1,"quantity":1,"product":{"id":1,"in_cart":true}}}` (again toggles it off) |
| `PUT /carts/1` | `{"quantity":3}` + `$T` | `{"status":true,"message":"Cart updated","data":{"cart":{"id":1,"quantity":3,"product":{"id":1,…}},"sub_total":3600,"total":3600}}` |
| `DELETE /carts/1` | `Authorization: $T` | `{"status":true,"message":"Deleted successfully","data":{"cart_items":[],"sub_total":0,"total":0}}` |
| `POST /orders` | `{"address_id":35,"payment_method":1,"use_points":false}` + `$T` | `{"status":true,"message":"Order added successfully","data":{"payment_method":"Cash","cost":1450,"vat":0,"discount":0,"points":0,"total":1450,"id":1}}` — empty cart: `{"status":false,"message":"Cart is empty","data":null}` |
| `GET /orders` | `Authorization: $T` | `{"status":true,"message":null,"data":{"data":[{"id":1,"total":1450,"date":"2026-12-14","status":"New"}],"total":1}}` |
| `GET /orders/1/cancel` | `Authorization: $T` | `{"status":true,"message":"Order cancelled","data":{"id":1,"cost":1450,"vat":0,"discount":0,"points":0,"total":1450,"payment_method":"Cash","status":"Cancelled"}}` |
| `GET /profile` | `Authorization: $T` | `{"status":true,"message":null,"data":{"id":1,"name":"Demo","email":"demo@example.com","phone":"0100","image":"…","points":0,"credit":0}}` |
| `PUT /update-profile` | `{"name":"Demo 2","phone":"0101","email":"demo@example.com"}` + `$T` | `{"status":true,"message":"Profile updated","data":{"id":1,"name":"Demo 2",…}}` — email owned by someone else: `{"status":false,"message":"The email has already been taken.","data":null}` |
| `GET /notifications` | `Authorization: $T` | `{"status":true,"message":null,"data":{"data":[],"total":0}}` |
| `POST /complaints` | `{"name":"A","phone":"1","email":"a@example.com","message":"Late delivery"}` + `$T` | `{"status":true,"message":"Complaint sent","data":{"id":1,"name":"A","phone":"1","email":"a@example.com","message":"Late delivery"}}` |

## Sessions and rate limits

- **Tokens.** A sign-in issues one token and replaces the user's previous one, so a user has a single live
  session at a time. Tokens carry an issue date and expire after **90 days** (`TOKEN_TTL_DAYS` overrides it).
  An expired token answers 401 like any unknown token and its row is deleted on use. Rows created before the
  column existed are accepted until they are replaced.
- **Token cap.** However tokens are created, no user can hold more than **5** live rows
  (`MAX_TOKENS_PER_USER` overrides it). Sign-in replaces rather than adds, so a real user stays at one; the cap
  and the expired-row prune run on every issue, so the table cannot grow per user.
- **Passwords.** Stored as `scrypt(password, salt)` and compared with `crypto.timingSafeEqual`, so a wrong
  password costs the same work whether it differs in the first character or the last. A wrong-length input is
  rejected before the comparison, because `timingSafeEqual` throws on unequal buffers.
- **Rate limits.** In memory, per process: 10 failed sign-ins per address+email, 50 sign-ins per address, and
  20 registrations per address, all inside a 15 minute window. Exceeding one answers **429** with `Retry-After`
  and the usual `{"status":false,…}` body. A successful sign-in clears that address+email counter. The counters
  reset when the process restarts, which is fine for the single free-tier instance.
- Both are sized so normal use never notices them: a person mistyping a password a few times, or signing in
  again after a restart, stays well under every limit.

## Images and credits

Photos live in `public/images/` as `product-N.jpg`, `category-N.jpg` and `banner-N.jpg`, and are served at `/images/<name>.jpg`.
They come from Wikimedia Commons under CC0, public domain, CC BY or CC BY-SA licenses. File, author, license and source page for each photo
are in [CREDITS.md](CREDITS.md). Keep that file if you reuse the images.

![All 20 seed images](docs/images-contact-sheet.jpg)

## Request ids and logging

Every request gets a correlation id: the `X-Request-Id` header if the caller sends one that looks like an id
(`[A-Za-z0-9._-]{1,100}`), otherwise a fresh UUID. It comes back on the response and on every log line, so one
request can be followed from a client report to the server log. Each finished request logs one JSON line:

```json
{"level":"info","msg":"request","id":"8d1f...","method":"GET","path":"/api/home","status":200,"ms":1.2}
```

`LOG_REQUESTS=0` turns the per-request log off. Errors are still logged.

## Image caching

Product, category and banner photos are read from `public/images/` once and kept in memory
(`IMAGE_CACHE_LIMIT`, default 64 entries). A cached entry is reused only while the file's size and modification
time are unchanged, so replacing a photo on disk takes effect without a restart. Responses still carry
`Cache-Control: public, max-age=86400`, so a browser does not ask again either.

## Known limits: CORS and headers

Two things are deliberately left as they are, because changing them would change behaviour the Flutter client
relies on today:

- **CORS is wide open.** Every response sends `Access-Control-Allow-Origin: *` and
  `Access-Control-Allow-Headers: *`, so any web page can call the API from a browser. That is what makes the
  hosted demo usable from a Flutter web build on any origin. Narrowing it to specific origins needs the app's
  real origins in a list, which is a deployment decision, not a code fix.
- **No security headers.** There is no `Strict-Transport-Security`, `X-Content-Type-Options`,
  `X-Frame-Options` or CSP, and no request body size limit beyond the 1 MB read guard. The API returns JSON and
  images only, serves no HTML, and sets no cookies, so most of those headers buy little here, but a production
  deployment behind a real domain should add them at the proxy.

Also not present: refresh tokens, password reset, email verification, and any per-user audit log. This is a
demo backend for one client app, not a payment system; `payment_method: 2` records a choice and charges nothing.

## Deploy on Render (free)

The repo has a `render.yaml` Blueprint (free plan, Node 22).

1. Push the repo to GitHub.
2. In Render: **New > Blueprint**, pick the repo, deploy.
3. Open the `onrender.com` URL and check that `/` returns `{"status":true,"message":"shop-api running"}`.
4. Use `https://<your-service>.onrender.com/api/` as `API_BASE_URL` in the app.

Free-tier caveats:

- The service sleeps after about 15 minutes without traffic. The first request after that can take 30 to 60 seconds.
- The disk is not persistent. Accounts, favorites, carts and orders are wiped on every restart or redeploy. Products reseed automatically.
- For persistent data you need a paid disk or a different database.

## Project layout

```
server.js        HTTP server and all routes
db.js            SQLite schema and seed data
test/            the test suite (npm test)
rate_limit.js    in-memory limiter for login and register
openapi.yaml     OpenAPI 3 description of every endpoint
public/images/   seed photos
CREDITS.md       image licenses and sources
render.yaml      Render Blueprint (free plan)
```
