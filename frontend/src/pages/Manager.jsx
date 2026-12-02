import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronRight, ClipboardList, Droplet, Fuel, LayoutDashboard, ReceiptText, UserPlus, UserRound, Users, X } from 'lucide-react';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { managerName, station, products, tanks, money, quantity, kobo, newId, useWorkspace, updateWorkspace } from '../workspace';
import './Manager.css';
import { addOutlet, decideSaleCorrection, effectivePrice, expectedStock, freeOutlets, outletHeld, recordHandoverClose, requestOwnerApproval, resolveOutletReport, reviewShiftClose, shiftReconciliation } from '../operations';

export const managerViews = [
  ['overview', 'Overview', LayoutDashboard, 'Branch overview'],
  ['shifts', 'Shifts', CalendarDays, 'Shifts and outlets'],
  ['sales', 'Sales', ReceiptText, 'Branch sales'],
  ['staff', 'Staff', Users, 'Staff and invitations'],
  ['stock', 'Stock', Droplet, 'Stock overview'],
  ['profile', 'Profile', UserRound, 'My profile'],
];

const formatDate = value => new Intl.DateTimeFormat('en-NG', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos',
}).format(new Date(value));
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
const personName = (data, email) => data.staff.find(person => person.email === email)?.name || email;
const productFor = id => products.find(product => product.id === id);
const saleLabel = id => '#' + id.slice(0, 10).toUpperCase();
const sharedSales = data => data.sales.filter(sale => sale.sync === 'shared');
const dispensed = (data, id) => sum(sharedSales(data).filter(sale => sale.product === id), sale => sale.quantity);
function reviewsFor(data) {
  const shifts = data.shifts.filter(shift => ['opening-review', 'closing-review'].includes(shift.status)).map(shift => {
    const outlet = data.outlets.find(entry => entry.id === shift.outlet);
    const product = productFor(outlet.product);
    const opening = shift.status === 'opening-review';
    const checks = opening ? null : shiftReconciliation(data, shift);
    const hasDifference = checks && (checks.quantityDifference !== 0 || checks.cashDifference !== 0);
    const differences = hasDifference ? 'Meter difference: ' + quantity(checks.quantityDifference, product.unit)
      + ' · Cash difference: ' + money(checks.cashDifference) : '';
    return {
      type: 'shift', id: shift.id, status: shift.status, title: opening ? 'Opening reading' : 'Shift close',
      detail: personName(data, shift.email) + ' · ' + outlet.name,
      value: quantity(opening ? shift.opening : shift.closing, product.unit),
      description: opening ? 'Compare the submitted opening figure with the outlet reading.'
        : 'Meter movement: ' + quantity(checks.movement, product.unit)
          + ' · Recorded: ' + quantity(checks.recorded, product.unit)
          + ' · Counted cash: ' + money(checks.countedCash)
          + ' · Expected cash: ' + money(checks.expectedCash),
      action: opening ? 'Verify reading' : hasDifference ? 'Send exception to Owner' : 'Approve shift close',
      blocked: checks && (checks.queued > 0 || checks.pending > 0),
      differences,
    };
  });
  const payments = sharedSales(data).filter(sale => sale.paymentReview).map(sale => ({
    type: 'payment', id: sale.id, title: sale.payment + ' payment',
    detail: saleLabel(sale.id) + ' · ' + money(sale.amount),
    value: sale.reference + ' · ' + money(sale.amount - (sale.cashPortion || 0)),
    description: 'Compare the payment reference and non-cash amount with the settlement record.',
    action: 'Verify payment',
  }));
  return [...shifts, ...payments];
}

