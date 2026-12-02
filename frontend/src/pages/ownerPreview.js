export const branches = [
  { id: 'ugbowo', name: 'Ugbowo Station', location: 'Benin City', manager: 'Ivie Aigbe', sales: 1242500, shifts: 4, status: 'Up to date' },
  { id: 'ring-road', name: 'Ring Road Station', location: 'Benin City', manager: 'Osahon Eweka', sales: 968000, shifts: 3, status: 'Up to date' },
  { id: 'ikpoba', name: 'Ikpoba Hill Station', location: 'Benin City', manager: 'Grace Igbinosa', sales: 715000, shifts: 2, status: 'Sync delayed' },
];

export const approvalRequests = [
  { id: 'price', title: 'Petrol price request', branch: 'ugbowo', type: 'Price change', detail: 'Change the petrol price from ₦950 to ₦970 per litre on the next business day.' },
  { id: 'shift', title: 'Shift adjustment request', branch: 'ugbowo', type: 'Shift reconciliation', detail: 'Review a 5 L meter difference after an outlet handover. Keep the original readings in the audit trail.' },
  { id: 'stock', title: 'LPG stock adjustment', branch: 'ring-road', type: 'Inventory', detail: 'Adjust expected LPG stock down by 2 kg to match the documented physical reading.' },
  { id: 'pos', title: 'POS settlement exception', branch: 'ikpoba', type: 'Payment', detail: 'Review the ₦19,000 POS payment that has an unmatched settlement reference.' },
];

export const initialOwnerPreview = {
  decisions: {},
  invitations: [],
  audit: branches.map(branch => ({
    id: 'assigned-' + branch.id,
    branch: branch.id,
    action: branch.manager + ' assigned as branch manager',
    actor: 'Company owner',
    time: '2026-11-24T08:00:00.000+01:00',
  })),
};

export const branchName = id => branches.find(branch => branch.id === id)?.name || 'Unknown branch';
export const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format;
export const dateTime = new Intl.DateTimeFormat('en-NG', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos',
}).format;

export function auditCsv(entries) {
  const cell = value => '"' + String(value).replaceAll('"', '""') + '"';
  return [
    ['Action', 'Station', 'Actor', 'Timestamp', 'Note'],
    ...entries.map(entry => [entry.action, branchName(entry.branch), entry.actor, entry.time,
      /^[\s]*[=+@-]/.test(entry.note || '') ? "'" + entry.note : entry.note || '']),
  ].map(row => row.map(cell).join(',')).join('\r\n');
}

export function recordInvitation(preview, audit, fields) {
  const name = String(fields.name || '').trim();
  const email = String(fields.email || '').trim().toLowerCase();
  const branch = fields.branch;
  if (!name || !email || !branches.some(entry => entry.id === branch)) {
    throw new Error('Enter a name and work email, then select a branch.');
  }
  if (preview.invitations.some(invitation => invitation.email === email)) {
    throw new Error('This work email already has a pending invitation in the preview.');
  }
  return {
    ...preview,
    invitations: [...preview.invitations, { id: audit.id, name, email, branch, time: audit.time }],
    audit: [{ ...audit, branch, action: 'Manager invitation prepared for ' + name }, ...preview.audit],
  };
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
