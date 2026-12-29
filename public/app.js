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
}
function showApp() {
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('userBox').classList.remove('hidden');
  $('userName').textContent = state.user.name;
}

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
  renderMovements(dash.recent_movements);
}

function renderStats(dash) {
  const s = dash.stats;
  $('statsGrid').innerHTML = `
    <div class="stat"><div class="num">${s.total_products}</div><div class="label">Products</div></div>
    <div class="stat"><div class="num">${s.total_units}</div><div class="label">Units in stock</div></div>
    <div class="stat"><div class="num">${money(s.stock_value)}</div><div class="label">Stock value</div></div>
    <div class="stat ${s.low_stock_count ? 'warn' : ''}"><div class="num">${s.low_stock_count}</div><div class="label">Low-stock items</div></div>`;
  const banner = $('lowStockBanner');
  if (s.low_stock_count > 0) {
    banner.textContent = `⚠️ ${s.low_stock_count} item(s) at or below reorder level: ` +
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

function renderProducts() {
  $('emptyState').classList.toggle('hidden', state.products.length > 0);
  $('productList').innerHTML = state.products.map((p) => {
    const badge = p.quantity === 0 ? '<span class="badge out">OUT OF STOCK</span>'
      : p.low_stock ? '<span class="badge low">LOW STOCK</span>'
      : `<span class="badge">${esc(p.category)}</span>`;
    return `
    <article class="product ${p.low_stock ? 'low' : ''}">
      <div class="head"><h3>${esc(p.name)}</h3>${badge}</div>
      <div class="meta">
        ${p.sku ? `SKU ${esc(p.sku)} · ` : ''}${esc(p.category)}${p.supplier ? ` · ${esc(p.supplier)}` : ''}<br>
        ${money(p.price)} each · reorder at ${p.reorder_level} · value ${money(p.price * p.quantity)}
      </div>
      <div class="qty-row">
        <span class="qty ${p.quantity === 0 ? 'out' : p.low_stock ? 'low' : ''}">${p.quantity}</span>
        <span class="muted">in stock</span>
      </div>
      <div class="actions">
        <button class="btn btn-primary btn-small" data-stock="${p.id}">Stock in/out</button>
        <button class="btn btn-small" data-edit="${p.id}">Edit</button>
        <button class="btn btn-ghost btn-small" data-delete="${p.id}">Delete</button>
      </div>
    </article>`;
  }).join('');
}

function renderMovements(movements) {
  $('movementList').innerHTML = movements.length ? movements.map((m) => {
    const sign = m.change > 0 ? `+${m.change}` : `${m.change}`;
    const when = new Date(m.created_at.replace(' ', 'T') + 'Z').toLocaleString();
    return `<div class="movement">
      <div><strong>${esc(m.product_name)}</strong>
        <div class="sub">${esc(m.type)}${m.note ? ` · ${esc(m.note)}` : ''} · ${when} · stock after: ${m.quantity_after}</div></div>
      <div class="change ${m.type}">${sign}</div>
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
