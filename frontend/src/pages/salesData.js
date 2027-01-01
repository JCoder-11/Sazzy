import { read } from '../backend';

// Everything a sales rep's page needs, read from the backend and kept on the phone for when there is no internet.
const keyOf = userId => 'sazy-sales-day-' + userId;
const inProgress = ['assigned', 'opening_submitted', 'opening_verified'];
const startOfToday = () => new Date().setHours(0, 0, 0, 0);
export const isToday = value => new Date(value).setHours(0, 0, 0, 0) === startOfToday();
export const unitLabel = unit => unit === 'litre' ? 'L' : unit;
export const paymentLabel = methods => {
  const names = { cash: 'Cash', transfer: 'Transfer', pos: 'POS', office_cash: 'Cash' };
  const unique = [...new Set(methods.map(method => names[method] || method))];
  return unique.length > 1 ? 'Split' : unique[0] || '';
};

export function savedDay(userId) {
  try { return JSON.parse(localStorage.getItem(keyOf(userId))); } catch { return null; }
}
export function keepDay(userId, day) {
  try { localStorage.setItem(keyOf(userId), JSON.stringify(day)); } catch { /* the page still works, only not offline */ }
}

// The price in force at a moment. Approved prices that start later are saved too, so they also work offline.
export function priceAt(day, time = Date.now()) {
  return day?.prices.find(price => Date.parse(price.from) <= time) || null;
}

const saleFields = 'id,assignment_id,product_id,quantity,unit,unit_price_kobo,total_kobo,captured_at,status,review_reason,kind';

// The backend sends large and decimal numbers as text, so they are turned into numbers here.
export async function loadDay(user) {
  const me = user.user_id;
  const [branches, outlets, products, assignments] = await Promise.all([
    read('branches', { id: user.branch_id, fields: 'id,name' }),
    read('outlets', { branch_id: user.branch_id, fields: 'id,label,product_id,status,assigned_to,initial_reading', limit: 1000 }),
    read('products', { fields: 'id,name,unit' }),
    read('shift_assignments', { attendant_id: me, order: 'created_at.desc', limit: 5,
      fields: 'id,shift_id,outlet_id,status,opening_reading,closing_reading,closing_submitted_at,created_at' }),
  ]);
  const current = assignments.find(entry => inProgress.includes(entry.status));
  const last = current || assignments[0] || null;
  const outlet = outlets.find(entry => current ? entry.id === current.outlet_id : entry.assigned_to === me) || null;
  const since = new Date(Math.min(startOfToday(), current ? Date.parse(current.created_at) : Infinity)).toISOString();
  const [prices, shifts, totals, recent, corrections] = await Promise.all([
    outlet ? read('price_versions', { branch_id: user.branch_id, product_id: outlet.product_id, order: 'effective_from.desc', limit: 20,
      fields: 'id,unit_price_kobo,effective_from' }) : [],
    last ? read('shifts', { id: last.shift_id, fields: 'id,status' }) : [],
    read('sales', { attendant_id: me, captured_at__gte: since, order: 'captured_at.desc', limit: 1000, fields: 'id,assignment_id,total_kobo,captured_at,kind' }),
    read('sales', { attendant_id: me, order: 'captured_at.desc', limit: 50, fields: saleFields }),
    read('corrections', { requested_by: me, order: 'created_at.desc', limit: 50, fields: 'original_sale_id,status,created_at' }),
  ]);
  const payments = recent.length ? await read('sale_payments', { sale_id__in: recent.map(sale => sale.id).join(','), limit: 500,
    fields: 'sale_id,method,reference,status' }) : [];
  const product = id => products.find(entry => entry.id === id);

  return {
    branch: branches[0]?.name || '',
    outlet: outlet && { id: outlet.id, name: outlet.label, status: outlet.status, product: product(outlet.product_id)?.name || '',
      productId: outlet.product_id, unit: unitLabel(product(outlet.product_id)?.unit || '') },
    prices: prices.map(price => ({ id: price.id, kobo: Number(price.unit_price_kobo), from: price.effective_from })),
    shift: last && { id: last.id, status: last.status, opening: last.opening_reading === null ? null : Number(last.opening_reading),
      startedAt: last.created_at, endedAt: last.closing_submitted_at, review: shifts[0]?.status || '' },
    totals: totals.map(sale => ({ id: sale.id, shift: sale.assignment_id, kobo: Number(sale.total_kobo), at: sale.captured_at, kind: sale.kind })),
    sales: recent.map(sale => {
      const paid = payments.filter(payment => payment.sale_id === sale.id);
      const electronic = paid.filter(payment => payment.method !== 'cash' && payment.method !== 'office_cash');
      return { id: sale.id, product: product(sale.product_id)?.name || '', quantity: Number(sale.quantity), unit: unitLabel(sale.unit),
        price: Number(sale.unit_price_kobo), kobo: Number(sale.total_kobo), at: sale.captured_at, kind: sale.kind,
        review: sale.status === 'needs_review' ? sale.review_reason || 'check' : '', methods: paid.map(payment => payment.method),
        reference: electronic[0]?.reference || '',
        payment: electronic.some(entry => entry.status === 'failed') ? 'failed'
          : electronic.some(entry => entry.status !== 'verified') ? 'checking' : '',
        correction: corrections.find(entry => entry.original_sale_id === sale.id)?.status || '' };
    }),
  };
}

// Shows a sale as sent at once, without waiting for the next full load.
export function addSent(day, item) {
  const { sale } = item;
  const without = entries => entries.filter(entry => entry.id !== sale.id);
  return { ...day,
    totals: [{ id: sale.id, shift: sale.assignment_id, kobo: sale.total_kobo, at: sale.captured_at, kind: 'sale' }, ...without(day.totals)],
    sales: [{ ...saleFromPhone(item), state: '', review: item.review }, ...without(day.sales)] };
}
export function saleFromPhone({ sale, product, unit, price, state, reason }) {
  const electronic = sale.payments.find(payment => payment.method !== 'cash');
  return { id: sale.id, product, quantity: sale.quantity, unit, price, kobo: sale.total_kobo, at: sale.captured_at, kind: 'sale', review: '',
    methods: sale.payments.map(payment => payment.method), reference: electronic?.reference || '',
    payment: electronic ? 'checking' : '', correction: '', state, reason };
}