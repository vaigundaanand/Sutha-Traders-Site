export const STORAGE_KEY = 'sutha-traders-rewards-v1';

const MAX_HUNDREDTHS = 999999;
const SHOP_TIME_ZONE = 'Asia/Kolkata';
const pointsFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });
const quantityFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const shopDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: SHOP_TIME_ZONE });
const displayDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function cleanText(value, label, maxLength = 80) {
  check(typeof value === 'string', `Enter ${label}.`);
  const text = value.trim();
  check(text.length > 0 && text.length <= maxLength, `Enter ${label} (up to ${maxLength} characters).`);
  return text;
}

export function toHundredths(value, label, { allowZero = false } = {}) {
  const text = String(value).trim();
  const valid = /^(?:\d{1,4}(?:\.\d{1,2})?|\.\d{1,2})$/.test(text);
  const number = Math.round(Number(text) * 100);
  check(valid && number <= MAX_HUNDREDTHS && (allowZero || number > 0),
    `Enter ${label} up to 9,999.99 with up to two decimal places${allowZero ? '.' : ' and greater than zero.'}`);
  return number;
}

export function normalizePhone(input) {
  const text = input.trim();
  check(/^\+?[\d\s()-]+$/.test(text), 'Enter a phone number with its country code, or a 10-digit Indian mobile number.');
  let digits = text.replace(/\D/g, '');
  if (!text.startsWith('+')) {
    if (/^0[6-9]\d{9}$/.test(digits)) digits = digits.slice(1);
    if (/^[6-9]\d{9}$/.test(digits)) digits = '91' + digits;
    else check(digits.length > 10, 'Include the country code for numbers outside India.');
  }
  check(/^[1-9]\d{9,14}$/.test(digits), 'Enter a valid phone number with its country code.');
  return digits;
}

export const today = () => shopDateFormat.format(new Date());
export const formatDate = (date) => displayDate.format(new Date(date + 'T00:00:00Z'));
export const formatQuantity = (hundredths) => quantityFormat.format(hundredths / 100);
export const formatPoints = (units) => pointsFormat.format(units / 10000);

function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = new Date(date + 'T00:00:00Z');
  return Number.isFinite(time.valueOf()) && time.toISOString().slice(0, 10) === date;
}

function validTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

function amount(value, minimum = 0) {
  return Number.isSafeInteger(value) && value >= minimum && value <= MAX_HUNDREDTHS;
}

function validId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id);
}

function formatOrderNumber(value) {
  return `ST-${String(value).padStart(5, '0')}`;
}

function orderNumberValue(number) {
  const match = typeof number === 'string' ? /^ST-(\d{5,15})$/.exec(number) : null;
  return match ? Number(match[1]) : NaN;
}

// The highest order number ever issued. Deleted orders keep their numbers retired.
function lastOrderNumber(data) {
  return data.orders.reduce((last, order) => Math.max(last, orderNumberValue(order.number)), data.lastOrderNumber ?? 0);
}

export function newState() {
  return { version: 1, revision: 0, lastOrderNumber: 0, products: [], painters: [], orders: [] };
}

