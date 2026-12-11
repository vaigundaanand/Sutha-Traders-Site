import {
  STORAGE_KEY, createRepository, parseBackup, saveProduct, setProductArchived, savePainter,
  createOrder, voidOrder, deleteOrder, whatsappDraft, balanceWhatsappDraft, toHundredths,
  today, formatDate, formatQuantity, formatPoints,
} from './rewards.mjs';
import {
  splitNameAndPhone, matchPainters, matchPaints, addLitres, painterSummaries, formatLastPurchase, formatPhone,
} from './order-helpers.mjs';
import { createCombobox } from './combobox.mjs';
import { createCloudRepository } from './cloud-repository.mjs';

const $ = (selector) => document.querySelector(selector);
const orderForm = $('#order-form');
const orderLines = $('#order-lines');
const orderLinesWrap = $('#order-lines-wrap');
const orderSetup = $('#order-setup');
const orderSaved = $('#order-saved');
const painterPicker = $('#painter-picker');
const painterQuery = $('#order-painter-search');
const newPainter = $('#new-painter');
const painterChosen = $('#painter-chosen');
const paintQuery = $('#paint-search');
const dateField = $('#date-field');
const boardList = $('#board-list');
const productForm = $('#product-form');
const painterForm = $('#painter-form');
const productList = $('#product-list');
const painterList = $('#painter-list');
const productSearch = $('#product-search');
const painterSearch = $('#painter-search');
const filters = $('#history-filter');
const historyList = $('#history-list');
const dialog = $('#order-dialog');
const deleteDialog = $('#delete-dialog');
const voidForm = $('#void-form');
const restoreForm = $('#restore-form');
const restoreReview = $('#restore-review');
const headingTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});
const pages = [...document.querySelectorAll('.page')];
const BOARD_SIZE = 10;
const REFRESH_EVERY = 20000;
const LAST_SHOP = 'sutha-traders-last-shop';
// A painter whose total passes a multiple of this many points gets a short celebration.
const REWARD_MILESTONE = 500;
const COUNT_MS = 420;
const CELEBRATE_MS = 1400;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const signinForm = $('#signin-form');
const signOutButton = $('#sign-out');
const portalNav = $('nav[aria-label="Portal"]');

let repository;
let state;
let orderId;
let openOrderId;
let pendingRestore;
let chosenPainterId = '';
let availableProducts = [];
let summaries = new Map();
let painterOptions = [];
let needsSignIn = false;
let shopName = 'Sutha Traders';
let refreshing = false;

