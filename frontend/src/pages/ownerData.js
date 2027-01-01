import { read, run } from '../backend';
import { day, signed, unitLabel } from '../components/WorkspaceParts';
import { money, quantity } from '../workspace';
import { lagosDate, number, readMany, waitingAndRecent } from './managerData';
import { paymentLabel } from './salesData';

const outcomes = { approved: 'Approved', accepted: 'Approved', declined: 'Declined', rejected: 'Declined', resolved: 'Declined' };
const gapRow = (label, value, text) => [label, value ? signed(value, text) : 'None', value ? 'bad' : 'good'];
const newestFirst = (one, two) => two.time.localeCompare(one.time);

// The figures of a shift that did not match. Each problem the backend found becomes one or two rows.
function shiftRows(problems) {
  return problems.flatMap(({ kind, detail }) => {
    if (kind === 'quantity') {
      const unit = unitLabel(detail.unit);
      return [['Sold by meter', quantity(detail.meter_qty, unit)], ['Sales recorded', quantity(detail.sold_qty, unit)],
        gapRow('Meter difference', detail.qty_difference, quantity(detail.qty_difference, unit))];
    }
    if (kind === 'cash') return [['Cash expected', money(detail.cash_expected_kobo)], ['Cash counted', money(detail.cash_declared_kobo)],
      gapRow('Cash difference', detail.cash_difference_kobo, money(detail.cash_difference_kobo))];
    if (kind === 'payment') return [['Payments not found', detail.unverified_payments, 'bad']];
    return [['Sales SAZY is not sure about', detail?.sales_needing_review || 1, 'bad']];
  });
}

