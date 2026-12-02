const text = value => String(value ?? '').trim();
const closed = ['closed', 'closing-review', 'handover-review', 'owner-review'];
const active = ['active', 'opening-review'];
export const pendingOutletReport = (data, email) =>
  (data.outletReports || []).findLast(report => report.email === email && report.status === 'Open');
export const outletHeld = (data, outlet) =>
  Boolean(outlet && (outlet.unavailable || (data.outletReports || []).some(report => report.outlet === outlet.id && report.status === 'Open')));
export const freeOutlets = data => data.outlets.filter(outlet => !outlet.email && !outletHeld(data, outlet)
  && !data.shifts.some(shift => shift.outlet === outlet.id && active.includes(shift.status)));
export const canStartShift = (latest, outlet) => !latest || latest.status === 'closed'
  || (outlet && latest.outlet !== outlet.id && closed.includes(latest.status));
export const effectivePrice = (data, product) => data.prices?.[product.id] ?? product.price;

export function reportOutlet(data, report) {
  const outlet = data.outlets.find(entry => entry.id === report.outlet && entry.email === report.email);
  if (!outlet || outletHeld(data, outlet)) throw new Error('This outlet is already on hold or your assignment changed.');
  const note = text(report.note);
  if (!note) throw new Error('Describe the outlet issue.');
  return { ...data, outletReports: [...(data.outletReports || []), { ...report, note, status: 'Open' }] };
}

export function resolveOutletReport(data, id, change) {
  const reports = data.outletReports || [];
  const report = reports.find(entry => entry.id === id);
  if (!report || report.status === 'Resolved') throw new Error('This report was already resolved.');
  const note = text(change.note);
  if (!note) throw new Error('Enter a handover or resolution note.');
  const old = data.outlets.find(entry => entry.id === report.outlet);
  if (!old) throw new Error('The reported outlet is unavailable.');
  let outlets;
  let shifts = data.shifts;
  if (change.replacement) {
    if (report.status !== 'Open' || old.email !== report.email
      || !freeOutlets(data).some(entry => entry.id === change.replacement)) {
      throw new Error('The replacement outlet or staff assignment changed.');
    }
    outlets = data.outlets.map(entry => {
      if (entry.id === old.id) return { ...entry, email: '', unavailable: true };
      if (entry.id === change.replacement) return { ...entry, email: report.email };
      return entry;
    });
    shifts = shifts.map(shift => shift.email === report.email && shift.outlet === old.id && active.includes(shift.status)
      ? { ...shift, status: 'handover-review', handoverAt: change.at } : shift);
  } else {
    outlets = data.outlets.map(entry => entry.id === old.id ? { ...entry, unavailable: false } : entry);
  }
  return { ...data, outlets, shifts, outletReports: reports.map(entry => entry.id === id
    ? { ...entry, status: change.replacement ? 'Reassigned' : 'Resolved', replacement: change.replacement || entry.replacement,
      responses: [...(entry.responses || []), { ...change, note }] } : entry) };
}

export function recordHandoverClose(data, id, figures) {
  const shift = data.shifts.find(entry => entry.id === id);
  if (shift?.status !== 'handover-review') throw new Error('This handover is no longer waiting for readings.');
  if (!Number.isFinite(figures.closing) || figures.closing < shift.opening || !(figures.cash >= 0)) {
    throw new Error('Check the closing reading and cash counted.');
  }
  return { ...data, shifts: data.shifts.map(entry => entry.id === id
    ? { ...entry, ...figures, status: 'closing-review' } : entry) };
}

export function shiftReconciliation(data, shift) {
  const sales = data.sales.filter(sale => sale.shift === shift.id);
  const posted = sales.filter(sale => sale.sync === 'shared');
  const recorded = posted.reduce((sum, sale) => sum + sale.quantity, 0);
  const expectedCash = posted.reduce((sum, sale) => sum + (sale.cashPortion ?? (sale.payment === 'Cash' ? sale.amount : 0)), 0);
  const movement = shift.closing - shift.opening;
  return {
    movement, recorded, expectedCash, countedCash: shift.cash,
    quantityDifference: Math.round((movement - recorded) * 1000) / 1000,
    cashDifference: shift.cash - expectedCash,
    queued: sales.filter(sale => sale.sync === 'queued').length,
    pending: posted.filter(sale => sale.paymentReview).length,
  };
}

export function reviewShiftClose(data, shift, details) {
  const checks = shiftReconciliation(data, shift);
  if (checks.queued || checks.pending) {
    throw new Error('Sync all sales and verify pending payments for this shift before closing it.');
  }
  const hasDifference = checks.quantityDifference !== 0 || checks.cashDifference !== 0;
  if (hasDifference && !text(details.note)) throw new Error('Explain the difference for the Owner to review.');
  const review = { by: details.by, at: details.at };
  const status = hasDifference ? 'owner-review' : 'closed';
  const next = { ...data, shifts: data.shifts.map(entry => entry.id === shift.id
    ? { ...entry, status, closingReviewedAt: details.at, closingReviewedBy: details.by } : entry) };
  if (!hasDifference) return next;
  return { ...next, branchApprovals: [...(data.branchApprovals || []), {
    id: details.id, kind: 'shift-close', branch: details.branch, shift: shift.id,
    title: 'Shift reconciliation exception', type: 'Shift reconciliation',
    detail: text(details.note), summary: details.summary, ...review,
    quantityDifference: checks.quantityDifference, cashDifference: checks.cashDifference,
  }] };
}