function ReviewQueue({ items, onReview }) {
  return <section className="manager-card">
    <h2>Needs your review</h2>
    {items.length ? <ul className="manager-list">{items.map(item => <li key={item.id}>
      <span className="manager-list-icon"><ClipboardList size={18} aria-hidden="true" /></span>
      <div><strong>{item.title}</strong><p>{item.detail}</p></div>
      <button className="manager-link" type="button" onClick={() => onReview(item)}>Review<span className="manager-sr"> {item.title} {item.detail}</span><ChevronRight size={16} aria-hidden="true" /></button>
    </li>)}</ul> : <p className="manager-empty">The review queue is clear.</p>}
  </section>;
}

function ProductSummary({ data }) {
  return <section className="manager-card">
    <h2>Dispensed by product</h2>
    <dl className="manager-products">{products.map(product => <div key={product.id}>
      <dt>{product.name}</dt><dd>{quantity(dispensed(data, product.id), product.unit)}</dd>
    </div>)}</dl>
  </section>;
}

function Assignments({ data, onAdd }) {
  return <section className="manager-card">
    <div className="manager-section-head"><h2>Outlet assignments</h2>
      {onAdd && <button type="button" className="btn pink" onClick={onAdd}><Fuel size={18} aria-hidden="true" /> Add nozzle</button>}
    </div>
    <ul className="manager-list">{data.outlets.map(outlet => {
      const shift = data.shifts.findLast(item => item.outlet === outlet.id && item.status !== 'closed');
      const status = { 'opening-review': 'Opening review', active: 'Active', 'handover-review': 'Handover pending', 'closing-review': 'Closing review', 'owner-review': 'Owner review' }[shift?.status];
      return <li key={outlet.id}>
        <span className="manager-list-icon"><Fuel size={18} aria-hidden="true" /></span>
        <div><strong>{outlet.name}</strong><p>{productFor(outlet.product).name}{outlet.tank && ' · ' + outlet.tank}{outlet.email && ' · ' + personName(data, outlet.email)}</p></div>
        <span className={'manager-tag' + (status?.endsWith('review') ? ' pending' : '')}>{outletHeld(data, outlet) ? 'Out of service' : status || (outlet.email ? 'Assigned' : 'Available')}</span>
      </li>;
    })}</ul>
  </section>;
}

function OutletIssues({ data, onReport, onHandover }) {
  const reports = (data.outletReports || []).toReversed();
  const handovers = data.shifts.filter(shift => shift.status === 'handover-review');
  const outletName = id => data.outlets.find(outlet => outlet.id === id)?.name;
  return <section className="manager-card">
    <h2>Outlet issues and handovers</h2>
    {!reports.length && <p className="manager-muted">No outlet issues reported.</p>}
    <ul className="manager-list">{reports.map(report => <li key={report.id}>
      <span className="manager-list-icon"><Fuel size={18} aria-hidden="true" /></span>
      <div><strong>{outletName(report.outlet)} · {report.status}</strong>
        <p>{personName(data, report.email)} · {report.note}</p>
        {report.replacement && <p>Replacement: {outletName(report.replacement)}</p>}
        {report.responses?.length > 0 && <p>{report.responses.at(-1).note}</p>}
      </div>
      {report.status !== 'Resolved' && <button type="button" className="manager-link" onClick={() => onReport(report)}>Handle issue</button>}
    </li>)}
    {handovers.map(shift => <li key={shift.id}>
      <span className="manager-list-icon"><ClipboardList size={18} aria-hidden="true" /></span>
      <div><strong>Old shift needs closing figures</strong><p>{personName(data, shift.email)} · {outletName(shift.outlet)}</p></div>
      <button type="button" className="manager-link" onClick={() => onHandover(shift)}>Record handover</button>
    </li>)}</ul>
  </section>;
}

function ApprovalStatus({ data, kind }) {
  const requests = (data.branchApprovals || []).filter(request => request.kind === kind).toReversed();
  if (!requests.length) return <p className="manager-muted">No requests submitted.</p>;
  return <ul className="manager-list">{requests.map(request => <li key={request.id}>
    <span className="manager-list-icon"><ClipboardList size={18} aria-hidden="true" /></span>
    <div><strong>{request.title}</strong><p>{request.detail}</p>
      {request.decision && <p>Owner decision: {request.decision.note}</p>}</div>
    <span className="manager-tag">{request.decision?.outcome || 'Pending'}</span>
  </li>)}</ul>;
}

