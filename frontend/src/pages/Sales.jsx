import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, Banknote, Check, CircleAlert, CircleCheck, Clock3, CloudOff, CreditCard, Flame, Fuel,
  House, KeyRound, LogOut, Plus, ReceiptText, RefreshCw, ShoppingBag, Split, Timer, TrendingUp, UserRound,
} from 'lucide-react';
import { Logo } from '../components/Layout';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import './Sales.css';
import { canStartShift, effectivePrice, outletHeld, pendingOutletReport, reportOutlet, requestSaleCorrection } from '../operations';
import { attendant, station, products, money, quantity, kobo, newId, useWorkspace, updateWorkspace, shareQueuedSales } from '../workspace';

const previewEmail = new URLSearchParams(window.location.search).get('attendant') || attendant.email;
const paymentMethods = [['Cash', Banknote], ['Transfer', ArrowLeftRight], ['POS', CreditCard], ['Split', Split]];
const pageTitles = { shift: 'My shift', sales: 'My sales', sync: 'Sync', profile: 'My profile' };
const taskTitles = {
  sale: 'New sale', start: 'Start shift', close: 'End shift',
  'outlet-report': 'Report a problem', correction: 'Request correction', password: 'Change password',
};
const taskActions = {
  sale: 'Record sale', start: 'Send to manager', close: 'End shift',
  'outlet-report': 'Send to manager', correction: 'Send to manager', password: 'Change password',
};

const idLabel = id => '#' + id.slice(0, 10).toUpperCase();
const withCommas = value => {
  const [whole, part] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (part === undefined ? '' : '.' + part);
};
const isToday = value => Boolean(value) && new Date(value).toDateString() === new Date().toDateString();
const reading = (value, unit) => quantity(value, unit || '').trim();

