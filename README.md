# shop-api

Small Node + SQLite API that mimics the old student.valuxapps.com ShopApp responses, so the
e_commerce-app Flutter client only needs a new base URL.

- Zero dependencies. Needs Node >= 22.13 (uses built-in `node:sqlite`).
- Run: `npm start` (PORT, DB_PATH, PUBLIC_URL optional). Test: `npm test`.
- Seeds 5 categories, 3 banners, 12 products on first start. Images are real CC/public-domain photos in public/images, see CREDITS.md.
- Auth: `POST /api/register`, `POST /api/login` return `data.token`; send it raw in the `Authorization` header.
- Endpoints: home, categories, categories/:id, products/:id, products/search, favorites (GET/POST toggle),
  carts (GET/POST toggle), carts/:cartItemId (PUT/DELETE), orders (GET/POST), orders/:id/cancel,
  profile, update-profile, notifications, complaints, logout.

Use with the app: `flutter run --dart-define=API_BASE_URL=http://HOST:3000/api/`
