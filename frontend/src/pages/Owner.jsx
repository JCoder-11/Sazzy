import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowLeft, Building2, ChartLine, CircleAlert, CircleCheck, ClipboardCheck, Clock3, History, KeyRound, LayoutDashboard, LogOut,
  MapPin, Plus, Search, TrendingUp, UserMinus, UserPlus, UserRound, Users,
} from 'lucide-react';
import { currentUser, logOut, run } from '../backend';
import { BranchAnalysis } from '../components/BranchAnalysis';
import { ChangePasswordFields, changePassword } from '../components/ChangePassword';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { Badge, Empty, LoadState, Row, sum, TemporaryPassword, when } from '../components/WorkspaceParts';
import { useLive } from '../useLive';
import { money } from '../workspace';
import { decideRequest, downloadHistory, loadChart, loadCompany, loadHistory } from './ownerData';
import './Sales.css';
import './ManagerPages.css';
import './OwnerPages.css';

export const ownerViews = [
  ['overview', 'Overview', LayoutDashboard, 'Company overview'],
  ['branches', 'Branches', Building2, 'Branches'],
  ['analysis', 'Analysis', ChartLine, 'Branches'],
  ['managers', 'Managers', Users, 'Managers'],
  ['approvals', 'Approvals', ClipboardCheck, 'Approvals'],
  ['history', 'History', History, 'History'],
  ['profile', 'Profile', UserRound, 'My profile'],
];
const filtered = ['overview', 'managers', 'approvals', 'history'];
const historyIcons = { branch: Building2, user: UserRound, password: KeyRound, price: ClipboardCheck, stock: ClipboardCheck, exception: ClipboardCheck };
const matchesText = (person, query) => (person.name + ' ' + person.email).toLowerCase().includes(query.trim().toLowerCase());

const Warning = ({ tone = 'wait', children }) => <p className={'sales-notice ' + tone}><CircleAlert aria-hidden="true" /><span>{children}</span></p>;
const Reason = () => <label>Reason<textarea name="reason" rows="3" required minLength="3" maxLength="500" /><small>This is saved in the history.</small></label>;

function Analysis() {
  const { data, error, refresh } = useLive(loadChart);
  return <><LoadState loaded={Boolean(data)} error={error} onRetry={refresh} />
    {data && (data.branches.length ? <BranchAnalysis {...data} /> : <Empty>Add a branch to see its sales here.</Empty>)}</>;
}

function HistoryList({ branch, nameOf }) {
  const load = useCallback(() => loadHistory(branch), [branch]);
  const { data, error, refresh } = useLive(load);
  return <><LoadState loaded={Boolean(data)} error={error} onRetry={refresh} />
    {data?.length === 0 && <Empty>Nothing has happened here yet.</Empty>}
    {data?.length > 0 && <>
      <ul className="sales-list one-column">{data.map(event => <Row key={event.id} Icon={historyIcons[event.type] || History} title={event.action}
        lines={[nameOf(event.branch) + ' · ' + event.actor, when(event.time), event.note]} />)}</ul>
      <button type="button" className="sales-btn" onClick={() => downloadHistory(data, nameOf)}><ArrowDownToLine aria-hidden="true" />Download history (CSV)</button></>}</>;
}

