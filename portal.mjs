import {
  STORAGE_KEY, createRepository, parseBackup, saveProduct, setProductArchived, savePainter,
  createOrder, voidOrder, painterBalance, whatsappDraft, toHundredths,
  today, formatDate, formatQuantity, formatPoints,
} from './rewards.mjs';

const orderForm = document.querySelector('#order-form');
const orderLines = document.querySelector('#order-lines');
const orderSetup = document.querySelector('#order-setup');
const orderSaved = document.querySelector('#order-saved');
const painterSelect = orderForm.elements.painter;
const productForm = document.querySelector('#product-form');
const painterForm = document.querySelector('#painter-form');
const productList = document.querySelector('#product-list');
const painterList = document.querySelector('#painter-list');
const productSearch = document.querySelector('#product-search');
const painterSearch = document.querySelector('#painter-search');
const filters = document.querySelector('#history-filter');
const historyList = document.querySelector('#history-list');
const dialog = document.querySelector('#order-dialog');
const voidForm = document.querySelector('#void-form');
const restoreForm = document.querySelector('#restore-form');
const restoreReview = document.querySelector('#restore-review');
const headingTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});
const pages = [...document.querySelectorAll('.page')];

let repository;
let state;
let orderId;
let openOrderId;
let pendingRestore;
let availableProducts = [];
let balances = new Map();
let painterOptions = [];

function selectPage() {
  const hash = window.location.hash.slice(1);
  const active = !state && repository ? document.querySelector('#backup') : pages.find((page) => page.id === hash) || pages[0];
  for (const page of pages) page.hidden = page !== active;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, type, id) {
  const button = element('button', label, 'button text');
  button.type = 'button';
  button.dataset.action = type;
  if (id) button.dataset.id = id;
  return button;
}

function link(label, target) {
  const anchor = element('a', label, 'button text');
  anchor.href = target;
  return anchor;
}

function cell(row, text, { numeric = false, header = false } = {}) {
  const column = element(header ? 'th' : 'td', text, numeric ? 'numeric' : undefined);
  if (header) column.scope = 'row';
  row.append(column);
  return column;
}

function emptyRow(list, columns, text) {
  const row = element('tr');
  const column = cell(row, text);
  column.colSpan = columns;
  column.className = 'empty-cell';
  list.append(row);
}

function status(container, message = '', isError = false) {
  const node = container.matches('[role="status"]') ? container : container.querySelector('[data-status]');
  node.textContent = message;
  node.toggleAttribute('data-error', isError);
}

function fatal(error) {
  const message = document.querySelector('#startup-error');
  message.textContent = error?.message || 'Browser storage is unavailable.';
  message.hidden = false;
  state = undefined;
  if (repository && window.location.hash !== '#backup') window.location.hash = 'backup';
  selectPage();
}

function saveWith(form, work) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.dataset.saving) return;
    const button = event.submitter || form.querySelector('[type="submit"]');
    form.dataset.saving = 'true';
    button.disabled = true;
    status(form);
    try {
      await work();
    } catch (error) {
      status(form, error.message, true);
    } finally {
      delete form.dataset.saving;
      button.disabled = false;
    }
  });
}

function fillSelect(select, options, placeholder, selected = select.value) {
  const emptyOption = new Option(placeholder, '');
  emptyOption.disabled = select.required;
  select.replaceChildren(emptyOption);
  for (const option of options) select.add(new Option(option.name, option.id));
  select.value = options.some((option) => option.id === selected) ? selected : '';
}

function addOrderLine(productId) {
  const row = document.querySelector('#line-template').content.firstElementChild.cloneNode(true);
  const select = row.querySelector('[data-product]');
  fillSelect(select, availableProducts, 'Choose a product', productId);
  orderLines.append(row);
  return row;
}

function resetOrder({ afterSave = false } = {}) {
  orderId = window.crypto.randomUUID();
  limitDateToToday();
  orderForm.elements.date.value = today();
  if (!afterSave) painterSelect.value = '';
  orderLines.replaceChildren();
  addOrderLine(availableProducts.length === 1 ? availableProducts[0].id : '');
  updateOrderSummary();
}