function Stock({ data, onRecord, onAdjustment }) {
  return <>
    <section className="manager-card">
      <div className="manager-section-head"><h2>Stock by storage point</h2><button type="button" className="btn pink" onClick={onRecord}><Droplet size={18} aria-hidden="true" /> Record stock</button></div>
      <p className="manager-muted">Expected stock uses the opening balance, deliveries, approved adjustments and shared sales. The difference uses the expected balance at the time of the physical check.</p>
      <div className="manager-stock-grid">{products.map(product => {
        const reading = data.inventory.findLast(entry => entry.product === product.id && entry.kind === 'reading');
        const storage = { pms: 'Tank P-01', ago: 'Tank D-01', dpk: 'Tank K-01', lpg: 'LPG vessel 01' }[product.id];
        return <article key={product.id} className="manager-stock-item">
          <h3>{product.name}</h3><p className="manager-muted">{storage}</p>
          <dl className="manager-products">
            <div><dt>Opening balance</dt><dd>{quantity(product.opening, product.unit)}</dd></div>
            <div><dt>Expected now</dt><dd>{quantity(expectedStock(data, product), product.unit)}</dd></div>
            <div><dt>Last physical reading</dt><dd>{reading ? quantity(reading.amount, product.unit) : 'Pending'}</dd></div>
            {reading && <div><dt>Difference at check</dt><dd>{quantity(reading.amount - reading.expected, product.unit)}</dd></div>}
          </dl>
        </article>;
      })}</div>
    </section>
    <section className="manager-card">
      <div className="manager-section-head"><h2>Stock adjustment requests</h2>
        <button type="button" className="btn outline" onClick={onAdjustment}>Request stock adjustment</button></div>
      <ApprovalStatus data={data} kind="stock" />
    </section>
    <section className="manager-card"><h2>Stock history</h2>
      {!data.inventory.length && <p className="manager-muted">No stock entries recorded.</p>}
      <ul className="manager-list">{data.inventory.toReversed().map(entry => <li key={entry.id}>
        <span className="manager-list-icon"><Droplet size={17} aria-hidden="true" /></span>
        <div><strong>{productFor(entry.product).name} · {({ delivery: 'Delivery', reading: 'Physical reading', adjustment: 'Approved adjustment' })[entry.kind]}</strong>
          <p>{entry.by} · {formatDate(entry.at)}{entry.note && ' · ' + entry.note}</p></div>
        <span className="manager-tag">{quantity(entry.amount, productFor(entry.product).unit)}</span>
      </li>)}</ul>
    </section>
  </>;
}

function Staff({ data, onRequest }) {
  return <>
    <section className="manager-card"><h2>Access requests</h2>
      {!data.requests.length && <p className="manager-muted">New requests from this branch will appear here.</p>}
      <ul className="manager-list">{data.requests.toReversed().map(request => <li key={request.id}>
        <span className="manager-list-icon"><UserPlus size={17} aria-hidden="true" /></span>
        <div><strong>{request.name}</strong><p>{request.email} · {formatDate(request.at)}</p>
          {request.reviewedBy && <p>{request.reviewedBy} · {formatDate(request.reviewedAt)}</p>}</div>
        {request.status === 'Pending' ? <button type="button" className="manager-link" onClick={() => onRequest(request)}>Review<span className="manager-sr"> {request.name}</span></button>
          : <span className="manager-tag">{request.status}</span>}
      </li>)}</ul>
    </section>
    <section className="manager-card"><h2>Station team</h2>
      <ul className="manager-list">{[...data.staff, ...data.invites].map(person => <li key={person.email}>
        <img className="manager-staff-avatar" src="/images/default-avatar.jpg" alt="" width="36" height="36" />
        <div><strong>{person.name}</strong><p>{person.email}</p></div>
        <span className="manager-tag">{person.role ? 'Invite pending' : 'Sales attendant'}</span>
      </li>)}</ul>
    </section>
  </>;
}

