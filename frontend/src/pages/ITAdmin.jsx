import React, { useEffect, useRef, useState } from 'react';
import { Activity, Building2, DatabaseBackup, LifeBuoy, Plus, ShieldCheck, X } from 'lucide-react';
import { Logo } from '../components/Layout';
import { defaultAvatar } from '../components/ProfilePhoto';
import { newId, updateWorkspace, useWorkspace } from '../workspace';
import { initialIT, pilotBranch, recordITActivity, stations } from './itAdminPreview';
import './Manager.css';
import './ITAdmin.css';

export const itViews = [
  ['health', 'Health', Activity, 'System health'],
  ['devices', 'Devices', Building2, 'Station connectivity'],
  ['access', 'Access', ShieldCheck, 'Users and devices'],
  ['incidents', 'Incidents', LifeBuoy, 'Incidents and audit'],
  ['recovery', 'Backups', DatabaseBackup, 'Backups and releases'],
];
const dateTime = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }).format;
const panels = {
  incident: ['Log an incident', 'Save incident'],
  ticket: ['Update incident', 'Save status'],
  access: ['Record access support', 'Save support record'],
  recovery: ['Record a restore drill', 'Save drill result'],
};

function Status({ children, attention = false }) {
  return <span className={'it-status' + (attention ? ' attention' : '')}>{children}</span>;
}

function StationPick() {
  return <label>Station<select name="station" required>{stations.map(station =>
    <option key={station.name}>{station.name}</option>)}</select></label>;
}

function Evidence({ label = 'Evidence or case notes' }) {
  return <label>{label}<textarea name="note" required maxLength="600" rows="3" /></label>;
}

