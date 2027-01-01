import { read, run } from '../backend';
import { unitLabel } from '../components/WorkspaceParts';

const inProgress = ['assigned', 'opening_submitted', 'opening_verified'];
export const number = value => value === null || value === undefined ? null : Number(value);
export const lagosDate = (daysAgo = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(Date.now() - daysAgo * 86400000);

// Reads many records by their IDs, a hundred at a time so the web address never gets too long.
export async function readMany(name, field, ids, filters) {
  const unique = [...new Set(ids)];
  const groups = Array.from({ length: Math.ceil(unique.length / 100) }, (_, index) => unique.slice(index * 100, index * 100 + 100));
  return (await Promise.all(groups.map(group => read(name, { ...filters, [field + '__in']: group.join(','), limit: 1000 })))).flat();
}

// Every record that still waits for an answer, and the newest ones that were answered.
export const waitingAndRecent = async (name, waiting, filters = {}, time = 'created_at') => (await Promise.all([
  read(name, { ...filters, status: waiting, order: time + '.desc', limit: 200 }),
  read(name, { ...filters, status__neq: waiting, order: time + '.desc', limit: 40 }),
])).flat();

// What the manager must do next for a shift, from the pump's status and the review status.
function stateOf(entry, review) {
  if (entry.status === 'opening_submitted') return 'opening-review';
  if (entry.status === 'opening_verified') return 'active';
  if (entry.status === 'assigned') return 'reading-needed';
  if (entry.status === 'interrupted' && entry.closing_reading === null) return entry.opening_reading === null ? 'closed' : 'handover';
  return { submitted: 'closing-review', reopened: 'closing-review', provisional: 'owner-review' }[review] || 'closed';
}

// The backend sends large and decimal numbers as text, so they are turned into numbers here.
export async function loadBranch(user) {
  const branch = { branch_id: user.branch_id };
  const newest = { order: 'created_at.desc', limit: 50 };
  const [branches, people, outlets, products, prices, stock, faults, openShifts, doneShifts, assignments, exceptions, corrections, payments, recent,
    priceRequests, stockRequests, checks, deliveries, totals] = await Promise.all([
    read('branches', { id: user.branch_id }),
    read('profiles', { ...branch, order: 'full_name', limit: 1000 }),
    read('outlets', { ...branch, order: 'label', limit: 1000 }),
    read('products', { order: 'name' }),
    read('price_versions', { ...branch, order: 'effective_from.desc', limit: 500, fields: 'product_id,unit_price_kobo,effective_from' }),
    run('get_stock'),
    waitingAndRecent('outlet_faults', 'reported'),
    read('shifts', { ...branch, status__neq: 'approved', order: 'created_at.desc', limit: 300 }),
    read('shifts', { ...branch, status: 'approved', order: 'created_at.desc', limit: 50 }),
    read('shift_assignments', { order: 'created_at.desc', limit: 500 }),
    read('exceptions', { ...branch, ...newest }),
    waitingAndRecent('corrections', 'requested', { type: 'correction' }),
    read('sale_payments', { ...branch, method__in: 'transfer,pos', status__in: 'recorded,pending,failed', limit: 500 }),
    read('sales', { ...branch, order: 'captured_at.desc', limit: 100 }),
    waitingAndRecent('price_requests', 'submitted', branch),
    waitingAndRecent('stock_adjustments', 'requested', branch),
    read('stock_checks', { order: 'cutoff_at.desc', limit: 100 }),
    read('deliveries', newest),
    run('get_dashboard', { p_from: lagosDate(1), p_to: lagosDate() }),
  ]);
  // Older sales that a waiting payment or a correction still points to.
  const known = new Set(recent.map(sale => sale.id));
  const older = [...payments.map(entry => entry.sale_id), ...corrections.map(entry => entry.original_sale_id)].filter(id => !known.has(id));
  const [olderSales, salePayments] = await Promise.all([
    readMany('sales', 'id', older, {}),
    readMany('sale_payments', 'sale_id', [...known, ...older], { fields: 'sale_id,method,amount_kobo,reference,status' }),
  ]);

  const nameOf = id => people.find(person => person.user_id === id)?.full_name || 'Someone who left';
  const productOf = id => products.find(product => product.id === id);
  const outletOf = id => outlets.find(outlet => outlet.id === id);
  const reviews = new Map([...openShifts, ...doneShifts].map(shift => [shift.id, shift.status]));
  const now = Date.now();
  const sale = entry => {
    const paid = salePayments.filter(payment => payment.sale_id === entry.id);
    return { id: entry.id, shiftId: entry.shift_id, rep: nameOf(entry.attendant_id), product: productOf(entry.product_id)?.name || '', unit: unitLabel(entry.unit),
      quantity: Number(entry.quantity), price: Number(entry.unit_price_kobo), kobo: Number(entry.total_kobo), at: entry.captured_at, kind: entry.kind,
      review: entry.status === 'needs_review' ? entry.review_reason || 'check' : '', methods: paid.map(payment => payment.method),
      reference: paid.find(payment => payment.reference)?.reference || '',
      checking: paid.some(payment => ['recorded', 'pending'].includes(payment.status) && ['transfer', 'pos'].includes(payment.method)) };
  };
  const allSales = [...recent, ...olderSales].map(sale);
  const saleOf = id => allSales.find(entry => entry.id === id);

  return {
    branch: branches[0]?.name || '',
    people: people.map(person => ({ id: person.user_id, name: person.full_name, email: person.email, phone: person.phone, role: person.role,
      status: person.status, at: person.created_at, reviewedAt: person.activated_at })),
    products: products.map(product => ({ id: product.id, name: product.name, unit: unitLabel(product.unit),
      price: number(prices.find(price => price.product_id === product.id && Date.parse(price.effective_from) <= now)?.unit_price_kobo) })),
    pumps: outlets.filter(outlet => outlet.status !== 'decommissioned').map(outlet => ({ id: outlet.id, name: outlet.label, number: outlet.identifier,
      product: productOf(outlet.product_id)?.name || '', unit: unitLabel(productOf(outlet.product_id)?.unit), status: outlet.status,
      tank: stock.find(tank => tank.tank_id === outlet.tank_id)?.tank_label || '', repId: outlet.assigned_to, rep: outlet.assigned_to && nameOf(outlet.assigned_to),
      busy: assignments.some(entry => entry.outlet_id === outlet.id && inProgress.includes(entry.status)),
      reported: faults.some(fault => fault.outlet_id === outlet.id && fault.status === 'reported') })),
    tanks: stock.map(tank => {
      const check = checks.find(entry => entry.tank_id === tank.tank_id);
      return { id: tank.tank_id, name: tank.tank_label, product: tank.product, unit: unitLabel(tank.unit), expected: Number(tank.expected),
        capacity: number(tank.capacity), low: tank.below_limit,
        check: check && { measured: Number(check.measured_qty), difference: Number(check.difference), at: check.cutoff_at } };
    }),
    shifts: assignments.filter(entry => reviews.has(entry.shift_id)).map(entry => {
      const outlet = outletOf(entry.outlet_id);
      const before = assignments.find(other => other.outlet_id === entry.outlet_id && other.closing_reading !== null && other.id !== entry.id
        && other.closing_submitted_at < entry.created_at);
      const declined = exceptions.find(item => item.shift_id === entry.shift_id && item.status === 'resolved' && item.acceptance_note?.startsWith('Declined: '));
      return { id: entry.id, shiftId: entry.shift_id, repId: entry.attendant_id, rep: nameOf(entry.attendant_id), pump: outlet?.label || 'Pump',
        unit: unitLabel(productOf(outlet?.product_id)?.unit), state: stateOf(entry, reviews.get(entry.shift_id)), changed: reviews.get(entry.shift_id) === 'reopened',
        opening: number(entry.opening_reading), closing: number(entry.closing_reading), before: before ? Number(before.closing_reading) : number(outlet?.initial_reading), first: !before,
        startedAt: entry.created_at, endedAt: entry.closing_submitted_at, ownerNote: declined?.acceptance_note.slice(10) || '' };
    }),
    sales: recent.map(entry => saleOf(entry.id)),
    payments: payments.map(entry => ({ id: entry.id, sale: saleOf(entry.sale_id), method: { transfer: 'Transfer', pos: 'POS' }[entry.method],
      kobo: Number(entry.amount_kobo), reference: entry.reference, failed: entry.status === 'failed', rep: nameOf(entry.attendant_id) })),
    corrections: corrections.map(entry => ({ id: entry.id, sale: saleOf(entry.original_sale_id), rep: nameOf(entry.requested_by), reason: entry.reason, status: entry.status,
      note: entry.decision_note, quantity: number(entry.new_quantity),
      kobo: entry.new_payments ? entry.new_payments.reduce((total, payment) => total + Number(payment.amount_kobo), 0) : null })),
    problems: faults.map(fault => ({ id: fault.id, pumpId: fault.outlet_id, pump: outletOf(fault.outlet_id)?.label || 'Pump', rep: nameOf(fault.reported_by),
      note: fault.reason, at: fault.created_at, status: fault.status, pumpStatus: outletOf(fault.outlet_id)?.status })),
    priceRequests: priceRequests.map(entry => ({ id: entry.id, title: productOf(entry.product_id)?.name || 'Price', reason: entry.reason, status: entry.status,
      kobo: Number(entry.proposed_price_kobo), unit: unitLabel(productOf(entry.product_id)?.unit) })),
    stockRequests: stockRequests.map(entry => {
      const tank = stock.find(item => item.tank_id === entry.tank_id);
      return { id: entry.id, title: tank?.tank_label || 'Tank', reason: entry.reason, status: entry.status === 'requested' ? 'submitted' : entry.status,
        change: Number(entry.quantity_change), unit: unitLabel(tank?.unit), note: entry.decision_note };
    }),
    stockLog: [...deliveries.map(entry => ({ id: entry.id, kind: 'delivery', tankId: entry.tank_id, amount: Number(entry.measured_qty ?? entry.declared_qty), at: entry.created_at,
      by: nameOf(entry.posted_by), note: [entry.delivery_ref, entry.supplier].filter(Boolean).join(' · ') })),
    ...checks.map(entry => ({ id: entry.id, kind: 'check', tankId: entry.tank_id, amount: Number(entry.measured_qty), at: entry.cutoff_at, by: nameOf(entry.taken_by) })),
    ].map(entry => {
      const tank = stock.find(item => item.tank_id === entry.tankId);
      return { ...entry, tank: tank?.tank_label || 'Tank', unit: unitLabel(tank?.unit) };
    }).toSorted((one, two) => two.at.localeCompare(one.at)),
    today: {
      kobo: totals.filter(entry => entry.business_date === lagosDate()).reduce((total, entry) => total + Number(entry.revenue_kobo), 0),
      yesterday: totals.filter(entry => entry.business_date === lagosDate(1)).reduce((total, entry) => total + Number(entry.revenue_kobo), 0),
      count: totals.filter(entry => entry.business_date === lagosDate()).reduce((total, entry) => total + Number(entry.sales_count), 0),
      products: products.map(product => ({ id: product.id, name: product.name, unit: unitLabel(product.unit),
        quantity: Number(totals.find(entry => entry.business_date === lagosDate() && entry.product === product.name)?.quantity || 0) })),
    },
  };
}

// The meter and cash figures for one shift, worked out by the backend.
export async function shiftFigures(shiftId) {
  const result = await run('shift_reconciliation', { p_shift_id: shiftId });
  const pump = result.assignments[0] || {};
  const rep = result.attendants[0] || {};
  const review = result.issues.find(issue => issue.kind === 'sales_review');
  const payment = result.issues.find(issue => issue.kind === 'payment');
  return { clean: result.clean, opening: pump.opening_reading, closing: pump.closing_reading, meter: pump.meter_qty, sold: pump.sold_qty,
    difference: pump.qty_difference || 0, unit: unitLabel(pump.unit), cashExpected: rep.cash_expected_kobo || 0, cashCounted: rep.cash_declared_kobo || 0,
    cashDifference: rep.cash_difference_kobo || 0, flagged: review?.detail.sales_needing_review || 0, unconfirmed: payment?.detail.unverified_payments || 0 };
}