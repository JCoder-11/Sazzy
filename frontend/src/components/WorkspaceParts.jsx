import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';

// Small pieces shared by the Manager and Owner pages.
const zone = 'Africa/Lagos';
export const clock = value => new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone }).format(new Date(value));
export const day = value => new Intl.DateTimeFormat('en-NG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(new Date(value));
export const isToday = value => Boolean(value) && day(value) === day(Date.now());
export const when = value => (isToday(value) ? 'Today' : day(value)) + ', ' + clock(value);
export const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
export const signed = (value, text) => (value > 0 ? '+' : '') + text;

export const Empty = ({ children }) => <p className="sales-empty">{children}</p>;
export const Badge = ({ tone, children }) => <span className={'sales-badge ' + tone}>{children}</span>;

export function Row({ Icon, tone = '', title, lines = [], side, onClick, label, disabled }) {
  const content = <>
    <span className={'sale-icon ' + tone}><Icon aria-hidden="true" /></span>
    <span className="row-text"><strong>{title}</strong>{lines.filter(Boolean).map(line => <small key={line}>{line}</small>)}</span>
    <span className="row-side">{side}{onClick && !disabled && <span className="row-go">{label}<ChevronRight aria-hidden="true" /></span>}</span>
  </>;
  return <li>{onClick ? <button type="button" className="mgr-row" disabled={disabled} onClick={onClick}>{content}</button> : <div className="mgr-row">{content}</div>}</li>;
}

// Same style as the backend's temporary passwords. Letters and numbers that look alike are left out.
export function makeTemporaryPassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => letters[byte % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

export function TemporaryPassword({ name, password, onDone }) {
  const [copied, setCopied] = useState(false);
  const first = name.split(' ')[0];
  return <>
    <section className="sales-card temporary-password"><p>Temporary password for {name}</p><code>{password}</code>
      <button type="button" className="sales-btn" onClick={() => navigator.clipboard?.writeText(password).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy password'}</button></section>
    <section className="sales-card"><h2>Next steps</h2><ol className="it-steps"><li>Give it to {first} by phone or in person.</li>
      <li>{first} logs in with it.</li><li>SAZY asks {first} to choose a new password.</li></ol></section>
    <p className="sales-notice wait">You will not see this password again after you leave this screen.</p>
    <small className="mgr-note">Sample password. It will work once the backend is connected.</small>
    <button type="button" className="sales-btn primary" onClick={onDone}>Done</button>
  </>;
}