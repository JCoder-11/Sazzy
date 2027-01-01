import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, Banknote, Check, CircleAlert, CircleCheck, Clock3, CloudOff, CreditCard, Flame, Fuel,
  House, KeyRound, LogOut, Plus, ReceiptText, RefreshCw, ShoppingBag, Split, Timer, TrendingUp, UserRound,
} from 'lucide-react';
import { currentUser, logIn, logOut, run } from '../backend';
import { Logo } from '../components/Layout';
import { PasswordRules, passwordIsStrong } from '../components/PasswordRules';
import { defaultAvatar, ProfilePhotoField, useProfilePhoto } from '../components/ProfilePhoto';
import { retrySale, saveSale, sendSales, useUnsentSales, waitingSales } from '../salesQueue';
import { kobo, money, newId, quantity } from '../workspace';
import { addSent, isToday, keepDay, loadDay, paymentLabel, priceAt, savedDay, saleFromPhone } from './salesData';
import './Sales.css';

const paymentMethods = [['Cash', Banknote], ['Transfer', ArrowLeftRight], ['POS', CreditCard], ['Split', Split]];
const pageTitles = { shift: 'My shift', sales: 'My sales', sync: 'Sync', profile: 'My profile' };
const taskTitles = {
  sale: 'New sale', start: 'Start shift', close: 'End shift',
  problem: 'Report a problem', correction: 'Request correction', password: 'Change password',
};
const taskActions = {
  sale: 'Record sale', start: 'Send to manager', close: 'End shift',
  problem: 'Send to manager', correction: 'Send to manager', password: 'Change password',
};
const shiftReview = {
  open: 'Waiting for closing figures', submitted: 'Your manager is checking it', provisional: 'The owner is checking it',
  reopened: 'Being checked again', approved: 'Approved',
};
const reasons = {
  no_valid_assignment: 'It does not match your shift.', invalid_payload: 'Some details are missing or wrong.',
  invalid_payment: 'The payment is not valid.', payments_do_not_add_up: 'The payments do not add up to the total.',
  invalid_price_version: 'The price does not belong to this pump.', opening_not_verified: 'Opening reading was not confirmed yet',
  assignment_not_open: 'The shift had already ended', outlet_on_hold: 'The pump was on hold', price_changed: 'The price had changed',
  total_mismatch: 'Amount and quantity do not match', device_clock_ahead: 'The time on this phone is wrong',
};
const reasonText = value => value.split(',').map(key => reasons[key] || 'Needs a check').join(', ');
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

const idLabel = id => '#' + id.slice(0, 8).toUpperCase();
const withCommas = value => {
  const [whole, part] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (part === undefined ? '' : '.' + part);
};
const reading = (value, unit) => quantity(value, unit || '').trim();

