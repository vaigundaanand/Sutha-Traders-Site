// Pure helpers for the New order screen and points summaries. No browser APIs, so Node can test them.
import { toHundredths, formatDate } from './rewards.mjs';

const MAX_HUNDREDTHS = 999999;
const PHONE_RUN = /[+(]?\d[\d\s()+-]*/g;

const byName = (first, second) => first.name.localeCompare(second.name, 'en', { sensitivity: 'base' });

// "Ravi 98765 43210" → name "Ravi", phone "98765 43210". Used for searching and to pre-fill a new painter.
export function splitNameAndPhone(query) {
  const text = String(query ?? '');
  const phone = (text.match(PHONE_RUN) || []).join(' ').replace(/\s+/g, ' ').trim();
  const name = text.replace(PHONE_RUN, ' ').replace(/\s+/g, ' ').trim();
  return { name, phone, digits: phone.replace(/\D/g, '') };
}

export function matchPainters(painters, query) {
  const { name, digits } = splitNameAndPhone(query);
  const nameQuery = name.toLowerCase();
  const phoneQuery = digits.replace(/^0+/, '');
  const filterPhone = phoneQuery.length >= 3;
  return painters
    .filter((painter) => painter.name.toLowerCase().includes(nameQuery)
      && (!filterPhone || painter.phone.includes(phoneQuery)))
    .sort(byName);
}

export function matchPaints(products, query) {
  const search = String(query ?? '').trim().toLowerCase();
  return products
    .filter((product) => !product.archived && product.name.toLowerCase().includes(search))
    .sort(byName);
}

// Adds a quick-button amount to the litres text. Returns the new text, or null if it would pass 9,999.99.
export function addLitres(text, step) {
  let current = 0;
  try {
    current = toHundredths(text, 'litres');
  } catch {
    // Empty or invalid text counts as zero, so the button's amount replaces it.
  }
  const next = current + Math.round(step * 100);
  return next > MAX_HUNDREDTHS ? null : String(next / 100);
}

// Each painter's figures from orders that are not cancelled, highest total first.
export function painterSummaries(data, today) {
  const month = today.slice(0, 7);
  const summaries = new Map(data.painters.map((painter) => [painter.id, {
    painterId: painter.id, name: painter.name, phone: painter.phone,
    total: 0, thisMonth: 0, orders: 0, lastPurchase: null,
  }]));
  for (const order of data.orders) {
    const summary = summaries.get(order.painterId);
    if (!summary || order.voided) continue;
    summary.total += order.points;
    if (order.date.startsWith(month)) summary.thisMonth += order.points;
    summary.orders += 1;
    if (!summary.lastPurchase || order.date > summary.lastPurchase) summary.lastPurchase = order.date;
  }
  return [...summaries.values()].sort((first, second) => (
    Number(second.orders > 0) - Number(first.orders > 0) || second.total - first.total || byName(first, second)
  ));
}

export function formatLastPurchase(date, today) {
  if (!date) return 'No purchases yet';
  if (date === today) return 'Today';
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  return date === yesterday ? 'Yesterday' : formatDate(date);
}

// Indian mobiles read as "+91 98765 43210"; other numbers are shown as stored.
export function formatPhone(digits) {
  const indian = /^91(\d{5})(\d{5})$/.exec(digits);
  return indian ? `+91 ${indian[1]} ${indian[2]}` : `+${digits}`;
}
