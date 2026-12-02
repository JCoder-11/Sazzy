export const pilotBranch = 'Ugbowo Station';
export const stations = [
  { name: pilotBranch, status: 'Connected', contact: 'Today, 11:42 WAT' },
  { name: 'Ring Road Station', status: 'Connected', contact: 'Today, 11:38 WAT' },
  { name: 'Ikpoba Hill Station', status: 'Sync delayed', contact: 'Today, 10:55 WAT' },
];
export const initialIT = {
  tickets: [
    { id: 'IT-104', station: 'Ikpoba Hill Station', title: 'Delayed device sync', detail: 'Check the last server contact and request the local pending count from the branch.', status: 'Investigating' },
    { id: 'IT-105', station: pilotBranch, title: 'Meter photo upload failed', detail: 'Review the upload reference with the Branch Manager.', status: 'Open' },
  ],
  audit: [],
};

const text = value => String(value ?? '').trim();
const verifiedStation = name => stations.some(station => station.name === name);

export function recordITActivity(data, kind, fields, event, ticketId) {
  const itAdmin = data.itAdmin || initialIT;
  const note = text(fields.note);
  const station = text(fields.station);
  if (!note || !verifiedStation(station)) throw new Error('Choose a station and enter an evidence note.');
  let tickets = itAdmin.tickets;
  let action;
  if (kind === 'incident') {
    const title = text(fields.title);
    if (!title) throw new Error('Enter an incident title.');
    tickets = [{ id: event.id, station, title, detail: note, status: 'Open' }, ...tickets];
    action = 'Incident logged: ' + title;
  } else if (kind === 'ticket') {
    const ticket = tickets.find(entry => entry.id === ticketId);
    const status = text(fields.status);
    if (!ticket || ticket.station !== station || !['Investigating', 'Resolved'].includes(status)) {
      throw new Error('Choose a valid status for this incident.');
    }
    tickets = tickets.map(entry => entry.id === ticketId ? { ...entry, status, resolution: note } : entry);
    action = 'Incident ' + status.toLowerCase() + ': ' + ticket.title;
  } else if (kind === 'access') {
    const email = text(fields.email).toLowerCase();
    const task = text(fields.task);
    if (!email || !['Password reset support', 'Session revocation request', 'Invitation troubleshooting'].includes(task)) {
      throw new Error('Enter a work email and select a support action.');
    }
    action = task + ': ' + email;
  } else if (kind === 'recovery') {
    const result = text(fields.result);
    if (!['Passed', 'Failed'].includes(result)) throw new Error('Select a restore test result.');
    action = 'Restore drill recorded: ' + result.toLowerCase();
  } else {
    throw new Error('This IT action is unavailable.');
  }
  return { ...data, itAdmin: { ...itAdmin, tickets, audit: [{ ...event, station, action, note }, ...itAdmin.audit] } };
}