export function validateBackup(data) {
  check(data?.version === 1 && Number.isSafeInteger(data.revision) && data.revision >= 0
    && Array.isArray(data.products) && Array.isArray(data.painters) && Array.isArray(data.orders),
  'This file is not a supported Sutha Traders backup.');
  const productIds = new Set();
  const productNames = new Set();
  for (const product of data.products) {
    check(product && validId(product.id) && !productIds.has(product.id)
      && amount(product.rate) && typeof product.archived === 'boolean', 'The backup contains an invalid product.');
    const key = cleanText(product.name, 'a product name').toLowerCase();
    check(!productNames.has(key), 'The backup contains duplicate product names.');
    productIds.add(product.id);
    productNames.add(key);
  }
  const painterIds = new Set();
  const phones = new Set();
  for (const painter of data.painters) {
    check(painter && validId(painter.id) && !painterIds.has(painter.id)
      && typeof painter.phone === 'string' && /^[1-9]\d{9,14}$/.test(painter.phone)
      && !phones.has(painter.phone) && typeof painter.whatsapp === 'boolean', 'The backup contains an invalid painter.');
    cleanText(painter.name, 'a painter name');
    painterIds.add(painter.id);
    phones.add(painter.phone);
  }
  const orderIds = new Set();
  const activeBalances = new Map();
  let previousNumber = 0;
  for (const order of data.orders) {
    const numberValue = orderNumberValue(order?.number);
    check(order && validId(order.id) && !orderIds.has(order.id)
      && Number.isSafeInteger(numberValue) && numberValue > previousNumber
      && painterIds.has(order.painterId) && validDate(order.date) && validTimestamp(order.createdAt)
      && Array.isArray(order.lines) && order.lines.length > 0, 'The backup contains an invalid order.');
    cleanText(order.painterName, 'a painter name');
    for (const line of order.lines) {
      check(line && productIds.has(line.productId) && amount(line.litres, 1) && amount(line.rate)
        && line.points === line.litres * line.rate, `The backup contains an invalid line on ${order.number}.`);
      cleanText(line.name, 'a product name');
    }
    const total = order.lines.reduce((sum, line) => sum + line.points, 0);
    check(Number.isSafeInteger(total) && total === order.points, `The points on ${order.number} do not match its order lines.`);
    if (order.voided !== null) {
      check(validTimestamp(order.voided?.at), `The backup contains an invalid void date on ${order.number}.`);
      cleanText(order.voided.reason, 'a void reason', 240);
    } else {
      const balance = (activeBalances.get(order.painterId) || 0) + order.points;
      check(Number.isSafeInteger(balance), 'The backup contains a balance above the supported points total.');
      activeBalances.set(order.painterId, balance);
    }
    orderIds.add(order.id);
    previousNumber = numberValue;
  }
  if (data.lastOrderNumber !== undefined) {
    check(Number.isSafeInteger(data.lastOrderNumber) && data.lastOrderNumber >= previousNumber,
      'The backup contains an invalid last order number.');
  }
  return data;
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Choose a valid JSON backup file.');
  }
  return validateBackup(data);
}

export function createRepository(storage, locks) {
  const snapshot = () => storage.getItem(STORAGE_KEY);
  const exclusive = (work) => locks ? locks.request(STORAGE_KEY, work) : work();

  function read() {
    const saved = snapshot();
    return saved === null ? newState() : parseBackup(saved);
  }

  function write(state) {
    validateBackup(state);
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      throw new Error('The browser could not save this change. Browser storage may be full or unavailable.');
    }
    return state;
  }

  return {
    read,
    snapshot,
    async transact(change) {
      return exclusive(() => {
        const previous = read();
        const draft = structuredClone(previous);
        const { result, unchanged } = change(draft);
        if (unchanged) return { state: previous, result };
        draft.revision = previous.revision + 1;
        return { state: write(draft), result };
      });
    },
    async restore(backup, expectedSnapshot) {
      return exclusive(() => {
        check(snapshot() === expectedSnapshot, 'Records changed while this backup was open. Select the file again before restoring.');
        const state = structuredClone(validateBackup(backup));
        let revision = 0;
        try {
          revision = read().revision;
        } catch {
          // A validated backup can recover a damaged local record.
        }
        state.revision = revision + 1;
        return { state: write(state) };
      });
    },
  };
}

export function saveProduct(data, { id, name, rate }) {
  const cleanName = cleanText(name, 'a product name');
  check(!data.products.some((product) => product.id !== id && product.name.toLowerCase() === cleanName.toLowerCase()),
    'A product with this name already exists.');
  const newRate = toHundredths(rate, 'points per litre', { allowZero: true });
  if (id) {
    const product = data.products.find((entry) => entry.id === id);
    check(product, 'This product could not be found.');
    Object.assign(product, { name: cleanName, rate: newRate });
    return { result: product.id };
  }
  const product = { id: globalThis.crypto.randomUUID(), name: cleanName, rate: newRate, archived: false };
  data.products.push(product);
  return { result: product.id };
}

