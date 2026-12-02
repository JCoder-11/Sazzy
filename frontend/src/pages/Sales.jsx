import React, { useEffect, useState } from 'react';
import { CalendarDays, Receipt, RefreshCw, UserRound } from 'lucide-react';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import './Sales.css';
import { canStartShift, effectivePrice, outletHeld, pendingOutletReport, reportOutlet, requestSaleCorrection } from '../operations';
import { attendant, station, products, money, quantity, kobo, newId, useWorkspace, updateWorkspace, shareQueuedSales } from '../workspace';

const previewEmail = new URLSearchParams(window.location.search).get('attendant') || attendant.email;
const tabs = [
  ['shift', 'Shift', CalendarDays],
  ['sales', 'Sales', Receipt],
  ['sync', 'Sync', RefreshCw],
  ['profile', 'Profile', UserRound],
];

export function Sales({ view }) {
  const photoControls = useProfilePhoto('sazy-preview-attendant-photo');
  const { photo } = photoControls;
  const [online, setOnline] = useState(navigator.onLine);
  const data = useWorkspace();
  const staff = data.staff.find(member => member.email === previewEmail);
  const outlet = data.outlets.find(entry => entry.email === staff?.email);
  const product = products.find(entry => entry.id === outlet?.product);
  const shift = data.shifts.findLast(entry => entry.email === staff?.email);
  const assignedShift = shift?.outlet === outlet?.id ? shift : null;
  const active = assignedShift?.status === 'active';
  const awaitingOpening = assignedShift?.status === 'opening-review';
  const held = outletHeld(data, outlet);
  const issue = pendingOutletReport(data, staff?.email);
  const latestReport = (data.outletReports || []).findLast(report => report.email === staff?.email);
  const price = product ? effectivePrice(data, product) : null;
  const sales = data.sales.filter(sale => sale.email === staff?.email).toReversed();
  const queue = sales.filter(sale => sale.sync === 'queued');
  const [task, setTask] = useState('');
  const [correctionSale, setCorrectionSale] = useState(null);
  const [amount, setAmount] = useState('');
  const [payment, setPayment] = useState('Cash');
  const amountKobo = kobo(amount);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const connection = () => {
      setOnline(navigator.onLine);
      try { shareQueuedSales(); } catch { setNotice('Queued sales could not be shared in this browser.'); }
    };
    connection();
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    return () => {
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, []);
  useEffect(() => { setTask(''); setNotice(''); }, [view]);

  function newSale() {
    setAmount('');
    setPayment('Cash');
    setNotice('');
    setTask('sale');
  }

  function submitShift(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      if (task === 'correction') {
        updateWorkspace(previous => requestSaleCorrection(previous, {
          id: newId(), saleId: correctionSale.id, email: staff.email, note: fields.get('issue'), at: new Date().toISOString(),
        }));
        setNotice('Correction request sent to your manager.');
      } else if (task === 'outlet-report') {
        updateWorkspace(previous => reportOutlet(previous, {
          id: newId(), outlet: outlet.id, email: staff.email, note: fields.get('issue'), at: new Date().toISOString(),
        }));
        setNotice('Outlet issue reported to your manager. Sales are paused on this outlet.');
      } else if (task === 'sale') {
        if (!outlet || !active || !(amountKobo > 0)) throw new Error('Enter a valid amount greater than zero.');
        const reference = String(fields.get('reference') || '').trim();
        if (payment !== 'Cash' && !reference) throw new Error('Enter the payment reference.');
        const cashPortion = payment === 'Split' ? kobo(fields.get('cashPart')) : payment === 'Cash' ? amountKobo : 0;
        if (payment === 'Split' && !(cashPortion > 0 && cashPortion < amountKobo)) {
          throw new Error('The cash portion must be greater than zero and less than the sale amount.');
        }
        const sale = { id: 'S-' + newId(), email: staff.email, shift: shift.id, product: product.id,
          branch: 'ugbowo', outlet: outlet.id, amount: amountKobo, price, quantity: amountKobo / price, unit: product.unit,
          payment, cashPortion, reference, paymentReview: payment !== 'Cash',
          sync: navigator.onLine ? 'shared' : 'queued', recordedAt: new Date().toISOString() };
        updateWorkspace(previous => {
          const assigned = previous.outlets.find(entry => entry.email === staff.email);
          const currentShift = previous.shifts.find(entry => entry.id === shift.id);
          if (assigned?.id !== outlet.id || outletHeld(previous, assigned) || currentShift?.outlet !== outlet.id || currentShift?.status !== 'active') {
            throw new Error('Your assignment or shift changed. Reopen the sale form.');
          }
          if (effectivePrice(previous, product) !== price) throw new Error('The unit price changed. Recheck the sale amount.');
          return { ...previous, sales: [...previous.sales, sale] };
        });
        setNotice(sale.sync === 'queued' ? 'Sale saved on this device. It will join the preview when you reconnect.' : 'Sale recorded in the station preview.');
      } else {
        if (!outlet) throw new Error('An outlet assignment is required.');
        const reading = Number(fields.get('reading'));
        if (task === 'close' && (reading < shift.opening || !(kobo(fields.get('cash')) >= 0))) {
          throw new Error('Check the closing reading and cash counted.');
        }
        if (!Number.isFinite(reading) || reading < 0) throw new Error('Enter a valid meter reading.');
        updateWorkspace(previous => {
          const assigned = previous.outlets.find(entry => entry.email === staff.email);
          if (assigned?.id !== outlet.id) throw new Error('Your assigned outlet changed. Reopen the shift form.');
          const latest = previous.shifts.findLast(entry => entry.email === staff.email);
          if (task === 'start') {
            if (outletHeld(previous, assigned) || !canStartShift(latest, assigned)) throw new Error('This outlet or shift is not ready to start.');
            return { ...previous, shifts: [...previous.shifts, { id: newId(), email: staff.email, outlet: outlet.id,
              opening: reading, status: 'opening-review' }] };
          }
          if (latest?.id !== shift.id || latest.status !== 'active') throw new Error('This shift is no longer open.');
          return { ...previous, shifts: previous.shifts.map(entry => entry.id === shift.id
            ? { ...entry, closing: reading, cash: kobo(fields.get('cash')), status: 'closing-review' } : entry) };
        });
        setNotice(task === 'start' ? 'Opening reading submitted for manager review.' : 'Closing reading submitted for manager review.');
      }
      setTask('');
    } catch (error) {
      setNotice(error instanceof DOMException ? 'The browser could not save your changes.' : error.message);
    }
  }

  const idLabel = id => '#' + id.slice(0, 10).toUpperCase();
  const title = { shift: 'My shift', sales: 'My sales', sync: 'Sync queue', profile: 'Profile' }[view];

  return <div className="sales-app">
    <aside className="sales-sidebar"><Logo />
      <nav className="sales-nav" aria-label="Sales workspace">
        {tabs.map(([key, label, Icon]) => <a key={key} href={'#/sales/' + key}
          aria-current={view === key ? 'page' : undefined}><Icon aria-hidden="true" /><span>{label}</span></a>)}
      </nav>
    </aside>
    <main className="sales-main">
      <header className="sales-header"><div><p>Sales workspace preview</p><h1>{title}</h1></div>
        <a href="#/sales/profile" aria-label="My profile"><img className="sales-avatar" src={photo || defaultAvatar} alt="" /></a>
      </header>
      {!staff && <p role="alert">This attendant is unavailable in the preview.</p>}
      {staff && view === 'shift' && <>
        <section className="sales-card"><p>Assigned outlet</p><h2>{outlet?.name || 'Awaiting assignment'}</h2><p>{station}{product && ' · ' + product.name}</p>
          <span className="sales-tag">{held ? 'Outlet on hold' : active ? 'Shift active' : awaitingOpening ? 'Opening review' : outlet && canStartShift(shift, outlet) ? 'Ready to start' : shift?.status === 'owner-review' ? 'Owner review' : outlet ? 'Closure awaiting review' : 'Awaiting assignment'}</span>
        </section>
        {awaitingOpening && <p className="sales-alert">Opening reading awaiting manager review</p>}
        {issue && <p className="sales-alert">Outlet issue reported. Your manager can confirm a repair or assign a replacement.</p>}
        {!issue && latestReport?.replacement && latestReport.replacement === outlet?.id && canStartShift(shift, outlet) &&
          <p className="sales-alert">Your manager assigned a replacement outlet. Start a new shift with its opening reading.</p>}
        <div className="sales-actions">
          {active && outlet ? <>
            {!held && <button className="btn pink" onClick={newSale}>New sale</button>}
            <button className="btn outline" onClick={() => { setNotice(''); setTask('close'); }}>Close shift</button>
          </> : outlet && !held && canStartShift(shift, outlet) && <button className="btn pink" onClick={() => { setNotice(''); setTask('start'); }}>Start shift</button>}
          {outlet && !held && <button className="btn outline" onClick={() => { setNotice(''); setTask('outlet-report'); }}>Report outlet issue</button>}
        </div>
      </>}
      {staff && view === 'sales' && <>
        {active && outlet && !held && <div className="sales-actions"><button className="btn pink" onClick={newSale}>New sale</button></div>}
        <h2 className="sales-subheading">Transaction history</h2>
        {sales.length === 0 && <p className="sales-card">No transactions recorded.</p>}
        <ul className="sales-list">{sales.map(sale => {
          const correction = (data.saleCorrections || []).findLast(entry => entry.saleId === sale.id);
          return <li key={sale.id} className="sales-card">
          <div><strong>{idLabel(sale.id)}</strong><p>{products.find(item => item.id === sale.product).name} · {sale.payment}</p>
            {sale.paymentReview && <p>Payment awaiting review</p>}</div>
          <div><strong>{quantity(sale.quantity, sale.unit)}</strong>
            {correction && <p>Correction: {correction.decision?.outcome || 'Pending'}</p>}
            {sale.sync === 'shared' && (!correction || correction.decision) && <button className="sales-correction" type="button" onClick={() => {
                setCorrectionSale(sale); setNotice(''); setTask('correction');
              }}>Request correction</button>}
          </div>
          <span className={'sales-tag' + (sale.sync === 'queued' ? ' pending' : '')}>{sale.sync === 'queued' ? 'Pending sync' : 'In station preview'}</span>
        </li>; })}</ul>
      </>}
      {notice && <p role="status" className="sales-alert">{notice}</p>}
      {task && (product || task === 'correction') && <form className="sales-card sales-task" onSubmit={submitShift}>
        <h2>{{ sale: 'New sale', start: 'Start shift', close: 'Close shift', 'outlet-report': 'Report outlet issue', correction: 'Request sale correction' }[task]}</h2>
        {task === 'correction' ? <><p>Sale {idLabel(correctionSale.id)}</p>
          <label>Describe what needs to be corrected<textarea name="issue" required maxLength="500" rows="3" /></label>
        </> : task === 'outlet-report' ? <><p>{outlet.name} · {product.name}</p>
          <label>Describe the issue<textarea name="issue" required maxLength="500" rows="3" /></label>
        </> : task === 'sale' ? <>
          <p>{product.name} · {money(price)} per {product.unit}</p>
          <label>Amount (₦)<input type="number" inputMode="decimal" min=".01" max="999999999.99" step=".01" value={amount} onChange={event => setAmount(event.target.value)} required /></label>
          <p>Calculated quantity: {amountKobo > 0 ? quantity(amountKobo / price, product.unit) : 'Enter an amount'}</p>
          <label>Payment method<select value={payment} onChange={event => setPayment(event.target.value)}><option>Cash</option><option>Transfer</option><option>POS</option><option>Split</option></select></label>
          {payment === 'Split' && <label>Cash portion (₦)<input name="cashPart" type="number" min=".01" step=".01" required /></label>}
          {payment !== 'Cash' && <label>Payment reference<input name="reference" required maxLength="100" /></label>}
        </> : <>
          <label>{task === 'start' ? 'Opening' : 'Closing'} meter reading ({product.unit})<input name="reading" type="number" min="0" step=".001" required /></label>
          {task === 'close' && <label>Cash counted (₦)<input name="cash" type="number" min="0" max="999999999.99" step=".01" required /></label>}
        </>}
        <div className="sales-actions"><button className="btn pink" type="submit">
          {{ sale: 'Record sale', start: 'Start shift', close: 'Submit for review', 'outlet-report': 'Send to manager', correction: 'Send to manager' }[task]}
        </button><button className="btn outline" type="button" onClick={() => setTask('')}>Cancel</button></div>
      </form>}
      {staff && view === 'sync' && <>
        <p className={online ? 'sales-tag' : 'sales-tag pending'}>{online ? 'Online' : 'Offline'}</p>
        <p className="sales-alert">{queue.length ? queue.length + ' pending sync' : 'No pending sales'}</p>
        {queue.map(sale => <section key={sale.id} className="sales-card"><h2>{idLabel(sale.id)}</h2><p>{money(sale.amount)} · {quantity(sale.quantity, sale.unit)}</p></section>)}
        <button className="btn outline" type="button" disabled={!online || !queue.length} onClick={() => {
          try {
            shareQueuedSales();
            setNotice('Queued sales shared in the station preview.');
          } catch {
            setNotice('Queued sales could not be shared in this browser.');
          }
        }}>Sync now</button>
        <p className="sales-help">Queued sales become visible in the manager preview when this browser reconnects. This preview shares records on this device.</p>
      </>}
      {staff && view === 'profile' && <section className="sales-card sales-profile">
        <img className="sales-avatar profile" src={photo || defaultAvatar} alt="" />
        <h2>{staff.name}</h2><p>Sales attendant</p>
        <ProfilePhotoField className="sales-upload" {...photoControls} />
        <dl><dt>Work email</dt><dd>{staff.email}</dd><dt>Assigned station</dt><dd>{station}</dd></dl>
        <a href="#/forgot-password">Reset password</a>
        {queue.length > 0 && <p className="sales-alert">{queue.length} pending {queue.length === 1 ? 'sale is' : 'sales are'} saved on this device.</p>}
        <a href="#/login">Sign out of preview</a>
      </section>}
    </main>
  </div>;
}
