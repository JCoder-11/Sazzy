import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, CircleAlert, CircleCheck, ClipboardCheck, Clock3, CreditCard, Droplet, Flame, Fuel, Gauge,
  KeyRound, LayoutDashboard, LogOut, PackageCheck, PencilLine, Plus, ReceiptText, Search, Smartphone, Tag, TrendingUp, UserPlus, UserRound, Users,
} from 'lucide-react';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { Badge, clock, day, Empty, isToday, makeTemporaryPassword, Row, signed, sum, TemporaryPassword, when } from '../components/WorkspaceParts';
import { managerName, station, products, tanks, money, quantity, kobo, newId, useWorkspace, updateWorkspace } from '../workspace';
import { addPump, recordPasswordReset } from './managerActions';
import './Sales.css';
import './ManagerPages.css';
import { decideSaleCorrection, effectivePrice, expectedStock, freeOutlets, outletHeld, recordHandoverClose, requestOwnerApproval, resolveOutletReport, reviewShiftClose, shiftReconciliation } from '../operations';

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
  'opening-review': ['Confirm start', 'wait'], active: ['On shift', 'go'], 'handover-review': ['Needs figures', 'wait'],
  'closing-review': ['Ended, check it', 'wait'], 'owner-review': ['With owner', 'off'], closed: ['Closed', 'off'],
};

const shiftFilters = [
  ['all', 'All', () => true],
  ['active', 'Active', shift => shift.status === 'active'],
  ['pending', 'Pending', shift => !['active', 'closed'].includes(shift.status)],
  ['closed', 'Closed', shift => shift.status === 'closed'],
];

const personName = (data, email) => data.staff.find(person => person.email === email)?.name || email;
const productFor = id => products.find(product => product.id === id);
const outletName = (data, id) => data.outlets.find(outlet => outlet.id === id)?.name;
const productIcon = id => id === 'lpg' ? Flame : Fuel;
const saleLabel = id => '#' + id.slice(0, 10).toUpperCase();
const sharedSales = data => data.sales.filter(sale => sale.sync === 'shared');
const dispensed = (data, id) => sum(sharedSales(data).filter(sale => sale.product === id && isToday(sale.recordedAt)), sale => sale.quantity);

// Today's sales so far against yesterday's sales up to the same time.
function comparedToYesterday(sales, todayTotal) {
  const cutoff = Date.now() - 86400000;
  const before = sum(sales.filter(sale => sale.recordedAt && day(sale.recordedAt) === day(cutoff) && new Date(sale.recordedAt) <= cutoff), sale => sale.amount);
  if (!before) return null;
  const change = Math.round((todayTotal - before) / before * 100);
  return { up: change >= 0, text: (change > 0 ? '+' : '') + change + '% vs this time yesterday' };
}

function shiftLength(start, end) {
  const minutes = Math.max(0, Math.floor((new Date(end) - new Date(start)) / 60000));
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}

// Everything waiting for the manager. "rows" are the figures shown on the review screen.
function reviewsFor(data) {
  const shifts = data.shifts.filter(shift => ['opening-review', 'closing-review'].includes(shift.status)).map(shift => {
    const outlet = data.outlets.find(entry => entry.id === shift.outlet);
    const { unit } = productFor(outlet.product);
    const base = { type: 'shift', id: shift.id, status: shift.status, detail: personName(data, shift.email) + ' · ' + outlet.name };
    if (shift.status === 'opening-review') {
      const last = data.shifts.findLast(entry => entry.outlet === shift.outlet && entry.id !== shift.id && Number.isFinite(entry.closing));
      const before = last ? last.closing : outlet.firstReading;
      const known = Number.isFinite(before);
      const gap = known ? Math.round((shift.opening - before) * 1000) / 1000 : 0;
      return { ...base, title: 'Opening reading', description: 'Check this number against the pump meter.', differences: '',
        action: 'Confirm and start shift', check: 'I checked the number on the pump',
        rows: [['Opening reading', quantity(shift.opening, unit), 'main'],
          ...(known ? [[last ? 'Last closing reading' : 'Reading when registered', quantity(before, unit)],
            ['Difference', gap ? signed(gap, quantity(gap, unit)) : 'None', gap ? 'bad' : 'good']] : [])] };
    }
    const checks = shiftReconciliation(data, shift);
    const { quantityDifference: litres, cashDifference: cash } = checks;
    const hasDifference = litres !== 0 || cash !== 0;
    return { ...base, title: 'Shift end',
      description: hasDifference ? 'The figures do not match. The owner must decide.' : 'The meter, sales and cash all match.',
      differences: hasDifference ? 'Meter difference: ' + quantity(litres, unit) + ' · Cash difference: ' + money(cash) : '',
      blocked: checks.queued > 0 || checks.pending > 0,
      action: hasDifference ? 'Send to owner' : 'Approve shift', check: 'I checked the meter and counted the cash',
      rows: [['Opening reading', quantity(shift.opening, unit)], ['Closing reading', quantity(shift.closing, unit)],
        ['Sold by meter', quantity(checks.movement, unit), 'main'], ['Sales recorded', quantity(checks.recorded, unit)],
        ['Meter difference', litres ? signed(litres, quantity(litres, unit)) : 'None', litres ? 'bad' : 'good'],
        ['Cash expected', money(checks.expectedCash), 'gap'], ['Cash counted', money(checks.countedCash)],
        ['Cash difference', cash ? signed(cash, money(cash)) : 'None', cash ? 'bad' : 'good']] };
  });
  const payments = sharedSales(data).filter(sale => sale.paymentReview).map(sale => {
    const due = money(sale.amount - (sale.cashPortion || 0));
    return { type: 'payment', id: sale.id, title: sale.payment + ' payment', detail: personName(data, sale.email) + ' · ' + due,
      description: 'Find this payment in the bank or POS record.', differences: '', action: 'Confirm payment', check: 'I found this payment in the record',
      rows: [['Amount to find', due, 'main'], ['Reference', sale.reference], ['Sale', saleLabel(sale.id)], ['Full sale amount', money(sale.amount)]] };
  });
  return [...shifts, ...payments];
}

