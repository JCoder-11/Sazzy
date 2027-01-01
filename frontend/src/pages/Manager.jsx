import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight, CalendarDays, CircleAlert, CircleCheck, ClipboardCheck, Clock3, CreditCard, Droplet, Flame, Fuel,
  KeyRound, LayoutDashboard, LogOut, PackageCheck, PencilLine, Plus, ReceiptText, Search, Tag, TrendingUp, UserPlus, UserRound, Users,
} from 'lucide-react';
import { currentUser, logOut } from '../backend';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { Badge, clock, day, Empty, isToday, LoadState, plural, Row, signed, sum, when } from '../components/WorkspaceParts';
import { useLive } from '../useLive';
import { money, quantity } from '../workspace';
import { loadBranch } from './managerData';
import { ManagerPanel } from './ManagerPanel';
import { paymentLabel } from './salesData';
import './Sales.css';
import './ManagerPages.css';

export const managerViews = [
  ['overview', 'Overview', LayoutDashboard, 'Overview'],
  ['shifts', 'Shifts', CalendarDays, 'Shifts'],
  ['sales', 'Sales', ReceiptText, 'Sales'],
  ['staff', 'Staff', Users, 'Staff'],
  ['stock', 'Stock', Droplet, 'Stock'],
  ['profile', 'Profile', UserRound, 'My profile'],
];
const viewTabs = {
  shifts: [['times', 'Shifts'], ['pumps', 'Pumps'], ['problems', 'Problems']],
  sales: [['list', 'Sales'], ['payments', 'Payments'], ['corrections', 'Corrections'], ['prices', 'Prices']],
  staff: [['team', 'Team'], ['requests', 'Requests']],
  stock: [['levels', 'Levels'], ['requests', 'Requests'], ['history', 'History']],
};
const shiftStates = {
  'reading-needed': ['Needs reading', 'off'], 'opening-review': ['Confirm start', 'wait'], active: ['On shift', 'go'], handover: ['Needs figures', 'wait'],
  'closing-review': ['Ended, check it', 'wait'], 'owner-review': ['With owner', 'off'], closed: ['Closed', 'off'],
};
// What the manager can do for a shift: [the form to open, the words on the button].
const shiftActions = {
  'reading-needed': ['close-rep', 'Close shift for rep'], 'opening-review': ['opening', 'Check opening reading'], active: ['close-rep', 'Close shift for rep'],
  handover: ['handover', 'Enter closing figures'], 'closing-review': ['closing', 'Check shift'],
};
const needsManager = ['opening-review', 'handover', 'closing-review'];
const shiftFilters = [
  ['all', 'All', () => true],
  ['active', 'Active', shift => shift.state === 'active'],
  ['pending', 'Pending', shift => !['active', 'closed'].includes(shift.state)],
  ['closed', 'Closed', shift => shift.state === 'closed'],
];
const decisions = { approved: ['Approved', 'go'], declined: ['Declined', 'stop'], rejected: ['Declined', 'stop'], submitted: ['With owner', 'wait'] };
const productIcon = unit => unit === 'kg' ? Flame : Fuel;
const saleLabel = id => '#' + id.slice(0, 8).toUpperCase();

function shiftLength(start, end) {
  const minutes = Math.max(0, Math.floor((new Date(end) - new Date(start)) / 60000));
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}

