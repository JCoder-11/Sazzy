import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleAlert, CircleCheck, ClipboardCheck, Fuel, Gauge, KeyRound, PackageCheck, PencilLine, Plus, Smartphone, UserMinus } from 'lucide-react';
import { run } from '../backend';
import { ChangePasswordFields, changePassword } from '../components/ChangePassword';
import { plural, signed, TemporaryPassword, when } from '../components/WorkspaceParts';
import { kobo, money, quantity } from '../workspace';
import { shiftFigures } from './managerData';
import { paymentLabel } from './salesData';

const titles = {
  opening: 'Opening reading', closing: 'Shift end', handover: 'Closing figures', 'close-rep': 'Close shift for rep', payment: 'Confirm payment',
  correction: 'Sale correction', signup: 'New sign-up', problem: 'Pump problem', assign: 'Assign pump', 'new-pump': 'Add a pump', 'new-tank': 'Add a tank',
  stock: 'Record stock', 'stock-change': 'Request stock change', price: 'Request price change', reset: 'Reset password', disable: 'Remove access', password: 'Change password',
};
const hints = {
  assign: 'Choose who works on which pump', 'new-pump': 'You can assign it right away', 'new-tank': 'Pumps draw from a tank', stock: 'Delivery or tank check',
  'stock-change': 'The owner must approve it', price: 'The owner must approve it', password: 'You stay signed in on this phone',
};
// The buttons at the bottom: [value, words, style]. The main button comes first.
const buttons = {
  opening: [['approve', 'Confirm and start shift', 'primary'], ['reject', 'Number is wrong']], handover: [['save', 'Save figures', 'primary']],
  'close-rep': [['save', 'Close shift', 'primary']], payment: [['verified', 'Confirm payment', 'primary'], ['failed', 'Not found']],
  correction: [['approve', 'Approve', 'primary'], ['decline', 'Decline']], signup: [['approve', 'Approve', 'primary'], ['reject', 'Decline']],
  assign: [['save', 'Assign pump', 'primary']], 'new-pump': [['save', 'Add pump', 'primary']], 'new-tank': [['save', 'Add tank', 'primary']],
  stock: [['save', 'Save stock', 'primary']], 'stock-change': [['save', 'Send to owner', 'primary']], price: [['save', 'Send to owner', 'primary']],
  reset: [['save', 'Reset password', 'primary']], disable: [['save', 'Remove access', 'danger-fill']], password: [['save', 'Change password', 'primary']],
};
// A sentence for a figure that should be zero, like a cash difference.
const gapRow = (label, value, text) => [label, value ? signed(value, text) : 'None', value ? 'bad' : 'good'];

const Notice = ({ tone = 'wait', children }) => <p className={'sales-notice ' + tone}>
  {tone === 'go' ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}<span>{children}</span></p>;
