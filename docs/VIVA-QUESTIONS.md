# Viva / Interview Questions — Inventory Manager

Short, honest answers. Learn the idea, say it in your own words.

**1. What does your project do?**
It's an inventory management web app. Users register, add their products
with quantity/price/supplier, record stock in and out, see a full
movement history, and get low-stock alerts when quantity reaches the
reorder level. A dashboard shows totals and stock value.

**2. What is your tech stack?**
Node.js with Express for the backend REST API, SQLite for the database,
bcrypt for password hashing, JWT for authentication, and plain
HTML/CSS/JavaScript for a mobile-first frontend. Hosted on Render.

**3. Why Node.js/Express?**
JavaScript on both frontend and backend, huge ecosystem, and Express is
a minimal framework — routing and middleware are easy to understand and
explain. It's also fast enough for I/O-heavy CRUD apps like this.

**4. What is a REST API?**
An API style where resources (products, movements) are URLs and HTTP
methods express the action: GET to read, POST to create, PUT to update,
DELETE to remove. Responses are JSON. It's stateless — each request
carries its own auth token.

**5. How does authentication work in your project?**
On register, the password is hashed with bcrypt and only the hash is
stored. On login, bcrypt compares the password; if it matches, the
server signs a JWT containing the user ID and sends it as an httpOnly
cookie. Protected routes verify the JWT in middleware before running.

**6. What is bcrypt and why not store passwords directly?**
bcrypt is a one-way hashing algorithm designed for passwords, with a
random salt per password and adjustable cost. If the database leaks,
attackers get hashes, not passwords, and cracking them is deliberately
slow. Plain-text storage would expose every user's password instantly.

**7. What is a JWT?**
JSON Web Token — a compact, digitally signed token with three parts:
header, payload (e.g. user ID, expiry) and signature. The server
verifies the signature with a secret key, so it doesn't need to store
sessions. If anyone tampers with the payload, the signature breaks.

**8. Why an httpOnly cookie instead of localStorage?**
httpOnly cookies can't be read by JavaScript, so even if a page had an
XSS bug, the token couldn't be stolen. localStorage is readable by any
script on the page. The API also accepts Bearer tokens for non-browser
clients.

**9. What is middleware?**
A function that runs between the request arriving and the route handler
— it can inspect/modify the request or stop it. I use middleware for
JSON parsing, authentication (`requireAuth`), 404 handling and
centralized error handling.

**10. Describe your database schema.**
Three tables: `users` (id, name, unique email, password_hash),
`products` (id, user_id foreign key, name, sku, category, quantity,
price, supplier, reorder_level), and `movements` (id, product_id,
type, change, quantity_after, note, timestamp). One user has many
products; one product has many movements.

**11. What is a SKU and how do you handle duplicates?**
Stock Keeping Unit — the shop's own code for a product. SKUs must be
unique per user: the app checks before insert and the database has a
`UNIQUE(user_id, sku)` constraint as a safety net. Duplicate → HTTP 409
Conflict. Blank SKUs are allowed and stored as NULL so they don't clash.

**12. How does low-stock detection work?**
Each product has a reorder level. If `quantity <= reorder_level`, it's
low stock. The dashboard counts and lists those items, and the UI shows
a warning badge. It's computed from live data, so it's always current.

**13. Why record movements instead of just editing quantity?**
Auditability. With a movement log you can answer "why is stock 3?"
— opening 20, received 30, sold 47. Direct edits destroy that history.
It's how real inventory systems work.

**14. What is a database transaction and where do you use it?**
A transaction groups operations so they all succeed or all roll back.
When stock changes, I update the product quantity and insert the
movement row in one transaction — stock and history can never disagree,
even if the server crashes mid-write.

**15. How do you prevent stock going negative?**
The stock-out handler checks the resulting quantity before applying;
if it would go below zero it returns 400 with "Only X in stock". The
database also has `CHECK (quantity >= 0)` as a second line of defence.

**16. How do you keep users' data separate?**
Every product/movement query is scoped with the logged-in user's ID
(`WHERE id = ? AND user_id = ?`). Guessing another user's product ID
returns 404, not their data. I have an automated test proving this.

**17. Why SQLite instead of MySQL/MongoDB?**
SQLite is a full SQL database in one file — zero installation or cloud
credentials, ideal for a student project and free hosting. All SQL is
isolated in `src/db.js`, so switching to MySQL/Postgres/MongoDB later
only means rewriting that layer. For a multi-server production system
I'd move to Postgres.

**18. What validation do you do?**
Server-side validation of every field: required name, quantity/price
ranges, SKU format, email format, password length, movement type and
amount. Errors return per-field messages the UI displays. Client-side
checks exist too, but only for user experience — the server never
trusts the client.

**19. How does search/filter work?**
Query parameters (`?search=&category=&low_stock=1&sort=`) are turned
into a parameterized SQL `WHERE` clause — parameters are bound, not
string-concatenated, which prevents SQL injection. Sorting options are
whitelisted.

**20. What is SQL injection and how do you prevent it?**
An attack where user input is crafted to change the SQL query itself
(e.g. `' OR 1=1 --`). I use prepared statements with `?` placeholders
everywhere, so input is always treated as data, never as SQL code.

**21. How did you test the project?**
10 automated integration tests using Node's built-in test runner: they
start the real app with an in-memory database and test health, demo
seed, registration validation, duplicate email/SKU, wrong password,
unauthorized access, CRUD, search/filter, stock in/out/adjust,
insufficient stock, dashboard math, cross-user isolation, and the
cookie session. All pass with `npm test`.

**22. How is it deployed?**
On Render using a `render.yaml` Blueprint: build with
`npm install --omit=dev`, start with `npm start`, health check on
`/api/health`, JWT secret auto-generated, server binds `0.0.0.0:$PORT`.
Free tier sleeps when idle and the SQLite file resets on restart, with
the demo account re-seeded automatically.

**23. What are the limitations / future improvements?**
Barcode scanning, product images, supplier purchase orders, role-based
access (admin/staff), email alerts for low stock, export to CSV/PDF,
and moving to Postgres with a persistent disk for production data.
Also refresh-token rotation for longer sessions.

**24. What did you learn from this project?**
How a full-stack app fits together — REST design, authentication with
hashing and JWT, relational schema design with foreign keys,
transactions, input validation, automated testing, and deploying to a
cloud host with environment-based configuration.

## Quick-fire definitions

| Term | One-line meaning |
|---|---|
| CRUD | Create, Read, Update, Delete |
| Hashing | One-way scramble; can't be reversed to the original |
| Salt | Random data added before hashing so identical passwords differ |
| Middleware | Code that runs before the route handler |
| Foreign key | Column linking a row to another table's row |
| Transaction | All-or-nothing group of database writes |
| Prepared statement | SQL with placeholders; input bound safely as data |
| Stateless | Server keeps no session; each request proves identity |
| Reorder level | Quantity threshold that triggers a low-stock alert |
| Health check | Endpoint the host pings to confirm the app is alive |
