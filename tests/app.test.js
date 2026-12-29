'use strict';
/** Integration tests: real Express app + in-memory SQLite, via fetch. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

let server; let base;
before(async () => {
  const app = createApp({ dbPath: ':memory:', seedDemoAccount: true });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function req(path, { method = 'GET', body, token, cookie } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})), headers: res.headers };
}

async function register(email) {
  const r = await req('/api/auth/register', {
    method: 'POST', body: { name: 'Test User', email, password: 'secret1' },
  });
  assert.equal(r.status, 201);
  return r.data.token;
}

test('health endpoint is public', async () => {
  const r = await req('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'ok');
});

test('demo account is seeded with products and low-stock items', async () => {
  const login = await req('/api/auth/login', {
    method: 'POST', body: { email: 'demo@inventory.app', password: 'demo1234' },
  });
  assert.equal(login.status, 200);
  const dash = await req('/api/dashboard', { token: login.data.token });
  assert.equal(dash.data.stats.total_products, 8);
  assert.ok(dash.data.stats.stock_value > 0);
  assert.equal(dash.data.stats.low_stock_count, 2); // keyboard 6<=8, pens 4<=10
  assert.equal(dash.data.low_stock.length, 2);
  assert.ok(dash.data.recent_movements.length > 0); // opening stock logged
});

test('registration validation, duplicate email, wrong password', async () => {
  const bad = await req('/api/auth/register', {
    method: 'POST', body: { name: 'X', email: 'nope', password: '123' },
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.details.email && bad.data.details.password);

  await register('dup@test.app');
  const dup = await req('/api/auth/register', {
    method: 'POST', body: { name: 'Other', email: 'dup@test.app', password: 'secret1' },
  });
  assert.equal(dup.status, 409);

  const wrong = await req('/api/auth/login', {
    method: 'POST', body: { email: 'dup@test.app', password: 'wrong-pass' },
  });
  assert.equal(wrong.status, 401);
});

test('protected routes reject missing/bad tokens', async () => {
  assert.equal((await req('/api/products')).status, 401);
  assert.equal((await req('/api/products', { token: 'garbage' })).status, 401);
  assert.equal((await req('/api/dashboard')).status, 401);
});

test('product CRUD, SKU uniqueness, search/filter, validation', async () => {
  const token = await register('crud@test.app');
  const created = await req('/api/products', {
    method: 'POST', token,
    body: { name: 'Monitor 24"', sku: 'elec-100', category: 'Electronics', quantity: 10, price: 12999, supplier: 'TechWorld', reorder_level: 3 },
  });
  assert.equal(created.status, 201);
  const id = created.data.product.id;
  assert.equal(created.data.product.sku, 'ELEC-100'); // normalized to upper case
  assert.equal(created.data.product.low_stock, false);

  const dupeSku = await req('/api/products', {
    method: 'POST', token, body: { name: 'Other', sku: 'ELEC-100', quantity: 1, price: 1 },
  });
  assert.equal(dupeSku.status, 409);

  const invalid = await req('/api/products', {
    method: 'POST', token, body: { name: '', quantity: -2, price: -5 },
  });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.data.details.name && invalid.data.details.quantity);

  // blank SKUs can repeat
  assert.equal((await req('/api/products', { method: 'POST', token, body: { name: 'No SKU A' } })).status, 201);
  assert.equal((await req('/api/products', { method: 'POST', token, body: { name: 'No SKU B' } })).status, 201);

  const search = await req('/api/products?search=monitor', { token });
  assert.equal(search.data.products.length, 1);
  const byCat = await req('/api/products?category=electronics', { token });
  assert.equal(byCat.data.products.length, 1);
  assert.deepEqual(byCat.data.categories, ['Electronics', 'General']);

  const edited = await req(`/api/products/${id}`, {
    method: 'PUT', token, body: { price: 11999, reorder_level: 12 },
  });
  assert.equal(edited.data.product.price, 11999);
  assert.equal(edited.data.product.quantity, 10); // quantity not edited via PUT
  assert.equal(edited.data.product.low_stock, true); // 10 <= 12 now

  const lowOnly = await req('/api/products?low_stock=1', { token });
  assert.ok(lowOnly.data.products.every((p) => p.low_stock));

  assert.equal((await req(`/api/products/${id}`, { method: 'DELETE', token })).status, 200);
  assert.equal((await req(`/api/products/${id}`, { token })).status, 404);
});

test('stock in/out/adjust with movement history and insufficient stock', async () => {
  const token = await register('stock@test.app');
  const { data } = await req('/api/products', {
    method: 'POST', token,
    body: { name: 'Rice 5kg', sku: 'GROC-1', category: 'Grocery', quantity: 20, price: 499, reorder_level: 5 },
  });
  const id = data.product.id;

  const stockIn = await req(`/api/products/${id}/stock`, {
    method: 'POST', token, body: { type: 'in', amount: 30, note: 'Supplier delivery' },
  });
  assert.equal(stockIn.status, 201);
  assert.equal(stockIn.data.product.quantity, 50);
  assert.equal(stockIn.data.movement.change, 30);
  assert.equal(stockIn.data.movement.quantity_after, 50);

  const stockOut = await req(`/api/products/${id}/stock`, {
    method: 'POST', token, body: { type: 'out', amount: 47, note: 'Bulk sale' },
  });
  assert.equal(stockOut.data.product.quantity, 3);
  assert.equal(stockOut.data.product.low_stock, true); // 3 <= 5

  const tooMuch = await req(`/api/products/${id}/stock`, {
    method: 'POST', token, body: { type: 'out', amount: 99 },
  });
  assert.equal(tooMuch.status, 400);
  assert.match(tooMuch.data.error, /Only 3 in stock/);

  const adjust = await req(`/api/products/${id}/stock`, {
    method: 'POST', token, body: { type: 'adjust', amount: 8, note: 'Stock-take correction' },
  });
  assert.equal(adjust.data.product.quantity, 8);
  assert.equal(adjust.data.movement.change, 5);

  const history = await req(`/api/movements?product_id=${id}`, { token });
  // opening 20, +30, -47, adjust +5 — newest first
  assert.deepEqual(history.data.movements.map((m) => m.change), [5, -47, 30, 20]);
  assert.equal(history.data.movements[0].product_name, 'Rice 5kg');

  const badMove = await req(`/api/products/${id}/stock`, {
    method: 'POST', token, body: { type: 'sideways', amount: 1 },
  });
  assert.equal(badMove.status, 400);
});

test('dashboard stats: value, units, low-stock count', async () => {
  const token = await register('stats@test.app');
  await req('/api/products', { method: 'POST', token, body: { name: 'A', quantity: 10, price: 100, reorder_level: 2 } });
  await req('/api/products', { method: 'POST', token, body: { name: 'B', quantity: 1, price: 50, reorder_level: 5 } });
  const dash = await req('/api/dashboard', { token });
  assert.equal(dash.data.stats.total_products, 2);
  assert.equal(dash.data.stats.total_units, 11);
  assert.equal(dash.data.stats.stock_value, 1050);
  assert.equal(dash.data.stats.low_stock_count, 1);
  assert.equal(dash.data.low_stock[0].name, 'B');
});

test('users cannot see or touch each other\'s inventory', async () => {
  const tokenA = await register('a@test.app');
  const tokenB = await register('b@test.app');
  const { data } = await req('/api/products', {
    method: 'POST', token: tokenA, body: { name: 'Secret Stock', quantity: 5, price: 10 },
  });
  const id = data.product.id;
  assert.equal((await req(`/api/products/${id}`, { token: tokenB })).status, 404);
  assert.equal((await req(`/api/products/${id}`, { method: 'PUT', token: tokenB, body: { name: 'Hacked' } })).status, 404);
  assert.equal((await req(`/api/products/${id}/stock`, { method: 'POST', token: tokenB, body: { type: 'out', amount: 5 } })).status, 404);
  assert.equal((await req(`/api/products/${id}`, { method: 'DELETE', token: tokenB })).status, 404);
  const listB = await req('/api/products', { token: tokenB });
  assert.equal(listB.data.products.length, 0);
  const movesB = await req('/api/movements', { token: tokenB });
  assert.equal(movesB.data.movements.length, 0);
});

test('cookie session works and logout clears it', async () => {
  const login = await req('/api/auth/login', {
    method: 'POST', body: { email: 'demo@inventory.app', password: 'demo1234' },
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, /^inventory_token=/);
  const me = await req('/api/auth/me', { cookie });
  assert.equal(me.data.user.email, 'demo@inventory.app');
  const out = await req('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie'), /inventory_token=;/);
});

test('unknown API route is JSON 404; homepage is served', async () => {
  assert.equal((await req('/api/nope')).status, 404);
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Inventory Manager/);
});
