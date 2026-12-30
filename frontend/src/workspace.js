import { useSyncExternalStore } from 'react';

export const station = 'Ugbowo Station';
export const attendant = { name: 'Ada Okafor', email: 'ada@sazy.example' };
export const managerName = 'Ivie Aigbe';
export const products = [
  { id: 'pms', name: 'Petrol (PMS)', unit: 'L', price: 95000, opening: 10000 },
  { id: 'ago', name: 'Diesel (AGO)', unit: 'L', price: 125000, opening: 4600 },
  { id: 'dpk', name: 'Kerosene', unit: 'L', price: 110000, opening: 1000 },
  { id: 'lpg', name: 'Cooking gas (LPG)', unit: 'kg', price: 150000, opening: 400 },
];
export const tanks = [
  { id: 'PMS-T01', product: 'pms' },
  { id: 'AGO-T01', product: 'ago' },
  { id: 'DPK-T01', product: 'dpk' },
  { id: 'LPG-T01', product: 'lpg' },
];
export const money = kobo => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(kobo / 100);
export const quantity = (value, unit) => new Intl.NumberFormat('en-NG', { maximumFractionDigits: 3 }).format(value) + ' ' + unit;
export const kobo = value => {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : NaN;
};
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('');
export const outletRecords = [
  { id: 'pms-a', name: 'Pump 02 · Nozzle A', product: 'pms', email: attendant.email },
  { id: 'lpg-a', name: 'LPG Dispenser 01', product: 'lpg', email: 'chidi@sazy.example' },
  { id: 'dpk-a', name: 'Pump 04 · Nozzle A', product: 'dpk', email: '' },
  { id: 'ago-a', name: 'Pump 05 · Nozzle A', product: 'ago', email: '' },
];
const seed = {
  staff: [attendant, { name: 'Chidi Eze', email: 'chidi@sazy.example' }, { name: 'Osas Bello', email: 'osas@sazy.example' }],
  outlets: outletRecords,
  shifts: [{ id: 'shift-demo', email: attendant.email, outlet: 'pms-a', opening: 12420, startedAt: new Date().toISOString(), status: 'opening-review' }],
  sales: [
    { id: 'S018', email: attendant.email, shift: 'shift-demo', product: 'pms', amount: 950000, quantity: 10, unit: 'L', payment: 'Cash', sync: 'shared', recordedAt: new Date().toISOString() },
    { id: 'S017', email: attendant.email, shift: 'shift-demo', product: 'pms', amount: 1900000, quantity: 20, unit: 'L', payment: 'POS', reference: 'POS-783451', sync: 'shared', paymentReview: true, recordedAt: new Date().toISOString() },
  ],
  inventory: [], requests: [], invites: [],
};
const key = 'sazy-workspace-preview-v1';
const listeners = new Set();
function read() {
  try { return JSON.parse(localStorage.getItem(key)) || seed; } catch { return seed; }
}
let current = read();
const emit = () => listeners.forEach(listener => listener());
window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) { current = read(); emit(); }
});
export function updateWorkspace(change) {
  current = read();
  const next = change(current);
  if (next === current) return;
  localStorage.setItem(key, JSON.stringify(next));
  current = next;
  emit();
}
export function useWorkspace() {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => current);
}
export function shareQueuedSales() {
  if (!navigator.onLine) return;
  updateWorkspace(data => data.sales.some(sale => sale.sync === 'queued')
    ? { ...data, sales: data.sales.map(sale => sale.sync === 'queued' ? { ...sale, sync: 'shared' } : sale) }
    : data);
}