function ReviewRow({ item, onReview }) {
  return <Row Icon={item.type === 'payment' ? CreditCard : ClipboardCheck} tone="wait" title={item.title} lines={[item.detail]}
    onClick={() => onReview(item)} label="Check" />;
}

function ShiftCard({ data, shift, item, onReview, onHandover }) {
  const [label, tone] = shiftStates[shift.status] || [shift.status, 'off'];
  const ended = shift.endedAt || shift.handoverAt;
  const sold = sum(sharedSales(data).filter(sale => sale.shift === shift.id), sale => sale.amount);
  const endDay = ended && shift.startedAt && day(ended) !== day(shift.startedAt) ? day(ended) + ', ' : '';
  return <li className="sales-card mgr-shift">
    <div className="mgr-head"><div><h2>{personName(data, shift.email)}</h2>
      <p>{outletName(data, shift.outlet)}{shift.startedAt && ' · ' + (isToday(shift.startedAt) ? 'Today' : day(shift.startedAt))}</p></div>
      <Badge tone={tone}>{label}</Badge></div>
    <dl>
      <div><dt>Started</dt><dd>{shift.startedAt ? clock(shift.startedAt) : 'Not recorded'}</dd></div>
      <div><dt>Ended</dt><dd>{ended ? endDay + clock(ended) : ['active', 'opening-review'].includes(shift.status) ? 'Not yet' : 'Not recorded'}</dd></div>
      <div><dt>Length</dt><dd>{shift.startedAt && ended ? shiftLength(shift.startedAt, ended) : '-'}</dd></div>
      <div className="total"><dt>Total sold</dt><dd>{money(sold)}</dd></div>
    </dl>
    {item && <button type="button" className="sales-btn" onClick={() => onReview(item)}>
      {shift.status === 'opening-review' ? 'Check opening reading' : 'Check shift'}<ArrowRight aria-hidden="true" /></button>}
    {shift.status === 'handover-review' && <button type="button" className="sales-btn" onClick={() => onHandover(shift)}>Enter closing figures<ArrowRight aria-hidden="true" /></button>}
  </li>;
}

function OwnerRequests({ data, kind }) {
  const requests = (data.branchApprovals || []).filter(request => request.kind === kind).toReversed();
  if (!requests.length) return <Empty>No requests sent yet.</Empty>;
  return <ul className="sales-list">{requests.map(request => <Row key={request.id} Icon={kind === 'price' ? Tag : PackageCheck}
    title={request.title} lines={[request.summary, request.detail, request.decision && 'Owner: ' + request.decision.note]}
    side={<Badge tone={{ Approved: 'go', Declined: 'stop' }[request.decision?.outcome] || 'wait'}>{request.decision?.outcome || 'With owner'}</Badge>} />)}</ul>;
}

