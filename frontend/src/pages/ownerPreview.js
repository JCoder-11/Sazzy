export const branches = [
  { id: 'ugbowo', name: 'Ugbowo Station', location: 'Benin City', manager: 'Ivie Aigbe', sales: 1242500, shifts: 4, status: 'Up to date' },
  { id: 'ring-road', name: 'Ring Road Station', location: 'Benin City', manager: 'Osahon Eweka', sales: 968000, shifts: 3, status: 'Up to date' },
  { id: 'ikpoba', name: 'Ikpoba Hill Station', location: 'Benin City', manager: 'Grace Igbinosa', sales: 715000, shifts: 2, status: 'Sync delayed' },
];

// Sample monthly sales in naira, oldest first. The last figure is the month that is still running.
export const monthlySales = {
  ugbowo: [18400000, 19100000, 20600000, 19800000, 21500000, 22900000, 22100000, 23800000, 25200000, 24600000, 26900000, 27400000],
  'ring-road': [22600000, 21900000, 23400000, 24800000, 24100000, 23200000, 24500000, 25900000, 24700000, 26300000, 25800000, 28600000],
  ikpoba: [12100000, 13400000, 12800000, 14200000, 15100000, 14600000, 16300000, 15700000, 17200000, 18400000, 17600000, 19300000],
};
// What the Analysis board can show: this month by day, or the last 6 or 12 months.
export function salesPeriods(list = branches, now = new Date()) {
  const text = (date, options) => new Intl.DateTimeFormat('en-NG', { timeZone: 'UTC', ...options }).format(date);
  const months = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 11 + index, 1));
    return { label: text(date, { month: 'short' }).slice(0, 3), name: text(date, { month: 'long', year: 'numeric' }), running: index === 11 };
  });
  const month = text(new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)), { month: 'long' });
  const days = Array.from({ length: now.getDate() }, (_, index) => ({ label: String(index + 1), name: index + 1 + ' ' + month, running: index + 1 === now.getDate() }));
  // Sample days that add up to the month's sample total.
  const daily = (total, seed) => {
    const weights = days.map((_, index) => 1 + 0.16 * Math.sin((index + seed) * 0.9) + 0.1 * Math.sin((index + seed * 2) * 2.3));
    const all = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map(weight => Math.round(total * weight / all / 1000) * 1000);
  };
  // A new branch has no sales yet, so it starts at zero.
  const entries = list.map(branch => [branch.id, monthlySales[branch.id] || Array(12).fill(0)]);
  const lastMonths = count => ({ key: String(count), label: count + ' months', phrase: 'the last ' + count + ' months', unit: 'month', points: months.slice(-count),
    sales: Object.fromEntries(entries.map(([id, sales]) => [id, sales.slice(-count)])) });
  return [{ key: '1', label: '1 month', phrase: month + ' so far', unit: 'day', points: days,
    sales: Object.fromEntries(entries.map(([id, sales], index) => [id, daily(sales[11], index * 4 + 1)])) }, lastMonths(6), lastMonths(12)];
}

const sampleUsers = [
  { name: 'Efe Omoregie', email: 'efe@sazy.example', branch: 'ring-road', status: 'Sales rep', blocked: '' },
  { name: 'Itohan Osagie', email: 'itohan@sazy.example', branch: 'ikpoba', status: 'New sign-up', blocked: '' },
];

export const approvalRequests = [
  { id: 'price', title: 'Petrol price request', branch: 'ugbowo', type: 'Price change', detail: 'Change the petrol price from ₦950 to ₦970 per litre on the next business day.' },
  { id: 'shift', title: 'Shift adjustment request', branch: 'ugbowo', type: 'Shift reconciliation', detail: 'Review a 5 L meter difference after an outlet handover. Keep the original readings in the audit trail.' },
  { id: 'stock', title: 'LPG stock adjustment', branch: 'ring-road', type: 'Inventory', detail: 'Adjust expected LPG stock down by 2 kg to match the documented physical reading.' },
  { id: 'pos', title: 'POS settlement exception', branch: 'ikpoba', type: 'Payment', detail: 'Review the ₦19,000 POS payment that has an unmatched settlement reference.' },
];

export const initialOwnerPreview = {
  decisions: {},
  audit: branches.map(branch => ({
    id: 'assigned-' + branch.id,
    branch: branch.id,
    action: branch.manager + ' assigned as branch manager',
    actor: 'Company owner',
    time: '2026-11-24T08:00:00.000+01:00',
  })),
};

export const branchName = (id, list = branches) => list.find(branch => branch.id === id)?.name || 'Unknown branch';
export const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format;
export const dateTime = new Intl.DateTimeFormat('en-NG', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos',
}).format;

export function auditCsv(entries, list) {
  const cell = value => '"' + String(value).replaceAll('"', '""') + '"';
  return [
    ['Action', 'Station', 'Actor', 'Timestamp', 'Note'],
    ...entries.map(entry => [entry.action, branchName(entry.branch, list), entry.actor, entry.time,
      /^[\s]*[=+@-]/.test(entry.note || '') ? "'" + entry.note : entry.note || '']),
  ].map(row => row.map(cell).join(',')).join('\r\n');
}