function selectPage() {
  const hash = window.location.hash.slice(1);
  const portalPages = pages.filter((page) => page.id !== 'signin');
  let active = portalPages.find((page) => page.id === hash) || portalPages[0];
  if (needsSignIn) active = $('#signin');
  else if (!state && repository) active = $('#backup');
  for (const page of pages) page.hidden = page !== active;
  for (const link of portalNav.querySelectorAll('a')) link.hidden = needsSignIn;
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

function action(label, type, id, className = 'button text') {
  const button = element('button', label, className);
  button.type = 'button';
  button.dataset.action = type;
  if (id) button.dataset.id = id;
  return button;
}

function link(label, target, className = 'button text') {
  const anchor = element('a', label, className);
  anchor.href = target;
  return anchor;
}

// A green WhatsApp icon button that opens a ready-typed message in WhatsApp.
function whatsappButton(url, label) {
  const anchor = link('', url, 'button whatsapp icon-only');
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.setAttribute('aria-label', label);
  anchor.title = label;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-whatsapp');
  svg.append(use);
  anchor.append(svg);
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

// Copies each column heading onto its cells, so stacked phone rows can show what each figure is.
function labelCells(body) {
  const headings = [...body.closest('table').tHead.rows[0].cells].map((heading) => heading.textContent);
  for (const row of body.rows) {
    [...row.cells].forEach((column, index) => {
      if (column.tagName === 'TD' && !column.querySelector('button, a') && column.colSpan === 1) column.dataset.label = headings[index];
    });
  }
}

function status(container, message = '', isError = false) {
  const node = container.matches('[role="status"]') ? container : container.querySelector('[data-status]');
  node.textContent = message;
  node.toggleAttribute('data-error', isError);
}

function fatal(error) {
  const message = $('#startup-error');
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
      if (error.signedOut) showSignIn(error.message);
      else status(form, error.message, true);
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

function summaryFor(painterId) {
  return summaries.get(painterId) || { total: 0, thisMonth: 0, orders: 0, lastPurchase: null };
}

// Same parsing as saving, so the preview never shows points the save would reject.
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

// ① Who is buying?

function showPainterSearch() {
  painterPicker.hidden = false;
  newPainter.hidden = true;
  painterChosen.hidden = true;
  $('#painter-step-number').classList.remove('done');
}

function renderChosenPainter() {
  const painter = state.painters.find((entry) => entry.id === chosenPainterId);
  if (!painter) {
    chosenPainterId = '';
    if (!painterChosen.hidden) showPainterSearch();
    return;
  }
  const summary = summaryFor(painter.id);
  $('#chosen-name').textContent = painter.name;
  $('#chosen-phone').textContent = formatPhone(painter.phone);
  $('#chosen-total').textContent = formatPoints(summary.total);
  $('#chosen-month').textContent = formatPoints(summary.thisMonth);
  $('#chosen-orders').textContent = String(summary.orders);
  $('#chosen-last').textContent = formatLastPurchase(summary.lastPurchase, today());
}

function choosePainter(id) {
  chosenPainterId = id;
  painterQuery.value = '';
  painterPicker.hidden = true;
  newPainter.hidden = true;
  painterChosen.hidden = false;
  $('#painter-step-number').classList.add('done');
  renderChosenPainter();
  updateOrderSummary();
}

function openNewPainter(query) {
  const { name, phone } = splitNameAndPhone(query);
  orderForm.elements.newPainterName.value = name;
  orderForm.elements.newPainterPhone.value = phone;
  orderForm.elements.newPainterWhatsapp.checked = true;
  status($('#new-painter-status'));
  newPainter.hidden = false;
  (name ? orderForm.elements.newPainterPhone : orderForm.elements.newPainterName).focus();
}

function painterChoices(query) {
  const options = matchPainters(state.painters, query).map((painter) => ({
    id: painter.id,
    label: painter.name,
    detail: `${formatPhone(painter.phone)} · ${formatPoints(summaryFor(painter.id).total)} points`,
  }));
  const text = query.trim();
  if (text) {
    const { name, phone } = splitNameAndPhone(text);
    options.push({ id: '', kind: 'add', label: `+ Add “${name || phone}” as a new painter` });
  }
  return options;
}

// ② What paint did they buy?

function paintChoices(query) {
  const options = matchPaints(availableProducts, query).map((product) => ({
    id: product.id, label: product.name, detail: `${formatQuantity(product.rate)} points per litre`,
  }));
  if (!options.length) {
    options.push({
      id: '', disabled: true,
      label: availableProducts.length ? 'No paint matches. Add new paints on the Paints page.' : 'No paints yet. Add them on the Paints page.',
    });
  }
  return options;
}

function lineFor(productId) {
  return [...orderLines.rows].find((row) => row.dataset.productId === productId);
}

function addPaint(productId) {
  let row = lineFor(productId);
  if (!row) {
    row = $('#line-template').content.firstElementChild.cloneNode(true);
    row.dataset.productId = productId;
    orderLines.append(row);
  }
  updateOrderSummary();
  row.querySelector('[data-litres]').focus();
}

function updateOrderSummary() {
  const productsById = new Map(availableProducts.map((product) => [product.id, product]));
  let total = 0;
  for (const row of [...orderLines.rows]) {
    const product = productsById.get(row.dataset.productId);
    if (!product) {
      // The paint was hidden or changed elsewhere; drop it from the open order and say so.
      status(orderForm, 'A paint in this order is no longer available and was removed.', true);
      row.remove();
      continue;
    }
    const litres = row.querySelector('[data-litres]');
    const points = litresForPreview(litres.value) * product.rate;
    row.querySelector('[data-name]').textContent = product.name;
    row.querySelector('[data-rate]').textContent = `${formatQuantity(product.rate)} points per litre`;
    row.querySelector('[data-points]').textContent = formatPoints(points);
    litres.setAttribute('aria-label', `Litres of ${product.name}`);
    row.querySelector('[data-remove]').setAttribute('aria-label', `Remove ${product.name}`);
    total += points;
  }
  orderLinesWrap.hidden = orderLines.rows.length === 0;
  countPoints(total);
  const painter = state?.painters.find((entry) => entry.id === chosenPainterId);
  const balance = painter ? summaryFor(painter.id).total : 0;
  $('#previous-balance-label').textContent = painter ? `${painter.name} has now` : 'Painter has now';
  $('#previous-balance').textContent = painter ? formatPoints(balance) : '—';
  $('#updated-balance').textContent = painter ? formatPoints(balance + total) : '—';
  const date = orderForm.elements.date.value;
  $('#date-text').textContent = date === today() ? 'Today' : (date ? formatDate(date) : 'Not set');
}

// Counts the order's points up (or down) to the new total instead of jumping.
let shownPoints = 0;
let countFrame = 0;
function countPoints(target) {
  const output = $('#order-points');
  window.cancelAnimationFrame(countFrame);
  const from = shownPoints;
  if (from === target || calm()) {
    shownPoints = target;
    output.value = formatPoints(target);
    output.removeAttribute('aria-busy');
    return;
  }
  if (target > from) {
    const box = output.closest('.amount');
    box.classList.remove('bump');
    void box.offsetWidth;
    box.classList.add('bump');
  }
  // Screen readers hear only the final number.
  output.setAttribute('aria-busy', 'true');
  const start = window.performance.now();
  const step = (time) => {
    const done = Math.min(1, (time - start) / COUNT_MS);
    // In between, whole points only; the last frame shows the exact total.
    shownPoints = done === 1 ? target : Math.round((from + (target - from) * (1 - (1 - done) ** 3)) / 10000) * 10000;
    output.value = formatPoints(shownPoints);
    if (done < 1) countFrame = window.requestAnimationFrame(step);
    else output.removeAttribute('aria-busy');
  };
  countFrame = window.requestAnimationFrame(step);
}

function celebrate() {
  if (calm()) return;
  const colours = ['#ffbf26', '#1d4fd8', '#ff6b6b', '#2e7d4a', '#ff93a6', '#12a3b4'];
  const burst = element('div', undefined, 'confetti');
  burst.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < 70; index += 1) {
    const piece = element('i');
    piece.style.setProperty('--x', `${Math.random() * 100}vw`);
    piece.style.setProperty('--drift', `${(Math.random() - .5) * 30}vw`);
    piece.style.setProperty('--spin', `${(Math.random() - .5) * 1440}deg`);
    piece.style.setProperty('--delay', `${Math.random() * 250}ms`);
    piece.style.setProperty('--time', `${900 + Math.random() * 450}ms`);
    piece.style.background = colours[index % colours.length];
    burst.append(piece);
  }
  document.body.append(burst);
  window.setTimeout(() => burst.remove(), CELEBRATE_MS + 300);
}

function savedCheck() {
  const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mark.setAttribute('viewBox', '0 0 52 52');
  mark.setAttribute('class', 'saved-check');
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = '<circle cx="26" cy="26" r="23"/><path d="m15 27 7 7 15-16"/>';
  return mark;
}

function resetOrder() {
  orderId = window.crypto.randomUUID();
  chosenPainterId = '';
  painterQuery.value = '';
  paintQuery.value = '';
  showPainterSearch();
  limitDateToToday();
  orderForm.elements.date.value = today();
  dateField.hidden = true;
  $('#change-date').hidden = false;
  orderLines.replaceChildren();
  status(orderForm);
  updateOrderSummary();
}

function renderOrderForm() {
  const ready = availableProducts.length > 0;
  orderForm.hidden = !ready;
  orderSetup.hidden = ready;
  if (!orderId) resetOrder();
  renderChosenPainter();
  updateOrderSummary();
}

function showSaved(order) {
  const summary = summaryFor(order.painterId);
  const draft = whatsappDraft(state, order, shopName);
  const actions = element('div', undefined, 'actions');
  if (draft) {
    const whatsapp = link('Send WhatsApp message', draft.url, 'button whatsapp');
    whatsapp.target = '_blank';
    whatsapp.rel = 'noopener noreferrer';
    actions.append(whatsapp);
  }
  actions.append(action('View order', 'view', order.id, 'button outline'), action('Start next order', 'next', undefined, 'button outline'));
  const title = element('p', `Saved ${order.number} — ${order.painterName} earned ${formatPoints(order.points)} points`, 'saved-title');
  title.prepend(savedCheck());
  const step = REWARD_MILESTONE * 10000;
  const reached = Math.floor(summary.total / step);
  const milestone = reached > Math.floor((summary.total - order.points) / step);
  orderSaved.replaceChildren(
    title,
    element('p', `${order.painterName} now has ${formatPoints(summary.total)} points.`),
    ...(milestone ? [element('p', `Milestone! ${order.painterName} has passed ${formatPoints(reached * step)} points.`, 'milestone')] : []),
    actions,
  );
  orderSaved.hidden = false;
  orderSaved.classList.remove('appear');
  void orderSaved.offsetWidth;
  orderSaved.classList.add('appear');
  if (milestone) celebrate();
}

// Painters' points

function showPainterHistory(painterId) {
  filters.reset();
  filters.elements.selectedPainter.value = painterId;
  renderHistory();
  window.location.hash = 'history';
}

function painterNameButton(summary) {
  const button = action(summary.name, 'history', summary.painterId, 'link-button');
  button.title = `See ${summary.name}’s orders`;
  return button;
}

function renderBoard() {
  boardList.replaceChildren();
  const ranked = [...summaries.values()];
  if (!state.orders.length || !ranked.length) {
    emptyRow(boardList, 4, 'Painters’ points will appear here after the first order.');
    return;
  }
  for (const [index, summary] of ranked.slice(0, BOARD_SIZE).entries()) {
    const row = element('tr');
    const name = cell(row, undefined, { header: true });
    name.append(element('span', String(index + 1), 'rank'), painterNameButton(summary));
    cell(row, formatPoints(summary.thisMonth), { numeric: true });
    cell(row, formatPoints(summary.total), { numeric: true }).classList.add('strong');
    cell(row, formatLastPurchase(summary.lastPurchase, today()), { numeric: true });
    boardList.append(row);
  }
  labelCells(boardList);
}

// Other pages

function renderProducts() {
  const search = productSearch.value.trim().toLowerCase();
  productList.replaceChildren();
  const products = state.products.filter((product) => product.name.toLowerCase().includes(search));
  if (products.length === 0) emptyRow(productList, 4, state.products.length ? 'No matching paints.' : 'Add your first paint using the form.');
  for (const product of products) {
    const row = element('tr');
    cell(row, product.name, { header: true });
    cell(row, formatQuantity(product.rate), { numeric: true });
    cell(row).append(element('span', product.archived ? 'Hidden' : 'In use', product.archived ? 'badge inactive' : 'badge'));
    const actions = element('div', undefined, 'actions');
    actions.append(action('Edit', 'edit', product.id), action(product.archived ? 'Show in orders' : 'Hide from orders', product.archived ? 'reactivate' : 'archive', product.id));
    cell(row).append(actions);
    productList.append(row);
  }  labelCells(productList);
}

function renderPainters() {
  const search = painterSearch.value.trim().toLowerCase();
  const phoneSearch = search.replace(/\D/g, '');
  const searchIsPhone = /^[\d+()\s-]+$/.test(search) && phoneSearch.length > 0;
  painterList.replaceChildren();
  const painters = state.painters.filter((painter) => painter.name.toLowerCase().includes(search)
    || (searchIsPhone && painter.phone.includes(phoneSearch)));
  if (painters.length === 0) emptyRow(painterList, 6, state.painters.length ? 'No matching painters.' : 'Add your first painter using the form, or while recording an order.');
  for (const painter of painters) {
    const summary = summaryFor(painter.id);
    const row = element('tr');
    cell(row, painter.name, { header: true });
    cell(row, formatPhone(painter.phone));
    cell(row, formatPoints(summary.thisMonth), { numeric: true });
    cell(row, formatPoints(summary.total), { numeric: true }).classList.add('strong');
    cell(row, formatLastPurchase(summary.lastPurchase, today()), { numeric: true });
    const actions = element('div', undefined, 'actions');
    actions.append(action('Edit', 'edit', painter.id), action('History', 'history', painter.id));
    const draft = balanceWhatsappDraft(state, painter, shopName);
    if (draft) actions.append(whatsappButton(draft.url, `Send ${painter.name} their points on WhatsApp`));
    cell(row).append(actions);
    painterList.append(row);
  }  labelCells(painterList);
}

function renderHistory() {
  const search = filters.elements.query.value.trim().toLowerCase();
  const selectedPainter = filters.elements.selectedPainter.value;
  const from = filters.elements.from.value;
  const to = filters.elements.to.value;
  historyList.replaceChildren();
  if (from && to && from > to) {
    $('#history-results').textContent = 'The from date must be on or before the to date.';
    return;
  }
  const names = new Map(state.painters.map((painter) => [painter.id, painter.name]));
  const orders = [...state.orders].reverse().filter((order) => {
    const text = `${order.number} ${order.painterName} ${names.get(order.painterId)}`.toLowerCase();
    return text.includes(search) && (!selectedPainter || order.painterId === selectedPainter)
      && (!from || order.date >= from) && (!to || order.date <= to);
  }).sort((first, second) => second.date.localeCompare(first.date));
  $('#history-results').textContent = `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`;
  if (!orders.length) emptyRow(historyList, 7, state.orders.length ? 'No orders match these filters.' : 'Saved purchases will appear here.');
  for (const order of orders) {
    const row = element('tr');
    const litres = order.lines.reduce((sum, item) => sum + item.litres, 0);
    cell(row, order.number, { header: true });
    cell(row, formatDate(order.date));
    cell(row, order.painterName);
    cell(row, formatQuantity(litres), { numeric: true });
    cell(row, formatPoints(order.points), { numeric: true });
    cell(row).append(element('span', order.voided ? 'Cancelled' : 'Saved', order.voided ? 'badge inactive' : 'badge'));
    cell(row).append(action('View order', 'view', order.id));
    historyList.append(row);
  }  labelCells(historyList);
}

function renderDetails(order) {
  $('#detail-title').textContent = `Order ${order.number}`;
  const created = headingTime.format(new Date(order.createdAt));
  $('#detail-subtitle').textContent = `${order.painterName} · Purchase ${formatDate(order.date)} · Recorded ${created}`;
  const detailLines = $('#detail-lines');
  detailLines.replaceChildren();
  for (const item of order.lines) {
    const row = element('tr');
    cell(row, item.name, { header: true });
    cell(row, formatQuantity(item.litres), { numeric: true });
    cell(row, formatQuantity(item.rate), { numeric: true });
    cell(row, formatPoints(item.points), { numeric: true });
    detailLines.append(row);
  }
  labelCells(detailLines);
  $('#detail-total').textContent = `Points earned: ${formatPoints(order.points)}`;
  const voidDetails = $('#void-details');
  voidDetails.hidden = !order.voided;
  if (order.voided) voidDetails.textContent = `Cancelled ${headingTime.format(new Date(order.voided.at))}. Reason: ${order.voided.reason}`;
  $('#void-controls').hidden = Boolean(order.voided);
  const draft = whatsappDraft(state, order, shopName);
  $('#detail-whatsapp').hidden = !draft;
  const whatsappLink = $('#whatsapp-link');
  if (draft) {
    $('#whatsapp-message').textContent = draft.text;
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
  $('#void-controls').open = false;
  renderDetails(order);
  if (!dialog.open) dialog.showModal();
}

let noticeTimer;
function showNotice(message) {
  const notice = $('#page-notice');
  notice.textContent = '✓ ' + message;
  notice.hidden = false;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 6000);
}

function countText(data) {
  const count = (length, noun) => `${length} ${noun}${length === 1 ? '' : 's'}`;
  return [count(data.products.length, 'paint'), count(data.painters.length, 'painter'), count(data.orders.length, 'order')].join(', ');
}

function render(next) {
  state = next;
  $('#startup-error').hidden = true;
  availableProducts = state.products.filter((product) => !product.archived);
  summaries = new Map(painterSummaries(state, today()).map((summary) => [summary.painterId, summary]));
  const names = new Map();
  for (const painter of state.painters) {
    const name = painter.name.toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  painterOptions = state.painters.map((painter) => ({
    id: painter.id,
    name: names.get(painter.name.toLowerCase()) > 1 ? `${painter.name} (${formatPhone(painter.phone)})` : painter.name,
  }));
  fillSelect(filters.elements.selectedPainter, painterOptions, 'All painters');
  renderOrderForm();
  renderBoard();
  renderProducts();
  renderPainters();
  renderHistory();
  $('#record-count').textContent = countText(state);
  if (dialog.open) {
    const order = state.orders.find((entry) => entry.id === openOrderId);
    if (order) renderDetails(order);
    else dialog.close();
  }
  if (deleteDialog.open && !state.orders.some((entry) => entry.id === openOrderId)) deleteDialog.close();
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

function bindOrder() {
  createCombobox({
    input: painterQuery,
    list: $('#painter-options'),
    getOptions: painterChoices,
    onPick(option, query) {
      if (option.kind === 'add') openNewPainter(query);
      else choosePainter(option.id);
    },
  });
  createCombobox({
    input: paintQuery,
    list: $('#paint-options'),
    getOptions: paintChoices,
    onPick(option) {
      paintQuery.value = '';
      addPaint(option.id);
    },
  });

  $('#change-painter').addEventListener('click', () => {
    chosenPainterId = '';
    showPainterSearch();
    updateOrderSummary();
    painterQuery.focus();
  });
  $('#cancel-new-painter').addEventListener('click', () => {
    newPainter.hidden = true;
    painterQuery.focus();
  });
  const addButton = $('#add-new-painter');
  addButton.addEventListener('click', async () => {
    if (addButton.disabled) return;
    addButton.disabled = true;
    status($('#new-painter-status'));
    try {
      const details = {
        name: orderForm.elements.newPainterName.value,
        phone: orderForm.elements.newPainterPhone.value,
        whatsapp: orderForm.elements.newPainterWhatsapp.checked,
      };
      const change = await repository.transact((draft) => savePainter(draft, details));
      render(change.state);
      choosePainter(change.result);
      paintQuery.focus();
    } catch (error) {
      status($('#new-painter-status'), error.message, true);
    } finally {
      addButton.disabled = false;
    }
  });

  // Enter never saves the order by accident; in the new-painter fields it adds the painter.
  orderForm.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.target.matches('button, [role="combobox"]')) return;
    event.preventDefault();
    if (newPainter.contains(event.target)) addButton.click();
  });

  orderLines.addEventListener('click', (event) => {
    const quick = event.target.closest('[data-add]');
    const remove = event.target.closest('[data-remove]');
    const row = event.target.closest('tr');
    if (quick) {
      const litres = row.querySelector('[data-litres]');
      const next = addLitres(litres.value, Number(quick.dataset.add));
      if (next === null) {
        status(orderForm, 'Litres can be up to 9,999.99.', true);
        return;
      }
      litres.value = next;
      orderSaved.hidden = true;
      status(orderForm);
      updateOrderSummary();
    } else if (remove) {
      row.remove();
      updateOrderSummary();
      paintQuery.focus();
    }
  });

  $('#change-date').addEventListener('click', () => {
    dateField.hidden = false;
    $('#change-date').hidden = true;
    orderForm.elements.date.focus();
  });

  orderForm.addEventListener('focusin', limitDateToToday);
  orderForm.addEventListener('input', (event) => {
    orderSaved.hidden = true;
    if (!newPainter.contains(event.target)) status(orderForm);
    updateOrderSummary();
  });

  saveWith(orderForm, async () => {
    const payload = {
      id: orderId, painterId: chosenPainterId, date: orderForm.elements.date.value,
      lines: [...orderLines.rows].map((row) => {
        const product = availableProducts.find((entry) => entry.id === row.dataset.productId);
        return {
          productId: row.dataset.productId, litres: row.querySelector('[data-litres]').value,
          expectedRate: product?.rate, expectedName: product?.name,
        };
      }),
    };
    if (!payload.painterId) {
      painterQuery.focus();
      throw new Error('Choose who is buying in step 1.');
    }
    if (!payload.lines.length) {
      paintQuery.focus();
      throw new Error('Add at least one paint in step 2.');
    }
    let change;
    try {
      change = await repository.transact((draft) => createOrder(draft, payload));
    } catch (error) {
      render(repository.read());
      throw error;
    }
    render(change.state);
    resetOrder();
    showSaved(change.result);
  });
}

function bind() {
  for (const [form, noun] of [[productForm, 'paint'], [painterForm, 'painter']]) {
    form.querySelector('[data-cancel]').addEventListener('click', () => setFormMode(form, noun));
  }

  saveWith(productForm, async () => {
    const editing = productForm.dataset.editId;
    const data = { id: editing, name: productForm.elements.productName.value, rate: productForm.elements.rate.value };
    const change = await repository.transact((draft) => saveProduct(draft, data));
    setFormMode(productForm, 'paint');
    render(change.state);
    status(productForm, editing ? 'Paint updated.' : 'Paint added. It can now be used in orders.');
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
      setFormMode(productForm, 'paint', product.id);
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
      status(productForm, archived ? `${product.name} is hidden from new orders.` : `${product.name} can be used in orders again.`);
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
      showPainterHistory(painter.id);
      return;
    }
    setFormMode(painterForm, 'painter', painter.id);
    painterForm.elements.painterName.value = painter.name;
    painterForm.elements.phone.value = formatPhone(painter.phone);
    painterForm.elements.whatsapp.checked = painter.whatsapp;
    painterForm.elements.painterName.focus();
  });

  boardList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="history"]');
    if (button) showPainterHistory(button.dataset.id);
  });

  productSearch.addEventListener('input', renderProducts);
  painterSearch.addEventListener('input', renderPainters);
  filters.addEventListener('input', renderHistory);
  filters.addEventListener('reset', () => queueMicrotask(renderHistory));
  filters.addEventListener('submit', (event) => event.preventDefault());

  bindOrder();

  function routeToOrder(event) {
    const button = event.target.closest('[data-action]');
    if (button?.dataset.action === 'view') showOrder(button.dataset.id);
    if (button?.dataset.action === 'next') {
      orderSaved.hidden = true;
      painterQuery.focus();
    }
  }

  $('#delete-order').addEventListener('click', () => {
    const order = state.orders.find((entry) => entry.id === openOrderId);
    if (!order) return;
    $('#delete-title').textContent = `Delete order ${order.number} permanently?`;
    $('#delete-effect').textContent = order.voided
      ? `This order was already cancelled, so ${order.painterName}’s points don’t change. It will disappear from History.`
      : `${order.painterName}’s total goes down by ${formatPoints(order.points)} points, and the order disappears from History.`;
    status($('#delete-status'));
    deleteDialog.showModal();
  });
  $('#keep-order').addEventListener('click', () => deleteDialog.close());
  const confirmDelete = $('#confirm-delete');
  confirmDelete.addEventListener('click', async () => {
    if (confirmDelete.disabled) return;
    confirmDelete.disabled = true;
    try {
      const change = await repository.transact((draft) => deleteOrder(draft, openOrderId));
      deleteDialog.close();
      dialog.close();
      if (orderSaved.querySelector('[data-id]')?.dataset.id === change.result.id) orderSaved.hidden = true;
      render(change.state);
      showNotice(`Order ${change.result.number} was deleted permanently.`);
    } catch (error) {
      status($('#delete-status'), error.message, true);
    } finally {
      confirmDelete.disabled = false;
    }
  });

  historyList.addEventListener('click', routeToOrder);
  orderSaved.addEventListener('click', routeToOrder);
  saveWith(voidForm, async () => {
    const id = openOrderId;
    const reason = voidForm.elements.reason.value;
    const change = await repository.transact((draft) => voidOrder(draft, id, reason));
    if (orderSaved.querySelector('[data-id]')?.dataset.id === id) orderSaved.hidden = true;
    render(change.state);
  });

  $('#download-backup').addEventListener('click', () => {
    const output = $('#backup-status');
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
      $('#restore-count').textContent = `Backup: ${countText(backup)}.`;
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
    setFormMode(productForm, 'paint');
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

// Online (a records server answers /api/data): records are shared by every signed-in device.
// On the shop-computer launchers there is no server, so records stay in this browser.
function showSignIn(message = '') {
  needsSignIn = true;
  signOutButton.hidden = true;
  $('#account-label').hidden = true;
  dialog.close();
  deleteDialog.close();
  status(signinForm, message, Boolean(message));
  selectPage();
  (signinForm.elements.username.value ? signinForm.elements.password : signinForm.elements.username).focus();
}

// Shows whose records these are: colours, shop name, and the logo for Sutha Traders only.
function showAccount(account) {
  if (!account) return;
  rememberShop(account);
  shopName = account.shop;
  document.documentElement.dataset.theme = account.theme;
  const place = account.location ? `${account.shop}, ${account.location}` : account.shop;
  document.title = `Painter Rewards · ${place}`;
  const ownLogo = account.shop.toLowerCase() === 'sutha traders';
  $('#brand-logo').hidden = !ownLogo;
  $('#shop-badge').hidden = ownLogo;
  $('#shop-badge').textContent = account.shop;
  $('#shop-location').textContent = account.location || '';
  $('#shop-location').hidden = !account.location;
  $('#account-avatar').textContent = account.name.trim().charAt(0).toUpperCase();
  $('#account-name').textContent = account.name;
  $('#account-label').hidden = false;
}

// The loading screen shows the shop last signed in on this device, before the server answers.
// Only the shop name, place, and colours are kept: nothing private.
function rememberShop({ shop, location, theme }) {
  try {
    window.localStorage.setItem(LAST_SHOP, JSON.stringify({ shop, location, theme }));
  } catch {
    // Storage may be blocked; the loading screen then shows the Sutha Traders logo.
  }
}

function showLoading() {
  let last = {};
  try {
    last = JSON.parse(window.localStorage.getItem(LAST_SHOP)) || {};
  } catch {
    // Nothing saved yet.
  }
  const shop = typeof last.shop === 'string' && last.shop ? last.shop : 'Sutha Traders';
  if (typeof last.theme === 'string') document.documentElement.dataset.theme = last.theme;
  const ownLogo = shop.toLowerCase() === 'sutha traders';
  $('#loading-logo').hidden = !ownLogo;
  $('#loading-shop').hidden = ownLogo;
  $('#loading-shop').textContent = shop;
  $('#loading-place').textContent = typeof last.location === 'string' ? last.location : '';
  $('#loading-place').hidden = !$('#loading-place').textContent;
}

function hideLoading() {
  document.documentElement.classList.add('ready');
  const cover = $('#loading');
  cover.classList.add('done');
  cover.setAttribute('aria-hidden', 'true');
  window.setTimeout(() => { cover.hidden = true; }, 300);
}

async function openRecords() {
  await repository.load();
  showAccount(repository.account());
  render(repository.read());
  needsSignIn = false;
  signOutButton.hidden = false;
  selectPage();
}

async function refreshRecords() {
  if (needsSignIn || refreshing || document.hidden || !state) return;
  refreshing = true;
  try {
    if (await repository.refresh()) render(repository.read());
  } catch (error) {
    if (error.signedOut) showSignIn(error.message);
    // Otherwise the connection dropped for a moment; the next check tries again.
  } finally {
    refreshing = false;
  }
}

function bindOnline() {
  $('#restore-help').textContent = 'Restoring replaces the shared records on every device with the contents of the backup.';
  saveWith(signinForm, async () => {
    await repository.signIn(signinForm.elements.username.value, signinForm.elements.password.value);
    // After a session ended mid-work, start afresh so nothing from before stays on screen.
    if (state) {
      window.location.reload();
      return;
    }
    signinForm.reset();
    await openRecords();
  });
  signOutButton.addEventListener('click', async () => {
    try {
      await repository.signOut();
    } finally {
      // A fresh page leaves none of the records on screen.
      window.location.reload();
    }
  });
  window.setInterval(refreshRecords, REFRESH_EVERY);
  document.addEventListener('visibilitychange', refreshRecords);
  window.addEventListener('focus', refreshRecords);
}

async function start() {
  const online = createCloudRepository({ fetch: window.fetch.bind(window), locks: navigator.locks });
  const found = await online.connect();
  if (found === 'local') {
    repository = createRepository(window.localStorage, navigator.locks);
    bind();
    render(repository.read());
    return;
  }
  repository = online;
  bind();
  bindOnline();
  if (found === 'signed-out') showSignIn();
  else await openRecords();
}

showLoading();
selectPage();
window.addEventListener('hashchange', selectPage);
start().catch(fatal).finally(hideLoading);
