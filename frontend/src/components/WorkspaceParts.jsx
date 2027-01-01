import React, { useState } from 'react';
import { ChevronRight, CircleAlert } from 'lucide-react';

// Small pieces shared by the Manager and Owner pages.
const zone = 'Africa/Lagos';
export const clock = value => new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone }).format(new Date(value));
export const day = value => new Intl.DateTimeFormat('en-NG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(new Date(value));
export const isToday = value => Boolean(value) && day(value) === day(Date.now());
export const when = value => (isToday(value) ? 'Today' : day(value)) + ', ' + clock(value);
export const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
export const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
export const unitLabel = unit => unit === 'litre' ? 'L' : unit || '';
export const signed = (value, text) => (value > 0 ? '+' : '') + text;

export const Empty = ({ children }) => <p className="sales-empty">{children}</p>;
// Shown until the first records arrive. Later, it only warns that the page may be out of date.
export const LoadState = ({ loaded, error, onRetry }) => error
  ? <p className="sales-notice stop" role="alert"><CircleAlert aria-hidden="true" /><span>{error} {loaded && 'You are seeing older figures. '}
    <button type="button" className="sales-link" onClick={onRetry}>Try again</button></span></p>
  : !loaded && <Empty>Loading...</Empty>;
export const Badge = ({ tone, children }) => <span className={'sales-badge ' + tone}>{children}</span>;

export function Row({ Icon, tone = '', title, lines = [], side, onClick, label, disabled }) {
  const content = <>
    <span className={'sale-icon ' + tone}><Icon aria-hidden="true" /></span>
    <span className="row-text"><strong>{title}</strong>{lines.filter(Boolean).map(line => <small key={line}>{line}</small>)}</span>
    <span className="row-side">{side}{onClick && !disabled && <span className="row-go">{label}<ChevronRight aria-hidden="true" /></span>}</span>
  </>;
  return <li>{onClick ? <button type="button" className="mgr-row" disabled={disabled} onClick={onClick}>{content}</button> : <div className="mgr-row">{content}</div>}</li>;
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
    <button type="button" className="sales-btn primary" onClick={onDone}>Done</button>
  </>;
}