function ShiftCard({ shift, onOpen }) {
  const [label, tone] = shiftStates[shift.state];
  const [kind, action] = shiftActions[shift.state] || [];
  const { startedAt, endedAt, unit } = shift;
  const endDay = endedAt && day(endedAt) !== day(startedAt) ? day(endedAt) + ', ' : '';
  return <li className="sales-card mgr-shift">
    <div className="mgr-head"><div><h2>{shift.rep}</h2><p>{shift.pump} · {isToday(startedAt) ? 'Today' : day(startedAt)}</p></div><Badge tone={tone}>{label}</Badge></div>
    <dl>
      <div><dt>Started</dt><dd>{clock(startedAt)}</dd></div>
      <div><dt>Ended</dt><dd>{endedAt ? endDay + clock(endedAt) : 'Not yet'}</dd></div>
      <div><dt>Length</dt><dd>{endedAt ? shiftLength(startedAt, endedAt) : '-'}</dd></div>
      <div className="total">{shift.closing === null
        ? <><dt>Opening reading</dt><dd>{shift.opening === null ? 'Not sent' : quantity(shift.opening, unit)}</dd></>
        : <><dt>Sold by meter</dt><dd>{quantity(shift.closing - shift.opening, unit)}</dd></>}</div>
    </dl>
    {kind && <button type="button" className={'sales-btn' + (kind === 'close-rep' ? ' quiet' : '')} onClick={() => onOpen({ kind, item: shift })}>
      {action}<ArrowRight aria-hidden="true" /></button>}
  </li>;
}

function OwnerRequests({ requests, Icon, summary }) {
  if (!requests.length) return <Empty>No requests sent yet.</Empty>;
  return <ul className="sales-list">{requests.map(request => {
    const [label, tone] = decisions[request.status];
    return <Row key={request.id} Icon={Icon} title={request.title} lines={[summary(request), request.reason, request.note && 'Owner: ' + request.note]}
      side={<Badge tone={tone}>{label}</Badge>} />;
  })}</ul>;
}

