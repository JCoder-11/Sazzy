import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bug, Building2, KeyRound, LifeBuoy, LogOut, Plus, RefreshCw, Search, Smartphone, UserRound, X } from 'lucide-react';
import { currentUser, logIn, logOut, read, run } from '../backend';
import { Logo } from '../components/Layout';
import { PasswordRules, passwordIsStrong } from '../components/PasswordRules';
import { Badge, Empty, Row, when } from '../components/WorkspaceParts';
import './Sales.css';
import './ManagerPages.css';
import './ITAdmin.css';

export const itViews = [
  ['health', 'Health', Activity, 'System health'],
  ['people', 'People', UserRound, 'People'],
  ['devices', 'Devices', Smartphone, 'Devices'],
  ['problems', 'Problems', LifeBuoy, 'Problems'],
  ['errors', 'Errors', Bug, 'Backend errors'],
];
const states = { online: ['Online', 'go'], offline: ['Offline', 'stop'], sync_delayed: ['Sync delayed', 'wait'], never_seen: ['Not used yet', 'off'] };
const roles = { attendant: 'Sales rep', manager: 'Branch manager', it_admin: 'IT Admin', owner: 'Owner' };
const accounts = { active: ['Active', 'go'], pending_approval: ['Waiting for approval', 'wait'], rejected: ['Not approved', 'stop'], disabled: ['Disabled', 'stop'], invited: ['Not active', 'off'] };
const progress = { investigating: ['Working on it', 'wait'], resolved: ['Solved', 'go'] };
const seen = value => value ? 'Last seen: ' + when(value) : 'Not seen yet';
const plural = (count, word) => count + ' ' + word + (Number(count) === 1 ? '' : 's');

function Message({ children }) {
  return children ? <p role="alert" className="sales-notice stop">{children}</p> : null;
}