export function Owner({ view }) {
  const [user] = useState(currentUser);
  const { data, error: loadError, refresh } = useLive(loadCompany);
  const photoControls = useProfilePhoto('sazy-photo-' + user.user_id);
  const avatar = photoControls.photo || defaultAvatar;
  const [station, setStation] = useState('');
  const [shown, setShown] = useState('waiting');
  const [search, setSearch] = useState('');
  const [item, setItem] = useState(null);
  const [chosenBranch, setChosenBranch] = useState('');
  const [temporary, setTemporary] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);

  const branches = data?.branches || [];
  const managers = data?.managers || [];
  const nameOf = id => data?.branchNames[id] || 'All branches';
  const inStation = branch => !filtered.includes(view) || !station || branch === station;
  const shownBranches = branches.filter(branch => inStation(branch.id));
  const highest = Math.max(1, ...branches.map(branch => branch.sales));
  const allWaiting = (data?.requests || []).filter(request => !request.decision);
  const waiting = allWaiting.filter(request => inStation(request.branch));
  const decided = (data?.requests || []).filter(request => request.decision && inStation(request.branch))
    .toSorted((first, second) => second.decision.time.localeCompare(first.decision.time));
  const noManager = shownBranches.filter(branch => !branch.managers.length);
  const badges = { approvals: allWaiting.length, managers: branches.filter(branch => !branch.managers.length).length };
  const { kind, request, person, branch } = item || {};
  const otherManagers = managers.filter(entry => entry.branch === chosenBranch && entry.id !== person?.id);

  useEffect(() => {
    if (!item) return;
    if (!dialog.current.open) dialog.current.showModal();
    dialog.current.scrollTop = 0;
  }, [item]);
  useEffect(() => { setNotice(''); setSearch(''); }, [view]);

  function open(next) {
    setError('');
    setNotice('');
    setSearch('');
    setTemporary('');
    setChosenBranch(next.forBranch || (next.kind === 'appoint' ? next.person.branch : '') || '');
    setItem(next);
  }

  function goBack() {
    if (kind === 'appoint') open({ kind: 'pick', forBranch: item.forBranch });
    else if (['move', 'remove', 'reset'].includes(kind)) open({ kind: 'manager', person });
    else dialog.current.close();
  }

  function finish(message) {
    setNotice(message);
    dialog.current.close();
    refresh();
  }

  // Sends one action to the backend and returns the sentence to show after it.
  async function act(fields, choice) {
    if (kind === 'new-branch') {
      await run('add_branch', { p_name: fields.name, p_address: fields.address.trim() || null, p_city: fields.city });
      return fields.name.trim() + ' is added. Now choose a manager for it.';
    }
    if (kind === 'new-product') {
      await run('add_product', { p_name: fields.name, p_unit: fields.unit });
      return fields.name.trim() + ' is added. Each manager can now send you a price for it.';
    }
    if (kind === 'appoint' || kind === 'move') {
      await run('appoint_staff', { p_user_id: person.id, p_role: 'manager', p_branch_id: fields.branch, p_reason: fields.reason });
      return person.name + (kind === 'move' ? ' now manages ' : ' is now a manager at ') + nameOf(fields.branch) + '.';
    }
    if (kind === 'remove') {
      await run('disable_user', { p_user_id: person.id, p_reason: fields.reason });
      return person.name + ' can no longer log in.';
    }
    if (kind === 'approval') {
      await decideRequest(request, choice === 'approve', fields.note);
      return (choice === 'approve' ? 'Approved.' : 'Declined.') + ' The branch manager can see your decision.';
    }
    await changePassword(fields);
    return 'Your password is changed.';
  }

  async function save(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const choice = event.nativeEvent.submitter?.value;
    setError('');
    setBusy(true);
    try {
      if (kind === 'reset') setTemporary((await run('reset_staff_password', { p_user_id: person.id, p_reason: fields.reason })).temporary_password);
      else finish(await act(fields, choice));
    } catch (failure) {
      if (failure.status === 401) window.location.replace('#/login');
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    await logOut();
    window.location.replace('#/login');
  }

  const title = { 'new-branch': 'Add a branch', 'new-product': 'Add a product', pick: 'Make a manager', appoint: 'Make a manager', manager: person?.name, move: 'Move to another branch',
    remove: 'Remove access', reset: 'Reset password', branch: branch?.name, approval: request?.title, password: 'Change password' }[kind];
  const hint = { 'new-branch': 'It will show in SAZY right away', 'new-product': 'All branches can use it', pick: 'Step 1 of 2: choose a person', appoint: 'Step 2 of 2: choose the branch',
    manager: 'Branch manager', move: person?.name, remove: person?.name, reset: person?.name, branch: branch?.city,
    approval: request && nameOf(request.branch) + ' · ' + request.type, password: 'You stay signed in on this phone' }[kind];
  const submit = { 'new-branch': 'Add branch', 'new-product': 'Add product', appoint: 'Make manager', move: 'Move manager', remove: 'Remove access', reset: !temporary && 'Reset password', password: 'Change password' }[kind];
  const requestRow = entry => <Row key={entry.id} Icon={ClipboardCheck} tone={entry.decision ? '' : 'wait'} title={entry.title}
    lines={[nameOf(entry.branch), entry.summary, entry.decision?.note && 'You: ' + entry.decision.note]}
    side={entry.decision && <Badge tone={entry.decision.outcome === 'Approved' ? 'go' : 'stop'}>{entry.decision.outcome}</Badge>}
    onClick={() => open({ kind: 'approval', request: entry })} label={entry.decision ? 'View' : 'Decide'} />;
  const missingRow = entry => <Row key={entry.id} Icon={CircleAlert} tone="stop" title="No manager" lines={[entry.name]}
    onClick={() => open({ kind: 'pick', forBranch: entry.id })} label="Choose" />;
  const branchSelect = current => <label>Branch<select name="branch" value={chosenBranch} required onChange={event => setChosenBranch(event.target.value)}>
    <option value="">Choose a branch</option>
    {branches.filter(entry => entry.id !== current).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>;
  const sharedWarning = otherManagers.length > 0 && <Warning>
    {otherManagers.map(entry => entry.name).join(' and ')} already manages {nameOf(chosenBranch)}. Both will have access until you move or remove one.</Warning>;

  function content() {
    const people = data.candidates.filter(entry => matchesText(entry, search));
    return <>
      {view === 'overview' && <>
        <section className={'status-card ' + (waiting.length + noManager.length ? 'wait' : 'go')}>
          <span className="status-icon">{waiting.length + noManager.length ? <Clock3 aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}</span>
          <div><h2>{waiting.length ? waiting.length + (waiting.length === 1 ? ' request needs' : ' requests need') + ' your decision'
            : noManager.length ? 'A branch has no manager' : 'All caught up'}</h2>
            <p>{waiting.length ? 'Your managers are waiting for your answer.' : noManager.length ? 'Choose someone to run it.' : 'Nothing is waiting for you right now.'}</p></div>
        </section>
        <div className="sales-stats">
          <div><TrendingUp aria-hidden="true" /><strong>{money(sum(shownBranches, entry => entry.sales))}</strong><span>Sales today</span></div>
          <div><Users aria-hidden="true" /><strong>{sum(shownBranches, entry => entry.shifts)}</strong><span>On shift now</span></div>
        </div>
        <ul className="sales-list one-column"><Row Icon={ChartLine} title="Sales analysis" lines={['Compare branches by day or month']}
          onClick={() => { window.location.hash = '#/owner/analysis'; }} label="Open" /></ul>
        <div className="owner-columns">
          <section className="sales-card"><div className="card-head"><h2>Sales today by branch</h2><a href="#/owner/branches">View all</a></div>
            <ul className="branch-bars">{shownBranches.toSorted((first, second) => second.sales - first.sales).map(entry => <li key={entry.id}>
              <div><span>{entry.name}</span><strong>{money(entry.sales)}</strong></div>
              <div className="sales-track" aria-hidden="true"><i style={{ width: 100 * entry.sales / highest + '%' }} /></div>
              {entry.delayed && <small>Some sales have not been sent yet</small>}</li>)}</ul></section>
          {(waiting.length > 0 || noManager.length > 0) && <section><div className="card-head"><h2>Needs your decision</h2><a href="#/owner/approvals">View all</a></div>
            <ul className="sales-list">{noManager.map(missingRow)}{waiting.slice(0, 4).map(requestRow)}</ul></section>}
        </div>
      </>}

      {view === 'branches' && <><button type="button" className="sales-btn primary" onClick={() => open({ kind: 'new-branch' })}><Plus aria-hidden="true" />Add branch</button>
        <ul className="sales-list">{branches.map(entry => <li key={entry.id}>
          <button type="button" className="sales-card branch-card" onClick={() => open({ kind: 'branch', branch: entry })}>
            <span className="mgr-head"><span><strong>{entry.name}</strong><small>{entry.city}</small></span>
              <Badge tone={entry.delayed ? 'wait' : 'go'}>{entry.delayed ? 'Sync delayed' : 'Up to date'}</Badge></span>
            <span className="branch-figures"><span><small>Sales today</small><strong>{money(entry.sales)}</strong></span>
              <span><small>On shift</small><strong>{entry.shifts}</strong></span></span>
            <span className={'branch-manager' + (entry.managers.length ? '' : ' none')}><UserRound aria-hidden="true" />
              {entry.managers.map(manager => manager.name).join(', ') || 'No manager'}</span>
          </button></li>)}</ul>
        <section className="sales-card"><h2>Products</h2>{data.products.length ? <dl className="mgr-facts">{data.products.map(product =>
          <div key={product.id}><dt>{product.name}</dt><dd>Sold in {product.unit === 'L' ? 'litres' : product.unit}</dd></div>)}</dl> : <p>No products yet. Add what you sell, like petrol.</p>}</section>
        <button type="button" className="sales-btn" onClick={() => open({ kind: 'new-product' })}><Plus aria-hidden="true" />Add product</button></>}

      {view === 'managers' && <>
        <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'pick' })}><UserPlus aria-hidden="true" />Make a manager</button>
        <ul className="sales-list">{noManager.map(missingRow)}
          {managers.filter(entry => inStation(entry.branch)).map(entry => <Row key={entry.id} Icon={UserRound} title={entry.name}
            lines={[nameOf(entry.branch), entry.email]} onClick={() => open({ kind: 'manager', person: entry })} label="Manage" />)}</ul>
      </>}

      {view === 'approvals' && <>
        <div className="mgr-chips" role="group" aria-label="Filter requests">{[['waiting', 'Waiting', waiting], ['decided', 'Decided', decided]].map(([key, label, list]) =>
          <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)}>{label} ({list.length})</button>)}</div>
        {(shown === 'waiting' ? waiting : decided).length ? <ul className="sales-list">{(shown === 'waiting' ? waiting : decided).map(requestRow)}</ul>
          : <Empty>{shown === 'waiting' ? 'No requests are waiting for you.' : 'You have not decided any requests yet.'}</Empty>}
      </>}

      {view === 'history' && <HistoryList key={station} branch={station} nameOf={nameOf} />}

      <dialog ref={dialog} className="mgr-dialog" aria-labelledby="owner-dialog-title" onClose={() => setItem(null)}
        onCancel={event => { if (busy || temporary) event.preventDefault(); }}>
        {item && <form key={kind + (request?.id || person?.id || branch?.id || '')} onSubmit={save}>
          <header className="sales-top task">
            {!temporary && <button className="form-back" type="button" aria-label="Go back" disabled={busy} onClick={goBack}><ArrowLeft aria-hidden="true" /></button>}
            <div><h1 id="owner-dialog-title">{title}</h1><p>{hint}</p></div>
          </header>
          <div className="sales-form">
            {kind === 'new-branch' && <>
              <label>Branch name<input name="name" required minLength="2" maxLength="80" autoComplete="off" placeholder="Sapele Road Station" /></label>
              <label>Address<input name="address" maxLength="150" autoComplete="off" placeholder="12 Sapele Road" /></label>
              <label>City<input name="city" required maxLength="60" autoComplete="off" defaultValue="Benin City" /></label>
              <Warning>The branch starts with no manager and no sales. You can choose its manager next.</Warning>
            </>}
            {kind === 'new-product' && <>
              <label>Product name<input name="name" required minLength="2" maxLength="60" autoComplete="off" placeholder="Petrol" /></label>
              <label>How is it sold?<select name="unit" required><option value="litre">In litres (petrol, diesel, kerosene)</option><option value="kg">In kg (cooking gas)</option></select></label>
              <Warning>Check the spelling. You cannot change or delete a product later.</Warning>
            </>}
            {kind === 'pick' && <>
              <label className="mgr-search"><Search aria-hidden="true" /><input type="search" placeholder="Search by name or email" aria-label="Search people"
                value={search} onChange={event => setSearch(event.target.value)} /></label>
              {people.length ? <ul className="sales-list one-column">{people.map(entry =>
                <Row key={entry.id} Icon={UserRound} title={entry.name} lines={[entry.now + ' · ' + nameOf(entry.branch), entry.email, entry.blocked]}
                  disabled={Boolean(entry.blocked)} onClick={() => open({ kind: 'appoint', person: entry, forBranch: item.forBranch })} label="Choose" />)}</ul>
                : <Empty>No one found.</Empty>}
              <Warning>Can't find them? They must sign up in SAZY first, then they will show here.</Warning>
            </>}
            {kind === 'appoint' && <>
              <dl className="sales-card mgr-facts figures"><div><dt>Name</dt><dd>{person.name}</dd></div><div><dt>Email</dt><dd>{person.email}</dd></div>
                <div><dt>Now</dt><dd>{person.now}</dd></div></dl>
              {branchSelect()}{sharedWarning}<Reason />
              <Warning>They will approve staff, check shifts and see all sales for this branch.</Warning>
            </>}
            {kind === 'manager' && <>
              <dl className="sales-card mgr-facts figures"><div><dt>Branch</dt><dd>{nameOf(person.branch)}</dd></div>{person.phone && <div><dt>Phone</dt><dd>{person.phone}</dd></div>}
                <div><dt>Email</dt><dd>{person.email}</dd></div></dl>
              <button type="button" className="sales-btn" onClick={() => open({ kind: 'move', person })}><Building2 aria-hidden="true" />Move to another branch</button>
              <button type="button" className="sales-btn" onClick={() => open({ kind: 'reset', person })}><KeyRound aria-hidden="true" />Reset password</button>
              <button type="button" className="sales-btn danger" onClick={() => open({ kind: 'remove', person })}><UserMinus aria-hidden="true" />Remove access</button>
            </>}
            {kind === 'move' && <><p className="form-fact"><span>Branch now</span><strong>{nameOf(person.branch)}</strong></p>
              {branchSelect(person.branch)}{sharedWarning}<Reason /></>}
            {kind === 'remove' && <><Warning tone="stop">{person.name} will not be able to log in again.
              {managers.filter(entry => entry.branch === person.branch).length === 1 && ' ' + nameOf(person.branch) + ' will have no manager.'}</Warning><Reason /></>}
            {kind === 'reset' && (temporary ? <TemporaryPassword name={person.name} password={temporary} onDone={() => finish('Password reset for ' + person.name + '.')} />
              : <><Warning>Make sure it is really {person.name.split(' ')[0]}. All their phones will be signed out.</Warning><Reason /></>)}
            {kind === 'branch' && <>
              <dl className="sales-card mgr-facts figures"><div className="main"><dt>Sales today</dt><dd>{money(branch.sales)}</dd></div>
                <div><dt>On shift now</dt><dd>{branch.shifts}</dd></div>{branch.address && <div><dt>Address</dt><dd>{branch.address}</dd></div>}
                <div><dt>Manager</dt><dd>{branch.managers.map(entry => entry.name).join(', ') || 'None'}</dd></div></dl>
              {branch.delayed && <Warning>Some sales have not been sent yet, so today's total may go up.</Warning>}
              {!branch.managers.length && <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'pick', forBranch: branch.id })}>
                <UserPlus aria-hidden="true" />Choose a manager</button>}
              <section><div className="card-head"><h2>Waiting for you</h2></div>
                {allWaiting.some(entry => entry.branch === branch.id) ? <ul className="sales-list one-column">{allWaiting.filter(entry => entry.branch === branch.id).map(requestRow)}</ul>
                  : <Empty>No requests from this branch.</Empty>}</section>
            </>}
            {kind === 'approval' && <>
              <dl className="sales-card mgr-facts figures">{request.rows.map(([label, value, tone]) => <div key={label} className={tone}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              <section className="sales-card owner-reason"><h2>{request.by ? request.by + ' says' : 'Details'}</h2><p>{request.reason}</p><small>{when(request.time)}</small></section>
              {request.decision ? <p className={'sales-notice' + (request.decision.outcome === 'Approved' ? '' : ' stop')}><CircleCheck aria-hidden="true" />
                <span>{request.decision.outcome}{request.decision.time && ' · ' + when(request.decision.time)}{request.decision.note && <><br />{request.decision.note}</>}</span></p> : <>
                <Warning>{request.effect}</Warning>
                {request.kind !== 'price' && <label>Your note<textarea name="note" rows="3" required minLength="3" maxLength="500" /></label>}</>}
            </>}
            {kind === 'password' && <ChangePasswordFields />}
            {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
          </div>
          {kind === 'approval' && !request.decision && <div className="mgr-submit pair"><button className="sales-btn primary" type="submit" value="approve" disabled={busy}>{busy ? 'Please wait...' : 'Approve'}</button>
            <button className="sales-btn" type="submit" value="decline" disabled={busy}>Decline</button></div>}
          {submit && <div className="mgr-submit"><button className={'sales-btn ' + (kind === 'remove' ? 'danger-fill' : 'primary')} type="submit" disabled={busy}>{busy ? 'Please wait...' : submit}</button></div>}
        </form>}
      </dialog>
    </>;
  }

  return <div className="sales-app mgr-app owner-pages">
    <aside className="sales-sidebar">
      <Logo />
      <nav className="sales-nav" aria-label="Owner workspace">
        {ownerViews.filter(([key]) => key !== 'analysis').map(([key, label, Icon]) => <a key={key} href={'#/owner/' + key} className={key === 'profile' ? 'wide-only' : undefined}
          aria-current={view === key || (view === 'analysis' && key === 'branches') ? 'page' : undefined}>
          <span className="nav-icon"><Icon aria-hidden="true" />{badges[key] > 0 && <b aria-label={badges[key] + ' waiting'}>{badges[key]}</b>}</span>
          <span>{label}</span></a>)}
      </nav>
    </aside>

    <main className="sales-main">
      <header className="sales-top">
        <div className="sales-brand"><Logo /><p>Owner Workspace</p></div>
        <a className="sales-hello" href="#/owner/profile"><span><strong>Hello, {user.full_name.split(' ')[0]}</strong><small>Company owner</small></span><img src={avatar} alt="" /></a>
      </header>

      <div className="sales-body">
        <div className="sales-title"><h1>{ownerViews.find(([key]) => key === view)[3]}</h1></div>
        {filtered.includes(view) && branches.length > 0 && <label className="owner-branch"><MapPin aria-hidden="true" /><span>Branch</span>
          <select value={station} onChange={event => setStation(event.target.value)}><option value="">All branches</option>
            {branches.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
        {['branches', 'analysis'].includes(view) && <div className="mgr-tabs" role="group" aria-label="Show">{[['branches', 'All branches'], ['analysis', 'Analysis']].map(([key, label]) =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => { window.location.hash = '#/owner/' + key; }}>{label}</button>)}</div>}
        {notice && <p className="sales-notice" role="status"><CircleCheck aria-hidden="true" />{notice}</p>}
        {view !== 'analysis' && <LoadState loaded={Boolean(data)} error={loadError} onRetry={refresh} />}
        {view === 'analysis' && <Analysis />}

        {view === 'profile' && <>
          <section className="sales-card profile-card"><img src={avatar} alt="" /><h2>{user.full_name}</h2><p>Company owner</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Email</dt><dd>{user.email}</dd></div>{data && <><div><dt>Branches</dt><dd>{branches.length}</dd></div><div><dt>Managers</dt><dd>{managers.length}</dd></div></>}</dl></section>
          {data && <button type="button" className="sales-btn" onClick={() => open({ kind: 'password' })}><KeyRound aria-hidden="true" />Change password</button>}
          <button type="button" className="sales-btn quiet" disabled={busy} onClick={signOut}><LogOut aria-hidden="true" />{busy && !item ? 'Signing out...' : 'Sign out'}</button>
        </>}
        {data && content()}
      </div>
    </main>
  </div>;
}