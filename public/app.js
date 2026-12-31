'use strict';
/* Inventory Manager frontend — plain JS, talks to the REST API.
   Auth rides on the httpOnly cookie the server sets, so no token
   handling is needed here (and XSS can't steal it). */
const $ = (id) => document.getElementById(id);
const state = { user: null, products: [], editingId: null, stockId: null, stockType: 'in', authMode: 'login' };

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong.');
    err.details = data.details || {};
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2600);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const money = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// ---------- views ----------
function showAuth() {
  $('authView').classList.remove('hidden');
  $('appView').classList.add('hidden');
  $('userBox').classList.add('hidden');
  $('pillNav').classList.add('hidden');
  // Rail section buttons only work inside the app; don't show dead controls.
  document.querySelector('.rail-nav').classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function showApp() {
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('userBox').classList.remove('hidden');
  $('pillNav').classList.remove('hidden');
  document.querySelector('.rail-nav').classList.remove('hidden');
  // Login/demo is tapped far down the auth page; don't land mid-dashboard.
  window.scrollTo({ top: 0, behavior: 'instant' });
  $('userName').textContent = state.user.name;
  $('userAvatar').textContent = (state.user.name || '?').trim().charAt(0).toUpperCase();
}

// Pill nav + icon rail scroll to each dashboard section (single-page app).
document.querySelectorAll('#pillNav .pill, .rail-item[data-target]').forEach((pill) => {
  pill.onclick = () => {
    document.querySelectorAll('#pillNav .pill, .rail-item[data-target]').forEach((p) =>
      p.classList.toggle('active', p.dataset.target === pill.dataset.target));
    const target = $(pill.dataset.target);
    if (target && !$('appView').classList.contains('hidden')) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
});

// ---------- auth ----------
function setAuthMode(mode) {
  state.authMode = mode;
  $('tabLogin').classList.toggle('active', mode === 'login');
  $('tabRegister').classList.toggle('active', mode === 'register');
  $('nameField').classList.toggle('hidden', mode === 'login');
  $('authSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('authPassword').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('authError').classList.add('hidden');
}
$('tabLogin').onclick = () => setAuthMode('login');
$('tabRegister').onclick = () => setAuthMode('register');

$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  const body = { email: $('authEmail').value, password: $('authPassword').value };
  if (state.authMode === 'register') body.name = $('authName').value;
  try {
    const data = await api(`/api/auth/${state.authMode}`, { method: 'POST', body });
    state.user = data.user;
    showApp();
    await refresh();
    toast(`Welcome${state.authMode === 'login' ? ' back' : ''}, ${data.user.name}!`);
  } catch (err) {
    const el = $('authError');
    el.textContent = Object.values(err.details)[0] || err.message;
    el.classList.remove('hidden');
  }
};

$('demoBtn').onclick = async () => {
  try {
    const data = await api('/api/auth/login', {
      method: 'POST', body: { email: 'demo@inventory.app', password: 'demo1234' },
    });
    state.user = data.user;
    showApp();
    await refresh();
  } catch (err) { toast(err.message); }
};

$('logoutBtn').onclick = async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  showAuth();
};

// ---------- dashboard + products ----------
async function refresh() {
  const params = new URLSearchParams();
  if ($('searchInput').value.trim()) params.set('search', $('searchInput').value.trim());
  if ($('categoryFilter').value) params.set('category', $('categoryFilter').value);
  if ($('lowStockOnly').checked) params.set('low_stock', '1');
  params.set('sort', $('sortSelect').value);

  const [dash, list] = await Promise.all([
    api('/api/dashboard'),
    api(`/api/products?${params}`),
  ]);
  state.products = list.products;
  renderStats(dash);
  renderCategories(list.categories);
  renderProducts();
  renderOverview();
  renderMovements(dash.recent_movements);
}

const STAT_ICONS = {
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2.7 21 7.5v9L12 21.3 3 16.5v-9Z"/><path d="m3 7.5 9 4.8 9-4.8M12 12.3v9"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>',
  value: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 7.5h7M8.5 11h7M9.5 7.5c3.5 0 3.5 3.5 0 3.5l4.5 5.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 22 20H2Z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>',
};

function renderStats(dash) {
  const s = dash.stats;
  const healthy = s.total_products - s.low_stock_count;
  const healthyPct = s.total_products ? Math.round((healthy / s.total_products) * 100) : 100;
  $('statsGrid').innerHTML = `
    <div class="stat"><div class="stat-icon">${STAT_ICONS.box}</div>
      <div class="label">Total Products</div><div class="num">${s.total_products}</div>
      <div class="sub">across <b>${s.category_count}</b> ${s.category_count === 1 ? 'category' : 'categories'}</div></div>
    <div class="stat"><div class="stat-icon">${STAT_ICONS.layers}</div>
      <div class="label">Units in Stock</div><div class="num">${Number(s.total_units).toLocaleString('en-IN')}</div>
      <div class="sub"><b>${healthyPct}%</b> of products healthy</div></div>
    <div class="stat"><div class="stat-icon">${STAT_ICONS.value}</div>
      <div class="label">Stock Value</div><div class="num">${money(s.stock_value)}</div>
      <div class="sub">at current prices</div></div>
    <div class="stat ${s.low_stock_count ? 'warn' : ''}"><div class="stat-icon">${STAT_ICONS.warn}</div>
      <div class="label">Low Stock</div><div class="num">${s.low_stock_count}</div>
      <div class="sub">${s.low_stock_count ? '<b>● Needs attention</b>' : 'All levels healthy'}</div></div>`;
  const banner = $('lowStockBanner');
  if (s.low_stock_count > 0) {
    banner.textContent = `⚠️ ${s.low_stock_count} ${s.low_stock_count === 1 ? 'item' : 'items'} at or below reorder level: ` +
      dash.low_stock.map((p) => `${p.name} (${p.quantity})`).join(', ');
    banner.classList.remove('hidden');
  } else banner.classList.add('hidden');
}

function renderCategories(categories) {
  const current = $('categoryFilter').value;
  $('categoryFilter').innerHTML = '<option value="">All categories</option>' +
    categories.map((c) => `<option ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('categoryList').innerHTML = categories.map((c) => `<option value="${esc(c)}">`).join('');
}

function statusOf(p) {
  if (p.quantity === 0) return { cls: 'out', label: 'Out of Stock' };
  if (p.low_stock) return { cls: 'low', label: 'Low Stock' };
  return { cls: '', label: 'In Stock' };
}

function renderProducts() {
  $('emptyState').classList.toggle('hidden', state.products.length > 0);
  $('productCount').textContent = state.products.length
    ? `${state.products.length} shown` : 'None shown';
  const maxQty = Math.max(1, ...state.products.map((p) => p.quantity));
  $('productList').innerHTML = state.products.map((p) => {
    const st = statusOf(p);
    const pct = Math.max(p.quantity ? 4 : 0, Math.round((p.quantity / maxQty) * 100));
    return `
    <article class="product ${p.low_stock ? 'low' : ''}">
      <div class="product-main">
        <span class="thumb" aria-hidden="true">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</span>
        <div>
          <h3>${esc(p.name)}</h3>
          <div class="sku-line" title="${esc(`${p.sku ? `SKU: ${p.sku}` : 'No SKU'}${p.supplier ? ` · ${p.supplier}` : ''}`)}">${p.sku ? `SKU: ${esc(p.sku)}` : 'No SKU'}${p.supplier ? ` · ${esc(p.supplier)}` : ''}</div>
        </div>
      </div>
      <div class="cat-cell"><span class="cell-label">Category</span>${esc(p.category)}</div>
      <div class="stock-cell"><span class="cell-label">Stock</span>
        <div class="stock-top"><span class="qty ${st.cls}">${p.quantity}</span><span>reorder at ${p.reorder_level}</span></div>
        <div class="bar" aria-hidden="true"><i class="${st.cls}" style="width:${pct}%"></i></div>
      </div>
      <div class="price-cell"><span class="cell-label">Price</span>${money(p.price)}</div>
      <div class="status-cell"><span class="cell-label">Status</span><span class="badge ${st.cls}">${st.label}</span></div>
      <div class="actions">
        <button class="btn btn-primary btn-small" data-stock="${p.id}">Stock in/out</button>
        <button class="btn btn-small" data-edit="${p.id}">Edit</button>
        <button class="btn btn-ghost btn-small" data-delete="${p.id}">Delete</button>
      </div>
    </article>`;
  }).join('');
}

// Side panels are derived from the products currently in view — no extra API.
function renderOverview() {
  const byCategory = new Map();
  for (const p of state.products) {
    const row = byCategory.get(p.category) || { units: 0, count: 0 };
    row.units += p.quantity; row.count += 1;
    byCategory.set(p.category, row);
  }
  const cats = [...byCategory.entries()]
    .map(([name, r]) => ({ name, ...r }))
    .sort((a, b) => b.units - a.units);
  const totalUnits = cats.reduce((sum, c) => sum + c.units, 0);

  if (!cats.length) {
    $('stockOverview').innerHTML = '<p class="overview-empty">Add products and your stock levels will chart here.</p>';
    $('categoryOverview').innerHTML = '<p class="overview-empty">No categories yet.</p>';
    return;
  }
  const maxUnits = Math.max(1, ...cats.map((c) => c.units));
  $('stockOverview').innerHTML = `
    <div class="overview-bars">${cats.slice(0, 7).map((c, i) => `
      <div class="col ${i === 0 ? 'peak' : ''}" title="${esc(c.name)}: ${c.units} units">
        <i style="height:${Math.max(4, Math.round((c.units / maxUnits) * 100))}%"></i>
        <span>${esc(c.name)}</span>
      </div>`).join('')}
    </div>
    <div class="legend"><span><span class="dot"></span>Units by category</span></div>`;
  $('categoryOverview').innerHTML = cats.slice(0, 5).map((c) => {
    const pct = totalUnits ? Math.round((c.units / totalUnits) * 100) : 0;
    return `<div class="cat-row">
      <span class="name" title="${esc(c.name)}">${esc(c.name)}</span>
      <span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
      <span class="pct">${pct}%</span>
    </div>`;
  }).join('');
}

function renderMovements(movements) {
  const icons = { in: '↓', out: '↑', adjust: '✎' };
  $('movementList').innerHTML = movements.length ? movements.map((m) => {
    const sign = m.change > 0 ? `+${m.change}` : `${m.change}`;
    const when = new Date(m.created_at.replace(' ', 'T') + 'Z').toLocaleString();
    return `<div class="movement">
      <div class="movement-main">
        <span class="move-icon ${esc(m.type)}" aria-hidden="true">${icons[m.type] || '•'}</span>
        <div><strong>${esc(m.product_name)}</strong>
          <div class="sub">${esc(m.type)}${m.note ? ` · ${esc(m.note)}` : ''} · ${when} · stock after: ${m.quantity_after}</div></div>
      </div>
      <div class="change ${esc(m.type)}">${sign}</div>
    </div>`;
  }).join('') : '<p class="muted">No movements yet.</p>';
}

// ---------- product dialog ----------
function openProductDialog(product = null) {
  state.editingId = product ? product.id : null;
  $('productDialogTitle').textContent = product ? 'Edit product' : 'Add product';
  $('pName').value = product?.name || '';
  $('pSku').value = product?.sku || '';
  $('pCategory').value = product?.category || '';
  $('pQuantity').value = product?.quantity ?? 0;
  $('pPrice').value = product?.price ?? 0;
  $('pReorder').value = product?.reorder_level ?? 5;
  $('pSupplier').value = product?.supplier || '';
  // Quantity is set at creation, then changed only via stock movements.
  $('quantityField').classList.toggle('hidden', !!product);
  $('productError').classList.add('hidden');
  $('productDialog').showModal();
}
$('addBtn').onclick = () => openProductDialog();

$('productForm').onsubmit = async (e) => {
  e.preventDefault();
  const body = {
    name: $('pName').value, sku: $('pSku').value, category: $('pCategory').value,
    price: Number($('pPrice').value), reorder_level: Number($('pReorder').value),
    supplier: $('pSupplier').value,
  };
  if (!state.editingId) body.quantity = Number($('pQuantity').value);
  try {
    if (state.editingId) {
      await api(`/api/products/${state.editingId}`, { method: 'PUT', body });
      toast('Product updated.');
    } else {
      await api('/api/products', { method: 'POST', body });
      toast('Product added.');
    }
    $('productDialog').close();
    await refresh();
  } catch (err) {
    const el = $('productError');
    el.textContent = Object.values(err.details)[0] || err.message;
    el.classList.remove('hidden');
  }
};

// ---------- stock dialog ----------
function openStockDialog(product) {
  state.stockId = product.id;
  $('stockTitle').textContent = `Adjust stock — ${product.name}`;
  $('stockCurrent').textContent = `Currently ${product.quantity} in stock (reorder level ${product.reorder_level}).`;
  setStockType('in');
  $('stockAmount').value = 1;
  $('stockNote').value = '';
  $('stockError').classList.add('hidden');
  $('stockDialog').showModal();
}
function setStockType(type) {
  state.stockType = type;
  document.querySelectorAll('#stockType .seg').forEach((b) =>
    b.classList.toggle('active', b.dataset.type === type));
  $('amountLabel').textContent =
    type === 'in' ? 'Units received' : type === 'out' ? 'Units removed / sold' : 'Exact count after stock-take';
}
document.querySelectorAll('#stockType .seg').forEach((b) =>
  b.onclick = () => setStockType(b.dataset.type));

$('stockForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const { product } = await api(`/api/products/${state.stockId}/stock`, {
      method: 'POST',
      body: { type: state.stockType, amount: Number($('stockAmount').value), note: $('stockNote').value },
    });
    $('stockDialog').close();
    toast(`${product.name}: now ${product.quantity} in stock${product.low_stock ? ' ⚠️ low!' : ''}`);
    await refresh();
  } catch (err) {
    const el = $('stockError');
    el.textContent = Object.values(err.details)[0] || err.message;
    el.classList.remove('hidden');
  }
};

// ---------- list actions (event delegation) ----------
$('productList').onclick = async (e) => {
  const stockId = e.target.dataset.stock;
  const editId = e.target.dataset.edit;
  const deleteId = e.target.dataset.delete;
  const find = (id) => state.products.find((p) => p.id === Number(id));
  if (stockId) openStockDialog(find(stockId));
  if (editId) openProductDialog(find(editId));
  if (deleteId) {
    const p = find(deleteId);
    if (!confirm(`Delete "${p.name}" and its movement history?`)) return;
    await api(`/api/products/${deleteId}`, { method: 'DELETE' });
    toast('Product deleted.');
    await refresh();
  }
};

document.querySelectorAll('[data-close]').forEach((b) =>
  b.onclick = () => b.closest('dialog').close());

let searchTimer;
$('searchInput').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(refresh, 300); };
$('categoryFilter').onchange = refresh;
$('sortSelect').onchange = refresh;
$('lowStockOnly').onchange = refresh;

// ---------- boot: restore session from cookie if present ----------
(async () => {
  try {
    const { user } = await api('/api/auth/me');
    state.user = user;
    showApp();
    await refresh();
  } catch {
    showAuth();
  }
})();