// Everything the owner sees except the chart and the history, which load by themselves.
export async function loadCompany() {
  const [summary, branches, people, products, prices, stock, priceRequests, stockRequests, exceptions, heldSales, corrections, working] = await Promise.all([
    run('get_branch_summary'),
    read('branches', { order: 'name', limit: 1000 }),
    read('profiles', { order: 'full_name', limit: 1000 }),
    read('products', { order: 'name' }),
    read('price_versions', { order: 'effective_from.desc', limit: 1000, fields: 'branch_id,product_id,unit_price_kobo,effective_from' }),
    run('get_stock'),
    waitingAndRecent('price_requests', 'submitted'),
    waitingAndRecent('stock_adjustments', 'requested'),
    waitingAndRecent('exceptions', 'open'),
    waitingAndRecent('held_sales', 'held', {}, 'held_at'),
    waitingAndRecent('corrections', 'requested'),
    read('shift_assignments', { status__in: 'assigned,opening_submitted,opening_verified', limit: 1000, fields: 'attendant_id' }),
  ]);
  const personOf = id => people.find(person => person.user_id === id);
  const nameOf = id => personOf(id)?.full_name || 'Someone who left';
  const productOf = id => products.find(product => product.id === id);
  // A sales rep's correction goes to the branch manager. Only a manager's own request comes here.
  const ownCorrections = corrections.filter(entry => entry.requested_by && personOf(entry.requested_by)?.role !== 'attendant');
  const [sales, payments, entries] = await Promise.all([
    readMany('sales', 'id', ownCorrections.map(entry => entry.original_sale_id), {}),
    readMany('sale_payments', 'sale_id', ownCorrections.map(entry => entry.original_sale_id), { fields: 'sale_id,method' }),
    readMany('shift_assignments', 'shift_id', exceptions.map(entry => entry.shift_id), { fields: 'shift_id,attendant_id' }),
  ]);
  const now = Date.now();
  const decision = (status, note, time) => outcomes[status] && { outcome: outcomes[status], note: note || '', time: time || '' };

  const priceItems = priceRequests.map(entry => {
    const product = productOf(entry.product_id);
    const unit = unitLabel(product?.unit);
    const next = Number(entry.proposed_price_kobo);
    const current = number(prices.find(price => price.branch_id === entry.branch_id && price.product_id === entry.product_id && Date.parse(price.effective_from) <= now)?.unit_price_kobo);
    const decided = decision(entry.status, '', entry.decided_at);
    return { id: entry.id, kind: 'price', branch: entry.branch_id, type: 'Price change', title: (product?.name || 'Product') + ' price change', summary: 'New price: ' + money(next) + ' / ' + unit,
      by: nameOf(entry.requested_by), reason: entry.reason, time: entry.created_at, decision: decided, effect: 'If you approve, the new price is used from the next sale.',
      rows: [!decided && ['Price now', current ? money(current) + ' / ' + unit : 'No price yet'], ['New price', money(next) + ' / ' + unit, 'main'],
        !decided && current && ['Change', signed(next - current, money(next - current))]] };
  });
  const stockItems = stockRequests.map(entry => {
    const tank = stock.find(item => item.tank_id === entry.tank_id);
    const unit = unitLabel(tank?.unit);
    const change = Number(entry.quantity_change);
    const decided = decision(entry.status, entry.decision_note, entry.decided_at);
    return { id: entry.id, kind: 'stock', branch: entry.branch_id, type: 'Stock', title: (tank?.product || 'Stock') + ' stock change', summary: (tank?.tank_label || 'Tank') + ': ' + signed(change, quantity(change, unit)),
      by: nameOf(entry.requested_by), reason: entry.reason, time: entry.created_at, decision: decided, effect: 'If you approve, the stock figure changes right away.',
      rows: [['Tank', tank?.tank_label || 'Unknown'], !decided && ['Stock now', quantity(Number(tank?.expected || 0), unit)], ['Change', signed(change, quantity(change, unit)), 'main'],
        !decided && ['Stock after', quantity(Number(tank?.expected || 0) + change, unit)]] };
  });
  // One shift can have several problems. They are shown and decided together.
  const groups = new Map();
  exceptions.forEach(entry => {
    const key = [entry.shift_id, entry.status, entry.acceptance_note].join('|');
    groups.set(key, [...(groups.get(key) || []), entry]);
  });
  const shiftItems = [...groups.values()].map(group => {
    const [first] = group;
    const rep = nameOf(entries.find(entry => entry.shift_id === first.shift_id)?.attendant_id);
    return { id: first.id, kind: 'shift', shiftId: first.shift_id, branch: first.branch_id, type: 'Shift', title: 'Shift does not match', summary: 'Sales rep: ' + rep,
      by: nameOf(first.raised_by), reason: first.reason, time: first.created_at, decision: decision(first.status, first.acceptance_note?.replace(/^Declined: /, ''), first.accepted_at),
      effect: 'Approve to accept the difference and close the shift. Decline to send it back to the manager.', rows: [['Sales rep', rep], ...shiftRows(group)] };
  });
  const heldItems = heldSales.map(({ payload, ...entry }) => ({ id: entry.id, kind: 'held', branch: entry.branch_id, type: 'Late sale', title: 'Sale from a removed sales rep',
    summary: nameOf(entry.attendant_id) + ': ' + money(Number(payload.total_kobo) || 0), by: '', reason: 'This sale was still on their phone when their access was removed.', time: entry.held_at,
    decision: decision(entry.status, entry.decision_note, entry.decided_at), effect: 'Approve to add this sale to their shift. Decline to leave it out.',
    rows: [['Sales rep', nameOf(entry.attendant_id)], ['Amount', money(Number(payload.total_kobo) || 0), 'main'], ['Quantity', quantity(Number(payload.quantity) || 0, '').trim()],
      ['Paid by', paymentLabel((payload.payments || []).map(payment => payment.method))], ['Sold', day(entry.captured_at)]] }));
  const correctionItems = ownCorrections.flatMap(entry => {
    const sale = sales.find(item => item.id === entry.original_sale_id);
    if (!sale) return [];
    const refund = entry.type === 'refund';
    const next = refund ? Number(entry.refund_kobo) : (entry.new_payments || []).reduce((total, payment) => total + Number(payment.amount_kobo), 0);
    return [{ id: entry.id, kind: 'correction', branch: sale.branch_id, type: refund ? 'Refund' : 'Sale correction', title: refund ? 'Refund' : 'Sale correction', summary: money(Number(sale.total_kobo)) + ' sale',
      by: nameOf(entry.requested_by), reason: entry.reason, time: entry.created_at, decision: decision(entry.status, entry.decision_note, entry.decided_at),
      effect: refund ? 'If you approve, the manager can pay the customer back.' : 'If you approve, SAZY changes the sale to the new amount.',
      rows: [['Sale', money(Number(sale.total_kobo)) + ' · ' + quantity(Number(sale.quantity), unitLabel(sale.unit))], [refund ? 'Pay back' : 'Change it to', refund || next ? money(next) : 'Cancel the sale', 'main'],
        ['Paid by', paymentLabel(payments.filter(payment => payment.sale_id === sale.id).map(payment => payment.method))]] }];
  });

  const person = entry => ({ id: entry.user_id, name: entry.full_name, email: entry.email, phone: entry.phone, branch: entry.branch_id });
  return {
    branches: branches.filter(branch => branch.status === 'active').map(branch => {
      const figures = summary.find(entry => entry.branch_id === branch.id);
      return { id: branch.id, name: branch.name, address: branch.address, city: branch.city, sales: Number(figures?.sales_kobo || 0), shifts: Number(figures?.active_shifts || 0),
        delayed: figures?.sync_status === 'Sync delayed', managers: people.filter(entry => entry.role === 'manager' && entry.status === 'active' && entry.branch_id === branch.id).map(person) };
    }),
    branchNames: Object.fromEntries(branches.map(branch => [branch.id, branch.name])),
    managers: people.filter(entry => entry.role === 'manager' && entry.status === 'active').map(person),
    candidates: people.filter(entry => entry.role === 'attendant' && ['active', 'pending_approval'].includes(entry.status)).map(entry => ({ ...person(entry),
      now: entry.status === 'active' ? 'Sales rep' : 'New sign-up', blocked: working.some(item => item.attendant_id === entry.user_id) ? 'Close their open shift first' : '' })),
    products: products.map(product => ({ id: product.id, name: product.name, unit: unitLabel(product.unit) })),
    requests: [...priceItems, ...stockItems, ...shiftItems, ...heldItems, ...correctionItems].map(entry => ({ ...entry, rows: entry.rows.filter(Boolean) })).toSorted(newestFirst),
  };
}