export function Manager({ view }) {
  const photoControls = useProfilePhoto('sazy-preview-manager-photo');
  const avatar = photoControls.photo || defaultAvatar;
  const data = useWorkspace();
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [stockProduct, setStockProduct] = useState(products[0].id);
  const dialog = useRef(null);
  const review = reviewsFor(data);
  const sales = sharedSales(data);
  const metrics = [
    ['Recorded sales', money(sum(sales, sale => sale.amount))],
    ['Active shifts', data.shifts.filter(shift => ['opening-review', 'active'].includes(shift.status)).length],
    ['Needs review', review.length],
    ['Pending payments', money(sum(sales.filter(sale => sale.paymentReview), sale => sale.amount - (sale.cashPortion || 0)))],
  ];
  const availableOutlets = freeOutlets(data);
  const issueCount = (data.outletReports || []).filter(report => report.status === 'Open').length;
  const corrections = data.saleCorrections || [];
  const issuePanel = <OutletIssues data={data} onReport={item => open({ kind: 'outlet', item })}
    onHandover={item => open({ kind: 'handover', item })} />;
  const availableStaff = data.staff.filter(person => !data.outlets.some(entry => entry.email === person.email));

  useEffect(() => {
    if (panel && !dialog.current.open) dialog.current.showModal();
  }, [panel]);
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
      updateWorkspace(previous => {
        if (panel.kind === 'invite' || panel.kind === 'request') {
          const request = panel.kind === 'request' && previous.requests.find(entry => entry.id === panel.item.id && entry.status === 'Pending');
          if (panel.kind === 'request' && !request) throw new Error('This request was already reviewed.');
          const name = request ? request.name : String(fields.get('name')).trim();
          const email = request ? request.email : String(fields.get('email')).trim().toLowerCase();
          if (decision !== 'decline' && [...previous.staff, ...previous.invites].some(person => person.email === email)) {
            throw new Error('This email already has a staff record or invitation.');
          }
          if (panel.kind === 'invite' && previous.requests.some(entry => entry.email === email && entry.status === 'Pending')) {
            throw new Error('This employee has a pending request. Approve it under Staff.');
          }
          const requests = request ? previous.requests.map(entry => entry.id === request.id
            ? { ...entry, status: decision === 'decline' ? 'Declined' : 'Approved', reviewedBy: managerName, reviewedAt: at } : entry) : previous.requests;
          const invites = decision === 'decline' ? previous.invites
            : [...previous.invites, { name, email, role: 'Sales attendant', station, at, by: managerName }];
          return { ...previous, requests, invites };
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
        if (panel.kind === 'new-outlet') {
          return addOutlet(previous, {
            id: newId(), name: fields.get('outletName'), tank: tanks.find(entry => entry.id === fields.get('tank')),
            confirmed: fields.get('verified') === 'on', note: fields.get('reason'), by: managerName, at,
          });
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
      setNotice({
        invite: 'Invitation saved in the preview. No email was sent.',
        request: decision === 'decline' ? 'Access request declined.' : 'Request approved. Invitation saved in the preview.',
        assign: 'Outlet assigned.', stock: 'Stock entry recorded.', review: 'Review recorded.',
        outlet: decision === 'reassign' ? 'Attendant reassigned. The reported outlet remains out of service.' : 'Outlet marked back in service.',
        correction: 'Sale correction decision recorded.',
        handover: 'Closing figures recorded. The old shift is ready for review.',
        'stock-adjustment': 'Stock adjustment submitted to the Owner.', 'new-outlet': 'Nozzle saved and available for assignment.', price: 'Price change submitted to the Owner.',
      }[panel.kind]);
      dialog.current.close();
    } catch (failure) {
      setError(failure instanceof DOMException ? 'The browser could not save your changes.' : failure.message);
    }
  }

  const onReview = item => open({ kind: 'review', item });
  const panelTitle = panel && ({ invite: 'Invite staff', assign: 'Assign outlet', stock: 'Record stock', request: 'Review access request',
    'stock-adjustment': 'Request stock adjustment', 'new-outlet': 'Add a nozzle or dispenser', price: 'Request a price change', outlet: 'Review outlet issue',
    handover: 'Record closing figures from old outlet', correction: 'Review sale correction', review: panel.item?.title })[panel.kind];
  const selectedProduct = productFor(stockProduct);
  const metricCards = entries => <dl className="manager-metrics">{entries.map(([label, value]) =>
    <div className="manager-card" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

  return <div className="manager-app">
    <aside className="manager-sidebar"><Logo />
      <nav className="manager-nav" aria-label="Manager workspace">
        {managerViews.map(([key, label, Icon]) => <a key={key} href={'#/manager/' + key} aria-current={view === key ? 'page' : undefined}>
          <Icon size={21} aria-hidden="true" /><span>{label}</span></a>)}
      </nav>
    </aside>
    <main className="manager-main">
      <header className="manager-header"><div><p className="manager-muted">{station}</p><h1>{managerViews.find(([id]) => id === view)[3]}</h1></div>
        <a href="#/manager/profile" aria-label="My profile"><img src={avatar} alt="" width="44" height="44" /></a>
      </header>
      <p className="manager-preview">Branch Manager preview · This device</p>
      {view !== 'profile' && <div className="manager-actions">
        <button className="btn pink" type="button" onClick={() => open({ kind: 'invite' })}><UserPlus size={18} aria-hidden="true" /> Invite staff</button>
        <button className="btn outline" type="button" disabled={!availableOutlets.length || !availableStaff.length} onClick={() => open({ kind: 'assign' })}><Fuel size={18} aria-hidden="true" /> Assign outlet</button>
      </div>}
      {notice && !panel && <p className="manager-notice" role="status">{notice}</p>}
      {view === 'overview' && <>
        {metricCards(metrics)}
        <div className="manager-columns"><ReviewQueue items={review} onReview={onReview} /><ProductSummary data={data} /></div>
        {issueCount > 0 && <p className="manager-notice">{issueCount} open outlet {issueCount === 1 ? 'issue' : 'issues'}</p>}
        {issuePanel}
        <Assignments data={data} />
      </>}
      {view === 'shifts' && <>
        {issuePanel}
        <Assignments data={data} onAdd={() => open({ kind: 'new-outlet' })} />
        <ReviewQueue items={review.filter(item => item.type === 'shift')} onReview={onReview} />
      </>}
      {view === 'sales' && <>
        {metricCards([metrics[0], metrics[3]])}
        <ReviewQueue items={review.filter(item => item.type === 'payment')} onReview={onReview} />
        <section className="manager-card"><h2>Branch transactions</h2>
          <ul className="manager-list">{sales.toReversed().map(sale => <li key={sale.id}>
            <span className="manager-list-icon"><ReceiptText size={18} aria-hidden="true" /></span>
            <div><strong>{saleLabel(sale.id)} · {personName(data, sale.email)}</strong><p>{productFor(sale.product).name} · {quantity(sale.quantity, sale.unit)} · {sale.payment}</p></div>
            <strong>{money(sale.amount)}</strong>
          </li>)}</ul>
        </section>
        <ProductSummary data={data} />
        <section className="manager-card"><h2>Sale correction requests</h2>
          {!corrections.length && <p className="manager-muted">No sale corrections requested.</p>}
          <ul className="manager-list">{corrections.toReversed().map(request => <li key={request.id}>
            <span className="manager-list-icon"><ClipboardList size={18} aria-hidden="true" /></span>
            <div><strong>{saleLabel(request.saleId)} · {personName(data, request.email)}</strong><p>{request.note}</p>
              {request.decision && <p>{request.decision.note}</p>}</div>
            {request.decision ? <span className="manager-tag">{request.decision.outcome}</span>
              : <button className="manager-link" type="button" onClick={() => open({ kind: 'correction', item: request })}>Review</button>}
          </li>)}</ul>
        </section>
        <section className="manager-card"><div className="manager-section-head"><h2>Price change requests</h2>
          <button type="button" className="btn outline" onClick={() => open({ kind: 'price' })}>Request a price change</button></div>
          <ApprovalStatus data={data} kind="price" />
        </section>
      </>}
      {view === 'staff' && <Staff data={data} onRequest={item => open({ kind: 'request', item })} />}
      {view === 'stock' && <Stock data={data} onRecord={() => open({ kind: 'stock' })} onAdjustment={() => open({ kind: 'stock-adjustment' })} />}
      {view === 'profile' && <section className="manager-card manager-profile">
        <img src={avatar} width="84" height="84" alt="" />
        <div><h2>{managerName}</h2><p className="manager-muted">Branch Manager</p></div>
        <ProfilePhotoField className="manager-photo-picker" {...photoControls} />
        <dl><dt>Work email</dt><dd>ivie@sazy.example</dd><dt>Assigned station</dt><dd>{station}</dd></dl>
        <div className="manager-profile-actions">
          <a className="btn outline" href="#/forgot-password">Reset password</a>
          <a className="btn dark" href="#/login">Sign out</a>
        </div>
      </section>}
      <dialog ref={dialog} className="manager-dialog" aria-labelledby="manager-dialog-title" onClose={() => setPanel(null)}>
        {panel && <form onSubmit={complete}>
          <div className="manager-dialog-header"><h2 id="manager-dialog-title">{panelTitle}</h2>
            <button className="manager-close" type="button" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={22} /></button></div>
          {panel.kind === 'invite' && <>
            <p className="manager-muted">{station} · Sales attendant</p>
            <label>Full name<input name="name" required autoComplete="name" pattern=".*\S.*" maxLength="100" /></label>
            <label>Work email<input name="email" type="email" required autoComplete="email" /></label>
          </>}
          {panel.kind === 'request' && <>
            <p><strong>{panel.item.name}</strong> · {panel.item.email}</p>
            <p className="manager-muted">Confirm this person works at {station} before approving them as a sales attendant.</p>
          </>}
          {panel.kind === 'assign' && <>
            <label>Attendant<select name="attendant" required>{availableStaff.map(person => <option key={person.email} value={person.email}>{person.name}</option>)}</select></label>
            <label>Outlet<select name="outlet" required>{availableOutlets.map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {productFor(entry.product).name}</option>)}</select></label>
          </>}
          {panel.kind === 'stock' && <>
            <label>Product<select value={stockProduct} onChange={event => setStockProduct(event.target.value)}>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            <label>Entry type<select name="kind"><option value="delivery">Delivery received</option><option value="reading">Physical reading</option></select></label>
            <label>Quantity ({selectedProduct.unit})<input name="quantity" type="number" min="0" max="10000000" step=".001" required /></label>
            <label>Reference or note<input name="note" maxLength="150" /></label>
          </>}
          {panel.kind === 'new-outlet' && <>
            <label>Nozzle or dispenser name<input name="outletName" maxLength="80" required /></label>
            <label>Verified supply tank<select name="tank" defaultValue="" required><option value="">Choose tank</option>
              {tanks.map(tank => <option key={tank.id} value={tank.id}>{tank.id} · {productFor(tank.product).name}</option>)}
            </select></label>
            <label>Reason or equipment reference<input name="reason" required maxLength="500" /></label>
            <label className="manager-checkbox"><input type="checkbox" name="verified" required /> I confirmed the outlet and its supply tank on site.</label>
          </>}
          {(panel.kind === 'stock-adjustment' || panel.kind === 'price') && <>
            <label>Product<select value={stockProduct} onChange={event => setStockProduct(event.target.value)}>
              {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select></label>
            <label>{panel.kind === 'stock-adjustment' ? 'Quantity to add or subtract (' + selectedProduct.unit + ')' : 'Proposed price (₦ per ' + selectedProduct.unit + ')'}
              <input name="change" type="number" required step={panel.kind === 'stock-adjustment' ? '.001' : '.01'} />
            </label>
            <label>Reason and supporting reference<input name="reason" required maxLength="500" /></label>
          </>}
          {panel.kind === 'outlet' && <>
            <p>{data.outlets.find(outlet => outlet.id === panel.item.outlet)?.name} · {personName(data, panel.item.email)}</p>
            <p>{panel.item.note}</p>
            {panel.item.status === 'Open' && <label>Replacement outlet<select name="replacement" defaultValue="">
              <option value="">Select an available outlet</option>
              {availableOutlets.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name} · {productFor(outlet.product).name}</option>)}
            </select></label>}
            <label>Handover or repair verification note<input name="resolution" required maxLength="500" /></label>
            <p className="manager-muted">Returning the old outlet to service confirms the issue was resolved. A reassignment preserves the old shift for reconciliation.</p>
          </>}
          {panel.kind === 'handover' && <>
            <p>Opening meter: {panel.item.opening}</p>
            <label>Closing meter reading<input name="reading" type="number" min={panel.item.opening} step=".001" required /></label>
            <label>Cash counted (₦)<input name="cash" type="number" min="0" step=".01" required /></label>
          </>}
          {panel.kind === 'correction' && <>
            <p>{saleLabel(panel.item.saleId)} · {panel.item.note}</p>
            {data.sales.find(sale => sale.id === panel.item.saleId)?.payment !== 'Cash' &&
              <label>Corrected payment reference (optional)<input name="reference" maxLength="100" /></label>}
            <label>Decision note<input name="resolution" required maxLength="500" /></label>
            <p className="manager-muted">A changed reference goes back to payment review. Recorded amounts and quantities stay on the original sale.</p>
          </>}
          {panel.kind === 'review' && <>
            <p><strong>{panel.item.value}</strong></p><p className="manager-muted">{panel.item.description}</p>
            {panel.item.blocked && <p>Sync queued sales and verify pending payments before approving a close.</p>}
            {panel.item.differences && <p>{panel.item.differences}</p>}
            {!panel.item.blocked && <>
              {panel.item.differences && <label>Explain the difference for the Owner<textarea name="exception" rows="3" required maxLength="500" /></label>}
              <label className="manager-checkbox"><input type="checkbox" required /> I checked the sample evidence.</label>
            </>}
          </>}
          {error && <p role="alert">{error}</p>}
          {panel.kind === 'outlet' ? <div className="manager-actions">
            {panel.item.status === 'Open' && availableOutlets.length > 0 && <button className="btn pink" type="submit" value="reassign">Assign replacement</button>}
            <button className="btn outline" type="submit" value="restore">Confirm repair and return to service</button>
          </div> : <div className="manager-actions"><button className="btn pink" type="submit" value="approve" disabled={panel.item?.blocked}>
            {{ invite: 'Save invitation', assign: 'Save assignment', stock: 'Save stock entry', request: 'Approve request',
              'stock-adjustment': 'Send to Owner', 'new-outlet': 'Save nozzle', price: 'Send to Owner', handover: 'Save closing figures', correction: 'Approve correction', review: panel.item?.action }[panel.kind]}
          </button>{['request', 'correction'].includes(panel.kind) && <button className="btn outline" type="submit" value="decline">Decline request</button>}</div>}
        </form>}
      </dialog>
    </main>
  </div>;
}