function saleTime(value) {
  return new Intl.DateTimeFormat('en-NG', isToday(value)
    ? { hour: 'numeric', minute: '2-digit', hour12: true }
    : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
}

// The same name every time, so IT Admin sees one phone and not a new one at every visit.
function deviceLabel() {
  const key = 'sazy-device';
  let label = '';
  try { label = localStorage.getItem(key) || ''; } catch { /* storage is blocked */ }
  if (!label) {
    const agent = navigator.userAgent;
    const type = [['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Windows', /Windows/], ['Mac', /Mac/]].find(([, test]) => test.test(agent));
    label = (type?.[0] || 'Device') + ' ' + newId().slice(0, 4).toUpperCase();
    try { localStorage.setItem(key, label); } catch { /* storage is blocked */ }
  }
  return label;
}

// One badge, one heading and one sentence for every state a shift can be in.
function shiftStatus({ outlet, held, price, state }) {
  if (!outlet) return { tone: 'wait', badge: 'Not assigned', title: 'Waiting for a pump',
    help: 'Your manager will assign you a pump before you can start.' };
  if (held) return { tone: 'stop', badge: 'On hold', title: 'This pump is on hold',
    help: 'Your manager will confirm the repair or move you to another pump.' };
  if (!price) return { tone: 'stop', badge: 'No price', title: 'This product has no price yet',
    help: 'Ask your manager to set the price before you sell.' };
  if (state === 'opening_verified') return { tone: 'go', badge: 'Active', title: 'You are on shift', help: 'Tap + to record a sale.' };
  if (state === 'opening_submitted') return { tone: 'wait', badge: 'Waiting', title: 'Waiting for your manager',
    help: 'You can start selling once your opening reading is confirmed.' };
  if (state === 'assigned') return { tone: 'off', badge: 'Reading needed', title: 'Send your opening reading',
    help: 'Check the pump meter and send the number to your manager.' };
  return { tone: 'off', badge: 'Inactive', title: 'Ready to start?', help: 'Check the pump meter, then start your shift.' };
}

function StatusCard({ tone, title, help, Icon }) {
  return <section className={'status-card ' + tone}><span className="status-icon"><Icon aria-hidden="true" /></span>
    <div><h2>{title}</h2><p>{help}</p></div></section>;
}

function SaleRow({ sale, onCorrect, onRetry }) {
  const Icon = sale.unit === 'kg' ? Flame : Fuel;
  const [label, tone] = { waiting: ['Not sent', 'wait'], rejected: ['Not accepted', 'stop'] }[sale.state] || ['Sent', 'go'];
  const canCorrect = onCorrect && !sale.state && sale.kind === 'sale' && sale.correction !== 'requested';
  const type = { correction: 'Correction', refund: 'Refund' }[sale.kind];
  const notes = onCorrect || onRetry ? [
    sale.state === 'rejected' && [reasonText(sale.reason || ''), 'stop'],
    sale.review && ['Manager will check: ' + reasonText(sale.review), 'wait'],
    !sale.state && sale.payment === 'checking' && ['Checking payment', 'wait'],
    sale.payment === 'failed' && ['Payment not found', 'stop'],
    sale.correction && ['Correction ' + { requested: 'pending', approved: 'approved', rejected: 'declined' }[sale.correction], 'off'],
  ].filter(Boolean) : [];
  return <li className="sale-row">
    <span className="sale-icon"><Icon aria-hidden="true" /></span>
    <div className="sale-info">
      <p>{type ? type + ' · ' : ''}{sale.product} · {quantity(sale.quantity, sale.unit)} · {paymentLabel(sale.methods)}</p>
      <strong>{money(sale.kobo)}</strong>
      {onCorrect && <small>{idLabel(sale.id)}</small>}
    </div>
    <div className="sale-side"><span className={'sales-badge ' + tone}>{label}</span><small>{saleTime(sale.at)}</small></div>
    {(notes.length > 0 || canCorrect || (onRetry && sale.state === 'rejected')) && <div className="sale-foot">
      {notes.map(([text, color]) => <span key={text} className={'sales-badge ' + color} style={{ whiteSpace: 'normal' }}>{text}</span>)}
      {canCorrect && <button type="button" className="sales-link" onClick={() => onCorrect(sale)}>Request correction</button>}
      {onRetry && sale.state === 'rejected' && <button type="button" className="sales-link" onClick={() => onRetry(sale.id)}>Try again</button>}
    </div>}
  </li>;
}

export function Sales({ view }) {
  const [user] = useState(currentUser);
  const me = user?.user_id || '';
  const photoControls = useProfilePhoto('sazy-photo-' + me);
  const { photo } = photoControls;
  const [day, setDay] = useState(() => savedDay(me));
  const [online, setOnline] = useState(navigator.onLine);
  const [signedOut, setSignedOut] = useState(false);
  const [now, setNow] = useState(Date.now);
  const unsent = useUnsentSales(me);
  const waiting = unsent.filter(item => item.state === 'waiting');
  const changes = useRef(0);

  const outlet = day?.outlet;
  const shift = day?.shift;
  const price = priceAt(day, now);
  const state = ['assigned', 'opening_submitted', 'opening_verified'].includes(shift?.status) ? shift.status : '';
  const held = Boolean(outlet && outlet.status !== 'active');
  const canSell = Boolean(outlet && !held && price && state === 'opening_verified');
  const canStart = Boolean(outlet && !held && price && (!state || state === 'assigned'));
  const status = shiftStatus({ outlet, held, price, state });

  // Sales still on this phone count too. Rejected ones do not, because the backend does not have them.
  const phoneTotals = waiting.map(({ sale }) => ({ id: sale.id, shift: sale.assignment_id, kobo: sale.total_kobo, at: sale.captured_at, kind: 'sale' }));
  const totals = [...phoneTotals, ...(day?.totals || []).filter(entry => !phoneTotals.some(other => other.id === entry.id))];
  const add = entries => ({ kobo: entries.reduce((total, entry) => total + entry.kobo, 0), count: entries.filter(entry => entry.kind === 'sale').length });
  const today = add(totals.filter(entry => isToday(entry.at)));
  const showShift = shift && (state || isToday(shift.startedAt));
  const thisShift = add(totals.filter(entry => entry.shift === shift?.id));
  const sales = [...unsent.map(saleFromPhone).toReversed(), ...(day?.sales || []).filter(sale => !unsent.some(item => item.sale.id === sale.id))];

  const [task, setTask] = useState('');
  const [correctionSale, setCorrectionSale] = useState(null);
  const [amount, setAmount] = useState('');
  const [cashPart, setCashPart] = useState('');
  const [payment, setPayment] = useState('Cash');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const amountKobo = kobo(amount);
  const cashKobo = kobo(cashPart);
  const say = (text, tone = '') => setNotice({ text, tone });

  const watch = useCallback(failure => {
    if (failure.status === 0) setOnline(false);
    if (failure.status === 401) setSignedOut(true);
  }, []);

  const refresh = useCallback(async () => {
    const started = changes.current;
    try {
      const next = await loadDay(user);
      setOnline(true);
      // A sale was sent while this was loading, so these figures are already old. The next load has them.
      if (started !== changes.current) return;
      setDay(next);
      keepDay(me, next);
    } catch (failure) { watch(failure); }
  }, [user, me, watch]);

  const send = useCallback(async () => {
    if (!waitingSales(me).length) return null;
    const result = await sendSales(me);
    if (result.sent.length) {
      changes.current += 1;
      setDay(previous => {
        if (!previous) return previous;
        const next = result.sent.reduce(addSent, previous);
        keepDay(me, next);
        return next;
      });
    }
    if (result.problem) watch(result.problem);
    else setOnline(true);
    return result;
  }, [me, watch]);

  // Tells IT Admin that this phone is alive and how many sales it still holds.
  const beat = useCallback(() => {
    const count = waitingSales(me).length;
    run('heartbeat', { p_device_label: deviceLabel(), p_queue_count: count }).catch(watch);
  }, [me, watch]);

  const catchUp = useCallback(async () => {
    setNow(Date.now());
    await send();
    await refresh();
    beat();
  }, [send, refresh, beat]);

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {});
    catchUp();
    const offline = () => setOnline(false);
    const visible = () => { if (!document.hidden) catchUp(); };
    window.addEventListener('online', catchUp);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    const fiveMinutes = setInterval(catchUp, 300_000);
    return () => {
      window.removeEventListener('online', catchUp);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
      clearInterval(fiveMinutes);
    };
  }, [catchUp]);
  // Faster checks only while something is waiting: unsent sales, the manager's answer, or a pump.
  const expecting = waiting.length > 0 || state === 'opening_submitted' || held || !outlet;
  useEffect(() => {
    if (!expecting) return undefined;
    const timer = setInterval(async () => {
      if (document.hidden && !waitingSales(me).length) return;
      setNow(Date.now());
      await send();
      await refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [expecting, send, refresh, me]);
  useEffect(() => { setTask(''); setNotice(null); setError(''); }, [view]);
  useEffect(() => { window.scrollTo(0, 0); }, [task]);

  function openTask(name) {
    setNotice(null);
    setError('');
    setPassword('');
    setNow(Date.now());
    setTask(name);
  }

  function typeAmount(event) {
    const next = event.target.value.replace(/,/g, '');
    if (/^\d{0,9}(\.\d{0,2})?$/.test(next)) setAmount(next);
  }

  function newSale() {
    if (!canSell) {
      say(canStart ? 'Start your shift before recording a sale.' : status.title + '. You cannot record a sale yet.', 'wait');
      return;
    }
    setAmount('');
    setCashPart('');
    setPayment('Cash');
    openTask('sale');
  }

  // Ending a shift and signing out need every sale to be with the backend first.
  async function sendEverything(action) {
    await send();
    const left = waitingSales(me).length;
    if (left) throw new Error(plural(left, 'sale') + ' not sent yet. Connect to the internet and send them before you ' + action + '.');
  }

  function recordSale(fields) {
    if (!canSell || !(amountKobo > 0)) throw new Error('Enter an amount greater than zero.');
    // The price could have changed while this form was open.
    const latest = priceAt(day);
    if (latest?.id !== price.id) {
      setNow(Date.now());
      throw new Error('The price changed. Check the amount again.');
    }
    const reference = String(fields.get('reference') || '').trim();
    if (payment !== 'Cash' && !reference) throw new Error('Enter the payment reference.');
    if (payment === 'Split' && !(cashKobo > 0 && cashKobo < amountKobo)) {
      throw new Error('The cash part must be more than zero and less than the sale amount.');
    }
    const other = method => ({ method, amount_kobo: payment === 'Split' ? amountKobo - cashKobo : amountKobo, reference });
    const sale = {
      id: newId().replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'),
      assignment_id: shift.id, price_version_id: price.id,
      quantity: Number((amountKobo / price.kobo).toFixed(6)), total_kobo: amountKobo, captured_at: new Date().toISOString(),
      payments: payment === 'Cash' ? [{ method: 'cash', amount_kobo: amountKobo }]
        : payment === 'Split' ? [{ method: 'cash', amount_kobo: cashKobo }, other(fields.get('rest'))]
          : [other(payment.toLowerCase())],
    };
    if (!(sale.quantity >= 0.001)) throw new Error('This amount is too small to sell.');
    try {
      saveSale(me, sale, { product: outlet.product, unit: outlet.unit, price: price.kobo });
    } catch {
      throw new Error('This phone could not save the sale, so it was NOT recorded. Write it down and tell your manager.');
    }
    setTask('');
    say(money(sale.total_kobo) + ' sale saved.');
    send().then(result => {
      if (!result) return;
      if (waitingSales(me).some(item => item.sale.id === sale.id)) say(money(sale.total_kobo) + ' sale saved on this phone. It will be sent by itself when the network is back.', 'wait');
      else if (!result.sent.some(item => item.sale.id === sale.id)) say('The ' + money(sale.total_kobo) + ' sale was not accepted. See it under Sync and tell your manager.', 'stop');
      else say(money(sale.total_kobo) + ' sale recorded.');
    });
  }

  async function submitTask(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setError('');
    try {
      if (task === 'sale') { recordSale(fields); return; }
      const note = String(fields.get('note') || '').trim();
      if (fields.has('note') && note.length < 3) throw new Error('Write a few words so your manager understands.');
      const meter = Number(fields.get('reading'));
      if (fields.has('reading') && (!Number.isFinite(meter) || meter < 0)) throw new Error('Enter a valid meter reading.');
      const cash = kobo(fields.get('cash') || '');
      let done = '';
      if (task === 'password') {
        if (!passwordIsStrong(password)) throw new Error('Your password must meet every rule in the list.');
        if (password !== fields.get('confirm-password')) throw new Error('The new passwords do not match.');
      }
      if (task === 'close' && meter < shift.opening) throw new Error('The closing reading cannot be lower than your opening reading.');
      if (task === 'close' && !(cash >= 0)) throw new Error('Enter the cash you counted.');
      setBusy(true);

      if (task === 'start') {
        const reply = state === 'assigned' ? await run('submit_opening_reading', { p_assignment_id: shift.id, p_reading: meter })
          : await run('start_my_shift', { p_outlet_id: outlet.id, p_reading: meter });
        const gap = Number(reply.gap);
        done = gap ? 'Sent to your manager. Your reading is ' + reading(Math.abs(gap), outlet.unit) + (gap > 0 ? ' higher' : ' lower') + ' than the last one, so they will check it.'
          : 'Opening reading sent to your manager.';
      } else if (task === 'close') {
        await sendEverything('end your shift');
        await run('submit_close', { p_assignment_id: shift.id, p_closing_reading: meter, p_cash_declared_kobo: cash });
        done = 'Shift ended. Your manager can see it now.';
      } else if (task === 'problem') {
        await send();
        await run('report_outlet_issue', { p_outlet_id: outlet.id, p_note: note });
        done = 'Problem reported. Sales are paused on this pump.';
      } else if (task === 'correction') {
        const right = String(fields.get('right-amount') || '').trim();
        const rightKobo = kobo(right);
        if (right && !(rightKobo >= 0)) throw new Error('Enter the correct amount, or leave it empty.');
        await run('request_sale_correction', { p_sale_id: correctionSale.id, p_reason: note, ...(right && {
          p_quantity: Number((rightKobo / correctionSale.price).toFixed(3)),
          p_payments: { list: rightKobo ? [{ method: correctionSale.methods[0], amount_kobo: rightKobo, reference: correctionSale.reference || null }] : [] },
        }) });
        done = 'Correction request sent to your manager.';
      } else {
        await run('change_my_password', { p_old_password: fields.get('old-password'), p_new_password: password });
        // The backend ends every old login after a change, so log in again with the new password.
        await logIn(user.email, password);
        done = 'Password changed. Your other phones were signed out.';
      }
      await refresh();
      setTask('');
      say(done);
    } catch (failure) {
      if (failure.status !== undefined) watch(failure);
      setError(failure.message);
      // The shift may have changed on the other side, so show the latest.
      if (failure.status === 400) refresh();
    } finally { setBusy(false); }
  }

  async function syncNow() {
    setBusy(true);
    const result = await send();
    const left = waitingSales(me).length;
    setBusy(false);
    beat();
    if (left) say(result?.problem?.message || plural(left, 'sale') + ' could not be sent yet.', 'wait');
    else if (result?.sent.length) { say('All waiting sales have been sent.'); refresh(); }
  }

  async function signOut() {
    setBusy(true);
    try {
      await sendEverything('sign out');
      await run('heartbeat', { p_device_label: deviceLabel(), p_queue_count: 0 }).catch(() => {});
      await logOut();
      window.location.replace('#/login');
    } catch (failure) {
      say(failure.message, 'stop');
      setBusy(false);
    }
  }

  const tab = (key, label, Icon, count) => <a href={'#/sales/' + key} aria-current={view === key ? 'page' : undefined}
    onClick={() => setTask('')}>
    <span className="nav-icon"><Icon aria-hidden="true" />{count > 0 && <b aria-label={count + ' not sent'}>{count}</b>}</span>
    <span>{label}</span>
  </a>;
  const showTask = task && (outlet || task === 'correction' || task === 'password');
  const meterLabel = task === 'start' ? 'Opening' : 'Closing';

  return <div className={'sales-app' + (showTask ? ' in-task' : '')}>
    <aside className="sales-sidebar">
      <Logo />
      <nav className="sales-nav" aria-label="Sales workspace">
        {tab('shift', 'Dashboard', House)}
        {tab('sales', 'Sales', ReceiptText)}
        <button type="button" className={'nav-add' + (canSell ? '' : ' muted')} onClick={newSale} aria-label="New sale">
          <Plus aria-hidden="true" /><span>New sale</span>
        </button>
        {tab('sync', 'Sync', RefreshCw, unsent.length)}
        {tab('profile', 'Profile', UserRound)}
      </nav>
    </aside>

    <main className="sales-main">
      {showTask ? <header className="sales-top task">
        <button type="button" className="form-back" aria-label="Go back" disabled={busy} onClick={() => setTask('')}><ArrowLeft aria-hidden="true" /></button>
        <div><h1>{taskTitles[task]}</h1>
          {task === 'correction' ? <p>{idLabel(correctionSale.id)} · {money(correctionSale.kobo)}</p>
            : task !== 'password' && <p>{outlet.name} · {outlet.product}</p>}
        </div>
      </header> : <header className="sales-top">
        <div className="sales-brand"><Logo /><p>Sales Workspace</p></div>
        <a className="sales-hello" href="#/sales/profile">
          <span><strong>Hello, {user?.full_name.split(' ')[0]}</strong><small>Sales Rep</small></span>
          <img src={photo || defaultAvatar} alt="" />
        </a>
      </header>}

      <div className={'sales-body' + (!showTask && ['shift', 'sales'].includes(view) ? ' wide' : '')}>
      {signedOut ? <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />
        <span>You have been signed out. {waiting.length > 0 && 'Your unsent sales are safe on this phone. '}<a href="#/login">Log in again</a></span></p>
        : !online && <p className="sales-offline"><CloudOff aria-hidden="true" /> {canSell ? 'You are offline. Sales are saved on this phone.' : 'You are offline. Some things may be out of date.'}</p>}

      {showTask ? <form key={task} className="sales-form" onSubmit={submitTask}>
        {task === 'sale' && price && <>
          <div className="amount-card">
            <label htmlFor="sale-amount">Amount</label>
            <div className="amount-line"><b aria-hidden="true">₦</b><input id="sale-amount" type="text" inputMode="decimal" autoComplete="off"
              placeholder="0" value={withCommas(amount)} onChange={typeAmount} autoFocus required
              style={{ width: Math.max(1, amount.length + (withCommas(amount).length - amount.length) * 0.5) + 0.15 + 'ch' }} /></div>
            <div className="amount-result" aria-live="polite">
              <strong>{quantity(amountKobo > 0 ? amountKobo / price.kobo : 0, outlet.unit)}</strong>
              <span>at {money(price.kobo)} per {outlet.unit}</span>
            </div>
          </div>
          <fieldset className="pay-options"><legend>How did they pay?</legend>
            {paymentMethods.map(([method, Icon]) => <label key={method}>
              <input type="radio" name="payment" value={method} checked={payment === method} onChange={() => setPayment(method)} />
              <span><Icon aria-hidden="true" />{method}{payment === method && <i><Check aria-hidden="true" /></i>}</span>
            </label>)}
          </fieldset>
          {payment === 'Split' && <>
            <label>Cash part (₦)
              <input type="number" inputMode="decimal" min=".01" step=".01" value={cashPart}
                onChange={event => setCashPart(event.target.value)} required />
            </label>
            <fieldset className="pay-options two"><legend>How was the other {cashKobo > 0 && cashKobo < amountKobo ? money(amountKobo - cashKobo) : 'part'} paid?</legend>
              {paymentMethods.slice(1, 3).map(([method, Icon], index) => <label key={method}>
                <input type="radio" name="rest" value={method.toLowerCase()} defaultChecked={index === 0} /><span><Icon aria-hidden="true" />{method}</span></label>)}
            </fieldset>
          </>}
          {payment !== 'Cash' && <label>Payment reference<input name="reference" autoComplete="off" required maxLength="100" /></label>}
        </>}

        {(task === 'start' || task === 'close') && <>
          {task === 'close' && <p className="form-fact"><span>Opening reading</span><strong>{reading(shift.opening, outlet.unit)}</strong></p>}
          <label>{meterLabel} meter reading ({outlet.unit})
            <input name="reading" type="number" inputMode="decimal" min="0" step=".001" autoFocus required />
            <small>Copy the number exactly as it shows on the pump.</small>
          </label>
          {task === 'close' && <label>Cash counted (₦)
            <input name="cash" type="number" inputMode="decimal" min="0" max="999999999.99" step=".01" required />
          </label>}
          {task === 'close' && waiting.length > 0 && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />
            {plural(waiting.length, 'sale')} not sent yet. They must be sent before your shift can end.</p>}
        </>}

        {task === 'correction' && <>
          {correctionSale.methods.length === 1 && <label>Correct amount (₦), if the amount is wrong
            <input name="right-amount" type="number" inputMode="decimal" min="0" max="999999999.99" step=".01" />
            <small>Recorded as {money(correctionSale.kobo)}. Enter 0 to cancel the sale. Leave it empty if the amount is right.</small></label>}
          <label>What should be corrected?<textarea name="note" required maxLength="500" rows="4" /></label>
        </>}
        {task === 'problem' && <>
          <label>What is wrong with the pump?<textarea name="note" required maxLength="500" rows="5" autoFocus /></label>
          <p className="sales-notice wait"><CircleAlert aria-hidden="true" />Sales will stop on this pump until your manager responds.</p>
        </>}

        {task === 'password' && <>
          <label>Current password<input name="old-password" type="password" autoComplete="current-password" autoFocus required /></label>
          <label>New password<input name="new-password" type="password" autoComplete="new-password" maxLength="128" required
            aria-describedby="sales-password-rules" value={password} onChange={event => setPassword(event.target.value)} /></label>
          <PasswordRules id="sales-password-rules" value={password} />
          <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" maxLength="128" required /></label>
        </>}

        {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
        <div className="form-actions">
          <button className="sales-btn primary" type="submit" disabled={busy}>{busy ? 'Please wait...' : taskActions[task]}<ArrowRight aria-hidden="true" /></button>
        </div>
      </form> : <>
        <div className="sales-title"><h1>{pageTitles[view]}</h1>
          {day && view === 'shift' && <span className={'sales-badge ' + status.tone}>{status.badge}</span>}
        </div>
        {notice && <p role="status" className={'sales-notice ' + notice.tone}>
          {notice.tone ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}{notice.text}</p>}

        {!day && view === 'shift' && (online ? <p className="sales-empty" role="status">Loading your pump...</p>
          : <StatusCard tone="wait" Icon={CloudOff} title="Connect to the internet once" help="SAZY needs to load your pump and prices first. After that it also works offline." />)}

        {day && view === 'shift' && <div className="shift-grid"><div className="shift-main">
          <StatusCard tone={status.tone} title={status.title} help={status.help}
            Icon={{ go: CircleCheck, stop: CircleAlert, off: Timer }[status.tone] || Clock3} />
          {outlet && <section className="sales-card pump-card">
            <div className="pump-head"><div><p>Your pump</p><h2>{outlet.name}</h2><p>{day.branch} · {outlet.product}</p></div>
              {price && <span className="price-chip">{money(price.kobo)} / {outlet.unit}</span>}</div>
            {shift && <dl>
              {shift.opening !== null && state && <div><dt>Opening reading</dt><dd>{reading(shift.opening, outlet.unit)}</dd></div>}
              {state && <div><dt>Started</dt><dd>{saleTime(shift.startedAt)}</dd></div>}
              {!state && shift.endedAt && <div><dt>Last shift ended</dt><dd>{saleTime(shift.endedAt)}</dd></div>}
              {!state && shiftReview[shift.review] && <div><dt>Last shift</dt><dd>{shiftReview[shift.review]}</dd></div>}
            </dl>}
          </section>}
          {canStart && <button type="button" className="sales-btn primary" onClick={() => openTask('start')}>
            {state ? 'Send opening reading' : 'Start shift'}<ArrowRight aria-hidden="true" /></button>}

          {showShift && <div className="sales-stats">
            <div><ShoppingBag aria-hidden="true" /><strong>{thisShift.count}</strong><span>{state ? 'Sales this shift' : 'Last shift sales'}</span></div>
            <div><TrendingUp aria-hidden="true" /><strong>{money(thisShift.kobo)}</strong><span>{state ? 'Total sold' : 'Last shift total'}</span></div>
          </div>}

          {state === 'opening_verified' && <button type="button" className="sales-btn" onClick={() => openTask('close')}>End shift</button>}
          </div>

          {outlet && <section>
            <div className="card-head"><h2>Recent sales</h2>{sales.length > 0 && <a href="#/sales/sales">View all</a>}</div>
            {sales.length ? <ul className="sales-list">{sales.slice(0, 3).map(sale => <SaleRow key={sale.id} sale={sale} />)}</ul>
              : <p className="sales-empty">Your sales will show here.</p>}
          </section>}

          {outlet && !held && <button type="button" className="sales-link center" onClick={() => openTask('problem')}>Report a problem with this pump</button>}
        </div>}

        {view === 'sales' && <>
          <section className="sales-card today-card"><div><p>Today's total</p><strong>{money(today.kobo)}</strong></div>
            <span>{plural(today.count, 'sale')}</span></section>
          {sales.length ? <ul className="sales-list">{sales.map(sale => <SaleRow key={sale.id} sale={sale}
            onCorrect={selected => { setCorrectionSale(selected); openTask('correction'); }} />)}</ul>
            : <p className="sales-empty">You have not recorded any sales yet.</p>}
        </>}

        {view === 'sync' && <>
          <StatusCard tone={unsent.length ? 'wait' : 'go'} Icon={unsent.length ? Clock3 : CircleCheck}
            title={waiting.length ? plural(waiting.length, 'sale') + ' not sent yet' : unsent.length ? plural(unsent.length, 'sale') + ' not accepted' : 'Everything is sent'}
            help={waiting.length ? 'They are safe on this phone and will be sent by themselves when the network is back.'
              : unsent.length ? 'Show the reason below to your manager. The sale stays on this phone.' : 'Your manager can see all your sales.'} />
          {waiting.length > 0 && <button type="button" className="sales-btn teal" disabled={busy} onClick={syncNow}>{busy ? 'Sending...' : 'Send now'}<RefreshCw aria-hidden="true" /></button>}
          {unsent.length > 0 && <section><div className="card-head"><h2>Saved on this phone</h2></div>
            <ul className="sales-list">{unsent.map(item => <SaleRow key={item.sale.id} sale={saleFromPhone(item)}
              onRetry={id => { retrySale(me, id); syncNow(); }} />)}</ul></section>}
        </>}

        {view === 'profile' && <>
          <section className="sales-card profile-card">
            <img src={photo || defaultAvatar} alt="" />
            <h2>{user?.full_name}</h2><p>Sales Rep</p>
            <ProfilePhotoField className="sales-upload" {...photoControls} />
            <dl><div><dt>Email</dt><dd>{user?.email}</dd></div><div><dt>Branch</dt><dd>{day?.branch}</dd></div>
              <div><dt>Pump</dt><dd>{outlet?.name || 'Not assigned'}</dd></div></dl>
          </section>
          {waiting.length > 0 && <p className="sales-notice wait"><CircleAlert aria-hidden="true" />
            {plural(waiting.length, 'sale')} only on this phone. Send before you sign out.</p>}
          <button type="button" className="sales-btn" disabled={busy} onClick={() => openTask('password')}><KeyRound aria-hidden="true" />Change password</button>
          <button type="button" className="sales-btn quiet" disabled={busy} onClick={signOut}><LogOut aria-hidden="true" />{busy ? 'Please wait...' : 'Sign out'}</button>
        </>}
      </>}
      </div>
    </main>
  </div>;
}