export function addOutlet(data, outlet) {
  const name = text(outlet.name);
  const note = text(outlet.note);
  if (!name || name.length > 80 || !outlet.tank || !outlet.confirmed || !note || note.length > 500) {
    throw new Error('Enter a nozzle name and equipment reference, then confirm its supply tank.');
  }
  if (data.outlets.some(entry => text(entry.name).toLowerCase() === name.toLowerCase())) {
    throw new Error('A nozzle or dispenser with this name already exists at this station.');
  }
  return { ...data, outlets: [...data.outlets, {
    id: outlet.id, name, tank: outlet.tank.id, product: outlet.tank.product, email: '',
    createdBy: outlet.by, createdAt: outlet.at, setupNote: note,
  }] };
}

export function requestOwnerApproval(data, request) {
  const requests = data.branchApprovals || [];
  if (!text(request.detail)) throw new Error('Enter a reason for the request.');
  if (requests.some(entry => entry.kind === request.kind && !entry.decision && entry.product === request.product)) {
    throw new Error('There is already a matching pending request.');
  }
  if (request.kind === 'stock' && (!Number.isFinite(request.amount) || request.amount === 0 || Math.abs(request.amount) > 10000000)) throw new Error('Enter a non-zero adjustment.');
  if (request.kind === 'price' && (!Number.isSafeInteger(request.amount) || request.amount <= 0)) throw new Error('Enter a valid positive price.');
  return { ...data, branchApprovals: [...requests, { ...request, detail: text(request.detail) }] };
}

export function decideBranchApproval(data, id, outcome, reason, time, balanceFor) {
  const request = (data.branchApprovals || []).find(entry => entry.id === id);
  if (!request || request.decision) throw new Error('This request is no longer pending.');
  const note = text(reason);
  if (!note || !['Approved', 'Declined'].includes(outcome)) throw new Error('Choose a decision and enter a note.');
  const decision = { outcome, note, time };
  const next = { ...data, branchApprovals: data.branchApprovals.map(entry => entry.id === id ? { ...entry, decision } : entry) };
  if (outcome === 'Approved' && request.kind === 'stock') {
    if (balanceFor(data, request.product) + request.amount < 0) throw new Error('This adjustment would make stock negative.');
    next.inventory = [...data.inventory, { id: request.id, kind: 'adjustment', product: request.product, amount: request.amount,
      note: note + ' · Manager request: ' + request.detail, by: 'Company owner', at: time }];
  }
  if (request.kind === 'shift-close') {
    const shift = data.shifts.find(entry => entry.id === request.shift);
    if (shift?.status !== 'owner-review') throw new Error('This shift is no longer awaiting Owner review.');
    const checks = shiftReconciliation(data, shift);
    if (outcome === 'Approved' && (checks.queued || checks.pending ||
      request.quantityDifference !== checks.quantityDifference || request.cashDifference !== checks.cashDifference)) {
      throw new Error('This reconciliation has changed. Decline the request so the manager can review the updated figures.');
    }
    next.shifts = data.shifts.map(entry => entry.id === shift.id ? {
      ...entry, status: outcome === 'Approved' ? 'closed' : 'closing-review', ownerCloseDecision: decision,
    } : entry);
  }
  if (outcome === 'Approved' && request.kind === 'price') {
    next.prices = { ...data.prices, [request.product]: request.amount };
  }
  return next;
}

export function expectedStock(data, product) {
  const receivedAndAdjusted = data.inventory.filter(item => item.product === product.id && ['delivery', 'adjustment'].includes(item.kind))
    .reduce((sum, item) => sum + item.amount, 0);
  const dispensed = data.sales.filter(sale => sale.product === product.id && sale.sync === 'shared')
    .reduce((sum, sale) => sum + sale.quantity, 0);
  return product.opening + receivedAndAdjusted - dispensed;
}

export function requestSaleCorrection(data, request) {
  const sale = data.sales.find(entry => entry.id === request.saleId && entry.email === request.email);
  const note = text(request.note);
  if (!sale || sale.sync !== 'shared' || !note) throw new Error('Select a synced sale and enter a reason.');
  const corrections = data.saleCorrections || [];
  if (corrections.some(entry => entry.saleId === sale.id && !entry.decision)) throw new Error('This sale already has a pending correction request.');
  return { ...data, saleCorrections: [...corrections, { ...request, note }] };
}

export function decideSaleCorrection(data, id, outcome, details) {
  const request = (data.saleCorrections || []).find(entry => entry.id === id);
  const note = text(details.note);
  if (!request || request.decision) throw new Error('This correction is no longer pending.');
  if (!note || !['Approved', 'Declined'].includes(outcome)) throw new Error('Enter a decision note.');
  const sale = data.sales.find(entry => entry.id === request.saleId);
  const reference = text(details.reference);
  if (!sale || (reference && sale.payment === 'Cash')) throw new Error('A payment reference can only be corrected on a non-cash sale.');
  const decision = { outcome, note, by: details.by, at: details.at };
  const sales = outcome === 'Approved' && reference
    ? data.sales.map(entry => entry.id === sale.id ? { ...entry, reference, paymentReview: true,
      originalReference: entry.originalReference ?? entry.reference } : entry)
    : data.sales;
  return { ...data, sales, saleCorrections: data.saleCorrections.map(entry => entry.id === id
    ? { ...entry, decision: { ...decision, ...(sales !== data.sales && { previousReference: sale.reference, newReference: reference }) } } : entry) };
}
