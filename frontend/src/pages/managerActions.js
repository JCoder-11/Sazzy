import { addOutlet } from '../operations';

const text = value => String(value ?? '').trim();

// The manager is on site, so the pump is ready to assign as soon as it is added.
export function addPump(data, details) {
  const number = text(details.number);
  const reading = text(details.reading);
  const firstReading = Number(reading);
  if (!details.tank) throw new Error('Choose the tank this pump draws from.');
  if (!number || number.length > 60 || !reading || !Number.isFinite(firstReading) || firstReading < 0) {
    throw new Error('Enter the pump number and its first meter reading.');
  }
  if (!['Digital', 'Mechanical'].includes(details.meter)) throw new Error('Choose the meter type.');
  if (data.outlets.some(outlet => text(outlet.name).toLowerCase() === text(details.name).toLowerCase())) {
    throw new Error('A pump with this name already exists.');
  }
  if (data.outlets.some(outlet => text(outlet.pumpNumber).toLowerCase() === number.toLowerCase())) {
    throw new Error('Another pump already has this pump number.');
  }
  const next = addOutlet(data, { id: details.id, name: details.name, tank: details.tank, confirmed: true,
    note: 'Pump number ' + number, by: details.by, at: details.at });
  return { ...next, outlets: next.outlets.map(outlet => outlet.id === details.id
    ? { ...outlet, pumpNumber: number, meter: details.meter, firstReading } : outlet) };
}

// Every reset is kept with a reason, so the owner can see it.
export function recordPasswordReset(data, reset) {
  const note = text(reset.note);
  if (note.length < 3) throw new Error('Enter a reason.');
  return { ...data, passwordResets: [...(data.passwordResets || []), { ...reset, note }] };
}