function saleTime(value) {
  if (!value) return '';
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat('en-NG', today
    ? { hour: 'numeric', minute: '2-digit', hour12: true }
    : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}

// One badge, one heading and one sentence for every state a shift can be in.
function shiftStatus({ outlet, held, active, awaitingOpening, ready, shift, replaced }) {
  if (!outlet) return { tone: 'wait', badge: 'Not assigned', title: 'Waiting for a pump',
    help: 'Your manager will assign you a pump before you can start.' };
  if (held) return { tone: 'stop', badge: 'On hold', title: 'This pump is on hold',
    help: 'Your manager will confirm the repair or move you to another pump.' };
  if (active) return { tone: 'go', badge: 'Active', title: 'You are on shift',
    help: 'Tap + to record a sale.' };
  if (awaitingOpening) return { tone: 'wait', badge: 'Waiting', title: 'Waiting for your manager',
    help: 'You can start selling once your opening reading is confirmed.' };
  if (ready) return { tone: 'off', badge: 'Inactive', title: 'Ready to start?',
    help: replaced ? 'You have been moved to this pump. Check its meter, then start your shift.'
      : 'Check the pump meter, then start your shift.' };
  if (shift?.status === 'owner-review') return { tone: 'wait', badge: 'Ended', title: 'Waiting for the owner',
    help: 'The owner is reviewing a difference in your last shift.' };
  return { tone: 'wait', badge: 'Ended', title: 'Shift ended',
    help: 'Your manager is checking your closing reading.' };
}

function StatusCard({ tone, title, help, Icon }) {
  return <section className={'status-card ' + tone}><span className="status-icon"><Icon aria-hidden="true" /></span>
    <div><h2>{title}</h2><p>{help}</p></div></section>;
}

function SaleRow({ sale, correction, onCorrect }) {
  const product = products.find(item => item.id === sale.product);
  const Icon = sale.product === 'lpg' ? Flame : Fuel;
  const time = saleTime(sale.recordedAt);
  const canCorrect = onCorrect && sale.sync === 'shared' && (!correction || correction.decision);
  return <li className="sale-row">
    <span className="sale-icon"><Icon aria-hidden="true" /></span>
    <div className="sale-info">
      <p>{product.name} · {quantity(sale.quantity, sale.unit)} · {sale.payment}</p>
      <strong>{money(sale.amount)}</strong>
      {onCorrect && <small>{idLabel(sale.id)}</small>}
    </div>
    <div className="sale-side">
      <span className={'sales-badge ' + (sale.sync === 'queued' ? 'wait' : 'go')}>{sale.sync === 'queued' ? 'Not sent' : 'Sent'}</span>
      {time && <small>{time}</small>}
    </div>
    {onCorrect && (sale.paymentReview || correction || canCorrect) && <div className="sale-foot">
      {sale.paymentReview && <span className="sales-badge wait">Checking payment</span>}
      {correction && <span className="sales-badge off">Correction {(correction.decision?.outcome || 'pending').toLowerCase()}</span>}
      {canCorrect && <button type="button" className="sales-link" onClick={() => onCorrect(sale)}>Request correction</button>}
    </div>}
  </li>;
}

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
  const shiftSales = sales.filter(sale => assignedShift && sale.shift === assignedShift.id);
  const shiftTotal = shiftSales.reduce((sum, sale) => sum + sale.amount, 0);
  const todaySales = sales.filter(sale => isToday(sale.recordedAt));
  const todayTotal = todaySales.reduce((sum, sale) => sum + sale.amount, 0);
  const ready = Boolean(outlet && !held && canStartShift(shift, outlet));
  const canSell = Boolean(outlet && active && !held);
  const replaced = !issue && latestReport?.replacement && latestReport.replacement === outlet?.id;
  const status = shiftStatus({ outlet, held, active, awaitingOpening, ready, shift, replaced });

  const [task, setTask] = useState('');
  const [correctionSale, setCorrectionSale] = useState(null);
  const [amount, setAmount] = useState('');
  const [cashPart, setCashPart] = useState('');
  const [payment, setPayment] = useState('Cash');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const amountKobo = kobo(amount);
  const cashKobo = kobo(cashPart);
  const correctionFor = sale => (data.saleCorrections || []).findLast(entry => entry.saleId === sale.id);

  useEffect(() => {
    const connection = () => {
      setOnline(navigator.onLine);
      try { shareQueuedSales(); } catch { setNotice('Saved sales could not be sent from this browser.'); }
    };
    connection();
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    return () => {
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, []);
  useEffect(() => { setTask(''); setNotice(''); setError(''); }, [view]);
  useEffect(() => { window.scrollTo(0, 0); }, [task]);

  function openTask(name) {
    setNotice('');
    setError('');
    setTask(name);
  }

  function typeAmount(event) {
    const next = event.target.value.replace(/,/g, '');
    if (/^\d{0,9}(\.\d{0,2})?$/.test(next)) setAmount(next);
  }

  function newSale() {
    if (!canSell) {
      setNotice(ready ? 'Start your shift before recording a sale.' : status.title + '. You cannot record a sale yet.');
      return;
    }
    setAmount('');
    setCashPart('');
    setPayment('Cash');
    openTask('sale');
  }

  function submitTask(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError('');
    try {
      if (task === 'password') {
        const next = String(fields.get('new-password'));
        if (next === fields.get('old-password')) throw new Error('Choose a password different from your current one.');
        if (next !== fields.get('confirm-password')) throw new Error('The new passwords do not match.');
        throw new Error('Your password was not changed. This will work once login is connected to the backend.');
      }
      if (task === 'correction') {
        updateWorkspace(previous => requestSaleCorrection(previous, {
          id: newId(), saleId: correctionSale.id, email: staff.email, note: fields.get('issue'), at: new Date().toISOString(),
        }));
        setNotice('Correction request sent to your manager.');
      } else if (task === 'outlet-report') {
        updateWorkspace(previous => reportOutlet(previous, {
          id: newId(), outlet: outlet.id, email: staff.email, note: fields.get('issue'), at: new Date().toISOString(),
        }));
        setNotice('Problem reported. Sales are paused on this pump.');
      } else if (task === 'sale') {
        if (!canSell || !(amountKobo > 0)) throw new Error('Enter an amount greater than zero.');
        const reference = String(fields.get('reference') || '').trim();
        if (payment !== 'Cash' && !reference) throw new Error('Enter the payment reference.');
        const cashPortion = payment === 'Split' ? cashKobo : payment === 'Cash' ? amountKobo : 0;
        if (payment === 'Split' && !(cashPortion > 0 && cashPortion < amountKobo)) {
          throw new Error('The cash part must be more than zero and less than the sale amount.');
        }
        const sale = { id: 'S-' + newId(), email: staff.email, shift: shift.id, product: product.id,
          branch: 'ugbowo', outlet: outlet.id, amount: amountKobo, price, quantity: amountKobo / price, unit: product.unit,
          payment, cashPortion, reference, paymentReview: payment !== 'Cash',
          sync: navigator.onLine ? 'shared' : 'queued', recordedAt: new Date().toISOString() };
        updateWorkspace(previous => {
          const assigned = previous.outlets.find(entry => entry.email === staff.email);
          const currentShift = previous.shifts.find(entry => entry.id === shift.id);
          if (assigned?.id !== outlet.id || outletHeld(previous, assigned) || currentShift?.outlet !== outlet.id || currentShift?.status !== 'active') {
            throw new Error('Your pump or shift changed. Go back and open New sale again.');
          }
          if (effectivePrice(previous, product) !== price) throw new Error('The price changed. Check the amount again.');
          return { ...previous, sales: [...previous.sales, sale] };
        });
        setNotice(money(sale.amount) + (sale.sync === 'queued'
          ? ' sale saved on this phone. It will be sent when you are back online.' : ' sale recorded.'));
      } else {
        if (!outlet) throw new Error('You need a pump before you can do this.');
        const meter = Number(fields.get('reading'));
        const cash = kobo(fields.get('cash'));
        if (!Number.isFinite(meter) || meter < 0) throw new Error('Enter a valid meter reading.');
        if (task === 'close' && meter < shift.opening) {
          throw new Error('The closing reading cannot be lower than your opening reading.');
        }
        if (task === 'close' && !(cash >= 0)) throw new Error('Enter the cash you counted.');
        updateWorkspace(previous => {
          const assigned = previous.outlets.find(entry => entry.email === staff.email);
          if (assigned?.id !== outlet.id) throw new Error('Your pump changed. Go back and open this form again.');
          const latest = previous.shifts.findLast(entry => entry.email === staff.email);
          if (task === 'start') {
            if (outletHeld(previous, assigned) || !canStartShift(latest, assigned)) throw new Error('This pump or shift is not ready to start.');
            return { ...previous, shifts: [...previous.shifts, { id: newId(), email: staff.email, outlet: outlet.id,
              opening: meter, startedAt: new Date().toISOString(), status: 'opening-review' }] };
          }
          if (latest?.id !== shift.id || latest.status !== 'active') throw new Error('This shift is no longer open.');
          return { ...previous, shifts: previous.shifts.map(entry => entry.id === shift.id
            ? { ...entry, closing: meter, cash, endedAt: new Date().toISOString(), status: 'closing-review' } : entry) };
        });
        setNotice(task === 'start' ? 'Shift start sent to your manager.' : 'Shift ended. Your manager can see it now.');
      }
      setTask('');
    } catch (problem) {
      setError(problem instanceof DOMException ? 'The browser could not save your changes.' : problem.message);
    }
  }

  function syncNow() {
    try {
      shareQueuedSales();
      setNotice('All saved sales have been sent.');
    } catch {
      setNotice('Saved sales could not be sent from this browser.');
    }
  }

  const tab = (key, label, Icon, count) => <a href={'#/sales/' + key} aria-current={view === key ? 'page' : undefined}
    onClick={() => setTask('')}>
    <span className="nav-icon"><Icon aria-hidden="true" />{count > 0 && <b aria-label={count + ' not sent'}>{count}</b>}</span>
    <span>{label}</span>
  </a>;
  const showTask = task && (product || task === 'correction' || task === 'password');

  return <div className={'sales-app' + (showTask ? ' in-task' : '')}>
    <aside className="sales-sidebar">
      <Logo />
      <nav className="sales-nav" aria-label="Sales workspace">
        {tab('shift', 'Dashboard', House)}
        {tab('sales', 'Sales', ReceiptText)}
        <button type="button" className={'nav-add' + (canSell ? '' : ' muted')} onClick={newSale} aria-label="New sale">
          <Plus aria-hidden="true" /><span>New sale</span>
        </button>
        {tab('sync', 'Sync', RefreshCw, queue.length)}
        {tab('profile', 'Profile', UserRound)}
      </nav>
    </aside>

    <main className="sales-main">
      {showTask ? <header className="sales-top task">
        <button type="button" className="form-back" aria-label="Go back" onClick={() => setTask('')}><ArrowLeft aria-hidden="true" /></button>
        <div><h1>{taskTitles[task]}</h1>
          {task === 'correction' ? <p>{idLabel(correctionSale.id)} · {money(correctionSale.amount)}</p>
            : task === 'password' ? <p>Use at least 10 characters</p> : <p>{outlet.name} · {product.name}</p>}
        </div>
      </header> : <header className="sales-top">
        <div className="sales-brand"><Logo /><p>Sales Workspace</p></div>
        <a className="sales-hello" href="#/sales/profile">
          <span><strong>Hello, {staff?.name.split(' ')[0] || 'there'}</strong><small>Sales Rep</small></span>
          <img src={photo || defaultAvatar} alt="" />
        </a>
      </header>}

      <div className={'sales-body' + (!showTask && ['shift', 'sales'].includes(view) ? ' wide' : '')}>
      {!online && <p className="sales-offline"><CloudOff aria-hidden="true" /> You are offline. Sales are saved on this phone.</p>}
      {!staff && <p role="alert" className="sales-notice">This attendant is not available in the preview.</p>}

      {showTask ? <form key={task} className="sales-form" onSubmit={submitTask}>
        {task === 'sale' && <>
          <div className="amount-card">
            <label htmlFor="sale-amount">Amount</label>
            <div className="amount-line"><b aria-hidden="true">₦</b><input id="sale-amount" type="text" inputMode="decimal" autoComplete="off"
              placeholder="0" value={withCommas(amount)} onChange={typeAmount} autoFocus required
              style={{ width: Math.max(1, amount.length + (withCommas(amount).length - amount.length) * 0.5) + 0.15 + 'ch' }} /></div>
            <div className="amount-result" aria-live="polite">
              <strong>{quantity(amountKobo > 0 ? amountKobo / price : 0, product.unit)}</strong>
              <span>at {money(price)} per {product.unit}</span>
            </div>
          </div>
          <fieldset className="pay-options"><legend>How did they pay?</legend>
            {paymentMethods.map(([method, Icon]) => <label key={method}>
              <input type="radio" name="payment" value={method} checked={payment === method} onChange={() => setPayment(method)} />
              <span><Icon aria-hidden="true" />{method}{payment === method && <i><Check aria-hidden="true" /></i>}</span>
            </label>)}
          </fieldset>
          {payment === 'Split' && <label>Cash part (₦)
            <input type="number" inputMode="decimal" min=".01" step=".01" value={cashPart}
              onChange={event => setCashPart(event.target.value)} required />
            {cashKobo > 0 && cashKobo < amountKobo && <small>The other {money(amountKobo - cashKobo)} is by transfer or POS.</small>}
          </label>}
          {payment !== 'Cash' && <label>Payment reference<input name="reference" autoComplete="off" required maxLength="100" /></label>}
        </>}

        {(task === 'start' || task === 'close') && <>
          {task === 'close' && <p className="form-fact"><span>Opening reading</span><strong>{reading(shift.opening, product.unit)}</strong></p>}
          <label>{task === 'start' ? 'Opening' : 'Closing'} meter reading ({product.unit})
            <input name="reading" type="number" inputMode="decimal" min="0" step=".001" autoFocus required />
            <small>Copy the number exactly as it shows on the pump.</small>
          </label>
          {task === 'close' && <label>Cash counted (₦)
            <input name="cash" type="number" inputMode="decimal" min="0" max="999999999.99" step=".01" required />
          </label>}
          {task === 'close' && queue.length > 0 && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />
            {queue.length} {queue.length === 1 ? 'sale has' : 'sales have'} not been sent yet. Your manager cannot approve this shift until you sync.</p>}
        </>}

        {(task === 'outlet-report' || task === 'correction') && <>
          <label>{task === 'correction' ? 'What should be corrected?' : 'What is wrong with the pump?'}
            <textarea name="issue" required maxLength="500" rows="5" autoFocus /></label>
          {task === 'outlet-report' && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Sales will stop on this pump until your manager responds.</p>}
        </>}

        {task === 'password' && <>
          <label>Current password<input name="old-password" type="password" autoComplete="current-password" autoFocus required /></label>
          <label>New password<input name="new-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
          <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required /></label>
        </>}

        {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
        <div className="form-actions">
          <button className="sales-btn primary" type="submit">{taskActions[task]}<ArrowRight aria-hidden="true" /></button>
        </div>
      </form> : <>
        <div className="sales-title"><h1>{pageTitles[view]}</h1>
          {staff && view === 'shift' && <span className={'sales-badge ' + status.tone}>{status.badge}</span>}
        </div>
        {notice && <p role="status" className="sales-notice"><CircleCheck aria-hidden="true" />{notice}</p>}

        {staff && view === 'shift' && <div className="shift-grid"><div className="shift-main">
          <StatusCard tone={status.tone} title={status.title} help={status.help}
            Icon={{ go: CircleCheck, stop: CircleAlert, off: Timer }[status.tone] || Clock3} />
          {outlet && <section className="sales-card pump-card">
            <div className="pump-head"><div><p>Assigned outlet</p><h2>{outlet.name}</h2><p>{station} · {product.name}</p></div>
              <span className="price-chip">{money(price)} / {product.unit}</span></div>
            {assignedShift && !ready && <dl>
              <div><dt>Opening reading</dt><dd>{reading(assignedShift.opening, product.unit)}</dd></div>
              {assignedShift.startedAt && <div><dt>Started</dt><dd>{saleTime(assignedShift.startedAt)}</dd></div>}
              {assignedShift.endedAt && <div><dt>Ended</dt><dd>{saleTime(assignedShift.endedAt)}</dd></div>}
            </dl>}
          </section>}
          {ready && <button type="button" className="sales-btn primary" onClick={() => openTask('start')}>Start shift<ArrowRight aria-hidden="true" /></button>}

          {assignedShift && <div className="sales-stats">
            <div><ShoppingBag aria-hidden="true" /><strong>{shiftSales.length}</strong><span>{ready ? 'Last shift sales' : 'Sales this shift'}</span></div>
            <div><TrendingUp aria-hidden="true" /><strong>{money(shiftTotal)}</strong><span>{ready ? 'Last shift total' : 'Total sold'}</span></div>
          </div>}

          {active && <button type="button" className="sales-btn" onClick={() => openTask('close')}>End shift</button>}
          </div>

          {!ready && outlet && <section>
            <div className="card-head"><h2>Recent sales</h2>{sales.length > 0 && <a href="#/sales/sales">View all</a>}</div>
            {sales.length ? <ul className="sales-list">{sales.slice(0, 3).map(sale => <SaleRow key={sale.id} sale={sale} />)}</ul>
              : <p className="sales-empty">Your sales will show here.</p>}
          </section>}

          {outlet && !held && <button type="button" className="sales-link center" onClick={() => openTask('outlet-report')}>Report a problem with this pump</button>}
        </div>}

        {staff && view === 'sales' && <>
          <section className="sales-card today-card"><div><p>Today's total</p><strong>{money(todayTotal)}</strong></div>
            <span>{todaySales.length} {todaySales.length === 1 ? 'sale' : 'sales'}</span></section>
          {sales.length ? <ul className="sales-list">{sales.map(sale => <SaleRow key={sale.id} sale={sale} correction={correctionFor(sale)}
            onCorrect={selected => { setCorrectionSale(selected); openTask('correction'); }} />)}</ul>
            : <p className="sales-empty">You have not recorded any sales yet.</p>}
        </>}

        {staff && view === 'sync' && <>
          <StatusCard tone={queue.length ? 'wait' : 'go'} Icon={queue.length ? Clock3 : CircleCheck}
            title={queue.length ? queue.length + (queue.length === 1 ? ' sale' : ' sales') + ' not sent yet' : 'Everything is sent'}
            help={!queue.length ? 'Your manager can see all your sales.' : online
              ? 'Tap Send now to share with your manager.' : 'Sending starts by itself when you are back online.'} />
          {queue.length > 0 && <>
            <button type="button" className="sales-btn teal" disabled={!online} onClick={syncNow}>{online ? 'Send now' : 'Waiting for network'}<RefreshCw aria-hidden="true" /></button>
            <section><div className="card-head"><h2>Saved on this phone</h2></div>
              <ul className="sales-list">{queue.map(sale => <SaleRow key={sale.id} sale={sale} />)}</ul></section>
          </>}
        </>}

        {staff && view === 'profile' && <>
          <section className="sales-card profile-card">
            <img src={photo || defaultAvatar} alt="" />
            <h2>{staff.name}</h2><p>Sales Rep</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Email</dt><dd>{staff.email}</dd></div><div><dt>Branch</dt><dd>{station}</dd></div>
              <div><dt>Pump</dt><dd>{outlet?.name || 'Not assigned'}</dd></div></dl>
          </section>
          {queue.length > 0 && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />
            Sync before you sign out. {queue.length} {queue.length === 1 ? 'sale is' : 'sales are'} only on this phone.</p>}
          <button type="button" className="sales-btn" onClick={() => openTask('password')}><KeyRound aria-hidden="true" />Change password</button>
          <a className="sales-btn quiet" href="#/login"><LogOut aria-hidden="true" />Sign out</a>
        </>}
      </>}
      </div>
    </main>
  </div>;
}