// Use the same parsing as saving, so the preview never shows points the save would reject.
function litresForPreview(value) {
  try {
    return toHundredths(value, 'litres');
  } catch {
    return 0;
  }
}

// Refreshed whenever the form is used, so a portal left open past midnight still allows the new day.
function limitDateToToday() {
  orderForm.elements.date.max = today();
}

function updateOrderSummary() {
  const productsById = new Map(availableProducts.map((product) => [product.id, product]));
  let total = 0;
  for (const row of orderLines.rows) {
    const product = productsById.get(row.querySelector('[data-product]').value);
    const litres = row.querySelector('[data-litres]');
    const amount = litresForPreview(litres.value);
    const points = product ? amount * product.rate : 0;
    row.querySelector('[data-rate]').textContent = product ? formatQuantity(product.rate) : '—';
    row.querySelector('[data-points]').textContent = product ? formatPoints(points) : '—';
    row.querySelector('[data-remove]').disabled = orderLines.rows.length === 1;
    total += points;
  }
  const balance = balances.get(painterSelect.value) || 0;
  document.querySelector('#order-points').value = formatPoints(total);
  document.querySelector('#previous-balance').textContent = formatPoints(balance);
  document.querySelector('#updated-balance').textContent = formatPoints(balance + total);
}

function renderOrderForm() {
  const ready = state.painters.length > 0 && availableProducts.length > 0;
  orderForm.hidden = !ready;
  orderSetup.hidden = ready;
  if (!ready) {
    const actions = element('div', undefined, 'actions');
    if (!availableProducts.length) actions.append(link('Add a product', '#products'));
    if (!state.painters.length) actions.append(link('Add a painter', '#painters'));
    orderSetup.replaceChildren(element('p', 'Add at least one active product and one painter to record an order.'), actions);
  }
  fillSelect(painterSelect, painterOptions, 'Choose a painter');
  for (const row of orderLines.rows) {
    const select = row.querySelector('[data-product]');
    fillSelect(select, availableProducts, 'Choose a product');
  }
  if (!orderId) resetOrder();
  updateOrderSummary();
}

function renderProducts() {
  const search = productSearch.value.trim().toLowerCase();
  productList.replaceChildren();
  const products = state.products.filter((product) => product.name.toLowerCase().includes(search));
  if (products.length === 0) emptyRow(productList, 4, state.products.length ? 'No matching products.' : 'Add your first paint product.');
  for (const product of products) {
    const row = element('tr');
    cell(row, product.name, { header: true });
    cell(row, formatQuantity(product.rate), { numeric: true });
    cell(row).append(element('span', product.archived ? 'Archived' : 'Active', product.archived ? 'badge inactive' : 'badge'));
    const actions = element('div', undefined, 'actions');
    actions.append(action('Edit', 'edit', product.id), action(product.archived ? 'Reactivate' : 'Archive', product.archived ? 'reactivate' : 'archive', product.id));
    cell(row).append(actions);
    productList.append(row);
  }
}

function renderPainters() {
  const search = painterSearch.value.trim().toLowerCase();
  const phoneSearch = search.replace(/\D/g, '');
  const searchIsPhone = /^[\d+()\s-]+$/.test(search) && phoneSearch.length > 0;
  painterList.replaceChildren();
  const painters = state.painters.filter((painter) => painter.name.toLowerCase().includes(search)
    || (searchIsPhone && painter.phone.includes(phoneSearch)));
  if (painters.length === 0) emptyRow(painterList, 4, state.painters.length ? 'No matching painters.' : 'Add your first painter.');
  for (const painter of painters) {
    const row = element('tr');
    cell(row, painter.name, { header: true });
    cell(row, '+' + painter.phone);
    cell(row, formatPoints(balances.get(painter.id) || 0), { numeric: true });
    const actions = element('div', undefined, 'actions');
    actions.append(action('Edit', 'edit', painter.id), action('History', 'history', painter.id));
    cell(row).append(actions);
    painterList.append(row);
  }
}