export function Manager({ view }) {
  const [user] = useState(currentUser);
  const load = useCallback(() => loadBranch(user), [user]);
  const { data, error, refresh } = useLive(load);
  const photoControls = useProfilePhoto('sazy-photo-' + user.user_id);
  const avatar = photoControls.photo || defaultAvatar;
  const [tabs, setTabs] = useState({});
  const [shiftFilter, setShiftFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [leaving, setLeaving] = useState(false);
  const tab = tabs[view] || viewTabs[view]?.[0][0];

  useEffect(() => { setNotice(''); }, [view]);

  function open(next) {
    setNotice('');
    setPanel(next);
  }
  function done(message) {
    setPanel(null);
    setNotice(message);
    refresh();
  }
  async function signOut() {
    setLeaving(true);
    await logOut();
    window.location.replace('#/login');
  }

  // Everything that waits for the manager.
  const shifts = (data?.shifts || []).filter(shift => needsManager.includes(shift.state));
  const payments = (data?.payments || []).filter(payment => !payment.failed);
  const problems = (data?.problems || []).filter(problem => problem.status === 'reported');
  const corrections = (data?.corrections || []).filter(request => request.status === 'requested');
  const signups = (data?.people || []).filter(person => person.status === 'pending_approval' && person.role === 'attendant');
  const waiting = shifts.length + payments.length + problems.length + corrections.length + signups.length;
  const counts = {
    shifts: shifts.length + problems.length, sales: payments.length + corrections.length, staff: signups.length,
    'shifts-times': shifts.length, 'shifts-problems': problems.length, 'sales-payments': payments.length, 'sales-corrections': corrections.length, 'staff-requests': signups.length,
  };

  const shiftRow = shift => <Row key={shift.id} Icon={ClipboardCheck} tone="wait" title={{ 'opening-review': 'Opening reading', handover: 'Closing figures needed' }[shift.state] || 'Shift end'}
    lines={[shift.rep + ' · ' + shift.pump]} onClick={() => open({ kind: shiftActions[shift.state][0], item: shift })} label={shift.state === 'handover' ? 'Enter' : 'Check'} />;
  const paymentRow = payment => <Row key={payment.id} Icon={CreditCard} tone={payment.failed ? 'stop' : 'wait'} title={payment.method + ' payment'}
    lines={[payment.rep + ' · ' + money(payment.kobo), payment.reference && 'Ref: ' + payment.reference, payment.failed && 'Marked as not found']}
    onClick={() => open({ kind: 'payment', item: payment })} label="Check" />;
  const problemRow = problem => {
    const openProblem = problem.status === 'reported';
    return <Row key={problem.id} Icon={CircleAlert} tone={openProblem ? 'stop' : ''} title={problem.pump} lines={[problem.note, problem.rep + ' · ' + when(problem.at)]}
      side={<Badge tone={{ reported: 'stop', reassigned: 'wait' }[problem.status] || 'go'}>{{ reported: 'Not fixed', reassigned: 'Rep moved' }[problem.status] || 'Fixed'}</Badge>}
      onClick={openProblem ? () => open({ kind: 'problem', item: problem }) : undefined} label="Fix" />;
  };
  const correctionRow = request => <Row key={request.id} Icon={PencilLine} tone={request.status === 'requested' ? 'wait' : ''} title="Sale correction"
    lines={[request.rep + (request.sale ? ' · ' + money(request.sale.kobo) : ''), request.sale && saleLabel(request.sale.id), request.reason, request.note && 'Answer: ' + request.note]}
    side={decisions[request.status] && <Badge tone={decisions[request.status][1]}>{decisions[request.status][0]}</Badge>}
    onClick={request.status === 'requested' ? () => open({ kind: 'correction', item: request }) : undefined} label="Check" />;

  function content() {
    const { people, products, pumps, tanks, today } = data;
    const team = people.filter(person => person.role === 'attendant' && person.status === 'active');
    const reviewed = people.filter(person => person.role === 'attendant' && ['active', 'rejected'].includes(person.status))
      .toSorted((one, two) => (two.reviewedAt || two.at).localeCompare(one.reviewedAt || one.at)).slice(0, 20);
    const shownShifts = data.shifts.filter(shiftFilters.find(([key]) => key === shiftFilter)[2]);
    const shownTeam = team.filter(person => (person.name + ' ' + person.email).toLowerCase().includes(search.trim().toLowerCase()));
    const onShift = data.shifts.filter(shift => shift.state === 'active').length;
    const canAssign = pumps.some(pump => pump.status === 'active' && !pump.repId && !pump.busy && !pump.reported) && team.some(person => !pumps.some(pump => pump.repId === person.id));

    if (view === 'overview') return <>
      <section className={'status-card ' + (waiting ? 'wait' : 'go')}>
        <span className="status-icon">{waiting ? <Clock3 aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}</span>
        <div><h2>{waiting ? waiting + (waiting === 1 ? ' thing needs you' : ' things need you') : 'All caught up'}</h2>
          <p>{waiting ? 'Check these so your team can keep working.' : 'Nothing is waiting for you right now.'}</p></div>
      </section>
      <div className="sales-stats">
        <div><TrendingUp aria-hidden="true" /><strong>{money(today.kobo)}</strong><span>Sales today<br />Yesterday: {money(today.yesterday)}</span></div>
        <div><Users aria-hidden="true" /><strong>{onShift}</strong><span>On shift now</span></div>
      </div>
      {waiting > 0 && <section><div className="card-head"><h2>Needs your attention</h2></div>
        <ul className="sales-list">{problems.map(problemRow)}{shifts.map(shiftRow)}{payments.map(paymentRow)}{corrections.map(correctionRow)}
          {signups.map(person => <Row key={person.id} Icon={UserPlus} tone="wait" title="New sign-up" lines={[person.name]} onClick={() => open({ kind: 'signup', item: person })} label="Check" />)}
        </ul></section>}
      <section className="sales-card"><h2>Sold today by product</h2>
        <dl className="mgr-facts">{today.products.map(product => <div key={product.id}><dt>{product.name}</dt><dd>{quantity(product.quantity, product.unit)}</dd></div>)}</dl></section>
    </>;

    if (view === 'shifts' && tab === 'times') return <>
      <div className="mgr-chips" role="group" aria-label="Filter shifts">{shiftFilters.map(([key, label, test]) =>
        <button key={key} type="button" aria-pressed={shiftFilter === key} onClick={() => setShiftFilter(key)}>{label} ({data.shifts.filter(test).length})</button>)}</div>
      {shownShifts.length ? <ul className="sales-list">{shownShifts.map(shift => <ShiftCard key={shift.id} shift={shift} onOpen={open} />)}</ul> : <Empty>No shifts here.</Empty>}
    </>;

    if (view === 'shifts' && tab === 'pumps') return <>
      <div className="mgr-actions">
        <button type="button" className="sales-btn primary" disabled={!canAssign} onClick={() => open({ kind: 'assign' })}>Assign pump</button>
        <button type="button" className="sales-btn" onClick={() => open({ kind: 'new-pump' })}><Plus aria-hidden="true" />Add pump</button>
      </div>
      {pumps.length ? <ul className="sales-list">{pumps.map(pump => {
        const [label, tone] = pump.reported || pump.status !== 'active' ? ['Out of service', 'stop'] : pump.busy ? ['In use', 'go'] : pump.repId ? ['Assigned', 'go'] : ['Free', 'off'];
        return <Row key={pump.id} Icon={productIcon(pump.unit)} title={pump.name} lines={[pump.product, pump.rep || 'No one assigned']} side={<Badge tone={tone}>{label}</Badge>}
          onClick={() => open({ kind: 'pump', item: pump })} label="Open" />;
      })}</ul> : <Empty>No pumps yet. Add the first one.</Empty>}
    </>;

    if (view === 'shifts') return data.problems.length ? <ul className="sales-list">{data.problems.map(problemRow)}</ul> : <Empty>No pump problems reported.</Empty>;

    if (view === 'sales' && tab === 'list') return <>
      <section className="sales-card today-card"><div><p>Today's total</p><strong>{money(today.kobo)}</strong><p>Yesterday: {money(today.yesterday)}</p></div><span>{plural(today.count, 'sale')}</span></section>
      {data.sales.length ? <ul className="sales-list">{data.sales.map(sale => <Row key={sale.id} Icon={productIcon(sale.unit)} title={money(sale.kobo)}
        lines={[({ correction: 'Correction · ', refund: 'Refund · ' }[sale.kind] || '') + sale.rep + ' · ' + paymentLabel(sale.methods), sale.product + ' · ' + quantity(sale.quantity, sale.unit)]}
        side={<>{sale.review ? <Badge tone="stop">Not sure</Badge> : sale.checking && <Badge tone="wait">Check payment</Badge>}
          <small>{isToday(sale.at) ? clock(sale.at) : day(sale.at)}</small></>} />)}</ul> : <Empty>No sales yet.</Empty>}
    </>;

    if (view === 'sales' && tab === 'payments') return <>
      <section className="sales-card today-card"><div><p>Payments to confirm</p><strong>{money(sum(payments, payment => payment.kobo))}</strong></div><span>{payments.length} waiting</span></section>
      {data.payments.length ? <ul className="sales-list">{[...payments, ...data.payments.filter(payment => payment.failed)].map(paymentRow)}</ul> : <Empty>All payments are confirmed.</Empty>}
    </>;

    if (view === 'sales' && tab === 'corrections') return data.corrections.length ? <ul className="sales-list">{data.corrections.map(correctionRow)}</ul> : <Empty>No corrections requested.</Empty>;

    if (view === 'sales') return <>
      <section className="sales-card"><h2>Prices now</h2><dl className="mgr-facts">{products.map(product => <div key={product.id}><dt>{product.name}</dt>
        <dd>{product.price ? money(product.price) + ' / ' + product.unit : 'No price yet'}</dd></div>)}</dl></section>
      <button type="button" className="sales-btn primary" disabled={!products.length} onClick={() => open({ kind: 'price' })}>Request price change</button>
      <section><div className="card-head"><h2>Price requests</h2></div>
        <OwnerRequests requests={data.priceRequests} Icon={Tag} summary={request => 'New price: ' + money(request.kobo) + ' / ' + request.unit} /></section>
    </>;

    if (view === 'staff' && tab === 'team') return <>
      <label className="mgr-search"><Search aria-hidden="true" /><input type="search" placeholder="Search staff" aria-label="Search staff" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <section><div className="card-head"><h2>Team</h2><span className="mgr-count">{onShift} on shift · {plural(team.length, 'sales rep')}</span></div>
        {shownTeam.length ? <ul className="sales-list">{shownTeam.map(person => {
          const state = data.shifts.find(shift => shift.repId === person.id)?.state;
          const [label, tone] = { active: ['On shift', 'go'], 'opening-review': ['Starting', 'wait'], 'reading-needed': ['Starting', 'wait'] }[state] || ['Off duty', 'off'];
          return <Row key={person.id} Icon={UserRound} title={person.name} lines={[pumps.find(pump => pump.repId === person.id)?.name || 'No pump assigned', person.email]}
            side={<Badge tone={tone}>{label}</Badge>} onClick={() => open({ kind: 'person', item: person })} label="Open" />;
        })}</ul> : <Empty>{team.length ? 'No one matches "' + search + '".' : 'No sales reps yet. They sign up, then you approve them in Requests.'}</Empty>}</section>
    </>;

    if (view === 'staff') return <>
      {signups.map(person => <section key={person.id} className="sales-card mgr-signup">
        <h2>{person.name}</h2><p>Wants to join as a sales rep</p><p>{[person.phone, person.email].filter(Boolean).join(' · ')}</p><p>Signed up: {when(person.at)}</p>
        <div className="mgr-actions"><button type="button" className="sales-btn" onClick={() => open({ kind: 'signup', item: person, choice: 'reject' })}>Decline</button>
          <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'signup', item: person, choice: 'approve' })}>Approve</button></div>
      </section>)}
      {!signups.length && <Empty>No one is waiting for your approval.</Empty>}
      {reviewed.length > 0 && <section><div className="card-head"><h2>Past requests</h2></div>
        <ul className="sales-list">{reviewed.map(person => {
          const approved = person.status === 'active';
          return <Row key={person.id} Icon={UserPlus} title={person.name} lines={[person.email, when(person.reviewedAt || person.at)]}
            side={<Badge tone={approved ? 'go' : 'stop'}>{approved ? 'Approved' : 'Declined'}</Badge>}
            onClick={approved ? undefined : () => open({ kind: 'signup', item: person, choice: 'approve' })} label="Approve" />;
        })}</ul></section>}
    </>;

    if (view === 'stock' && tab === 'levels') return <>
      <div className="mgr-actions">
        <button type="button" className="sales-btn primary" disabled={!tanks.length} onClick={() => open({ kind: 'stock' })}>Record stock</button>
        <button type="button" className="sales-btn" onClick={() => open({ kind: 'new-tank' })}><Plus aria-hidden="true" />Add tank</button>
      </div>
      {tanks.length ? <ul className="sales-list">{tanks.map(({ check, unit, ...tank }) => <li key={tank.id} className="sales-card mgr-stock">
        <div className="mgr-head"><div><h2>{tank.product}</h2><p>{tank.name}</p></div>
          <div className="stock-now"><strong>{quantity(tank.expected, unit)}</strong><p>should be left</p></div></div>
        {tank.low && <Badge tone="stop">Running low</Badge>}
        <dl className="mgr-facts">
          {tank.capacity !== null && <div><dt>Tank holds</dt><dd>{quantity(tank.capacity, unit)}</dd></div>}
          <div><dt>Last tank check</dt><dd>{check ? quantity(check.measured, unit) : 'Not checked'}</dd></div>
          {check && <div><dt>Difference at check</dt><dd className={check.difference ? 'bad' : 'good'}>{check.difference ? signed(check.difference, quantity(check.difference, unit)) : 'None'}</dd></div>}
        </dl></li>)}</ul> : <Empty>No tanks yet. Add the first one.</Empty>}
    </>;

    if (view === 'stock' && tab === 'requests') return <>
      <button type="button" className="sales-btn primary" disabled={!tanks.length} onClick={() => open({ kind: 'stock-change' })}>Request stock change</button>
      <OwnerRequests requests={data.stockRequests} Icon={PackageCheck} summary={request => signed(request.change, quantity(request.change, request.unit))} />
    </>;

    if (view === 'stock') return data.stockLog.length ? <ul className="sales-list">{data.stockLog.map(entry => <Row key={entry.id}
      Icon={entry.kind === 'delivery' ? PackageCheck : ClipboardCheck} title={entry.kind === 'delivery' ? 'Delivery' : 'Tank check'}
      lines={[entry.tank, when(entry.at) + ' · ' + entry.by, entry.note]} side={<strong>{quantity(entry.amount, entry.unit)}</strong>} />)}</ul> : <Empty>No stock records yet.</Empty>;

    return null;
  }

  return <div className="sales-app mgr-app">
    <aside className="sales-sidebar">
      <Logo />
      <nav className="sales-nav" aria-label="Manager workspace">
        {managerViews.map(([key, label, Icon]) => <a key={key} href={'#/manager/' + key} className={key === 'profile' ? 'wide-only' : undefined}
          aria-current={view === key ? 'page' : undefined}>
          <span className="nav-icon"><Icon aria-hidden="true" />{counts[key] > 0 && <b aria-label={counts[key] + ' waiting'}>{counts[key]}</b>}</span>
          <span>{label}</span></a>)}
      </nav>
    </aside>

    <main className="sales-main">
      <header className="sales-top">
        <div className="sales-brand"><Logo /><p>Manager Workspace</p></div>
        <a className="sales-hello" href="#/manager/profile">
          <span><strong>Hello, {user.full_name.split(' ')[0]}</strong><small>Branch Manager</small></span><img src={avatar} alt="" /></a>
      </header>

      <div className="sales-body">
        <div className="sales-title"><h1>{managerViews.find(([id]) => id === view)[3]}</h1>{data && <Badge tone="off">{data.branch}</Badge>}</div>
        {viewTabs[view] && <div className={'mgr-tabs' + (viewTabs[view].length > 3 ? ' many' : '')} role="group" aria-label="Show">{viewTabs[view].map(([key, label]) => {
          const count = counts[view + '-' + key];
          return <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setNotice(''); setTabs({ ...tabs, [view]: key }); }}>
            {label}{count > 0 && <b>{count}</b>}</button>;
        })}</div>}
        {notice && !panel && <p className="sales-notice" role="status"><CircleCheck aria-hidden="true" />{notice}</p>}
        <LoadState loaded={Boolean(data)} error={error} onRetry={refresh} />
        {data && content()}

        {view === 'profile' && <>
          <section className="sales-card profile-card"><img src={avatar} alt="" /><h2>{user.full_name}</h2><p>Branch Manager</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Email</dt><dd>{user.email}</dd></div>{data && <div><dt>Branch</dt><dd>{data.branch}</dd></div>}</dl></section>
          {data && <button type="button" className="sales-btn" onClick={() => open({ kind: 'password' })}><KeyRound aria-hidden="true" />Change password</button>}
          <button type="button" className="sales-btn quiet" disabled={leaving} onClick={signOut}><LogOut aria-hidden="true" />{leaving ? 'Signing out...' : 'Sign out'}</button>
        </>}
      </div>
      {panel && <ManagerPanel key={panel.kind + (panel.item?.id || '')} panel={panel} data={data} branchId={user.branch_id} onOpen={open} onClose={() => setPanel(null)} onDone={done} />}
    </main>
  </div>;
}