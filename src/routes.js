'use strict';
/**
 * REST API routes.
 *
 *   POST   /api/auth/register          create account (bcrypt + JWT)
 *   POST   /api/auth/login             log in
 *   POST   /api/auth/logout            clear session cookie
 *   GET    /api/auth/me                current user            [auth]
 *   GET    /api/products               list + search/filter    [auth]
 *   POST   /api/products               add product             [auth]
 *   GET    /api/products/:id           one product             [auth]
 *   PUT    /api/products/:id           edit product details    [auth]
 *   DELETE /api/products/:id           delete product          [auth]
 *   POST   /api/products/:id/stock     stock in/out/adjust     [auth]
 *   GET    /api/movements              stock history log       [auth]
 *   GET    /api/dashboard              stats + low stock + recent activity [auth]
 *   GET    /api/health                 uptime check (public)
 *
 * [auth] routes need a JWT — httpOnly cookie (web UI) or Bearer token (API).
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { ApiError, asyncHandler } = require('./errors');
const { issueToken, setAuthCookie, clearAuthCookie, requireAuth } = require('./auth');
const {
  validateRegister, validateLogin, validateProduct, validateMovement, validateListQuery,
} = require('./validate');

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email };
}

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new ApiError(404, 'Product not found.');
  return id;
}

function createRouter(store) {
  const router = express.Router();

  router.get('/health', (req, res) => res.json({ status: 'ok', app: 'inventory' }));

  // ---------- auth ----------
  router.post('/auth/register', asyncHandler(async (req, res) => {
    const { name, email, password } = validateRegister(req.body);
    if (store.findUserByEmail(email)) {
      throw new ApiError(409, 'An account with this email already exists. Try logging in.');
    }
    // bcrypt hashes the password with a random salt — the plain password
    // is never stored anywhere.
    const hash = await bcrypt.hash(password, 10);
    const user = store.createUser(name, email, hash);
    const token = issueToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ user: publicUser(user), token });
  }));

  router.post('/auth/login', asyncHandler(async (req, res) => {
    const { email, password } = validateLogin(req.body);
    const user = store.findUserByEmail(email);
    // Same error whether the email exists or not — don't leak which.
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      throw new ApiError(401, 'Invalid email or password.');
    }
    const token = issueToken(user);
    setAuthCookie(res, token);
    res.json({ user: publicUser(user), token });
  }));

  router.post('/auth/logout', (req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    const user = store.findUserById(req.user.id);
    if (!user) throw new ApiError(401, 'Please log in to continue.');
    res.json({ user: publicUser(user) });
  });

  // ---------- products ----------
  router.get('/products', requireAuth, (req, res) => {
    const filters = validateListQuery(req.query);
    res.json({
      products: store.listProducts(req.user.id, filters),
      categories: store.categories(req.user.id),
    });
  });

  router.post('/products', requireAuth, (req, res) => {
    const data = validateProduct(req.body);
    if (data.sku && store.findBySku(req.user.id, data.sku)) {
      throw new ApiError(409, `SKU ${data.sku} is already used by another product.`,
        { sku: 'This SKU is already in use.' });
    }
    res.status(201).json({ product: store.createProduct(req.user.id, data) });
  });

  router.get('/products/:id', requireAuth, (req, res) => {
    const product = store.getProduct(req.user.id, parseId(req.params.id));
    if (!product) throw new ApiError(404, 'Product not found.');
    res.json({ product });
  });

  router.put('/products/:id', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const existing = store.getProduct(req.user.id, id);
    if (!existing) throw new ApiError(404, 'Product not found.');
    const data = validateProduct(req.body, { partial: true, existing });
    if (data.sku) {
      const clash = store.findBySku(req.user.id, data.sku);
      if (clash && clash.id !== id) {
        throw new ApiError(409, `SKU ${data.sku} is already used by another product.`,
          { sku: 'This SKU is already in use.' });
      }
    }
    res.json({ product: store.updateProduct(req.user.id, id, data) });
  });

  router.delete('/products/:id', requireAuth, (req, res) => {
    if (!store.deleteProduct(req.user.id, parseId(req.params.id))) {
      throw new ApiError(404, 'Product not found.');
    }
    res.json({ ok: true });
  });

  // ---------- stock movements ----------
  router.post('/products/:id/stock', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const movement = validateMovement(req.body);
    let result;
    try {
      result = store.adjustStock(req.user.id, id, movement);
    } catch (err) {
      if (err.code === 'INSUFFICIENT_STOCK') {
        const product = store.getProduct(req.user.id, id);
        throw new ApiError(400,
          `Only ${product.quantity} in stock — cannot remove ${movement.amount}.`,
          { amount: 'Not enough stock.' });
      }
      throw err;
    }
    if (!result) throw new ApiError(404, 'Product not found.');
    res.status(201).json(result);
  });

  router.get('/movements', requireAuth, (req, res) => {
    const productId = req.query.product_id ? parseId(req.query.product_id) : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    res.json({ movements: store.listMovements(req.user.id, { productId, limit }) });
  });

  // ---------- dashboard ----------
  router.get('/dashboard', requireAuth, (req, res) => {
    res.json({
      stats: store.stats(req.user.id),
      low_stock: store.listProducts(req.user.id, { lowStockOnly: true, sort: 'quantity' }),
      recent_movements: store.listMovements(req.user.id, { limit: 10 }),
      categories: store.categories(req.user.id),
    });
  });

  return router;
}

module.exports = { createRouter };