function renderHistory() {
  const search = filters.elements.query.value.trim().toLowerCase();
  const selectedPainter = filters.elements.selectedPainter.value;
  const from = filters.elements.from.value;
  const to = filters.elements.to.value;
  historyList.replaceChildren();
  if (from && to && from > to) {
    document.querySelector('#history-results').textContent = 'The from date must be on or before the to date.';
    return;
  }
  const names = new Map(state.painters.map((painter) => [painter.id, painter.name]));
  const orders = [...state.orders].reverse().filter((order) => {
    const text = `${order.number} ${order.painterName} ${names.get(order.painterId)}`.toLowerCase();
    return text.includes(search) && (!selectedPainter || order.painterId === selectedPainter)
      && (!from || order.date >= from) && (!to || order.date <= to);
  }).sort((first, second) => second.date.localeCompare(first.date));
  document.querySelector('#history-results').textContent = `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`;
  if (!orders.length) emptyRow(historyList, 7, state.orders.length ? 'No orders match these filters.' : 'Saved purchases will appear here.');
  for (const order of orders) {
    const row = element('tr');
    const litres = order.lines.reduce((sum, item) => sum + item.litres, 0);
    cell(row, order.number, { header: true });
    cell(row, formatDate(order.date));
    cell(row, order.painterName);
    cell(row, formatQuantity(litres), { numeric: true });
    cell(row, formatPoints(order.points), { numeric: true });
    cell(row).append(element('span', order.voided ? 'Voided' : 'Saved', order.voided ? 'badge inactive' : 'badge'));
    cell(row).append(action('View order', 'view', order.id));
    historyList.append(row);
  }
}

function renderDetails(order) {
  document.querySelector('#detail-title').textContent = `Order ${order.number}`;
  const created = headingTime.format(new Date(order.createdAt));
  document.querySelector('#detail-subtitle').textContent = `${order.painterName} · Purchase ${formatDate(order.date)} · Recorded ${created}`;
  const detailLines = document.querySelector('#detail-lines');
  detailLines.replaceChildren();
  for (const item of order.lines) {
    const row = element('tr');
    cell(row, item.name, { header: true });
    cell(row, formatQuantity(item.litres), { numeric: true });
    cell(row, formatQuantity(item.rate), { numeric: true });
    cell(row, formatPoints(item.points), { numeric: true });
    detailLines.append(row);
  }
  document.querySelector('#detail-total').textContent = `Original points: ${formatPoints(order.points)}`;
  const voidDetails = document.querySelector('#void-details');
  voidDetails.hidden = !order.voided;
  if (order.voided) voidDetails.textContent = `Voided ${headingTime.format(new Date(order.voided.at))}. ${order.voided.reason}`;
  document.querySelector('#void-controls').hidden = Boolean(order.voided);
  const draft = whatsappDraft(state, order);
  document.querySelector('#detail-whatsapp').hidden = !draft;
  const whatsappLink = document.querySelector('#whatsapp-link');
  if (draft) {
    document.querySelector('#whatsapp-message').textContent = draft.text;
    whatsappLink.href = draft.url;
  } else {
    whatsappLink.removeAttribute('href');
  }
}

function showOrder(id) {
  const order = state.orders.find((entry) => entry.id === id);
  if (!order) return;
  openOrderId = id;
  voidForm.reset();
  status(voidForm);
  document.querySelector('#void-controls').open = false;
  renderDetails(order);
  if (!dialog.open) dialog.showModal();
}

function countText(data) {
  const count = (length, noun) => `${length} ${noun}${length === 1 ? '' : 's'}`;
  return [count(data.products.length, 'product'), count(data.painters.length, 'painter'), count(data.orders.length, 'order')].join(', ');
}

