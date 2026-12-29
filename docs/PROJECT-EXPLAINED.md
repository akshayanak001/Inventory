# Inventory Manager — Project Explained (plain English)

Read this before your viva. If you understand this page, you can explain
the whole project in your own words.

## What the project does (one paragraph for your report)

Inventory Manager is a web application that helps a shop or store keep
track of its stock. Each user creates an account and manages their own
product list — name, SKU code, category, quantity, price, supplier and a
reorder level. Whenever stock arrives or is sold, the user records a
"stock in" or "stock out" movement, and the system keeps a complete
history of every change. When a product's quantity falls to or below its
reorder level, the system automatically flags it as low stock so the
owner knows to reorder in time. A dashboard shows total products, units
in stock, total stock value and recent activity.

## Architecture

```
┌─────────────┐   HTTP/JSON    ┌──────────────────┐   SQL    ┌──────────┐
│  Browser UI │ ─────────────▶ │  Express server  │ ───────▶ │  SQLite  │
│ (public/)   │ ◀───────────── │  (src/routes.js) │ ◀─────── │ database │
└─────────────┘                └──────────────────┘          └──────────┘
   HTML/CSS/JS                  REST API + auth             users,
   mobile-first                 + validation                products,
                                                            movements
```

- **Frontend** (`public/`): plain HTML/CSS/JavaScript. It never touches
  the database — it only calls the API with `fetch()`.
- **Backend** (`src/`): Express REST API. Checks who you are (auth),
  checks your input is valid (validation), then reads/writes data.
- **Database**: SQLite file with three tables (below). All SQL is in
  `src/db.js`, so the database can be swapped later without touching
  the rest of the code.

## The three tables

| Table | Holds | Key fields |
|---|---|---|
| `users` | accounts | name, email (unique), password_hash |
| `products` | stock items | user_id (owner), name, sku, category, quantity, price, supplier, reorder_level |
| `movements` | stock history | product_id, type (in/out/adjust), change (+/-), quantity_after, note, time |

Relationships: one user → many products; one product → many movements.
`user_id` on every product is what keeps each user's inventory private.

## How the important flows work

### Register / login
1. User submits email + password.
2. Server **hashes** the password with bcrypt (one-way + random salt)
   and stores only the hash — never the real password.
3. On login, bcrypt compares the entered password against the hash.
4. If correct, the server issues a **JWT** (a signed token proving who
   you are) and sets it as an **httpOnly cookie** — JavaScript in the
   page cannot read it, which protects against XSS token theft.
5. Protected routes run the `requireAuth` middleware first: no valid
   token → `401 Unauthorized`.

### Add a product
The form data is validated on the server (name required, quantity/price
must be ≥ 0, SKU format checked, SKU must be unique for that user).
The product is saved, and its opening quantity is written as the first
movement ("Opening stock") so history starts complete.

### Stock in / out / adjust
Quantity is **never edited directly**. Every change is a movement:
- **in** — goods received: quantity increases
- **out** — goods sold/removed: quantity decreases (rejected if it
  would go below zero — "Only 3 in stock")
- **adjust** — stock-take correction: set the exact counted quantity

The quantity update and the history row are written in one **database
transaction** — either both happen or neither, so stock and history can
never disagree.

### Low-stock alert
One simple rule everywhere: **`quantity <= reorder_level`** means low
stock. The dashboard counts them, the banner names them, and the
product card shows a LOW STOCK / OUT OF STOCK badge.

### Dashboard numbers
Computed with SQL aggregates: `COUNT(*)` products, `SUM(quantity)`
units, `SUM(quantity * price)` stock value, and a `CASE WHEN` count of
low-stock items.

## Why these choices?

- **Express**: small, standard Node.js web framework; the whole API is
  readable in one file (`src/routes.js`).
- **bcrypt**: industry-standard password hashing; slow on purpose, which
  makes brute-force attacks expensive.
- **JWT + httpOnly cookie**: stateless auth (server stores no sessions),
  and the cookie flag keeps the token away from page scripts.
- **SQLite**: a real SQL database in a single file — zero setup, no
  cloud account, perfect for a student project and free hosting. The
  data layer is isolated, so moving to MySQL/Postgres/MongoDB later
  means rewriting only `src/db.js`.
- **No frontend framework**: the UI is small enough for plain JS, loads
  instantly, and has no build step — easier to explain and deploy.
- **Tests**: 10 automated integration tests (`npm test`) prove auth,
  CRUD, stock logic, low-stock rule and user isolation actually work.

## Security points worth mentioning

- Passwords never stored in plain text (bcrypt + salt).
- Login error is identical for "email not found" and "wrong password"
  (doesn't reveal which emails are registered).
- Every product query includes `AND user_id = ?` — even guessing
  another product's ID returns 404.
- All input validated server-side; the browser checks are only for UX.
- Stock can't go negative; SKU uniqueness enforced in app + database.