export function Manager({ view }) {
  const photoControls = useProfilePhoto('sazy-preview-manager-photo');
  const avatar = photoControls.photo || defaultAvatar;
  const data = useWorkspace();
  const [tabs, setTabs] = useState({});
  const [shiftFilter, setShiftFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [stockProduct, setStockProduct] = useState(products[0].id);
  const dialog = useRef(null);
  const tab = tabs[view] || viewTabs[view]?.[0][0];
  const review = reviewsFor(data);
  const payments = review.filter(item => item.type === 'payment');
  const sales = sharedSales(data).toReversed();
  const todaySales = sales.filter(sale => isToday(sale.recordedAt));
  const todayTotal = sum(todaySales, sale => sale.amount);
  const trend = comparedToYesterday(sales, todayTotal);
  const trendNote = trend && <em className={trend.up ? 'trend up' : 'trend'}>{trend.text}</em>;
  const shownShifts = data.shifts.filter(shiftFilters.find(([key]) => key === shiftFilter)[2]).toReversed();
  const query = search.trim().toLowerCase();
  const matches = person => (person.name + ' ' + person.email).toLowerCase().includes(query);
  const team = data.staff.filter(person => person.role !== 'manager');
  const shownStaff = team.filter(matches);
  const branchRequests = data.requests.filter(request => !request.station || request.station === station);
  const reviewedSignups = branchRequests.filter(request => request.status !== 'Pending').toReversed();
  const reports = (data.outletReports || []).toReversed();
  const openReports = reports.filter(report => report.status === 'Open');
  const handovers = data.shifts.filter(shift => shift.status === 'handover-review');
  const corrections = (data.saleCorrections || []).toReversed();
  const openCorrections = corrections.filter(request => !request.decision);
  const signups = branchRequests.filter(request => request.status === 'Pending');
  const onShift = data.shifts.filter(shift => shift.status === 'active').length;
  const availableOutlets = freeOutlets(data);
  const availableStaff = team.filter(person => !data.outlets.some(entry => entry.email === person.email));
  const canAssign = availableOutlets.length > 0 && availableStaff.length > 0;
  const waiting = review.length + openReports.length + handovers.length + openCorrections.length + signups.length;
  const counts = {
    shifts: review.length - payments.length + openReports.length + handovers.length,
    sales: payments.length + openCorrections.length, staff: signups.length, requests: signups.length,
    times: review.length - payments.length + handovers.length, problems: openReports.length,
    payments: payments.length, corrections: openCorrections.length,
  };

  useEffect(() => {
    if (panel && !dialog.current.open) dialog.current.showModal();
  }, [panel]);
  useEffect(() => { setNotice(''); }, [view]);

  function open(next) {
    setNotice('');
    setError('');
    setStockProduct(products[0].id);
    setPanel(next);
  }

  function complete(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const at = new Date().toISOString();
    const decision = event.nativeEvent.submitter?.value;
    try {
      if (panel.kind === 'password') {
        const next = String(fields.get('new-password'));
        if (next === fields.get('old-password')) throw new Error('Choose a password different from your current one.');
        if (next !== fields.get('confirm-password')) throw new Error('The new passwords do not match.');
        throw new Error('Your password was not changed. This will work once login is connected to the backend.');
      }
      updateWorkspace(previous => {
        if (panel.kind === 'request') {
          const request = previous.requests.find(entry => entry.id === panel.item.id && entry.status === 'Pending');
          if (!request) throw new Error('This request was already reviewed.');
          const declined = decision === 'decline';
          if (!declined && previous.staff.some(person => person.email === request.email)) throw new Error('This email already belongs to a staff member.');
          return { ...previous,
            requests: previous.requests.map(entry => entry.id === request.id
              ? { ...entry, status: declined ? 'Declined' : 'Approved', reviewedBy: managerName, reviewedAt: at } : entry),
            staff: declined ? previous.staff : [...previous.staff, { name: request.name, email: request.email, phone: request.phone }] };
        }
        if (panel.kind === 'correction') return decideSaleCorrection(previous, panel.item.id,
          decision === 'decline' ? 'Declined' : 'Approved', { note: fields.get('resolution'), reference: fields.get('reference'), by: managerName, at });
        if (panel.kind === 'outlet' && decision === 'reassign' && !fields.get('replacement')) {
          throw new Error('Select an available replacement outlet.');
        }
        if (panel.kind === 'outlet') return resolveOutletReport(previous, panel.item.id, {
          replacement: decision === 'reassign' ? String(fields.get('replacement') || '') : '',
          note: fields.get('resolution'), at, by: managerName,
        });
        if (panel.kind === 'handover') return recordHandoverClose(previous, panel.item.id, {
          closing: Number(fields.get('reading')), cash: kobo(fields.get('cash')),
        });
        if (panel.kind === 'new-pump') {
          return addPump(previous, { id: newId(), name: fields.get('pumpName'), tank: tanks.find(entry => entry.id === fields.get('tank')),
            number: fields.get('number'), meter: fields.get('meter'), reading: fields.get('reading'), by: managerName, at });
        }
        if (panel.kind === 'reset') {
          return recordPasswordReset(previous, { id: newId(), branch: 'ugbowo', name: panel.item.name, email: panel.item.email,
            note: fields.get('reason'), by: managerName, at });
        }
        if (panel.kind === 'stock-adjustment' || panel.kind === 'price') {
          const product = productFor(stockProduct);
          const stock = panel.kind === 'stock-adjustment';
          const amount = stock ? Number(fields.get('change')) : kobo(fields.get('change'));
          const summary = stock ? quantity(amount, product.unit)
            : money(effectivePrice(previous, product)) + ' → ' + money(amount) + ' per ' + product.unit;
          return requestOwnerApproval(previous, {
            id: newId(), branch: 'ugbowo', kind: stock ? 'stock' : 'price', product: product.id, amount,
            title: product.name + (stock ? ' stock adjustment' : ' price change'),
            type: stock ? 'Inventory' : 'Price change', detail: String(fields.get('reason') || ''),
            summary, by: managerName, at,
          });
        }
        if (panel.kind === 'assign') {
          const outlet = fields.get('outlet');
          const email = fields.get('attendant');
          if (!freeOutlets(previous).some(entry => entry.id === outlet) || previous.outlets.some(entry => entry.email === email)) {
            throw new Error('This assignment has changed. Reopen the form.');
          }
          return { ...previous, outlets: previous.outlets.map(entry => entry.id === outlet ? { ...entry, email } : entry) };
        }
        if (panel.kind === 'stock') {
          const product = productFor(stockProduct);
          const amount = Number(fields.get('quantity'));
          const kind = fields.get('kind');
          if (!Number.isFinite(amount) || amount < 0 || (kind === 'delivery' && amount === 0)) throw new Error('Enter a valid quantity.');
          return { ...previous, inventory: [...previous.inventory, { id: newId(), product: product.id, kind, amount,
            expected: expectedStock(previous, product), note: String(fields.get('note')).trim(), by: managerName, at }] };
        }
        const item = panel.item;
        if (item.type === 'payment') return { ...previous, sales: previous.sales.map(sale => sale.id === item.id
          ? { ...sale, paymentReview: false, paymentReviewedBy: managerName, paymentReviewedAt: at } : sale) };
        const shift = previous.shifts.find(entry => entry.id === item.id);
        if (shift?.status !== item.status) throw new Error('This shift has changed. Reopen the review.');
        if (shift.status === 'closing-review') {
          const latestReview = reviewsFor(previous).find(entry => entry.id === shift.id && entry.type === 'shift');
          if (latestReview.description !== item.description || latestReview.differences !== item.differences || latestReview.blocked !== item.blocked) {
            throw new Error('The reconciliation figures have changed. Reopen the review.');
          }
          return reviewShiftClose(previous, shift, {
            id: newId(), branch: 'ugbowo', by: managerName, at, note: fields.get('exception'),
            summary: item.detail + ' · ' + item.differences,
          });
        }
        return { ...previous, shifts: previous.shifts.map(entry => entry.id === item.id
          ? { ...entry, status: 'active', openingReviewedAt: at, openingReviewedBy: managerName } : entry) };
      });
      if (panel.kind === 'reset') {
        setPanel({ kind: 'temporary', item: panel.item, password: makeTemporaryPassword() });
        return;
      }
      setNotice({
        request: decision === 'decline' ? 'Sign-up declined.' : panel.item?.name + ' is approved and can now log in.',
        assign: 'Pump assigned.', stock: 'Stock saved.',
        review: panel.item?.differences ? 'Sent to the owner to decide.' : 'Done. ' + panel.item?.title + ' confirmed.',
        outlet: decision === 'reassign' ? 'Sales rep moved. The old pump stays out of service.' : 'Pump is back in service.',
        correction: decision === 'decline' ? 'Correction declined.' : 'Correction approved.',
        handover: 'Closing figures saved. The old shift is ready to check.',
        'stock-adjustment': 'Stock change sent to the owner.', 'new-pump': fields.get('pumpName') + ' is added. You can assign it now.', price: 'Price change sent to the owner.',
      }[panel.kind]);
      dialog.current.close();
    } catch (failure) {
      setError(failure instanceof DOMException ? 'The browser could not save your changes.' : failure.message);
    }
  }

  const onReview = item => open({ kind: 'review', item });
  const onHandover = item => open({ kind: 'handover', item });
  const onReport = item => open({ kind: 'outlet', item });
  const onRequest = item => open({ kind: 'request', item });
  const onCorrection = item => open({ kind: 'correction', item });
  const selectedProduct = productFor(stockProduct);
  const correctedSale = panel?.kind === 'correction' && data.sales.find(sale => sale.id === panel.item.saleId);
  const panelTitle = panel && { assign: 'Assign pump', stock: 'Record stock', request: 'New sign-up', 'stock-adjustment': 'Request stock change',
    'new-pump': 'Add a pump', person: panel.item?.name, reset: 'Reset password', temporary: 'New password', price: 'Request price change', outlet: 'Pump problem', handover: 'Closing figures',
    correction: 'Sale correction', password: 'Change password', review: panel.item?.title }[panel.kind];
  const panelHint = panel && ({ assign: 'Choose who works on which pump', stock: 'Delivery or tank check', request: station,
    'stock-adjustment': 'The owner must approve it', 'new-pump': 'You can assign it right away', person: 'Sales rep · ' + station, reset: panel.item?.name, temporary: panel.item?.name, price: 'The owner must approve it', password: 'Use at least 10 characters' }[panel.kind]
    || panel.item?.detail || personName(data, panel.item.email) + ' · ' + (outletName(data, panel.item.outlet) || saleLabel(panel.item.saleId || '')));
  const submitLabel = panel && { assign: 'Assign pump', stock: 'Save stock', request: 'Approve', 'stock-adjustment': 'Send to owner',
    'new-pump': 'Add pump', reset: 'Reset password', price: 'Send to owner', handover: 'Save figures', correction: 'Approve', password: 'Change password', review: panel.item?.action }[panel.kind];
  const productField = <label>Product<select value={stockProduct} onChange={event => setStockProduct(event.target.value)}>
    {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>;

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
          <span><strong>Hello, {managerName.split(' ')[0]}</strong><small>Branch Manager</small></span><img src={avatar} alt="" /></a>
      </header>

      <div className="sales-body">
        <div className="sales-title"><h1>{managerViews.find(([id]) => id === view)[3]}</h1><Badge tone="off">{station}</Badge></div>
        {viewTabs[view] && <div className={'mgr-tabs' + (viewTabs[view].length > 3 ? ' many' : '')} role="group" aria-label="Show">{viewTabs[view].map(([key, label]) => {
          const count = view === 'stock' ? 0 : counts[key];
          return <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setNotice(''); setTabs({ ...tabs, [view]: key }); }}>
            {label}{count > 0 && <b>{count}</b>}</button>;
        })}</div>}
        {notice && !panel && <p className="sales-notice" role="status"><CircleCheck aria-hidden="true" />{notice}</p>}

        {view === 'overview' && <>
          <section className={'status-card ' + (waiting ? 'wait' : 'go')}>
            <span className="status-icon">{waiting ? <Clock3 aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}</span>
            <div><h2>{waiting ? waiting + (waiting === 1 ? ' thing needs you' : ' things need you') : 'All caught up'}</h2>
              <p>{waiting ? 'Check these so your team can keep working.' : 'Nothing is waiting for you right now.'}</p></div>
          </section>
          <div className="sales-stats">
            <div><TrendingUp aria-hidden="true" /><strong>{money(todayTotal)}</strong><span>Sales today</span>{trendNote}</div>
            <div><Users aria-hidden="true" /><strong>{onShift}</strong><span>On shift now</span></div>
          </div>
          {waiting > 0 && <section><div className="card-head"><h2>Needs your attention</h2></div>
            <ul className="sales-list">
              {openReports.map(report => <Row key={report.id} Icon={CircleAlert} tone="stop" title="Pump problem"
                lines={[outletName(data, report.outlet) + ' · ' + personName(data, report.email)]} onClick={() => onReport(report)} label="Fix" />)}
              {review.map(item => <ReviewRow key={item.id} item={item} onReview={onReview} />)}
              {handovers.map(shift => <Row key={shift.id} Icon={ClipboardCheck} tone="wait" title="Closing figures needed"
                lines={[personName(data, shift.email) + ' · ' + outletName(data, shift.outlet)]} onClick={() => onHandover(shift)} label="Enter" />)}
              {openCorrections.map(request => <Row key={request.id} Icon={PencilLine} tone="wait" title="Sale correction"
                lines={[personName(data, request.email) + ' · ' + saleLabel(request.saleId)]} onClick={() => onCorrection(request)} label="Check" />)}
              {signups.map(request => <Row key={request.id} Icon={UserPlus} tone="wait" title="New sign-up" lines={[request.name]}
                onClick={() => onRequest(request)} label="Check" />)}
            </ul></section>}
          <section className="sales-card"><h2>Sold today by product</h2>
            <dl className="mgr-facts">{products.map(product => <div key={product.id}><dt>{product.name}</dt>
              <dd>{quantity(dispensed(data, product.id), product.unit)}</dd></div>)}</dl></section>
        </>}

        {view === 'shifts' && tab === 'times' && <>
          <div className="mgr-chips" role="group" aria-label="Filter shifts">{shiftFilters.map(([key, label, test]) =>
            <button key={key} type="button" aria-pressed={shiftFilter === key} onClick={() => setShiftFilter(key)}>
              {label} ({data.shifts.filter(test).length})</button>)}</div>
          {shownShifts.length ? <ul className="sales-list">{shownShifts.map(shift =>
            <ShiftCard key={shift.id} data={data} shift={shift} item={review.find(item => item.id === shift.id)} onReview={onReview} onHandover={onHandover} />)}</ul>
            : <Empty>No shifts here.</Empty>}
        </>}

        {view === 'shifts' && tab === 'pumps' && <>
          <div className="mgr-actions">
            <button type="button" className="sales-btn primary" disabled={!canAssign} onClick={() => open({ kind: 'assign' })}>Assign pump</button>
            <button type="button" className="sales-btn" onClick={() => open({ kind: 'new-pump' })}><Plus aria-hidden="true" />Add pump</button>
          </div>
          <ul className="sales-list">{data.outlets.map(outlet => {
            const shift = data.shifts.findLast(item => item.outlet === outlet.id && item.status !== 'closed');
            const [label, tone] = outletHeld(data, outlet) ? ['Out of service', 'stop']
              : shift ? shiftStates[shift.status] : outlet.email ? ['Assigned', 'go'] : ['Free', 'off'];
            return <Row key={outlet.id} Icon={productIcon(outlet.product)} title={outlet.name}
              lines={[productFor(outlet.product).name, outlet.email ? personName(data, outlet.email) : 'No one assigned']} side={<Badge tone={tone}>{label}</Badge>} />;
          })}</ul>
        </>}

        {view === 'shifts' && tab === 'problems' && (reports.length ? <ul className="sales-list">{reports.map(report =>
          <Row key={report.id} Icon={CircleAlert} tone={report.status === 'Resolved' ? '' : 'stop'} title={outletName(data, report.outlet)}
            lines={[report.note, personName(data, report.email) + (report.at ? ' · ' + when(report.at) : ''),
              report.replacement && 'Moved to ' + outletName(data, report.replacement), report.responses?.length > 0 && 'You: ' + report.responses.at(-1).note]}
            side={<Badge tone={{ Open: 'stop', Reassigned: 'wait' }[report.status] || 'go'}>{{ Open: 'Not fixed', Reassigned: 'Rep moved', Resolved: 'Fixed' }[report.status]}</Badge>}
            onClick={report.status === 'Resolved' ? undefined : () => onReport(report)} label="Fix" />)}</ul>
          : <Empty>No pump problems reported.</Empty>)}

        {view === 'sales' && tab === 'list' && <>
          <section className="sales-card today-card"><div><p>Today's total</p><strong>{money(todayTotal)}</strong>{trendNote}</div>
            <span>{todaySales.length} {todaySales.length === 1 ? 'sale' : 'sales'}</span></section>
          {sales.length ? <ul className="sales-list">{sales.map(sale => <Row key={sale.id} Icon={productIcon(sale.product)} title={money(sale.amount)}
            lines={[personName(data, sale.email) + ' · ' + sale.payment, productFor(sale.product).name + ' · ' + quantity(sale.quantity, sale.unit)]}
            side={<>{sale.paymentReview && <Badge tone="wait">Check payment</Badge>}{sale.recordedAt && <small>{isToday(sale.recordedAt) ? clock(sale.recordedAt) : day(sale.recordedAt)}</small>}</>} />)}</ul>
            : <Empty>No sales yet.</Empty>}
        </>}

        {view === 'sales' && tab === 'payments' && <>
          <section className="sales-card today-card"><div><p>Payments to confirm</p>
            <strong>{money(sum(sales.filter(sale => sale.paymentReview), sale => sale.amount - (sale.cashPortion || 0)))}</strong></div><span>{payments.length} waiting</span></section>
          {payments.length ? <ul className="sales-list">{payments.map(item => <ReviewRow key={item.id} item={item} onReview={onReview} />)}</ul>
            : <Empty>All payments are confirmed.</Empty>}
        </>}

        {view === 'sales' && tab === 'corrections' && (corrections.length ? <ul className="sales-list">{corrections.map(request =>
          <Row key={request.id} Icon={PencilLine} tone={request.decision ? '' : 'wait'} title={personName(data, request.email)}
            lines={[saleLabel(request.saleId), request.note, request.decision && 'You: ' + request.decision.note]}
            side={request.decision && <Badge tone={request.decision.outcome === 'Approved' ? 'go' : 'stop'}>{request.decision.outcome}</Badge>}
            onClick={request.decision ? undefined : () => onCorrection(request)} label="Check" />)}</ul>
          : <Empty>No corrections requested.</Empty>)}

        {view === 'sales' && tab === 'prices' && <>
          <section className="sales-card"><h2>Prices now</h2>
            <dl className="mgr-facts">{products.map(product => <div key={product.id}><dt>{product.name}</dt>
              <dd>{money(effectivePrice(data, product))} / {product.unit}</dd></div>)}</dl></section>
          <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'price' })}>Request price change</button>
          <section><div className="card-head"><h2>Price requests</h2></div><OwnerRequests data={data} kind="price" /></section>
        </>}

        {view === 'staff' && tab === 'team' && <>
          <label className="mgr-search"><Search aria-hidden="true" /><input type="search" placeholder="Search staff" aria-label="Search staff"
            value={search} onChange={event => setSearch(event.target.value)} /></label>
          <section><div className="card-head"><h2>Team</h2><span className="mgr-count">{onShift} on shift · {team.length} people</span></div>
            {shownStaff.length ? <ul className="sales-list">{shownStaff.map(person => {
          const pump = data.outlets.find(entry => entry.email === person.email);
          const shift = data.shifts.findLast(entry => entry.email === person.email);
          const [label, tone] = shift?.status === 'active' ? ['On shift', 'go'] : shift?.status === 'opening-review' ? ['Starting', 'wait'] : ['Off duty', 'off'];
          return <Row key={person.email} Icon={UserRound} title={person.name} lines={[pump ? pump.name : 'No pump assigned', person.email]}
            side={<Badge tone={tone}>{label}</Badge>} onClick={() => open({ kind: 'person', item: person })} label="Open" />;
        })}</ul> : <Empty>No one matches "{search}".</Empty>}</section>
        </>}

        {view === 'staff' && tab === 'requests' && <>
          {signups.map(request => <section key={request.id} className="sales-card mgr-signup">
            <h2>{request.name}</h2><p>Wants to join as a sales rep</p><p>{[request.phone, request.email].filter(Boolean).join(' · ')}</p><p>Signed up: {when(request.at)}</p>
            <div className="mgr-actions"><button type="button" className="sales-btn" onClick={() => open({ kind: 'request', item: request, choice: 'decline' })}>Decline</button>
              <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'request', item: request, choice: 'approve' })}>Approve</button></div>
          </section>)}
          {!signups.length && <Empty>No one is waiting for your approval.</Empty>}
          {reviewedSignups.length > 0 && <section><div className="card-head"><h2>Past requests</h2></div>
            <ul className="sales-list">{reviewedSignups.map(request => <Row key={request.id} Icon={UserPlus} title={request.name}
              lines={[request.email, when(request.reviewedAt || request.at)]}
              side={<Badge tone={request.status === 'Approved' ? 'go' : 'stop'}>{request.status}</Badge>} />)}</ul></section>}
        </>}

        {view === 'stock' && tab === 'levels' && <>
          <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'stock' })}><Plus aria-hidden="true" />Record stock</button>
          <ul className="sales-list">{products.map(product => {
            const reading = data.inventory.findLast(entry => entry.product === product.id && entry.kind === 'reading');
            const gap = reading ? Math.round((reading.amount - reading.expected) * 1000) / 1000 : 0;
            return <li key={product.id} className="sales-card mgr-stock">
              <div className="mgr-head"><div><h2>{product.name}</h2><p>{tanks.find(tank => tank.product === product.id)?.id}</p></div>
                <div className="stock-now"><strong>{quantity(expectedStock(data, product), product.unit)}</strong><p>should be left</p></div></div>
              <dl className="mgr-facts">
                <div><dt>Last tank check</dt><dd>{reading ? quantity(reading.amount, product.unit) : 'Not checked'}</dd></div>
                {reading && <div><dt>Difference at check</dt><dd className={gap ? 'bad' : 'good'}>{gap ? signed(gap, quantity(gap, product.unit)) : 'None'}</dd></div>}
              </dl></li>;
          })}</ul>
        </>}

        {view === 'stock' && tab === 'requests' && <>
          <button type="button" className="sales-btn primary" onClick={() => open({ kind: 'stock-adjustment' })}>Request stock change</button>
          <OwnerRequests data={data} kind="stock" />
        </>}

        {view === 'stock' && tab === 'history' && (data.inventory.length ? <ul className="sales-list">{data.inventory.toReversed().map(entry =>
          <Row key={entry.id} Icon={entry.kind === 'delivery' ? PackageCheck : entry.kind === 'reading' ? ClipboardCheck : PencilLine}
            title={{ delivery: 'Delivery', reading: 'Tank check', adjustment: 'Approved change' }[entry.kind]}
            lines={[productFor(entry.product).name, when(entry.at) + ' · ' + entry.by, entry.note]}
            side={<strong>{quantity(entry.amount, productFor(entry.product).unit)}</strong>} />)}</ul> : <Empty>No stock records yet.</Empty>)}

        {view === 'profile' && <>
          <section className="sales-card profile-card"><img src={avatar} alt="" /><h2>{managerName}</h2><p>Branch Manager</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Email</dt><dd>ivie@sazy.example</dd></div><div><dt>Branch</dt><dd>{station}</dd></div>
              <div><dt>Team</dt><dd>{team.length} sales reps</dd></div></dl></section>
          <button type="button" className="sales-btn" onClick={() => open({ kind: 'password' })}><KeyRound aria-hidden="true" />Change password</button>
          <a className="sales-btn quiet" href="#/login"><LogOut aria-hidden="true" />Sign out</a>
        </>}
      </div>

      <dialog ref={dialog} className="mgr-dialog" aria-labelledby="mgr-dialog-title" onClose={() => setPanel(null)}>
        {panel && <form key={panel.kind} onSubmit={complete}>
          <header className="sales-top task">
            <button className="form-back" type="button" aria-label="Go back" onClick={() => dialog.current.close()}><ArrowLeft aria-hidden="true" /></button>
            <div><h1 id="mgr-dialog-title">{panelTitle}</h1><p>{panelHint}</p></div>
          </header>
          <div className="sales-form">
            {panel.kind === 'review' && <>
              <p className={'sales-notice' + (panel.item.differences ? ' stop' : panel.item.type === 'shift' && panel.item.status === 'closing-review' ? '' : ' wait')}>
                {panel.item.differences || panel.item.type === 'payment' || panel.item.status === 'opening-review' ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                {panel.item.description}</p>
              <dl className="sales-card mgr-facts figures">{panel.item.rows.map(([label, value, tone]) =>
                <div key={label} className={tone}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              {panel.item.blocked ? <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Confirm this shift's payments and wait for all its sales to sync first.</p> : <>
                {panel.item.differences && <label>Explain the difference<textarea name="exception" rows="3" required maxLength="500" /></label>}
                <label className="mgr-check"><input type="checkbox" required /><span>{panel.item.check}</span></label></>}
            </>}
            {panel.kind === 'request' && <>
              <dl className="sales-card mgr-facts figures"><div><dt>Name</dt><dd>{panel.item.name}</dd></div>{panel.item.phone && <div><dt>Phone</dt><dd>{panel.item.phone}</dd></div>}
                <div><dt>Email</dt><dd>{panel.item.email}</dd></div><div><dt>Branch</dt><dd>{panel.item.station || station}</dd></div><div><dt>Signed up</dt><dd>{when(panel.item.at)}</dd></div></dl>
              <p className="sales-notice wait"><CircleAlert aria-hidden="true" />{panel.choice === 'decline' ? 'They will not be able to log in.' : 'Only approve someone you know works at this branch.'}</p>
            </>}
            {panel.kind === 'password' && <>
              <label>Current password<input name="old-password" type="password" autoComplete="current-password" required /></label>
              <label>New password<input name="new-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
              <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
            </>}
            {panel.kind === 'assign' && <>
              <label>Sales rep<select name="attendant" defaultValue={panel.person} required>{availableStaff.map(person => <option key={person.email} value={person.email}>{person.name}</option>)}</select></label>
              <label>Pump<select name="outlet" required>{availableOutlets.map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {productFor(entry.product).name}</option>)}</select></label>
            </>}
            {panel.kind === 'stock' && <>
              <fieldset className="pay-options two"><legend>What are you recording?</legend>
                {[['delivery', 'Delivery', PackageCheck], ['reading', 'Tank check', ClipboardCheck]].map(([value, label, Icon], index) => <label key={value}>
                  <input type="radio" name="kind" value={value} defaultChecked={index === 0} /><span><Icon aria-hidden="true" />{label}</span></label>)}</fieldset>
              {productField}
              <label>Quantity ({selectedProduct.unit})<input name="quantity" type="number" inputMode="decimal" min="0" max="10000000" step=".001" required /></label>
              <label>Waybill number or note<input name="note" maxLength="150" /></label>
            </>}
            {panel.kind === 'new-pump' && <>
              <label>Pump name<input name="pumpName" maxLength="80" placeholder="Pump 06 · Nozzle A" required /></label>
              <label>Tank it draws from<select name="tank" defaultValue="" required><option value="">Choose tank</option>
                {tanks.map(tank => <option key={tank.id} value={tank.id}>{tank.id} · {productFor(tank.product).name}</option>)}</select></label>
              <label>Pump number<input name="number" required maxLength="60" autoComplete="off" /><small>The serial number on the pump itself.</small></label>
              <fieldset className="pay-options two"><legend>Meter type</legend>{[['Digital', Smartphone], ['Mechanical', Gauge]].map(([name, Icon], index) =>
                <label key={name}><input type="radio" name="meter" value={name} defaultChecked={index === 0} /><span><Icon aria-hidden="true" />{name}</span></label>)}</fieldset>
              <label>First meter reading<input name="reading" type="number" inputMode="decimal" min="0" step=".001" required />
                <small>The number on the meter now. The first shift is checked against it.</small></label>
              <label className="mgr-check"><input type="checkbox" required /><span>I am at the pump and checked the number and tank</span></label>
            </>}
            {panel.kind === 'person' && <>
              <dl className="sales-card mgr-facts figures">{panel.item.phone && <div><dt>Phone</dt><dd>{panel.item.phone}</dd></div>}<div><dt>Email</dt><dd>{panel.item.email}</dd></div>
                <div><dt>Pump</dt><dd>{data.outlets.find(entry => entry.email === panel.item.email)?.name || 'Not assigned'}</dd></div></dl>
              {!data.outlets.some(entry => entry.email === panel.item.email) && canAssign &&
                <button type="button" className="sales-btn" onClick={() => open({ kind: 'assign', person: panel.item.email })}><Fuel aria-hidden="true" />Assign pump</button>}
              <button type="button" className="sales-btn" onClick={() => open({ kind: 'reset', item: panel.item })}><KeyRound aria-hidden="true" />Reset password</button>
            </>}
            {panel.kind === 'reset' && <>
              <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Make sure it is really {panel.item.name.split(' ')[0]}. All their phones will be signed out.</p>
              <label>Reason<textarea name="reason" rows="2" required minLength="3" maxLength="500" /><small>The owner can see every reset.</small></label>
            </>}
            {panel.kind === 'temporary' && <TemporaryPassword name={panel.item.name} password={panel.password} onDone={() => dialog.current.close()} />}
            {['stock-adjustment', 'price'].includes(panel.kind) && <>
              {productField}
              {panel.kind === 'price' ? <p className="form-fact"><span>Price now</span><strong>{money(effectivePrice(data, selectedProduct))} / {selectedProduct.unit}</strong></p>
                : <p className="form-fact"><span>Should be left now</span><strong>{quantity(expectedStock(data, selectedProduct), selectedProduct.unit)}</strong></p>}
              <label>{panel.kind === 'price' ? 'New price (₦ per ' + selectedProduct.unit + ')' : 'Add or remove (' + selectedProduct.unit + ')'}
                <input name="change" type="number" required step={panel.kind === 'price' ? '.01' : '.001'} />
                {panel.kind === 'stock-adjustment' && <small>To remove stock, put a minus first, like -50.</small>}</label>
              <label>Reason<textarea name="reason" rows="3" required maxLength="500" /></label>
            </>}
            {panel.kind === 'outlet' && <>
              <p className="sales-notice stop"><CircleAlert aria-hidden="true" />{panel.item.note}</p>
              {panel.item.status === 'Open' && availableOutlets.length > 0 && <label>Move the sales rep to<select name="replacement" defaultValue=""><option value="">Choose a free pump</option>
                {availableOutlets.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name} · {productFor(outlet.product).name}</option>)}</select></label>}
              <label>What did you do?<textarea name="resolution" rows="3" required maxLength="500" /></label>
            </>}
            {panel.kind === 'handover' && <>
              <p className="form-fact"><span>Opening reading</span><strong>{quantity(panel.item.opening, productFor(data.outlets.find(entry => entry.id === panel.item.outlet).product).unit)}</strong></p>
              <label>Closing meter reading<input name="reading" type="number" inputMode="decimal" min={panel.item.opening} step=".001" required /></label>
              <label>Cash counted (₦)<input name="cash" type="number" inputMode="decimal" min="0" step=".01" required /></label>
            </>}
            {panel.kind === 'correction' && <>
              <p className="sales-notice wait"><PencilLine aria-hidden="true" />{panel.item.note}</p>
              {correctedSale && <dl className="sales-card mgr-facts figures"><div className="main"><dt>Sale</dt><dd>{money(correctedSale.amount)}</dd></div>
                <div><dt>Paid by</dt><dd>{correctedSale.payment}</dd></div>{correctedSale.reference && <div><dt>Reference</dt><dd>{correctedSale.reference}</dd></div>}</dl>}
              {correctedSale?.payment !== 'Cash' && <label>New payment reference (optional)<input name="reference" maxLength="100" />
                <small>If you change it, the payment must be confirmed again.</small></label>}
              <label>Your note<textarea name="resolution" rows="3" required maxLength="500" /><small>The amount and litres stay as first recorded.</small></label>
            </>}
            {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
          </div>
          {!['person', 'temporary'].includes(panel.kind) && <div className={'mgr-submit' + (['request', 'correction'].includes(panel.kind) && !panel.choice ? ' pair' : '')}>
            {panel.kind === 'outlet' ? <>
              {panel.item.status === 'Open' && availableOutlets.length > 0 && <button className="sales-btn primary" type="submit" value="reassign">Move sales rep</button>}
              <button className="sales-btn" type="submit" value="restore">Pump is fixed</button>
            </> : <>
              {panel.choice !== 'decline' && <button className="sales-btn primary" type="submit" value="approve" disabled={panel.item?.blocked}>{submitLabel}</button>}
              {['request', 'correction'].includes(panel.kind) && panel.choice !== 'approve' && <button className="sales-btn" type="submit" value="decline">Decline</button>}
            </>}
          </div>}
        </form>}
      </dialog>
    </main>
  </div>;
}