export function setProductArchived(data, id, archived) {
  const product = data.products.find((entry) => entry.id === id);
  check(product, 'This product could not be found.');
  product.archived = archived;
  return {};
}

export function savePainter(data, { id, name, phone, whatsapp }) {
  const cleanName = cleanText(name, 'a painter name');
  const digits = normalizePhone(phone);
  check(!data.painters.some((painter) => painter.id !== id && painter.phone === digits),
    'A painter with this phone number already exists.');
  const details = { name: cleanName, phone: digits, whatsapp: Boolean(whatsapp) };
  if (id) {
    const painter = data.painters.find((entry) => entry.id === id);
    check(painter, 'This painter could not be found.');
    Object.assign(painter, details);
    return { result: painter.id };
  }
  const painter = { id: globalThis.crypto.randomUUID(), ...details };
  data.painters.push(painter);
  return { result: painter.id };
}

export function painterBalance(data, painterId) {
  return data.orders.reduce((balance, order) => (
    order.painterId === painterId && !order.voided ? balance + order.points : balance
  ), 0);
}

export function createOrder(data, { id, painterId, date, lines }) {
  const existing = data.orders.find((order) => order.id === id);
  if (existing) return { result: existing, unchanged: true };
  const painter = data.painters.find((entry) => entry.id === painterId);
  check(validId(id) && painter, 'Choose a painter for the order.');
  check(validDate(date), 'Enter a valid purchase date.');
  check(date <= today(), 'Enter a purchase date that is today or earlier.');
  check(lines.length > 0, 'Add at least one paint product.');
  const items = lines.map((line) => {
    const product = data.products.find((entry) => entry.id === line.productId);
    check(product && !product.archived, 'An item is unavailable. Choose an active product.');
    check(product.rate === line.expectedRate && product.name === line.expectedName,
      'A product changed while this order was open. Review the updated product and points, then save again.');
    const litres = toHundredths(line.litres, 'litres');
    return { productId: product.id, name: product.name, litres, rate: product.rate, points: litres * product.rate };
  });
  const points = items.reduce((sum, line) => sum + line.points, 0);
  check(Number.isSafeInteger(points + painterBalance(data, painterId)), 'This order exceeds the supported points total.');
  const numberValue = lastOrderNumber(data) + 1;
  data.lastOrderNumber = numberValue;
  const order = {
    id, number: formatOrderNumber(numberValue), painterId, painterName: painter.name, date,
    createdAt: new Date().toISOString(), lines: items, points, voided: null,
  };
  data.orders.push(order);
  return { result: order };
}

export function voidOrder(data, id, reason) {
  const order = data.orders.find((entry) => entry.id === id);
  check(order, 'This order could not be found.');
  check(!order.voided, 'This order is already voided.');
  order.voided = { reason: cleanText(reason, 'a reason for voiding', 240), at: new Date().toISOString() };
  return { result: order };
}

// Removes an order and every trace of it from the records. Its number is never issued again.
export function deleteOrder(data, id) {
  const index = data.orders.findIndex((entry) => entry.id === id);
  check(index >= 0, 'This order could not be found.');
  data.lastOrderNumber = lastOrderNumber(data);
  const [order] = data.orders.splice(index, 1);
  return { result: order };
}

export function balanceWhatsappDraft(data, painter, shop = 'Sutha Traders') {
  if (!painter?.whatsapp) return null;
  const text = `Hi ${painter.name}, you have ${formatPoints(painterBalance(data, painter.id))} reward points at ${shop}. Thank you!`;
  return { text, url: `https://wa.me/${painter.phone}?text=${encodeURIComponent(text)}` };
}

export function whatsappDraft(data, order, shop = 'Sutha Traders') {
  const painter = data.painters.find((entry) => entry.id === order.painterId);
  if (!painter?.whatsapp || order.voided) return null;
  const text = `Hi ${painter.name}, you earned ${formatPoints(order.points)} reward points on your purchase at ${shop} on ${formatDate(order.date)} (${order.number}). Your total is now ${formatPoints(painterBalance(data, painter.id))} points. Thank you!`;
  return { text, url: `https://wa.me/${painter.phone}?text=${encodeURIComponent(text)}` };
}