function render(next) {
  state = next;
  document.querySelector('#startup-error').hidden = true;
  availableProducts = state.products.filter((product) => !product.archived);
  const names = new Map();
  for (const painter of state.painters) {
    const name = painter.name.toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  painterOptions = state.painters.map((painter) => ({
    id: painter.id,
    name: names.get(painter.name.toLowerCase()) > 1 ? `${painter.name} (+${painter.phone})` : painter.name,
  }));
  fillSelect(filters.elements.selectedPainter, painterOptions, 'All painters');
  balances = new Map();
  for (const order of state.orders) {
    if (!order.voided) balances.set(order.painterId, (balances.get(order.painterId) || 0) + order.points);
  }
  renderOrderForm();
  renderProducts();
  renderPainters();
  renderHistory();
  document.querySelector('#record-count').textContent = countText(state);
  if (dialog.open) {
    const order = state.orders.find((entry) => entry.id === openOrderId);
    if (order) renderDetails(order);
    else dialog.close();
  }
}

function setFormMode(form, noun, id = '') {
  form.dataset.editId = id;
  form.querySelector('h2').textContent = id ? `Edit ${noun}` : `Add ${noun}`;
  form.querySelector('[type="submit"]').textContent = id ? 'Save changes' : `Add ${noun}`;
  form.querySelector('[data-cancel]').hidden = !id;
  if (!id) form.reset();
  status(form);
}

function downloadBackup() {
  const latest = repository.read();
  const file = new Blob([JSON.stringify(latest, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const download = element('a');
  download.href = url;
  download.download = `sutha-traders-backup-${today()}-${latest.revision}.json`;
  document.body.append(download);
  download.click();
  download.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clearRestoreReview() {
  pendingRestore = undefined;
  restoreForm.elements.confirm.checked = false;
  restoreReview.hidden = true;
}

function bind() {
  for (const [form, noun] of [[productForm, 'product'], [painterForm, 'painter']]) {
    form.querySelector('[data-cancel]').addEventListener('click', () => setFormMode(form, noun));
  }

  saveWith(productForm, async () => {
    const editing = productForm.dataset.editId;
    const data = { id: editing, name: productForm.elements.productName.value, rate: productForm.elements.rate.value };
    const change = await repository.transact((draft) => saveProduct(draft, data));
    setFormMode(productForm, 'product');
    render(change.state);
    status(productForm, editing ? 'Product updated.' : 'Product added.');
  });

  saveWith(painterForm, async () => {
    const editing = painterForm.dataset.editId;
    const data = {
      id: editing, name: painterForm.elements.painterName.value,
      phone: painterForm.elements.phone.value, whatsapp: painterForm.elements.whatsapp.checked,
    };
    const change = await repository.transact((draft) => savePainter(draft, data));
    setFormMode(painterForm, 'painter');
    render(change.state);
    status(painterForm, editing ? 'Painter updated.' : 'Painter added.');
  });

  productList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const product = state.products.find((entry) => entry.id === button.dataset.id);
    if (!product) return;
    if (button.dataset.action === 'edit') {
      setFormMode(productForm, 'product', product.id);
      productForm.elements.productName.value = product.name;
      productForm.elements.rate.value = product.rate / 100;
      productForm.elements.productName.focus();
      return;
    }
    const archived = button.dataset.action === 'archive';
    button.disabled = true;
    try {
      const change = await repository.transact((draft) => setProductArchived(draft, product.id, archived));
      render(change.state);
      status(productForm, archived ? 'Product archived.' : 'Product reactivated.');
    } catch (error) {
      status(productForm, error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  painterList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const painter = state.painters.find((entry) => entry.id === button.dataset.id);
    if (!painter) return;
    if (button.dataset.action === 'history') {
      filters.reset();
      filters.elements.selectedPainter.value = painter.id;
      renderHistory();
      window.location.hash = 'history';
      return;
    }
    setFormMode(painterForm, 'painter', painter.id);
    painterForm.elements.painterName.value = painter.name;
    painterForm.elements.phone.value = '+' + painter.phone;
    painterForm.elements.whatsapp.checked = painter.whatsapp;
    painterForm.elements.painterName.focus();
  });

  productSearch.addEventListener('input', renderProducts);
  painterSearch.addEventListener('input', renderPainters);
  filters.addEventListener('input', renderHistory);
  filters.addEventListener('reset', () => queueMicrotask(renderHistory));
  filters.addEventListener('submit', (event) => event.preventDefault());

  orderForm.addEventListener('focusin', limitDateToToday);
  orderForm.addEventListener('input', () => {
    orderSaved.hidden = true;
    status(orderForm);
    updateOrderSummary();
  });
  document.querySelector('#add-line').addEventListener('click', () => {
    addOrderLine(availableProducts.length === 1 ? availableProducts[0].id : '').querySelector('[data-product]').focus();
    updateOrderSummary();
  });
  orderLines.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove]');
    if (!button || orderLines.rows.length === 1) return;
    const row = button.closest('tr');
    const focus = (row.nextElementSibling || row.previousElementSibling).querySelector('[data-product]');
    row.remove();
    focus.focus();
    updateOrderSummary();
  });

  saveWith(orderForm, async () => {
    const payload = {
      id: orderId, painterId: painterSelect.value, date: orderForm.elements.date.value,
      lines: [...orderLines.rows].map((row) => {
        const productId = row.querySelector('[data-product]').value;
        const product = availableProducts.find((entry) => entry.id === productId);
        return { productId, litres: row.querySelector('[data-litres]').value, expectedRate: product?.rate, expectedName: product?.name };
      }),
    };
    let change;
    try {
      change = await repository.transact((draft) => createOrder(draft, payload));
    } catch (error) {
      render(repository.read());
      throw error;
    }
    render(change.state);
    const order = change.result;
    resetOrder({ afterSave: true });
    const draft = whatsappDraft(state, order);
    const actions = element('div', undefined, 'actions');
    actions.append(action('View order', 'view', order.id));
    if (draft) {
      const whatsapp = link('Open WhatsApp', draft.url);
      whatsapp.target = '_blank';
      whatsapp.rel = 'noopener noreferrer';
      actions.append(whatsapp);
    }
    orderSaved.replaceChildren(element('p', `Saved ${order.number} · ${formatPoints(order.points)} points earned.`), actions);
    orderSaved.hidden = false;
  });

  function routeToOrder(event) {
    const button = event.target.closest('[data-action="view"]');
    if (button) showOrder(button.dataset.id);
  }

  historyList.addEventListener('click', routeToOrder);
  orderSaved.addEventListener('click', routeToOrder);
  saveWith(voidForm, async () => {
    const id = openOrderId;
    const reason = voidForm.elements.reason.value;
    const change = await repository.transact((draft) => voidOrder(draft, id, reason));
    if (orderSaved.querySelector('[data-id]')?.dataset.id === id) orderSaved.hidden = true;
    render(change.state);
  });

  document.querySelector('#download-backup').addEventListener('click', () => {
    const output = document.querySelector('#backup-status');
    try {
      downloadBackup();
      status(output, 'Backup download started.');
    } catch (error) {
      status(output, error.message, true);
    }
  });

  restoreForm.elements.file.addEventListener('change', async () => {
    clearRestoreReview();
    status(restoreForm);
    const file = restoreForm.elements.file.files[0];
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      if (file !== restoreForm.elements.file.files[0]) return;
      pendingRestore = { backup, snapshot: repository.snapshot() };
      document.querySelector('#restore-count').textContent = `Backup: ${countText(backup)}.`;
      restoreReview.hidden = false;
    } catch (error) {
      if (file === restoreForm.elements.file.files[0]) status(restoreForm, error.message, true);
    }
  });

  saveWith(restoreForm, async () => {
    if (!pendingRestore || !restoreForm.elements.confirm.checked) return;
    const restored = await repository.restore(pendingRestore.backup, pendingRestore.snapshot);
    restoreForm.reset();
    clearRestoreReview();
    setFormMode(productForm, 'product');
    setFormMode(painterForm, 'painter');
    orderSaved.hidden = true;
    render(restored.state);
    resetOrder();
    selectPage();
    status(restoreForm, 'Backup restored.');
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      orderSaved.hidden = true;
      render(repository.read());
      selectPage();
    } catch (error) {
      fatal(error);
    }
  });
}

selectPage();
window.addEventListener('hashchange', selectPage);

try {
  repository = createRepository(window.localStorage, navigator.locks);
  bind();
  render(repository.read());
} catch (error) {
  fatal(error);
}