const Facts = ({ rows }) => <dl className="sales-card mgr-facts figures">{rows.filter(Boolean).map(([label, value, tone]) =>
  <div key={label} className={tone}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
const NumberField = ({ label, help, ...field }) => <label>{label}<input type="number" inputMode="decimal" min="0" step=".001" required {...field} />{help && <small>{help}</small>}</label>;
const NoteField = ({ label, help, ...field }) => <label>{label}<textarea name="note" rows="3" required minLength="3" maxLength="500" {...field} />{help && <small>{help}</small>}</label>;

// Compares the meter, the sales and the cash. The backend works out every figure.
function ClosingCheck({ shift, figures, waitingPayments }) {
  if (!figures) return <Notice>Checking the figures...</Notice>;
  const { unit } = figures;
  return <>
    {shift.changed && <Notice>A sale in this shift changed after it was approved. Check it again.</Notice>}
    {shift.ownerNote && <Notice tone="stop">The owner sent this back: {shift.ownerNote}</Notice>}
    <Notice tone={figures.clean ? 'go' : 'stop'}>{figures.clean ? 'The meter, sales and cash all match.' : 'Something does not match. Look at the red figures.'}</Notice>
    <Facts rows={[['Opening reading', quantity(figures.opening, unit)], ['Closing reading', quantity(figures.closing, unit)],
      ['Sold by meter', quantity(figures.meter, unit), 'main'], ['Sales recorded', quantity(figures.sold, unit)],
      gapRow('Meter difference', figures.difference, quantity(figures.difference, unit)),
      ['Cash expected', money(figures.cashExpected), 'gap'], ['Cash counted', money(figures.cashCounted)],
      gapRow('Cash difference', figures.cashDifference, money(figures.cashDifference)),
      figures.unconfirmed > 0 && ['Payments not confirmed', figures.unconfirmed, 'bad'],
      figures.flagged > 0 && ['Sales SAZY is not sure about', figures.flagged, 'bad']]} />
    {waitingPayments > 0 ? <Notice>First check {plural(waitingPayments, 'payment')} from this shift in Sales, Payments. Then come back here.</Notice> : <>
      {!figures.clean && <NoteField label="Explain the difference" minLength="5" help="The owner reads this and decides." />}
      <label className="mgr-check"><input type="checkbox" required /><span>I checked the meter and counted the cash</span></label></>}
  </>;
}

export function ManagerPanel({ panel, data, branchId, onOpen, onClose, onDone }) {
  const { kind, item } = panel;
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [figures, setFigures] = useState(null);
  const [temporary, setTemporary] = useState('');
  const [stockKind, setStockKind] = useState('delivery');
  const [tankId, setTankId] = useState(panel.tankId || data.tanks[0]?.id || '');
  const [productId, setProductId] = useState(data.products[0]?.id || '');
  const tank = data.tanks.find(entry => entry.id === tankId);
  const product = data.products.find(entry => entry.id === productId);
  const freePumps = data.pumps.filter(pump => pump.status === 'active' && !pump.repId && !pump.busy && !pump.reported);
  const freePeople = data.people.filter(person => person.role === 'attendant' && person.status === 'active' && !data.pumps.some(pump => pump.repId === person.id));
  const pumpOf = person => data.pumps.find(pump => pump.repId === person.id);
  const waitingPayments = kind === 'closing' ? data.payments.filter(payment => payment.sale?.shiftId === item.shiftId && !payment.failed).length : 0;

  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => {
    if (kind !== 'closing') return;
    let open = true;
    shiftFigures(item.shiftId).then(next => open && setFigures(next), failure => open && setError(failure.message));
    return () => { open = false; };
  }, [kind, item]);

  // Sends one action to the backend and returns the sentence to show after it.
  async function act(fields, choice) {
    const { note } = fields;
    if (kind === 'opening') {
      await run('verify_opening', { p_assignment_id: item.id, p_decision: choice, p_note: null });
      return choice === 'approve' ? item.rep + ' can start selling.' : item.rep + ' must send the reading again.';
    }
    if (kind === 'closing') {
      await run('review_close', { p_shift_id: item.shiftId, p_decision: figures.clean ? 'approve' : 'exception', p_note: note || null });
      return figures.clean ? 'Shift approved.' : 'Sent to the owner to decide.';
    }
    if (kind === 'handover') {
      await run('record_handover_close', { p_assignment_id: item.id, p_closing_reading: Number(fields.reading), p_cash_declared_kobo: kobo(fields.cash) });
      return 'Closing figures saved. The shift is ready to check.';
    }
    if (kind === 'close-rep') {
      await run('close_shift_for_rep', { p_assignment_id: item.id, p_closing_reading: Number(fields.reading), p_cash_declared_kobo: kobo(fields.cash), p_reason: note });
      return 'Shift closed for ' + item.rep + '. It is ready to check.';
    }
    if (kind === 'payment') {
      await run('verify_payment', { p_payment_id: item.id, p_result: choice });
      return choice === 'verified' ? 'Payment confirmed.' : 'Payment marked as not found.';
    }
    if (kind === 'correction') {
      await run('decide_sale_correction', { p_id: item.id, p_decision: choice, p_note: note, p_new_reference: (choice === 'approve' && fields.reference?.trim()) || null });
      return choice === 'approve' ? 'Correction approved.' : 'Correction declined.';
    }
    if (kind === 'signup') {
      await run('review_attendant', { p_user_id: item.id, p_decision: choice, p_note: null });
      return choice === 'approve' ? item.name + ' can now log in. Assign a pump next.' : 'Sign-up declined.';
    }
    if (kind === 'problem') {
      if (choice === 'move' && !fields.replacement) throw new Error('Choose the free pump first.');
      await run('resolve_outlet_issue', { p_fault_id: item.id, p_replacement_outlet_id: choice === 'move' ? fields.replacement : null, p_note: note });
      return choice === 'move' ? item.rep + ' is moved. ' + item.pump + ' stays out of service.' : item.pump + ' is back in service.';
    }
    if (kind === 'pump') {
      if (choice === 'unassign') {
        await run('unassign_attendant', { p_outlet_id: item.id });
        return item.name + ' is free now.';
      }
      await run('clear_outlet_fault', { p_outlet_id: item.id, p_note: note });
      return item.name + ' is back in service.';
    }
    if (kind === 'assign') {
      await run('assign_attendant', { p_outlet_id: fields.pump, p_attendant_id: fields.person });
      return 'Pump assigned.';
    }
    if (kind === 'new-pump') {
      await run('add_outlet', { p_tank_id: tankId, p_name: fields.name, p_pump_number: fields.number, p_meter_type: fields.meter,
        p_first_reading: Number(fields.reading), p_confirmed: true, p_note: null });
      return fields.name.trim() + ' is added. You can assign it now.';
    }
    if (kind === 'new-tank') {
      await run('add_tank', { p_branch_id: branchId, p_product_id: productId, p_label: fields.name,
        p_capacity: fields.capacity ? Number(fields.capacity) : null, p_low_stock_limit: fields.low ? Number(fields.low) : null });
      return fields.name.trim() + ' is added. Record what is inside it with a delivery or a stock change.';
    }
    if (kind === 'stock' && stockKind === 'delivery') {
      const result = await run('post_delivery', { p_tank_id: tankId, p_supplier: fields.supplier.trim() || null, p_delivery_ref: fields.reference,
        p_tanker_reg: fields.truck.trim() || null, p_declared_qty: Number(fields.declared), p_measured_qty: fields.measured ? Number(fields.measured) : null, p_method: null });
      return 'Delivery saved.' + (result.difference > 0 ? ' It was short by ' + quantity(result.difference, tank.unit) + '.' : '')
        + (result.over_capacity ? ' This is more than the tank can hold, so check the numbers.' : '');
    }
    if (kind === 'stock') {
      const result = await run('record_stock_check', { p_tank_id: tankId, p_measured_qty: Number(fields.measured), p_method: null, p_evidence: null });
      return 'Tank check saved. ' + (result.difference ? 'Difference: ' + signed(result.difference, quantity(result.difference, tank.unit)) + '.' : 'It matches.');
    }
    if (kind === 'stock-change') {
      await run('request_stock_adjustment', { p_tank_id: tankId, p_change: Number(fields.change), p_reason: note });
      return 'Stock change sent to the owner.';
    }
    if (kind === 'price') {
      await run('request_price', { p_product_id: productId, p_price_kobo: kobo(fields.price), p_reason: note, p_effective_at: new Date().toISOString() });
      return 'Price change sent to the owner.';
    }
    if (kind === 'disable') {
      await run('disable_user', { p_user_id: item.id, p_reason: note });
      return item.name + ' can no longer log in.';
    }
    await changePassword(fields);
    return 'Your password is changed.';
  }

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const choice = event.nativeEvent.submitter?.value;
    setBusy(true);
    setError('');
    try {
      if (kind === 'reset') setTemporary((await run('reset_staff_password', { p_user_id: item.id, p_reason: fields.note })).temporary_password);
      else onDone(await act(fields, choice));
    } catch (failure) {
      if (failure.status === 401) window.location.replace('#/login');
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  let actions = buttons[kind] || [];
  if (kind === 'closing') actions = figures && !waitingPayments ? [['save', figures.clean ? 'Approve shift' : 'Send to owner', 'primary']] : [];
  if (kind === 'signup' && panel.choice) actions = actions.filter(([value]) => value === panel.choice);
  if (kind === 'problem') actions = [...(freePumps.length ? [['move', 'Move sales rep', 'primary']] : []), ['fixed', 'Pump is fixed']];
  if (kind === 'pump') actions = [...(item.status !== 'active' && !item.reported ? [['fixed', 'Pump is fixed', 'primary']] : []),
    ...(item.repId && !item.busy ? [['unassign', 'Remove ' + item.rep.split(' ')[0] + ' from this pump']] : [])];
  if ((kind === 'new-pump' && !data.tanks.length) || (kind === 'new-tank' && !data.products.length)) actions = [];
  const title = titles[kind] || item?.name;
  const hint = hints[kind] || { person: 'Sales rep', pump: item?.product, correction: item?.rep, signup: data.branch, reset: item?.name, disable: item?.name }[kind]
    || [item?.rep, item?.pump].filter(Boolean).join(' · ');
  const tankField = <label>Tank<select value={tankId} required onChange={event => setTankId(event.target.value)}>
    {data.tanks.map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {entry.product}</option>)}</select></label>;
  const productField = <label>Product<select value={productId} required onChange={event => setProductId(event.target.value)}>
    {data.products.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>;

  return <dialog ref={dialog} className="mgr-dialog" aria-labelledby="mgr-dialog-title" onClose={onClose}
    onCancel={event => { if (busy || temporary) event.preventDefault(); }}>
    <form onSubmit={submit}>
      <header className="sales-top task">
        {!temporary && <button className="form-back" type="button" aria-label="Go back" disabled={busy} onClick={() => dialog.current.close()}><ArrowLeft aria-hidden="true" /></button>}
        <div><h1 id="mgr-dialog-title">{title}</h1><p>{hint}</p></div>
      </header>
      <div className="sales-form">
        {kind === 'opening' && <>
          <Notice>Check this number against the pump meter.</Notice>
          <Facts rows={[['Opening reading', quantity(item.opening, item.unit), 'main'],
            item.before !== null && [item.first ? 'Reading when added' : 'Last closing reading', quantity(item.before, item.unit)],
            item.before !== null && gapRow('Difference', item.opening - item.before, quantity(item.opening - item.before, item.unit))]} />
          <label className="mgr-check"><input type="checkbox" required /><span>I checked the number on the pump</span></label>
        </>}
        {kind === 'closing' && <ClosingCheck shift={item} figures={figures} waitingPayments={waitingPayments} />}
        {['handover', 'close-rep'].includes(kind) && <>
          {kind === 'close-rep' && <Notice>Use this only when {item.rep.split(' ')[0]} cannot end the shift. Sales not sent from their phone will show as a difference.</Notice>}
          <p className="form-fact"><span>Opening reading</span><strong>{quantity(item.opening ?? item.before ?? 0, item.unit)}</strong></p>
          <NumberField label="Closing meter reading" name="reading" min={item.opening ?? item.before ?? 0} />
          <NumberField label="Cash counted (₦)" name="cash" step=".01" />
          {kind === 'close-rep' && <NoteField label="Reason" help="This is saved in the history." />}
        </>}
        {kind === 'payment' && <>
          <Notice>Find this payment in the bank or POS record.</Notice>
          <Facts rows={[['Amount to find', money(item.kobo), 'main'], ['Paid by', item.method], ['Reference', item.reference || 'None'],
            item.sale && ['Full sale amount', money(item.sale.kobo)], item.sale && ['Sold', when(item.sale.at)]]} />
          <label className="mgr-check"><input type="checkbox" required /><span>I found this payment in the record</span></label>
        </>}
        {kind === 'correction' && <>
          <p className="sales-notice wait"><PencilLine aria-hidden="true" /><span>{item.reason}</span></p>
          <Facts rows={[item.sale && ['Recorded', money(item.sale.kobo) + ' · ' + quantity(item.sale.quantity, item.sale.unit)],
            item.kobo !== null && ['Change it to', item.kobo ? money(item.kobo) + ' · ' + quantity(item.quantity, item.sale?.unit || '') : 'Cancel the sale', 'main'],
            item.sale && ['Paid by', paymentLabel(item.sale.methods)], item.sale?.reference && ['Reference', item.sale.reference]]} />
          {item.sale?.methods.some(method => method !== 'cash') && <label>New payment reference (optional)<input name="reference" maxLength="100" />
            <small>If you change it, the payment must be confirmed again.</small></label>}
          <NoteField label="Your note" help="The sales rep can see it." />
        </>}
        {kind === 'signup' && <>
          <Facts rows={[['Name', item.name], item.phone && ['Phone', item.phone], ['Email', item.email], ['Branch', data.branch], ['Signed up', when(item.at)]]} />
          <Notice>{panel.choice === 'reject' ? 'They will not be able to log in.' : 'Only approve someone you know works at this branch.'}</Notice>
        </>}
        {kind === 'problem' && <>
          <Notice tone="stop">{item.note}</Notice>
          {freePumps.length > 0 && <label>Move the sales rep to<select name="replacement" defaultValue=""><option value="">Choose a free pump</option>
            {freePumps.map(pump => <option key={pump.id} value={pump.id}>{pump.name} · {pump.product}</option>)}</select></label>}
          <NoteField label="What did you do?" />
        </>}
        {kind === 'pump' && <>
          <Facts rows={[['Pump number', item.number], ['Tank', item.tank], ['Sales rep', item.rep || 'No one assigned']]} />
          {item.reported && <Notice tone="stop">A problem is reported on this pump. Open the Problems tab to fix it.</Notice>}
          {item.busy && <Notice>A shift is going on here, so you cannot change the sales rep now.</Notice>}
          {item.status !== 'active' && !item.reported && <NoteField label="What was repaired?" />}
          {item.status === 'active' && !item.repId && !item.reported && freePeople.length > 0 &&
            <button type="button" className="sales-btn primary" onClick={() => onOpen({ kind: 'assign', pumpId: item.id })}>Assign a sales rep</button>}
        </>}
        {kind === 'assign' && <>
          <label>Sales rep<select name="person" defaultValue={panel.personId} required>{freePeople.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Pump<select name="pump" defaultValue={panel.pumpId} required>{freePumps.map(pump => <option key={pump.id} value={pump.id}>{pump.name} · {pump.product}</option>)}</select></label>
        </>}
        {kind === 'new-pump' && (data.tanks.length ? <>
          <label>Pump name<input name="name" maxLength="80" placeholder="Pump 06 · Nozzle A" required /></label>
          {tankField}
          <label>Pump number<input name="number" required maxLength="60" autoComplete="off" /><small>The serial number on the pump itself.</small></label>
          <fieldset className="pay-options two"><legend>Meter type</legend>{[['Digital', Smartphone], ['Mechanical', Gauge]].map(([name, Icon], index) =>
            <label key={name}><input type="radio" name="meter" value={name} defaultChecked={index === 0} /><span><Icon aria-hidden="true" />{name}</span></label>)}</fieldset>
          <NumberField label="First meter reading" name="reading" help="The number on the meter now. The first shift is checked against it." />
          <label className="mgr-check"><input type="checkbox" required /><span>I am at the pump and checked the number and tank</span></label>
        </> : <><Notice>Add the tank first. Every pump draws from a tank.</Notice>
          <button type="button" className="sales-btn primary" onClick={() => onOpen({ kind: 'new-tank' })}><Plus aria-hidden="true" />Add tank</button></>)}
        {kind === 'new-tank' && (data.products.length ? <>
          <label>Tank name<input name="name" required minLength="2" maxLength="80" autoComplete="off" placeholder="Tank 1" /></label>
          {productField}
          <NumberField label={'How much it can hold (' + product?.unit + ', optional)'} name="capacity" min=".001" required={false} />
          <NumberField label={'Warn me when stock is at (' + product?.unit + ', optional)'} name="low" required={false} />
        </> : <Notice>There are no products yet. Ask the owner to add petrol, diesel or gas in Branches.</Notice>)}
        {kind === 'stock' && <>
          <fieldset className="pay-options two"><legend>What are you recording?</legend>
            {[['delivery', 'Delivery', PackageCheck], ['check', 'Tank check', ClipboardCheck]].map(([value, label, Icon]) => <label key={value}>
              <input type="radio" name="kind" value={value} checked={stockKind === value} onChange={() => setStockKind(value)} /><span><Icon aria-hidden="true" />{label}</span></label>)}</fieldset>
          {tankField}
          {stockKind === 'delivery' ? <>
            <NumberField label={'Quantity on the waybill (' + tank?.unit + ')'} name="declared" min=".001" />
            <NumberField label={'Quantity you measured (' + tank?.unit + ', optional)'} name="measured" required={false} help="If you leave this empty, the waybill quantity is used." />
            <label>Waybill number<input name="reference" required minLength="2" maxLength="100" autoComplete="off" /></label>
            <label>Supplier (optional)<input name="supplier" maxLength="100" /></label>
            <label>Truck number (optional)<input name="truck" maxLength="30" autoComplete="off" /></label>
          </> : <><p className="form-fact"><span>Should be left now</span><strong>{quantity(tank?.expected || 0, tank?.unit)}</strong></p>
            <NumberField key="check" label={'Quantity in the tank (' + tank?.unit + ')'} name="measured" /></>}
        </>}
        {kind === 'stock-change' && <>
          {tankField}
          <p className="form-fact"><span>Should be left now</span><strong>{quantity(tank?.expected || 0, tank?.unit)}</strong></p>
          <label>Add or remove ({tank?.unit})<input name="change" type="number" required step=".001" /><small>To remove stock, put a minus first, like -50.</small></label>
          <NoteField label="Reason" />
        </>}
        {kind === 'price' && <>
          {productField}
          <p className="form-fact"><span>Price now</span><strong>{product?.price ? money(product.price) + ' / ' + product.unit : 'No price yet'}</strong></p>
          <NumberField label={'New price (₦ per ' + product?.unit + ')'} name="price" min=".01" step=".01" />
          <NoteField label="Reason" />
        </>}
        {kind === 'person' && <>
          <Facts rows={[item.phone && ['Phone', item.phone], ['Email', item.email], ['Pump', pumpOf(item)?.name || 'Not assigned']]} />
          {!pumpOf(item) && freePumps.length > 0 &&
            <button type="button" className="sales-btn" onClick={() => onOpen({ kind: 'assign', personId: item.id })}><Fuel aria-hidden="true" />Assign pump</button>}
          <button type="button" className="sales-btn" onClick={() => onOpen({ kind: 'reset', item })}><KeyRound aria-hidden="true" />Reset password</button>
          <button type="button" className="sales-btn danger" onClick={() => onOpen({ kind: 'disable', item })}><UserMinus aria-hidden="true" />Remove access</button>
        </>}
        {kind === 'reset' && (temporary ? <TemporaryPassword name={item.name} password={temporary} onDone={() => onDone('Password reset for ' + item.name + '.')} /> : <>
          <Notice>Make sure it is really {item.name.split(' ')[0]}. All their phones will be signed out.</Notice>
          <NoteField label="Reason" help="The owner can see every reset." />
        </>)}
        {kind === 'disable' && <>
          <Notice tone="stop">{item.name} will not be able to log in again. If a shift is still going on, close it for them in Shifts.</Notice>
          <NoteField label="Reason" help="This is saved in the history." />
        </>}
        {kind === 'password' && <ChangePasswordFields />}
        {error && <p role="alert" className="sales-notice stop"><CircleAlert aria-hidden="true" />{error}</p>}
      </div>
      {actions.length > 0 && !temporary && <div className={'mgr-submit' + (actions.length > 1 ? ' pair' : '')}>{actions.map(([value, label, style = '']) =>
        <button key={value} className={'sales-btn ' + style} type="submit" value={value} disabled={busy}
          formNoValidate={['opening', 'payment'].includes(kind) && !style}>{busy && style ? 'Please wait...' : label}</button>)}</div>}
    </form>
  </dialog>;
}