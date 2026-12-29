# 📦 Inventory Manager

A complete inventory management web app: user accounts, per-user product
catalogue, stock in/out tracking with a full movement history, and
automatic low-stock alerts — with a mobile-first UI that works from any phone.

**Live demo:** _deploy link goes here after Render setup (see below)_
**Demo login:** `demo@inventory.app` / `demo1234` (or tap "Try the demo")

## Features

- 🔐 **Accounts** — register/login/logout, passwords hashed with **bcrypt**,
  sessions via **JWT** (httpOnly cookie for the web UI, Bearer token for API clients)
- 📦 **Product CRUD** — name, SKU (unique per user), category, quantity,
  price, supplier, reorder level
- 🔁 **Stock movements** — stock in, stock out, and exact-count adjustment
  (stock-take), every change logged with note, timestamp and resulting level
- ⚠️ **Low-stock alerts** — items at/below reorder level are flagged on the
  dashboard, in the list, and in a warning banner
- 📊 **Dashboard** — total products, units in stock, total stock value,
  low-stock count, recent activity
- 🔍 **Search & filter** — by name/SKU/supplier, category, low-stock-only,
  sorted by newest/name/quantity/value
- 🛡️ **Ownership isolation** — every query is scoped to the logged-in user;
  nobody can see or modify another user's inventory
- ✅ **Validation** — server-side, with per-field error messages
- 📱 **Mobile-first UI** — dark theme, no frontend framework, served by Express

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js ≥ 22.5 |
| Backend | Express 4 (REST API) |
| Auth | bcryptjs (hashing) + jsonwebtoken (JWT) |
| Database | SQLite via built-in `node:sqlite` (zero setup) |
| Frontend | Plain HTML/CSS/JS served by Express |
| Tests | `node:test` integration tests (10 tests) |
| Hosting | Render (free tier, `render.yaml` included) |

## Run locally

```bash
git clone https://github.com/akshayanak001/Inventory.git
cd Inventory
npm install
npm start
# open http://localhost:3000  →  tap "Try the demo"
```

Run the tests:

```bash
npm test
```

Optional environment variables (see `.env.example`): `PORT`,
`JWT_SECRET`, `DB_PATH`, `SEED_DEMO` (`0` disables the demo account).

## Deploy to Render (free)

1. Push this repo to GitHub.
2. Render Dashboard → **New → Blueprint** → select this repo → **Apply**.
   `render.yaml` configures everything (Singapore region, `/api/health`
   health check, auto-generated `JWT_SECRET`).
3. Open the `*.onrender.com` URL Render gives you and paste it into the
   "Live demo" line at the top of this README.

Free-tier notes: the service sleeps after ~15 minutes idle (first load
takes up to a minute) and the SQLite file resets on restart — the demo
account and sample products are re-seeded automatically.

## API reference

All `/api/products`, `/api/movements` and `/api/dashboard` routes require
auth (cookie or `Authorization: Bearer <token>`).

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | `{name, email, password}` → `{user, token}` |
| POST | `/api/auth/login` | `{email, password}` → `{user, token}` |
| POST | `/api/auth/logout` | Clear session cookie |
| GET | `/api/auth/me` | Current user |
| GET | `/api/products?search=&category=&low_stock=1&sort=recent\|name\|quantity\|value` | List products + categories |
| POST | `/api/products` | Add product (opening quantity logged as first movement) |
| GET | `/api/products/:id` | One product |
| PUT | `/api/products/:id` | Edit details (quantity changes go through stock) |
| DELETE | `/api/products/:id` | Delete product + its history |
| POST | `/api/products/:id/stock` | `{type: "in"\|"out"\|"adjust", amount, note}` |
| GET | `/api/movements?product_id=&limit=` | Stock history, newest first |
| GET | `/api/dashboard` | Stats, low-stock items, recent movements |
| GET | `/api/health` | Uptime check (public) |

Product object: `id, name, sku, category, quantity, price, supplier,
reorder_level, low_stock, created_at, updated_at`.
**Low-stock rule:** `quantity <= reorder_level`.

## Project structure

```
server.js            entry point (binds 0.0.0.0:$PORT)
src/
  app.js             Express app factory (tests inject in-memory DB)
  routes.js          REST API endpoints
  db.js              all SQL + demo seed (swap DB here)
  auth.js            JWT issue/verify, cookie handling, requireAuth
  validate.js        input validation with per-field errors
  errors.js          ApiError + centralized error handler
public/              mobile-first UI (index.html, styles.css, app.js)
tests/app.test.js    10 integration tests
docs/                PROJECT-EXPLAINED.md, VIVA-QUESTIONS.md
```

> The original `inventory-management-frontend/` folder (an early
> Create-React-App skeleton) and `Inventory Management.pdf.docx` project
> document are preserved untouched for reference. The working app above
> supersedes the skeleton.

## Switching the database

All SQL is isolated in `src/db.js` behind `createStore()`. To use
MongoDB/Postgres in production, reimplement those store functions with
your driver of choice — routes, validation and UI stay unchanged.
SQLite was chosen so the app runs anywhere with zero credentials.

## Resume bullet points

- Built and deployed a full-stack **inventory management system**
  (Node.js, Express, SQLite) with JWT authentication, bcrypt password
  hashing, and per-user data isolation.
- Implemented **stock movement tracking** (in/out/adjustment) with a
  transactional audit history and automatic **low-stock alerts** based on
  per-product reorder levels.
- Designed a REST API with server-side validation and centralized error
  handling; covered auth, CRUD, stock logic and access control with
  **10 automated integration tests**.
- Shipped a mobile-first UI and one-click **Render deployment**
  (Blueprint/`render.yaml`) with health checks and environment-based config.
