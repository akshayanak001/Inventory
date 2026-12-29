'use strict';
/**
 * Database layer — all SQL lives in this file.
 *
 * Uses Node's built-in SQLite (node:sqlite, Node >= 22.5): zero setup,
 * no cloud credentials, works on any free-tier host. To move to
 * MongoDB/Postgres later, rewrite only the functions in createStore()
 * (see README "Switching the database").
 *
 * Tables:
 *   users      — one row per account (password stored only as bcrypt hash)
 *   products   — inventory items, each owned by one user (user_id)
 *   movements  — stock in/out history log, one row per adjustment
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const DEMO_EMAIL = 'demo@inventory.app';
const DEMO_PASSWORD = 'demo1234';

// Sample stock for the demo account. Two items are deliberately at/below
// their reorder level so the low-stock alert is visible immediately.
const SAMPLE_PRODUCTS = [
  { name: 'Wireless Mouse', sku: 'ELEC-001', category: 'Electronics', quantity: 48, price: 899, supplier: 'TechWorld Distributors', reorder_level: 10 },
  { name: 'Mechanical Keyboard', sku: 'ELEC-002', category: 'Electronics', quantity: 6, price: 3499, supplier: 'TechWorld Distributors', reorder_level: 8 },
  { name: 'USB-C Cable 1m', sku: 'ELEC-003', category: 'Electronics', quantity: 120, price: 299, supplier: 'CableHub', reorder_level: 25 },
  { name: 'A4 Notebook (Pack of 5)', sku: 'STAT-001', category: 'Stationery', quantity: 85, price: 249, supplier: 'PaperTrail Co.', reorder_level: 20 },
  { name: 'Ballpoint Pen (Box of 50)', sku: 'STAT-002', category: 'Stationery', quantity: 4, price: 399, supplier: 'PaperTrail Co.', reorder_level: 10 },
  { name: 'Office Chair', sku: 'FURN-001', category: 'Furniture', quantity: 12, price: 7499, supplier: 'ComfortSeat Ltd.', reorder_level: 3 },
  { name: 'Standing Desk', sku: 'FURN-002', category: 'Furniture', quantity: 5, price: 18999, supplier: 'ComfortSeat Ltd.', reorder_level: 2 },
  { name: 'Hand Sanitizer 500ml', sku: 'HYGN-001', category: 'Hygiene', quantity: 60, price: 179, supplier: 'CleanPlus', reorder_level: 15 },
];

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sku TEXT,  -- NULL when not provided, so UNIQUE ignores blanks
      category TEXT NOT NULL DEFAULT 'General',
      quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
      price REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
      supplier TEXT NOT NULL DEFAULT '',
      reorder_level INTEGER NOT NULL DEFAULT 5 CHECK (reorder_level >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, sku)  -- SKUs are unique per user (empty SKU handled in app code)
    );
    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('in', 'out', 'adjust')),
      change INTEGER NOT NULL,          -- signed: +10 received, -3 sold
      quantity_after INTEGER NOT NULL,  -- stock level right after this movement
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
    CREATE INDEX IF NOT EXISTS idx_movements_user ON movements(user_id, id DESC);
  `);
  return db;
}

// Add a computed low_stock flag so API/UI never re-derive the rule.
function decorate(product) {
  if (!product) return null;
  return { ...product, sku: product.sku || '', low_stock: product.quantity <= product.reorder_level };
}

function createStore(db) {
  const stmts = {
    insertUser: db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?'),
    insertProduct: db.prepare(`INSERT INTO products
      (user_id, name, sku, category, quantity, price, supplier, reorder_level)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    productById: db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?'),
    productBySku: db.prepare('SELECT * FROM products WHERE user_id = ? AND sku = ? COLLATE NOCASE'),
    updateProduct: db.prepare(`UPDATE products SET name = ?, sku = ?, category = ?,
      price = ?, supplier = ?, reorder_level = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?`),
    setQuantity: db.prepare(`UPDATE products SET quantity = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?`),
    deleteProduct: db.prepare('DELETE FROM products WHERE id = ? AND user_id = ?'),
    insertMovement: db.prepare(`INSERT INTO movements
      (user_id, product_id, type, change, quantity_after, note)
      VALUES (?, ?, ?, ?, ?, ?)`),
  };

  return {
    // ---- users ----
    createUser(name, email, passwordHash) {
      const info = stmts.insertUser.run(name, email, passwordHash);
      return stmts.userById.get(Number(info.lastInsertRowid));
    },
    findUserByEmail(email) { return stmts.userByEmail.get(email) || null; },
    findUserById(id) { return stmts.userById.get(id) || null; },

    // ---- products (every query is scoped by user_id: users only ever
    //      see or touch their own inventory) ----
    createProduct(userId, p) {
      const info = stmts.insertProduct.run(userId, p.name, p.sku || null, p.category,
        p.quantity, p.price, p.supplier, p.reorder_level);
      const product = stmts.productById.get(Number(info.lastInsertRowid), userId);
      // Opening stock is recorded as the first movement, so history is complete.
      if (p.quantity > 0) {
        stmts.insertMovement.run(userId, product.id, 'in', p.quantity, p.quantity, 'Opening stock');
      }
      return decorate(product);
    },
    getProduct(userId, productId) {
      return decorate(stmts.productById.get(productId, userId) || null);
    },
    findBySku(userId, sku) {
      if (!sku) return null;
      return decorate(stmts.productBySku.get(userId, sku) || null);
    },
    listProducts(userId, { search = '', category = '', lowStockOnly = false, sort = 'recent' } = {}) {
      const clauses = ['user_id = ?'];
      const params = [userId];
      if (search) {
        clauses.push('(name LIKE ? OR sku LIKE ? OR supplier LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      if (category) { clauses.push('category = ? COLLATE NOCASE'); params.push(category); }
      if (lowStockOnly) clauses.push('quantity <= reorder_level');
      const order = {
        recent: 'created_at DESC, id DESC',
        name: 'name COLLATE NOCASE ASC',
        quantity: 'quantity ASC, name COLLATE NOCASE ASC',
        value: '(quantity * price) DESC',
      }[sort] || 'created_at DESC, id DESC';
      return db.prepare(
        `SELECT * FROM products WHERE ${clauses.join(' AND ')} ORDER BY ${order}`
      ).all(...params).map(decorate);
    },
    // Note: quantity is NOT edited here — stock changes go through
    // adjustStock() so every change lands in the movement history.
    updateProduct(userId, productId, p) {
      const info = stmts.updateProduct.run(p.name, p.sku || null, p.category, p.price,
        p.supplier, p.reorder_level, productId, userId);
      if (info.changes === 0) return null;
      return decorate(stmts.productById.get(productId, userId));
    },
    deleteProduct(userId, productId) {
      return stmts.deleteProduct.run(productId, userId).changes > 0;
    },
    categories(userId) {
      return db.prepare(
        'SELECT DISTINCT category FROM products WHERE user_id = ? ORDER BY category COLLATE NOCASE'
      ).all(userId).map((r) => r.category);
    },

    /**
     * Apply a stock movement: type 'in' adds, 'out' removes, 'adjust'
     * sets an exact count (stock-take correction). Returns
     * { product, movement } or null if the product isn't the user's.
     * Throws { code: 'INSUFFICIENT_STOCK' } if 'out' exceeds stock.
     */
    adjustStock(userId, productId, { type, amount, note }) {
      const product = stmts.productById.get(productId, userId);
      if (!product) return null;
      let change;
      if (type === 'in') change = amount;
      else if (type === 'out') change = -amount;
      else change = amount - product.quantity; // adjust to exact count
      const quantityAfter = product.quantity + change;
      if (quantityAfter < 0) {
        const err = new Error('Not enough stock.');
        err.code = 'INSUFFICIENT_STOCK';
        throw err;
      }
      // Update stock + log history together in one transaction:
      // either both happen or neither does.
      db.exec('BEGIN');
      try {
        stmts.setQuantity.run(quantityAfter, productId, userId);
        const info = stmts.insertMovement.run(userId, productId, type, change, quantityAfter, note);
        db.exec('COMMIT');
        const movement = db.prepare('SELECT * FROM movements WHERE id = ?')
          .get(Number(info.lastInsertRowid));
        return { product: decorate(stmts.productById.get(productId, userId)), movement };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    listMovements(userId, { productId = null, limit = 50 } = {}) {
      const clauses = ['m.user_id = ?'];
      const params = [userId];
      if (productId) { clauses.push('m.product_id = ?'); params.push(productId); }
      params.push(limit);
      return db.prepare(`
        SELECT m.*, p.name AS product_name, p.sku AS product_sku
        FROM movements m JOIN products p ON p.id = m.product_id
        WHERE ${clauses.join(' AND ')} ORDER BY m.id DESC LIMIT ?`
      ).all(...params);
    },

    // ---- dashboard ----
    stats(userId) {
      const row = db.prepare(`
        SELECT COUNT(*) AS total_products,
               COALESCE(SUM(quantity), 0) AS total_units,
               COALESCE(SUM(quantity * price), 0) AS stock_value,
               COALESCE(SUM(CASE WHEN quantity <= reorder_level THEN 1 ELSE 0 END), 0) AS low_stock_count,
               COUNT(DISTINCT category) AS category_count
        FROM products WHERE user_id = ?`).get(userId);
      return { ...row, stock_value: Math.round(row.stock_value * 100) / 100 };
    },
  };
}

/** Create the demo account with sample products if it does not exist yet. */
function seedDemo(store) {
  if (store.findUserByEmail(DEMO_EMAIL)) return false;
  const user = store.createUser('Demo Store Manager', DEMO_EMAIL,
    bcrypt.hashSync(DEMO_PASSWORD, 10));
  for (const p of SAMPLE_PRODUCTS) store.createProduct(user.id, p);
  return true;
}

module.exports = { openDatabase, createStore, seedDemo, DEMO_EMAIL, DEMO_PASSWORD };