const ownerOf = data => data.owner || initialOwnerPreview;
// The first branches plus any the owner has added.
export const branchesOf = data => [...branches, ...(ownerOf(data).branches || [])];
export const managersOf = data => ownerOf(data).managers || branches.map(branch => ({
  id: 'manager-' + branch.id, name: branch.manager, email: branch.manager.split(' ')[0].toLowerCase() + '@sazy.example', branch: branch.id,
}));

// Everyone who has signed up and can still be made a manager.
export function registeredUsers(data) {
  const taken = new Set([...managersOf(data).map(person => person.email), ...(ownerOf(data).removed || [])]);
  const onShift = email => data.shifts.some(shift => shift.email === email && ['active', 'opening-review'].includes(shift.status));
  return [
    ...data.staff.filter(person => person.role !== 'manager').map(person => ({ name: person.name, email: person.email, branch: 'ugbowo',
      status: 'Sales rep', blocked: onShift(person.email) ? 'On shift now. The shift must end first.' : '' })),
    ...data.requests.filter(request => request.status === 'Pending')
      .map(request => ({ name: request.name, email: request.email,
        branch: branchesOf(data).find(branch => branch.name === request.station)?.id || 'ugbowo', status: 'New sign-up', blocked: '' })),
    ...sampleUsers,
  ].filter(person => !taken.has(person.email));
}

const requireReason = value => {
  const reason = String(value || '').trim();
  if (reason.length < 3) throw new Error('Enter a reason.');
  return reason;
};
const saveOwner = (data, changes, audit) => {
  const owner = ownerOf(data);
  return { ...data, owner: { ...owner, ...changes, audit: [audit, ...owner.audit] } };
};

export function addBranch(data, audit, fields) {
  const clean = value => String(value || '').trim().replace(/\s+/g, ' ');
  const name = clean(fields.name);
  const city = clean(fields.city) || 'Benin City';
  if (name.length < 2 || name.length > 80) throw new Error('Enter the branch name.');
  if (branchesOf(data).some(entry => entry.name.toLowerCase() === name.toLowerCase())) throw new Error('A branch with this name already exists.');
  const branch = { id: 'branch-' + audit.id, name, address: clean(fields.address), location: city, sales: 0, shifts: 0, status: 'New' };
  return saveOwner(data, { branches: [...(ownerOf(data).branches || []), branch] },
    { ...audit, branch: branch.id, action: 'Branch added: ' + name, note: [branch.address, city].filter(Boolean).join(', ') });
}

export function appointManager(data, audit, { email, branch, reason }) {
  const note = requireReason(reason);
  const person = registeredUsers(data).find(entry => entry.email === email);
  if (!person) throw new Error('This person can no longer be made a manager.');
  if (person.blocked) throw new Error(person.blocked);
  if (!branchesOf(data).some(entry => entry.id === branch)) throw new Error('Choose a branch.');
  const next = { ...data,
    staff: data.staff.map(entry => entry.email === email ? { ...entry, role: 'manager' } : entry),
    outlets: data.outlets.map(entry => entry.email === email ? { ...entry, email: '' } : entry),
    requests: data.requests.map(entry => entry.email === email && entry.status === 'Pending'
      ? { ...entry, status: 'Approved', reviewedBy: audit.actor, reviewedAt: audit.time } : entry) };
  return saveOwner(next, { managers: [...managersOf(data), { id: audit.id, name: person.name, email, branch }] },
    { ...audit, branch, action: person.name + ' made branch manager', note });
}

export function moveManager(data, audit, { id, branch, reason }) {
  const note = requireReason(reason);
  const manager = managersOf(data).find(entry => entry.id === id);
  if (!manager || !branchesOf(data).some(entry => entry.id === branch) || manager.branch === branch) throw new Error('Choose a different branch.');
  return saveOwner(data, { managers: managersOf(data).map(entry => entry.id === id ? { ...entry, branch } : entry) },
    { ...audit, branch, action: manager.name + ' moved from ' + branchName(manager.branch, branchesOf(data)), note });
}

export function removeManager(data, audit, { id, reason }) {
  const note = requireReason(reason);
  const manager = managersOf(data).find(entry => entry.id === id);
  if (!manager) throw new Error('This manager was already removed.');
  return saveOwner(data, { managers: managersOf(data).filter(entry => entry.id !== id), removed: [...(ownerOf(data).removed || []), manager.email] },
    { ...audit, branch: manager.branch, action: manager.name + "'s access removed", note });
}

export function recordDecision(preview, audit, requestId, outcome, reason) {
  const request = approvalRequests.find(candidate => candidate.id === requestId);
  const note = String(reason || '').trim();
  if (!request) throw new Error('This request is unavailable.');
  if (outcome !== 'Approved' && outcome !== 'Declined') throw new Error('Choose Approve or Decline.');
  if (!note) throw new Error('Enter a decision note.');
  if (preview.decisions[requestId]) throw new Error('This request already has a decision.');
  return {
    ...preview,
    decisions: { ...preview.decisions, [requestId]: { outcome, note, time: audit.time } },
    audit: [{ ...audit, branch: request.branch, action: outcome + ': ' + request.title, note }, ...preview.audit],
  };
}