import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowLeft, Building2, ChartLine, CircleAlert, CircleCheck, ClipboardCheck, Clock3, History, KeyRound, LayoutDashboard, LogOut,
  MapPin, Plus, Search, TrendingUp, UserMinus, UserPlus, UserRound, Users,
} from 'lucide-react';
import { BranchAnalysis } from '../components/BranchAnalysis';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { Badge, Empty, isToday, Row, signed, sum, when } from '../components/WorkspaceParts';
import { money, newId, products, quantity, updateWorkspace, useWorkspace } from '../workspace';
import { decideBranchApproval, effectivePrice, expectedStock } from '../operations';
import {
  addBranch, appointManager, approvalRequests, auditCsv, branchesOf, branchName, initialOwnerPreview, managersOf, moveManager, naira, recordDecision,
  registeredUsers, removeManager, salesPeriods,
} from './ownerPreview';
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
const actor = 'Company owner';
const filtered = ['overview', 'managers', 'approvals', 'history'];
const matchesText = (person, query) => (person.name + ' ' + person.email).toLowerCase().includes(query.trim().toLowerCase());

// The figures an owner needs before deciding, and what approving will do.
function requestFigures(data, request) {
  const product = products.find(entry => entry.id === request.product);
  if (request.kind === 'price' && !request.decision) {
    const now = effectivePrice(data, product);
    return { rows: [['Price now', money(now) + ' / ' + product.unit], ['New price', money(request.amount) + ' / ' + product.unit, 'main'],
      ['Change', signed(request.amount - now, money(request.amount - now))]], effect: 'If you approve, the new price is used from the next sale.' };
  }
  if (request.kind === 'stock' && !request.decision) {
    const now = expectedStock(data, product);
    return { rows: [['Stock now', quantity(now, product.unit)], ['Change', signed(request.amount, quantity(request.amount, product.unit)), 'main'],
      ['Stock after', quantity(now + request.amount, product.unit)]], effect: 'If you approve, the stock figure changes right away.' };
  }
  if (request.kind === 'shift-close') {
    const shift = data.shifts.find(entry => entry.id === request.shift);
    const outlet = data.outlets.find(entry => entry.id === shift?.outlet);
    const { unit = '' } = products.find(entry => entry.id === outlet?.product) || {};
    const { quantityDifference: litres, cashDifference: cash } = request;
    return { rows: [['Sales rep', data.staff.find(person => person.email === shift?.email)?.name || 'Unknown'], ['Pump', outlet?.name || 'Unknown'],
      ['Meter difference', litres ? signed(litres, quantity(litres, unit)) : 'None', litres ? 'bad' : 'good'],
      ['Cash difference', cash ? signed(cash, money(cash)) : 'None', cash ? 'bad' : 'good']],
    effect: 'Approve to accept the difference and close the shift. Decline to send it back to the manager.' };
  }
  if (request.kind === 'pump') return { rows: [['Pump', request.name, 'main'], ['Tank', request.tank], ['Product', product?.name]],
    effect: 'If you approve, the manager registers it on site and assigns it.' };
  return { rows: request.summary ? [['Requested change', request.summary, 'main']] : [], effect: '' };
}