function Login({ onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const user = await logIn(fields.get('email'), fields.get('password'));
      if (user.role !== 'it_admin') {
        await logOut();
        throw new Error('This account is not an IT Admin account.');
      }
      onDone(user);
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <main className="account"><div className="account-brand"><Logo /></div>
    <section className="account-card"><h1>IT Admin <span>login.</span></h1><p>Support for every SAZY branch.</p>
      <form onSubmit={submit}>
        <label>Email address<input type="email" name="email" autoComplete="email" required /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button className="btn dark submit" type="submit" disabled={busy}>{busy ? 'Logging in...' : 'Log In'}</button>
        {error && <p role="alert" className="notice">{error}</p>}
      </form>
    </section></main>;
}

function NewPassword({ email, onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (!passwordIsStrong(password)) return setError('Your password must meet every rule in the list.');
    if (password !== fields.get('confirm')) return setError('The passwords do not match.');
    setBusy(true);
    setError('');
    try {
      await run('change_my_password', { p_old_password: fields.get('old'), p_new_password: password });
      await logIn(email, password);
      onDone();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <main className="account"><div className="account-brand"><Logo /></div>
    <section className="account-card"><h1>Choose a new <span>password.</span></h1><p>You logged in with a temporary password.</p>
      <form onSubmit={submit}>
        <label>Temporary password<input type="password" name="old" autoComplete="current-password" required /></label>
        <label>New password<input type="password" name="new" autoComplete="new-password" maxLength="128" required aria-describedby="it-rules"
          value={password} onChange={event => setPassword(event.target.value)} /></label>
        <PasswordRules id="it-rules" value={password} />
        <label>Confirm new password<input type="password" name="confirm" autoComplete="new-password" maxLength="128" required /></label>
        <button className="btn dark submit" type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save password'}</button>
        {error && <p role="alert" className="notice">{error}</p>}
      </form>
    </section></main>;
}

export function ITAdmin({ view }) {
  const [user, setUser] = useState(currentUser);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const isIT = user?.role === 'it_admin';

  const loadProfile = useCallback(async () => {
    try {
      const [mine] = await read('profiles', { user_id: currentUser()?.user_id });
      setError('');
      setProfile(mine);
    } catch (failure) {
      if (failure.status === 401) setUser(null);
      setError(failure.message);
    }
  }, []);
  useEffect(() => { if (isIT) loadProfile(); }, [isIT, loadProfile]);

  if (!isIT) return <Login onDone={next => { setProfile(null); setUser(next); }} />;
  if (!profile) return <main className="it-wait">{error ? <><Message>{error}</Message>
    <button type="button" className="sales-btn" onClick={loadProfile}>Try again</button></> : <p role="status">Opening IT Admin...</p>}</main>;
  if (profile.must_change_password) return <NewPassword email={profile.email} onDone={loadProfile} />;
  return <Desk view={view} name={profile.full_name} onSignedOut={() => { setProfile(null); setUser(null); }} />;
}

function Desk({ view, name, onSignedOut }) {
  const [health, setHealth] = useState(null);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [branch, setBranch] = useState('');
  const [all, setAll] = useState(false);
  const [panel, setPanel] = useState(null);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const page = itViews.find(([key]) => key === view);
  const branches = health?.branches || [];

  const load = useCallback(async () => {
    const turn = ++latest.current;
    const where = branch ? { p_branch_id: branch } : {};
    setLoading(true);
    try {
      const [nextHealth, nextList] = await Promise.all([run('it_health'),
        view === 'people' ? run('it_staff', { p_search: search, ...where })
          : view === 'devices' ? run('it_devices', where)
            : view === 'problems' ? run('it_problems', { p_open_only: !all })
              : view === 'errors' ? read('error_log', { ...(!all && { status: 'new' }), order: 'created_at.desc', limit: 100 }) : []]);
      if (turn !== latest.current) return;
      setHealth(nextHealth);
      setList({ view, items: nextList });
      setError('');
    } catch (failure) {
      if (turn !== latest.current) return;
      if (failure.status === 401) onSignedOut();
      else setError(failure.message);
    }
    setLoading(false);
  }, [view, search, branch, all]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(); }, 60_000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => { setAll(false); setBranch(''); setTyped(''); setSearch(''); setNotice(''); }, [view]);

  function done(message) {
    setPanel(null);
    setNotice(message);
    load();
  }
  async function fixError(id) {
    try {
      await run('it_error_fixed', { p_id: id });
      done('Error marked as fixed.');
    } catch (failure) { setError(failure.message); }
  }

  const items = list?.view === view ? list.items : null;
  const counts = { problems: health?.open_problems, errors: health?.errors_today };
  const branchPick = <label className="it-pick">Branch<select value={branch} onChange={event => setBranch(event.target.value)}>
    <option value="">All branches</option>{branches.map(entry => <option key={entry.branch_id} value={entry.branch_id}>{entry.name}</option>)}</select></label>;
  const showing = (open, everything) => <div className="mgr-tabs" role="group" aria-label="Show">
    <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>{open}</button>
    <button type="button" aria-pressed={all} onClick={() => setAll(true)}>{everything}</button></div>;

  return <div className="sales-app mgr-app it-desk">
    <aside className="sales-sidebar"><Logo />
      <nav className="sales-nav it-tabs" aria-label="IT Admin">{itViews.map(([key, label, Icon]) =>
        <a key={key} href={'#/it-admin/' + key} aria-current={view === key ? 'page' : undefined}>
          <span className="nav-icon"><Icon aria-hidden="true" />{counts[key] > 0 && <b>{counts[key]}</b>}</span><span>{label}</span></a>)}</nav>
    </aside>
    <main className="sales-main">
      <header className="sales-top it-top"><div><h1>{page[3]}</h1><p>{name}</p></div>
        <div className="it-top-actions">
          <button type="button" className="form-back" aria-label="Refresh" disabled={loading} onClick={load}><RefreshCw aria-hidden="true" className={loading ? 'it-spin' : ''} /></button>
          <button type="button" className="form-back" aria-label="Sign out" onClick={async () => { await logOut(); onSignedOut(); }}><LogOut aria-hidden="true" /></button>
        </div></header>
      <div className="sales-body">
        <Message>{error}</Message>
        {notice && <p role="status" className="sales-notice">{notice}</p>}
        {!items && !error && <p role="status" className="mgr-count">Loading...</p>}

        {items && view === 'health' && health && <>
          <dl className="it-numbers">
            <div><dt>Branches online</dt><dd>{branches.filter(entry => entry.state === 'online').length} of {branches.length}</dd></div>
            <div><dt>Unsent sales</dt><dd>{branches.reduce((total, entry) => total + Number(entry.unsent_sales), 0)}</dd></div>
            <div><dt>Open problems</dt><dd>{health.open_problems}</dd></div>
            <div><dt>Errors in 24 hours</dt><dd>{health.errors_today}</dd></div>
          </dl>
          {branches.length ? <ul className="sales-list">{branches.map(entry => <Row key={entry.branch_id} Icon={Building2}
            tone={{ wait: 'wait', stop: 'stop' }[states[entry.state][1]]} title={entry.name}
            lines={[entry.manager ? 'Manager: ' + entry.manager : 'No manager yet', plural(entry.active_staff, 'active staff member'), seen(entry.last_seen_at),
              entry.unsent_sales > 0 && plural(entry.unsent_sales, 'unsent sale'), entry.open_problems > 0 && plural(entry.open_problems, 'open problem')]}
            side={<Badge tone={states[entry.state][1]}>{states[entry.state][0]}</Badge>} />)}</ul> : <Empty>No branches yet. The owner adds them.</Empty>}
        </>}

        {view === 'people' && <>
          <label className="mgr-search"><Search aria-hidden="true" /><input type="search" placeholder="Name, email or phone" aria-label="Search staff"
            value={typed} onChange={event => setTyped(event.target.value)} /></label>
          {branchPick}
          {items && (items.length ? <ul className="sales-list">{items.map(person => {
            const [label, tone] = person.locked ? ['Locked', 'stop'] : person.must_change_password ? ['Temporary password', 'wait'] : accounts[person.status] || [person.status, 'off'];
            return <Row key={person.user_id} Icon={UserRound} title={person.full_name}
              lines={[[roles[person.role], person.branch].filter(Boolean).join(' · '), person.email]}
              side={<Badge tone={tone}>{label}</Badge>} onClick={() => setPanel({ kind: 'person', item: person })} label="Open" />;
          })}</ul> : <Empty>No one matches your search.</Empty>)}
        </>}

        {view === 'devices' && <>{branchPick}
          {items && (items.length ? <ul className="sales-list">{items.map(device => <Row key={device.full_name + device.branch + device.device_label} Icon={Smartphone}
            title={device.device_label} tone={device.unsent_sales > 0 ? 'wait' : ''}
            lines={[device.full_name + ' · ' + [roles[device.role], device.branch].filter(Boolean).join(' · '), seen(device.last_seen_at), device.app_version && 'App version ' + device.app_version]}
            side={<><Badge tone={device.unsent_sales > 0 ? 'wait' : 'go'}>{device.unsent_sales > 0 ? plural(device.unsent_sales, 'unsent sale') : 'All sent'}</Badge>
              {device.account_disabled && <Badge tone="stop">Account disabled</Badge>}</>} />)}</ul> : <Empty>No phone or computer has connected yet.</Empty>)}
        </>}

        {view === 'problems' && <>
          <button type="button" className="sales-btn primary" onClick={() => setPanel({ kind: 'log' })}><Plus aria-hidden="true" />Log a problem</button>
          {showing('Open', 'All')}
          {items && (items.length ? <ul className="sales-list">{items.map(problem => {
            const [label, tone] = progress[problem.status] || ['New', 'stop'];
            return <Row key={problem.id} Icon={LifeBuoy} tone={tone === 'go' ? '' : tone} title={problem.title}
              lines={[[problem.branch, problem.reported_by].filter(Boolean).join(' · '), when(problem.created_at)]}
              side={<Badge tone={tone}>{label}</Badge>} onClick={() => setPanel({ kind: 'problem', item: problem })} label="Open" />;
          })}</ul> : <Empty>{all ? 'No problems have been reported.' : 'No open problems.'}</Empty>)}
        </>}

        {view === 'errors' && <>{showing('New', 'All')}
          {items && (items.length ? <ul className="sales-list">{items.map(entry => <li key={entry.id} className="sales-card it-error">
            <div className="mgr-head"><div><h2>{entry.method} {entry.path}</h2><p>{when(entry.created_at)}</p></div>
              <Badge tone={entry.status === 'fixed' ? 'go' : 'stop'}>{entry.status === 'fixed' ? 'Fixed' : 'New'}</Badge></div>
            <code>{entry.message}</code>
            {entry.status !== 'fixed' && <button type="button" className="sales-btn" onClick={() => fixError(entry.id)}>Mark as fixed</button>}
          </li>)}</ul> : <Empty>{all ? 'No errors in the last 60 days.' : 'No new errors.'}</Empty>)}
        </>}
      </div>
      {panel && <Panel key={panel.kind + (panel.item?.id || panel.item?.user_id || '')} panel={panel} branches={branches} onClose={() => { setPanel(null); load(); }} onDone={done} />}
    </main>
  </div>;
}

function Panel({ panel: { kind, item }, branches, onClose, onDone }) {
  const dialog = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState(kind === 'person' ? (item.locked ? 'unlock' : 'reset') : '');
  const [temporary, setTemporary] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  const first = item?.full_name?.split(' ')[0];
  const title = { person: item?.full_name, problem: item?.title, log: 'Log a problem' }[kind];

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      if (kind === 'log') {
        await run('log_it_incident', { p_branch_id: fields.branch, p_title: fields.title, p_note: fields.note });
        onDone('Problem saved.');
      } else if (kind === 'problem') {
        await run('update_it_incident', { p_id: item.id, p_status: fields.status, p_note: fields.note });
        onDone(fields.status === 'resolved' ? 'Problem marked as solved.' : 'Problem updated.');
      } else {
        const details = { p_user_id: item.user_id, p_reason: fields.reason };
        if (action === 'reset') {
          setTemporary((await run('reset_staff_password', details)).temporary_password);
          return;
        }
        await run(action === 'unlock' ? 'it_unlock' : 'it_sign_out', details);
        onDone(action === 'unlock' ? first + ' can log in again.' : first + ' will be signed out within 15 minutes.');
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="mgr-dialog" aria-labelledby="it-title" onClose={onClose}
    onCancel={event => { if (temporary || busy) event.preventDefault(); }}>
    <form onSubmit={submit}>
      <header className="sales-top task">
        {!temporary && <button type="button" className="form-back" aria-label="Close" onClick={() => dialog.current.close()}><X aria-hidden="true" /></button>}
        <h1 id="it-title">{title}</h1></header>

      {temporary ? <div className="sales-form">
        <section className="sales-card temporary-password"><p>Temporary password for {item.full_name}</p><code>{temporary}</code>
          <button type="button" className="sales-btn" onClick={() => navigator.clipboard?.writeText(temporary).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy password'}</button></section>
        <section className="sales-card"><h2>Next steps</h2><ol className="it-steps"><li>Call {first} and read it out. Be sure it is really {first}.</li>
          <li>{first} logs in with it.</li><li>SAZY asks {first} to choose a new password.</li></ol></section>
        <p className="sales-notice wait">You will not see this password again. The owner has been told about this reset.</p>
        <button type="button" className="sales-btn primary" onClick={() => onDone('Password reset for ' + item.full_name + '.')}>Done</button>
      </div> : <>
        <div className="sales-form">
          {kind === 'person' && <>
            <section className="sales-card"><dl className="mgr-facts">
              <div><dt>Role</dt><dd>{roles[item.role]}</dd></div>
              {item.branch && <div><dt>Branch</dt><dd>{item.branch}</dd></div>}
              <div><dt>Email</dt><dd>{item.email}</dd></div>
              <div><dt>Phone</dt><dd>{item.phone ? <a href={'tel:' + item.phone}>{item.phone}</a> : 'Not given'}</dd></div>
              <div><dt>Account</dt><dd>{(accounts[item.status] || [item.status])[0]}</dd></div>
              <div><dt>Last seen</dt><dd>{item.last_seen_at ? when(item.last_seen_at) : 'Not seen yet'}</dd></div></dl></section>
            {item.can_help ? <>
              <label>What do they need?<select value={action} onChange={event => setAction(event.target.value)}>
                {item.locked && <option value="unlock">Unlock: too many wrong passwords</option>}
                <option value="reset">Reset password: they forgot it</option>
                <option value="signout">Sign out everywhere: lost phone</option></select></label>
              <label>Reason<textarea name="reason" rows="2" required minLength="3" maxLength="500" placeholder="Called me from the station" /><small>This is saved in the history.</small></label>
            </> : <p className="sales-notice wait">{['owner', 'it_admin'].includes(item.role) ? 'You cannot change this account.'
              : item.status === 'pending_approval' ? 'The branch manager must approve this person first.' : 'This account is not active, so there is nothing to do here.'}</p>}
          </>}
          {kind === 'problem' && <>
            <section className="sales-card"><p className="it-detail">{item.detail}</p><dl className="mgr-facts">
              {item.branch && <div><dt>Branch</dt><dd>{item.branch}</dd></div>}
              <div><dt>Reported by</dt><dd>{item.reported_by || 'Unknown'}</dd></div>
              {item.phone && <div><dt>Phone</dt><dd><a href={'tel:' + item.phone}>{item.phone}</a></dd></div>}
              <div><dt>Reported</dt><dd>{when(item.created_at)}</dd></div>
              {item.resolution && <div><dt>Last note</dt><dd>{item.resolution}</dd></div>}</dl></section>
            <label>Status<select name="status" defaultValue={item.status === 'investigating' ? 'resolved' : 'investigating'}>
              <option value="investigating">Working on it</option><option value="resolved">Solved</option></select></label>
            <label>Your note<textarea name="note" rows="3" required minLength="3" maxLength="1000" /><small>The person who reported it can see this.</small></label>
          </>}
          {kind === 'log' && <>
            <label>Branch<select name="branch" required defaultValue=""><option value="" disabled>Choose a branch</option>
              {branches.map(entry => <option key={entry.branch_id} value={entry.branch_id}>{entry.name}</option>)}</select></label>
            <label>What is wrong?<input name="title" required minLength="3" maxLength="120" /></label>
            <label>Details<textarea name="note" rows="3" required minLength="3" maxLength="1000" /></label>
          </>}
          <Message>{error}</Message>
        </div>
        {(kind !== 'person' || item.can_help) && <div className="mgr-submit"><button type="submit" className="sales-btn primary" disabled={busy}>
          {action === 'reset' && <KeyRound aria-hidden="true" />}
          {busy ? 'Saving...' : { unlock: 'Unlock account', reset: 'Reset password', signout: 'Sign out everywhere' }[action] || 'Save'}</button></div>}
      </>}
    </form>
  </dialog>;
}