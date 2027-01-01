import { useSyncExternalStore } from 'react';
import { currentUser, onSessionEnd, run, sendHeldSales } from './backend';

// Every sale is saved on the phone first and stays here until the backend confirms it.
// The sale keeps one ID, so sending it again never records it twice.
const keyOf = userId => 'sazy-unsent-sales-' + userId;
const listeners = new Set();
const none = [];
let remembered = { key: '', text: '', items: none };
let sending = null;

function list(userId) {
  const key = keyOf(userId);
  let text = '';
  try { text = localStorage.getItem(key) || ''; } catch { return none; }
  if (remembered.key !== key || remembered.text !== text) {
    let items = none;
    try { items = JSON.parse(text || '[]'); } catch { /* unreadable: treated as empty */ }
    remembered = { key, text, items };
  }
  return remembered.items;
}
function change(userId, next) {
  localStorage.setItem(keyOf(userId), JSON.stringify(next(list(userId))));
  listeners.forEach(listener => listener());
}
const remove = (userId, id) => change(userId, items => items.filter(item => item.sale.id !== id));
const mark = (userId, id, details) => change(userId, items => items.map(item => item.sale.id === id ? { ...item, ...details } : item));

export const waitingSales = userId => list(userId).filter(item => item.state === 'waiting');

// Throws when the phone cannot store it, so the page never says "saved" when it is not.
export function saveSale(userId, sale, details) {
  change(userId, items => [...items, { sale, ...details, state: 'waiting' }]);
}
export const retrySale = (userId, id) => mark(userId, id, { state: 'waiting', reason: '' });

async function sendAll(userId) {
  const sent = [];
  const tried = new Set();
  let problem = null;
  for (;;) {
    const item = waitingSales(userId).find(entry => !tried.has(entry.sale.id));
    if (!item || currentUser()?.user_id !== userId) break;
    const { id } = item.sale;
    tried.add(id);
    try {
      const reply = await run('submit_sale', { p: item.sale });
      if (['synced', 'needs_review'].includes(reply?.status)) {
        sent.push({ ...item, review: reply.reason || '' });
        remove(userId, id);
      } else if (reply?.status === 'rejected') {
        mark(userId, id, { state: 'rejected', reason: reply.reason });
      }
    } catch (error) {
      problem = error;
      // One refused sale must not hold back the others. Anything else affects all of them, so stop and try later.
      if (![400, 403, 409].includes(error.status)) break;
    }
  }
  return { sent, problem };
}
export function sendSales(userId) {
  sending ||= sendAll(userId).finally(() => { sending = null; });
  return sending;
}

onSessionEnd(async session => {
  if (session.user?.role !== 'attendant') return;
  const userId = session.user.user_id;
  for (const items = waitingSales(userId); items.length;) {
    const results = await sendHeldSales(session.refresh_token, items.splice(0, 50).map(item => item.sale));
    results.forEach(result => result.status === 'rejected'
      ? mark(userId, result.id, { state: 'rejected', reason: result.reason }) : remove(userId, result.id));
  }
});

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener); };
}
export const useUnsentSales = userId => useSyncExternalStore(subscribe, () => list(userId));