export function Owner({ view }) {
  const photoControls = useProfilePhoto('sazy-preview-owner-photo');
  const avatar = photoControls.photo || defaultAvatar;
  const data = useWorkspace();
  const preview = data.owner || initialOwnerPreview;
  const [station, setStation] = useState('');
  const [shown, setShown] = useState('waiting');
  const [search, setSearch] = useState('');
  const [item, setItem] = useState(null);
  const [chosenBranch, setChosenBranch] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef(null);
  const inStation = branch => !filtered.includes(view) || !station || branch === station;

  const branches = branchesOf(data);
  const nameOf = id => branchName(id, branches);
  const managers = managersOf(data);
  const people = registeredUsers(data);
  const branchList = branches.map(branch => ({
    ...branch,
    managers: managers.filter(person => person.branch === branch.id),
    ...(branch.id === 'ugbowo' && {
      sales: sum(data.sales.filter(sale => sale.sync === 'shared' && isToday(sale.recordedAt)), sale => sale.amount) / 100,
      shifts: data.shifts.filter(shift => shift.status === 'active').length,
      status: data.sales.some(sale => sale.sync === 'queued') ? 'Sync delayed' : 'Up to date',
    }),
  }));
  const shownBranches = branchList.filter(branch => inStation(branch.id));
  const highest = Math.max(1, ...branchList.map(branch => branch.sales));
  const allRequests = [...(data.branchApprovals || []).toReversed(), ...approvalRequests]
    .map(request => ({ ...request, title: request.kind === 'shift-close' ? 'Shift does not match' : request.title, decision: request.decision || preview.decisions[request.id] }));
  const requests = allRequests.filter(request => inStation(request.branch));
  const waiting = requests.filter(request => request.kind !== 'outlet' && !request.decision);
  const decided = requests.filter(request => request.decision).toSorted((first, second) => second.decision.time.localeCompare(first.decision.time));
  const noManager = shownBranches.filter(branch => !branch.managers.length);
  const pumpHistory = data.outlets.filter(outlet => outlet.createdAt).map(outlet => ({
    id: 'outlet-' + outlet.id, branch: 'ugbowo', actor: outlet.createdBy, time: outlet.createdAt,
    action: 'Pump added: ' + outlet.name, note: outlet.tank + ' · ' + outlet.setupNote,
  }));
  const resets = (data.passwordResets || []).map(reset => ({ id: reset.id, branch: reset.branch, actor: reset.by, time: reset.at,
    action: 'Password reset: ' + reset.name, note: reset.note }));
  const history = [...preview.audit, ...pumpHistory, ...resets].filter(event => inStation(event.branch))
    .sort((first, second) => new Date(second.time) - new Date(first.time));
  const badges = { approvals: allRequests.filter(request => request.kind !== 'outlet' && !request.decision).length,
    managers: branchList.filter(branch => !branch.managers.length).length };
  const { kind } = item || {};
  const request = kind === 'approval' ? allRequests.find(entry => entry.id === item.id) : null;
  const figures = request && requestFigures(data, request);
  const manager = ['manager', 'move', 'remove'].includes(kind) ? managers.find(entry => entry.id === item.id) : null;
  const branch = kind === 'branch' ? branchList.find(entry => entry.id === item.id) : null;
  const otherManagers = managers.filter(entry => entry.branch === chosenBranch && entry.id !== item?.id);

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
    setChosenBranch(next.branch || '');
    setItem(next);
  }

  function goBack() {
    if (kind === 'appoint') open({ kind: 'pick', branch: item.forBranch, forBranch: item.forBranch });
    else if (kind === 'move' || kind === 'remove') open({ kind: 'manager', id: item.id });
    else dialog.current.close();
  }

  function save(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const outcome = event.nativeEvent.submitter?.value;
    const time = new Date().toISOString();
    const audit = { id: newId(), actor, time };
    setError('');
    try {
      if (kind === 'password') {
        if (fields['new-password'] === fields['old-password']) throw new Error('Choose a password different from your current one.');
        if (fields['new-password'] !== fields['confirm-password']) throw new Error('The new passwords do not match.');
        throw new Error('Your password was not changed. This will work once login is connected to the backend.');
      }
      updateWorkspace(current => {
        if (kind === 'new-branch') return addBranch(current, audit, fields);
        if (kind === 'appoint') return appointManager(current, audit, { ...fields, email: item.person.email });
        if (kind === 'move') return moveManager(current, audit, { ...fields, id: item.id });
        if (kind === 'remove') return removeManager(current, audit, { ...fields, id: item.id });
        const owner = current.owner || initialOwnerPreview;
        if (!request.kind) return { ...current, owner: recordDecision(owner, audit, request.id, outcome, fields.note) };
        const changed = decideBranchApproval(current, request.id, outcome, fields.note, time,
          (workspace, id) => expectedStock(workspace, products.find(product => product.id === id)));
        return { ...changed, owner: { ...owner, audit: [{ ...audit, branch: request.branch, action: outcome + ': ' + request.title,
          note: fields.note.trim() }, ...owner.audit] } };
      });
      setNotice({
        'new-branch': fields.name?.trim() + ' is added. Now choose a manager for it.',
        appoint: item.person?.name + ' is now a manager at ' + nameOf(fields.branch) + '.',
        move: manager?.name + ' now manages ' + nameOf(fields.branch) + '.',
        remove: manager?.name + ' can no longer log in.',
        approval: outcome + '. The branch manager can see your decision.',
      }[kind]);
      dialog.current.close();
    } catch (problem) {
      setError(problem instanceof DOMException ? 'The browser could not save your changes.' : problem.message);
    }
  }

  function exportHistory() {
    const url = URL.createObjectURL(new Blob(['\uFEFF', auditCsv(history, branches)], { type: 'text/csv;charset=utf-8' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'sazy-history.csv';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const title = item && { 'new-branch': 'Add a branch', pick: 'Make a manager', appoint: 'Make a manager', manager: manager?.name, move: 'Move to another branch',
    remove: 'Remove access', branch: branch?.name, approval: request?.title, password: 'Change password' }[kind];
  const hint = item && { 'new-branch': 'It will show in SAZY right away', pick: 'Step 1 of 2: choose a person', appoint: 'Step 2 of 2: choose the branch',
    manager: 'Branch manager', move: manager?.name, remove: manager?.name, branch: branch?.location,
    approval: request && nameOf(request.branch) + ' · ' + request.type, password: 'Use at least 10 characters' }[kind];
  const submit = { 'new-branch': 'Add branch', appoint: 'Make manager', move: 'Move manager', remove: 'Remove access', password: 'Change password' }[kind];
  const requestRow = entry => <Row key={entry.id} Icon={ClipboardCheck} tone={entry.decision ? '' : 'wait'} title={entry.title}
    lines={[nameOf(entry.branch), entry.summary, entry.decision && 'You: ' + entry.decision.note]}
    side={entry.decision && <Badge tone={entry.decision.outcome === 'Approved' ? 'go' : 'stop'}>{entry.decision.outcome}</Badge>}
    onClick={() => open({ kind: 'approval', id: entry.id })} label={entry.decision ? 'View' : 'Decide'} />;
  const missingRow = entry => <Row key={entry.id} Icon={CircleAlert} tone="stop" title="No manager" lines={[entry.name]}
    onClick={() => open({ kind: 'pick', branch: entry.id, forBranch: entry.id })} label="Choose" />;
  const branchSelect = current => <label>Branch<select name="branch" value={chosenBranch} required onChange={event => setChosenBranch(event.target.value)}>
    <option value="">Choose a branch</option>
    {branches.filter(entry => entry.id !== current).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>;
  const sharedWarning = otherManagers.length > 0 && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />
    {otherManagers.map(entry => entry.name).join(' and ')} already manages {nameOf(chosenBranch)}. Both will have access until you move or remove one.</p>;
  const reasonField = <label>Reason<textarea name="reason" rows="3" required minLength="3" maxLength="500" /><small>This is saved in the history.</small></label>;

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
        <a className="sales-hello" href="#/owner/profile"><span><strong>Hello, Owner</strong><small>SAZY Oil &amp; Gas</small></span><img src={avatar} alt="" /></a>
      </header>

      <div className="sales-body">
        <div className="sales-title"><h1>{ownerViews.find(([key]) => key === view)[3]}</h1></div>
        {filtered.includes(view) && <label className="owner-branch"><MapPin aria-hidden="true" /><span>Branch</span>
          <select value={station} onChange={event => setStation(event.target.value)}><option value="">All branches</option>
            {branches.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
        {notice && <p className="sales-notice" role="status"><CircleCheck aria-hidden="true" />{notice}</p>}

        {view === 'overview' && <>
          <section className={'status-card ' + (waiting.length + noManager.length ? 'wait' : 'go')}>
            <span className="status-icon">{waiting.length + noManager.length ? <Clock3 aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}</span>
            <div><h2>{waiting.length ? waiting.length + (waiting.length === 1 ? ' request needs' : ' requests need') + ' your decision'
              : noManager.length ? 'A branch has no manager' : 'All caught up'}</h2>
              <p>{waiting.length ? 'Your managers are waiting for your answer.' : noManager.length ? 'Choose someone to run it.' : 'Nothing is waiting for you right now.'}</p></div>
          </section>
          <div className="sales-stats">
            <div><TrendingUp aria-hidden="true" /><strong>{naira(sum(shownBranches, entry => entry.sales))}</strong><span>Sales today</span></div>
            <div><Users aria-hidden="true" /><strong>{sum(shownBranches, entry => entry.shifts)}</strong><span>On shift now</span></div>
          </div>
          <ul className="sales-list one-column"><Row Icon={ChartLine} title="Sales analysis" lines={['Compare branches by day or month']}
            onClick={() => { window.location.hash = '#/owner/analysis'; }} label="Open" /></ul>
          <div className="owner-columns">
            <section className="sales-card"><div className="card-head"><h2>Sales today by branch</h2><a href="#/owner/branches">View all</a></div>
              <ul className="branch-bars">{shownBranches.toSorted((first, second) => second.sales - first.sales).map(entry => <li key={entry.id}>
                <div><span>{entry.name}</span><strong>{naira(entry.sales)}</strong></div>
                <div className="sales-track" aria-hidden="true"><i style={{ width: 100 * entry.sales / highest + '%' }} /></div>
                {entry.status === 'Sync delayed' && <small>Some sales have not been sent yet</small>}</li>)}</ul></section>
            {(waiting.length > 0 || noManager.length > 0) && <section><div className="card-head"><h2>Needs your decision</h2><a href="#/owner/approvals">View all</a></div>
              <ul className="sales-list">{noManager.map(missingRow)}{waiting.slice(0, 4).map(requestRow)}</ul></section>}
          </div>
        </>}

        {['branches', 'analysis'].includes(view) && <div className="mgr-tabs" role="group" aria-label="Show">{[['branches', 'All branches'], ['analysis', 'Analysis']].map(([key, label]) =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => { window.location.hash = '#/owner/' + key; }}>{label}</button>)}</div>}
        {view === 'analysis' && <BranchAnalysis periods={salesPeriods(branches)} branches={branches} note="Sample figures until the app is connected." />}

        {view === 'branches' && <><button type="button" className="sales-btn primary" onClick={() => open({ kind: 'new-branch' })}><Plus aria-hidden="true" />Add branch</button>
          <ul className="sales-list">{branchList.map(entry => <li key={entry.id}>
          <button type="button" className="sales-card branch-card" onClick={() => open({ kind: 'branch', id: entry.id })}>
            <span className="mgr-head"><span><strong>{entry.name}</strong><small>{entry.location}</small></span>
              <Badge tone={{ 'Sync delayed': 'wait', New: 'off' }[entry.status] || 'go'}>{entry.status}</Badge></span>
            <span className="branch-figures"><span><small>Sales today</small><strong>{naira(entry.sales)}</strong></span>
              <span><small>On shift</small><strong>{entry.shifts}</strong></span></span>
            <span className={'branch-manager' + (entry.managers.length ? '' : ' none')}><UserRound aria-hidden="true" />
              {entry.managers.map(person => person.name).join(', ') || 'No manager'}</span>
          </button></li>)}</ul></>}

        {view === 'managers' && <>
          <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'pick' })}><UserPlus aria-hidden="true" />Make a manager</button>
          <ul className="sales-list">{noManager.map(missingRow)}
            {managers.filter(person => inStation(person.branch)).map(person => <Row key={person.id} Icon={UserRound} title={person.name}
              lines={[nameOf(person.branch), person.email]} onClick={() => open({ kind: 'manager', id: person.id })} label="Manage" />)}</ul>
        </>}

        {view === 'approvals' && <>
          <div className="mgr-chips" role="group" aria-label="Filter requests">{[['waiting', 'Waiting', waiting], ['decided', 'Decided', decided]].map(([key, label, list]) =>
            <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)}>{label} ({list.length})</button>)}</div>
          {(shown === 'waiting' ? waiting : decided).length ? <ul className="sales-list">{(shown === 'waiting' ? waiting : decided).map(requestRow)}</ul>
            : <Empty>{shown === 'waiting' ? 'No requests are waiting for you.' : 'You have not decided any requests yet.'}</Empty>}
        </>}

        {view === 'history' && <>
          {history.length ? <ul className="sales-list one-column">{history.map(event => <Row key={event.id}
            Icon={/^Branch added/.test(event.action) ? Building2 : /manager|access/.test(event.action) ? UserRound : /^(Approved|Declined)/.test(event.action) ? ClipboardCheck : History} title={event.action}
            lines={[nameOf(event.branch) + ' · ' + event.actor, when(event.time), event.note]} />)}</ul> : <Empty>Nothing has happened here yet.</Empty>}
          {history.length > 0 && <button type="button" className="sales-btn" onClick={exportHistory}><ArrowDownToLine aria-hidden="true" />Download history (CSV)</button>}
        </>}

        {view === 'profile' && <>
          <section className="sales-card profile-card"><img src={avatar} alt="" /><h2>Company owner</h2><p>SAZY Oil &amp; Gas</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Branches</dt><dd>{branches.length}</dd></div><div><dt>Managers</dt><dd>{managers.length}</dd></div></dl></section>
          <button type="button" className="sales-btn" onClick={() => open({ kind: 'password' })}><KeyRound aria-hidden="true" />Change password</button>
          <a className="sales-btn quiet" href="#/login"><LogOut aria-hidden="true" />Sign out</a>
        </>}
      </div>

      <dialog ref={dialog} className="mgr-dialog" aria-labelledby="owner-dialog-title" onClose={() => setItem(null)}>
        {item && <form key={kind + (item.id || item.person?.email || '')} onSubmit={save}>
          <header className="sales-top task">
            <button className="form-back" type="button" aria-label="Go back" onClick={goBack}><ArrowLeft aria-hidden="true" /></button>
            <div><h1 id="owner-dialog-title">{title}</h1><p>{hint}</p></div>
          </header>
          <div className="sales-form">
            {kind === 'new-branch' && <>
              <label>Branch name<input name="name" required minLength="2" maxLength="80" autoComplete="off" placeholder="Sapele Road Station" /></label>
              <label>Address<input name="address" maxLength="150" autoComplete="off" placeholder="12 Sapele Road" /></label>
              <label>City<input name="city" required maxLength="60" autoComplete="off" defaultValue="Benin City" /></label>
              <p className="sales-notice wait"><CircleAlert aria-hidden="true" />The branch starts with no manager and no sales. You can choose its manager next.</p>
            </>}
            {kind === 'pick' && <>
              <label className="mgr-search"><Search aria-hidden="true" /><input type="search" placeholder="Search by name or email" aria-label="Search people"
                value={search} onChange={event => setSearch(event.target.value)} /></label>
              {people.some(person => matchesText(person, search)) ? <ul className="sales-list one-column">{people.filter(person => matchesText(person, search)).map(person =>
                <Row key={person.email} Icon={UserRound} title={person.name} lines={[person.status + ' · ' + nameOf(person.branch), person.email, person.blocked]}
                  disabled={Boolean(person.blocked)} onClick={() => open({ kind: 'appoint', person, branch: item.forBranch || person.branch, forBranch: item.forBranch })} label="Choose" />)}</ul>
                : <Empty>No one found.</Empty>}
              <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Can't find them? They must sign up in SAZY first, then they will show here.</p>
            </>}
            {kind === 'appoint' && <>
              <dl className="sales-card mgr-facts figures"><div><dt>Name</dt><dd>{item.person.name}</dd></div><div><dt>Email</dt><dd>{item.person.email}</dd></div>
                <div><dt>Now</dt><dd>{item.person.status}</dd></div></dl>
              {branchSelect()}{sharedWarning}{reasonField}
              <p className="sales-notice wait"><CircleAlert aria-hidden="true" />They will approve staff, check shifts and see all sales for this branch.</p>
            </>}
            {manager && kind === 'manager' && <>
              <dl className="sales-card mgr-facts figures"><div><dt>Branch</dt><dd>{nameOf(manager.branch)}</dd></div><div><dt>Email</dt><dd>{manager.email}</dd></div></dl>
              <button type="button" className="sales-btn" onClick={() => open({ kind: 'move', id: manager.id })}><Building2 aria-hidden="true" />Move to another branch</button>
              <button type="button" className="sales-btn danger" onClick={() => open({ kind: 'remove', id: manager.id })}><UserMinus aria-hidden="true" />Remove access</button>
            </>}
            {manager && kind === 'move' && <><p className="form-fact"><span>Branch now</span><strong>{nameOf(manager.branch)}</strong></p>
              {branchSelect(manager.branch)}{sharedWarning}{reasonField}</>}
            {manager && kind === 'remove' && <><p className="sales-notice stop"><CircleAlert aria-hidden="true" />{manager.name} will not be able to log in.
              {managers.filter(entry => entry.branch === manager.branch).length === 1 && ' ' + nameOf(manager.branch) + ' will have no manager.'}</p>{reasonField}</>}
            {branch && <>
              <dl className="sales-card mgr-facts figures"><div className="main"><dt>Sales today</dt><dd>{naira(branch.sales)}</dd></div>
                <div><dt>On shift now</dt><dd>{branch.shifts}</dd></div>{branch.address && <div><dt>Address</dt><dd>{branch.address}</dd></div>}
                <div><dt>Status</dt><dd>{branch.status}</dd></div>
                <div><dt>Manager</dt><dd>{branch.managers.map(person => person.name).join(', ') || 'None'}</dd></div></dl>
              {branch.status === 'Sync delayed' && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Some sales have not been sent yet, so today's total may go up.</p>}
              {!branch.managers.length && <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'pick', branch: branch.id, forBranch: branch.id })}>
                <UserPlus aria-hidden="true" />Choose a manager</button>}
              <section><div className="card-head"><h2>Waiting for you</h2></div>
                {allRequests.some(entry => entry.branch === branch.id && entry.kind !== 'outlet' && !entry.decision)
                  ? <ul className="sales-list one-column">{allRequests.filter(entry => entry.branch === branch.id && entry.kind !== 'outlet' && !entry.decision).map(requestRow)}</ul>
                  : <Empty>No requests from this branch.</Empty>}</section>
            </>}
            {request && <>
              {figures.rows.length > 0 && <dl className="sales-card mgr-facts figures">{figures.rows.map(([label, value, tone]) =>
                <div key={label} className={tone}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
              <section className="sales-card owner-reason"><h2>{request.by ? request.by + ' says' : 'Details'}</h2><p>{request.detail}</p>
                {request.at && <small>{when(request.at)}</small>}</section>
              {request.decision ? <p className={'sales-notice' + (request.decision.outcome === 'Approved' ? '' : ' stop')}><CircleCheck aria-hidden="true" />
                <span>{request.decision.outcome} · {when(request.decision.time)}<br />{request.decision.note}</span></p> : <>
                {figures.effect && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />{figures.effect}</p>}
                <label>Your note<textarea name="note" rows="3" required maxLength="500" /></label></>}
            </>}
            {kind === 'password' && <>
              <label>Current password<input name="old-password" type="password" autoComplete="current-password" required /></label>
              <label>New password<input name="new-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
              <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
            </>}
            {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
          </div>
          {request && !request.decision && <div className="mgr-submit pair"><button className="sales-btn primary" type="submit" value="Approved">Approve</button>
            <button className="sales-btn" type="submit" value="Declined">Decline</button></div>}
          {submit && <div className="mgr-submit"><button className={'sales-btn ' + (kind === 'remove' ? 'danger-fill' : 'primary')} type="submit">{submit}</button></div>}
        </form>}
      </dialog>
    </main>
  </div>;
}