export function ITAdmin({ view }) {
  const data = useWorkspace();
  const preview = data.itAdmin || initialIT;
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef(null);
  const openTickets = preview.tickets.filter(ticket => ticket.status !== 'Resolved');
  const queued = data.sales.filter(sale => sale.sync === 'queued').length;
  const lastDrill = preview.audit.find(entry => entry.action.startsWith('Restore drill'));
  const page = itViews.find(([key]) => view === key);

  useEffect(() => {
    if (panel && !dialog.current.open) dialog.current.showModal();
  }, [panel]);

  function open(kind, ticket) {
    setError('');
    setNotice('');
    setPanel({ kind, ticket });
  }

  function save(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const record = { id: newId(), time: new Date().toISOString() };
    try {
      updateWorkspace(previous => recordITActivity(previous, panel.kind, fields, record, panel.ticket?.id));
    } catch (failure) {
      setError(failure.message);
      return;
    }
    setNotice('Record saved to the local IT audit history.');
    dialog.current.close();
  }

  return <div className="manager-app it-app">
    <aside className="manager-sidebar it-sidebar">
      <Logo />
      <p className="it-sidebar-label">IT Admin</p>
      <nav className="manager-nav it-nav" aria-label="IT Admin workspace">
        {itViews.map(([key, label, Icon]) => <a key={key} href={'#/it-admin/' + key} aria-current={view === key ? 'page' : undefined}>
          <Icon size={21} aria-hidden="true" /><span>{label}</span>
        </a>)}
      </nav>
      <a className="it-signout" href="#/login">Sign out of preview</a>
    </aside>
    <main className="manager-main it-main">
      <header className="manager-header it-header">
        <div><p>Technical operations</p><h1>{page[3]}</h1></div>
        <img width="44" height="44" src={defaultAvatar} alt="" />
      </header>
      <p className="manager-preview">IT Admin preview · Sample infrastructure and local records</p>
      {notice && <p className="manager-notice it-notice" role="status">{notice}</p>}

      {view === 'health' && <>
        <dl className="it-metrics">{[
          ['Connected stations', '2 of 3'], ['Pending sales on this device', queued],
          ['Open IT incidents', openTickets.length], ['Latest sample backup', 'Successful'],
        ].map(([label, value]) => <div key={label} className="manager-card"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <div className="it-columns">
          <section className="manager-card">
            <h2>Platform services</h2>
            <ul className="it-list">
              <li><strong>API and database</strong><Status>Operational</Status></li>
              <li><strong>Sales synchronization</strong><Status attention>One branch delayed</Status></li>
              <li><strong>Photo uploads</strong><Status attention>One incident</Status></li>
            </ul>
          </section>
        </div>
      </>}

      {view === 'devices' && <section className="manager-card it-block">
        <h2>Branch connectivity</h2>
        <ul className="it-list">{stations.map(station => <li key={station.name}><div>
          <strong>{station.name}</strong><p>Sample last contact · {station.contact}</p></div>
          <Status attention={station.status === 'Sync delayed'}>{station.status}</Status>
        </li>)}</ul>
      </section>}

      {view === 'access' && <section className="manager-card it-block">
        <div className="manager-section-head"><h2>Account and device support</h2>
          <button className="btn pink" type="button" onClick={() => open('access')}>Record support action</button></div>
        <p className="manager-muted">Log sign-in, invitation or device issues. The Owner authorizes manager and privileged access.</p>
        <ul className="it-list">{data.staff.map(person => <li key={person.email}><div><strong>{person.name}</strong><p>{person.email} · {pilotBranch}</p></div>
          <Status>Sales attendant</Status></li>)}</ul>
      </section>}

      {view === 'incidents' && <>
        <section className="manager-card it-block">
          <div className="manager-section-head"><h2>Technical incidents</h2>
            <button className="btn pink" type="button" onClick={() => open('incident')}>Log incident</button></div>
          <ul className="it-list">{preview.tickets.map(ticket => <li key={ticket.id}><div>
            <strong>{ticket.title}</strong><p>{ticket.station} · {ticket.status}</p><p>{ticket.resolution || ticket.detail}</p></div>
            <button type="button" className="manager-link" onClick={() => open('ticket', ticket)} aria-label={'Update ' + ticket.title}>Update</button>
          </li>)}</ul>
        </section>
        <section className="manager-card it-block">
          <h2>Technical audit history</h2>
          {preview.audit.length ? <ul className="it-list">{preview.audit.map(entry => <li key={entry.id}><div>
            <strong>{entry.action}</strong><p>{entry.station} · <time dateTime={entry.time}>{dateTime(new Date(entry.time))}</time></p><p>{entry.note}</p>
          </div></li>)}</ul> : <p className="manager-muted">No technical changes recorded in this preview.</p>}
        </section>
      </>}

      {view === 'recovery' && <div className="it-columns it-block">
        <section className="manager-card"><div className="manager-section-head"><h2>Backup and recovery</h2>
          <button type="button" className="btn outline" onClick={() => open('recovery')}>Record restore drill</button></div>
          <ul className="it-list">
            <li><div><strong>Daily snapshot</strong><p>Sample result · Today, 02:00 WAT</p></div><Status>Successful</Status></li>
            <li><div><strong>Latest restore drill</strong><p>{lastDrill ? lastDrill.action : 'No local drill recorded'}</p></div></li>
          </ul>
        </section>
        <section className="manager-card"><h2>Release readiness</h2>
          <ul className="it-list"><li><div><strong>Station frontend update</strong><p>Staging checks and rollback plan required.</p></div>
            <Status attention>Awaiting Owner approval</Status></li></ul>
        </section>
      </div>}

      <dialog className="manager-dialog it-dialog" ref={dialog} onClose={() => setPanel(null)} aria-labelledby="it-dialog-title">
        {panel && <form onSubmit={save}>
          <div className="manager-dialog-header">
            <h2 id="it-dialog-title">{panels[panel.kind][0]}</h2>
            <button type="button" className="manager-close" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={22} aria-hidden="true" /></button>
          </div>
          {panel.kind === 'incident' && <>
            <StationPick /><label>Incident title<input name="title" required maxLength="100" /></label><Evidence />
          </>}
          {panel.kind === 'ticket' && <>
            <p>{panel.ticket.title} · {panel.ticket.station}</p>
            <input type="hidden" name="station" value={panel.ticket.station} />
            <label>Status<select name="status" defaultValue={panel.ticket.status === 'Resolved' ? 'Resolved' : 'Investigating'}>
              <option>Investigating</option><option>Resolved</option></select></label>
            <Evidence label="Update and verification notes" />
          </>}
          {panel.kind === 'access' && <>
            <StationPick /><label>Work email<input type="email" name="email" required maxLength="254" /></label>
            <label>Support action<select name="task" required><option>Password reset support</option>
              <option>Session revocation request</option><option>Invitation troubleshooting</option></select></label>
            <Evidence /><p className="manager-muted">This logs support only. Authentication and session changes require the backend.</p>
          </>}
          {panel.kind === 'recovery' && <>
            <StationPick /><label>Drill result<select name="result" required><option>Passed</option><option>Failed</option></select></label>
            <Evidence label="Restore evidence" />
          </>}
          {error && <p role="alert">{error}</p>}
          <div className="manager-actions"><button type="submit" className="btn pink">{panels[panel.kind][1]}</button></div>
        </form>}
      </dialog>
    </main>
  </div>;
}
