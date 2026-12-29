'use strict';
/** Input validation. Each validator returns clean data or throws
 *  ApiError(400) with per-field details the frontend can display.
 *  Never trust the client: everything is re-checked on the server. */
const { ApiError } = require('./errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MOVEMENT_TYPES = ['in', 'out', 'adjust'];

function fail(details) {
  throw new ApiError(400, 'Please fix the highlighted fields.', details);
}

function validateRegister(body = {}) {
  const details = {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (name.length < 2 || name.length > 80) details.name = 'Name must be 2–80 characters.';
  if (!EMAIL_RE.test(email)) details.email = 'Enter a valid email address.';
  if (password.length < 6) details.password = 'Password must be at least 6 characters.';
  if (password.length > 128) details.password = 'Password is too long.';
  if (Object.keys(details).length) fail(details);
  return { name, email, password };
}

function validateLogin(body = {}) {
  const details = {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!EMAIL_RE.test(email)) details.email = 'Enter a valid email address.';
  if (!password) details.password = 'Password is required.';
  if (Object.keys(details).length) fail(details);
  return { email, password };
}

function toInt(value) {
  if (value === '' || value === null || value === undefined) return NaN;
  return Number(value);
}

function validateProduct(body = {}, { partial = false, existing = null } = {}) {
  const details = {};
  const pick = (key, fallback) =>
    body[key] !== undefined ? body[key] : (partial && existing ? existing[key] : fallback);

  const name = String(pick('name', '') || '').trim();
  const sku = String(pick('sku', '') || '').trim().toUpperCase();
  const category = String(pick('category', 'General') || 'General').trim() || 'General';
  const supplier = String(pick('supplier', '') || '').trim();
  const quantity = toInt(pick('quantity', 0));
  const price = toInt(pick('price', 0));
  const reorderLevel = toInt(pick('reorder_level', 5));

  if (!name) details.name = 'Product name is required.';
  if (name.length > 160) details.name = 'Name must be 160 characters or fewer.';
  if (sku && (sku.length > 40 || !SKU_RE.test(sku))) {
    details.sku = 'SKU may use letters, numbers, dots, dashes and underscores.';
  }
  if (category.length > 60) details.category = 'Category must be 60 characters or fewer.';
  if (supplier.length > 120) details.supplier = 'Supplier must be 120 characters or fewer.';
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) {
    details.quantity = 'Quantity must be a whole number from 0 to 1,000,000.';
  }
  if (!Number.isFinite(price) || price < 0 || price > 100000000) {
    details.price = 'Price must be 0 or more.';
  }
  if (!Number.isInteger(reorderLevel) || reorderLevel < 0 || reorderLevel > 1000000) {
    details.reorder_level = 'Reorder level must be a whole number from 0 to 1,000,000.';
  }
  if (Object.keys(details).length) fail(details);

  return {
    name, sku, category, supplier, quantity,
    price: Math.round(price * 100) / 100, reorder_level: reorderLevel,
  };
}

/** Stock movement: { type: 'in'|'out'|'adjust', amount, note }.
 *  'in'/'out' amount = units moved; 'adjust' amount = exact new count. */
function validateMovement(body = {}) {
  const details = {};
  const type = String(body.type || '');
  const amount = toInt(body.amount);
  const note = String(body.note || '').trim();
  if (!MOVEMENT_TYPES.includes(type)) {
    details.type = `Type must be one of: ${MOVEMENT_TYPES.join(', ')}.`;
  }
  if (!Number.isInteger(amount) || amount < 0 || amount > 1000000) {
    details.amount = 'Amount must be a whole number from 0 to 1,000,000.';
  } else if ((type === 'in' || type === 'out') && amount === 0) {
    details.amount = 'Amount must be at least 1.';
  }
  if (note.length > 200) details.note = 'Note must be 200 characters or fewer.';
  if (Object.keys(details).length) fail(details);
  return { type, amount, note };
}

function validateListQuery(query = {}) {
  const search = String(query.search || '').trim().slice(0, 100);
  const category = String(query.category || '').trim().slice(0, 60);
  const lowStockOnly = query.low_stock === '1' || query.low_stock === 'true';
  const sort = String(query.sort || 'recent');
  if (!['recent', 'name', 'quantity', 'value'].includes(sort)) {
    throw new ApiError(400, 'Sort must be one of: recent, name, quantity, value.');
  }
  return { search, category, lowStockOnly, sort };
}

module.exports = {
  validateRegister, validateLogin, validateProduct, validateMovement,
  validateListQuery, MOVEMENT_TYPES,
};
