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

- `npm test`: the end-to-end API test passes ("all tests passed").
- `node --check` on `server.js`, `db.js` and `test.js`: no syntax errors.
- The live demo at `https://shop-api-rtk0.onrender.com/` answered today (its normal JSON 404 on `/api/`, which is what that path returns without a route).

Not checked: a run against the hosted demo after the free tier wakes up, and the Render deploy itself. The workflow in `.github/workflows/ci.yml` runs `npm test` on Node 22 for the first time on the next push.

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

Base path: `/api`. "Auth" means the `Authorization` header is required.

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

`payment_method` is `1` (Cash) or `2` (Online payment, no real payment is made); responses return it as a string.
Prices have no tax, and no payments are processed. This is a demo backend.

## Images and credits

Photos live in `public/images/` as `product-N.jpg`, `category-N.jpg` and `banner-N.jpg`, and are served at `/images/<name>.jpg`.
They come from Wikimedia Commons under CC0, public domain, CC BY or CC BY-SA licenses. File, author, license and source page for each photo
are in [CREDITS.md](CREDITS.md). Keep that file if you reuse the images.

![All 20 seed images](docs/images-contact-sheet.jpg)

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
test.js          end-to-end API test (npm test)
public/images/   seed photos
CREDITS.md       image licenses and sources
render.yaml      Render Blueprint (free plan)
```