// Sends the owner's answer. Each kind of request has its own backend action.
export async function decideRequest(request, approve, note) {
  const answer = { p_decision: approve ? 'approve' : 'decline', p_note: note };
  if (request.kind === 'price') return run('decide_price', { p_request_id: request.id, p_decision: answer.p_decision });
  if (request.kind === 'stock') return run('decide_stock_adjustment', { p_id: request.id, ...answer });
  if (request.kind === 'correction') return run('decide_sale_correction', { p_id: request.id, ...answer });
  if (request.kind === 'held') return run('decide_held_sale', { p_id: request.id, p_decision: approve ? 'accept' : 'reject', p_note: note });
  const open = await read('exceptions', { shift_id: request.shiftId, status: 'open', fields: 'id' });
  if (!open.length) throw new Error('This request was already decided.');
  for (const { id } of open) await run(approve ? 'accept_exception' : 'decline_exception', { p_exception_id: id, p_note: note });
}

const monthName = (value, style) => new Intl.DateTimeFormat('en-NG', { month: style, ...(style === 'long' && { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(value + '-01'));
const dayName = value => new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(value));

// The chart works in naira. The last day and the last month are still going on.
export async function loadChart() {
  const { days, months, branches } = await run('get_sales_chart');
  const naira = values => values.map(value => value / 100);
  const monthPeriod = (count, key, label) => ({ key, label, phrase: 'the last ' + count + ' months', unit: 'month',
    points: months.slice(-count).map((value, index) => ({ label: monthName(value, 'short'), name: monthName(value, 'long'), running: index === count - 1 })),
    sales: Object.fromEntries(branches.map(branch => [branch.branch_id, naira(branch.months_kobo).slice(-count)])) });
  return {
    branches: branches.map(branch => ({ id: branch.branch_id, name: branch.name })),
    periods: [
      { key: '1', label: 'This month', phrase: 'this month', unit: 'day',
        points: days.map((value, index) => ({ label: String(Number(value.slice(8))), name: dayName(value), running: index === days.length - 1 })),
        sales: Object.fromEntries(branches.map(branch => [branch.branch_id, naira(branch.days_kobo)])) },
      monthPeriod(6, '6', '6 months'), monthPeriod(12, '12', '12 months'),
    ],
  };
}

// Backend action names in plain words.
const actionNames = {
  'branch.add': 'Branch added', 'branch.update': 'Branch changed', 'product.add': 'Product added', 'tank.add': 'Tank added',
  'outlet.add': 'Pump added', 'outlet.assign': 'Pump assigned', 'outlet.unassign': 'Pump unassigned', 'outlet.issue_reported': 'Pump problem reported',
  'outlet.fault_reported': 'Pump problem reported', 'outlet.clear_fault': 'Pump fixed', 'assignment.opening_submitted': 'Opening reading sent',
  'assignment.opening_approve': 'Shift started', 'assignment.opening_reject': 'Opening reading sent back', 'assignment.closing_submitted': 'Shift ended',
  'assignment.closed_by_manager': 'Shift closed for a sales rep', 'assignment.handover_close': 'Closing figures entered', 'assignment.reassign': 'Sales rep moved to another pump',
  'shift.create': 'Shift opened', 'shift.approve': 'Shift approved', 'shift.exception': 'Shift sent to you', 'shift.reopened': 'Shift opened again', 'sale.held': 'Sale held for you',
  'sale.held_accept': 'Held sale approved', 'sale.held_reject': 'Held sale declined', 'payment.verify': 'Payment checked', 'correction.request': 'Sale correction requested',
  'correction.decide': 'Sale correction decided', 'refund.request': 'Refund requested', 'refund.decide': 'Refund decided', 'refund.paid': 'Refund paid',
  'price.request': 'Price change requested', 'price.decide': 'Price change decided', 'stock.check': 'Tank checked', 'stock.adjust_request': 'Stock change requested',
  'stock.adjust_decide': 'Stock change decided', 'delivery.post': 'Delivery recorded', 'exception.accept': 'Shift difference approved', 'exception.decline': 'Shift sent back to manager',
  'user.register': 'New sign-up', 'user.approve': 'Sign-up approved', 'user.reject': 'Sign-up declined', 'user.appoint': 'Made manager or moved', 'user.disable': 'Access removed',
  'password.reset': 'Password reset', 'password.change': 'Password changed', 'it.unlock': 'Account unlocked', 'it.sign_out': 'Signed out of all phones',
  'it.problem_reported': 'Problem reported', 'it.incident': 'IT problem logged', 'it.incident_update': 'IT problem updated',
};
const inWords = action => { const text = action.replace(/[._]/g, ' '); return text[0].toUpperCase() + text.slice(1); };

// Single sales are left out, because there are too many of them. They are in the sales figures.
export async function loadHistory(branch) {
  const [events, people] = await Promise.all([
    read('audit_log', { action__neq: 'sale.submit', ...(branch && { branch_id: branch }), order: 'id.desc', limit: 200 }),
    read('profiles', { limit: 1000, fields: 'user_id,full_name' }),
  ]);
  const nameOf = id => people.find(person => person.user_id === id)?.full_name;
  return events.map(event => {
    const about = event.new?.name || event.new?.label || (event.entity === 'profiles' && nameOf(event.entity_id));
    const answer = outcomes[event.new?.decision] || { approve: 'Approved', decline: 'Declined', verified: 'Found', failed: 'Not found' }[event.new?.decision || event.new?.status];
    return { id: event.id, branch: event.branch_id, action: (actionNames[event.action] || inWords(event.action)) + (about ? ': ' + about : ''), type: event.action.split('.')[0],
      actor: nameOf(event.actor_id) || 'SAZY', time: event.server_time, note: [answer, event.reason].filter(Boolean).join(' · ') };
  // One answer to a shift with several problems is saved once per problem. It is shown only once.
  }).filter((event, index, all) => event.type !== 'exception' || event.action !== all[index - 1]?.action || event.note !== all[index - 1].note);
}

// A cell that starts with = + - or @ could run as a formula in Excel, so it gets a quote in front.
const cell = value => '"' + String(value ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
export function downloadHistory(events, nameOf) {
  const time = value => new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Lagos' }).format(new Date(value));
  const rows = [['Time', 'Branch', 'Who', 'What happened', 'Note'], ...events.map(event => [time(event.time), nameOf(event.branch), event.actor, event.action, event.note])];
  const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'sazy-history-' + lagosDate() + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}