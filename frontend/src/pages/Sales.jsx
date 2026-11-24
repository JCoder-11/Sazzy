import React, { useEffect, useState } from 'react';
import { CalendarDays, Camera, Receipt, RefreshCw, UserRound } from 'lucide-react';
import { Logo } from '../components/Layout';
import './Sales.css';

const staff = { name: 'Ada Okafor', email: 'ada@sazy.example', station: 'Ugbowo Station' };
const outlet = { name: 'Pump 02 · Nozzle A', product: 'Petrol (PMS)' };
const defaultAvatar = '/images/default-avatar.jpg';
const previewPhotoKey = 'sazy-preview-attendant-photo';
const sales = [
  { id: '#S018', quantity: '10.00 L', state: 'Synced' },
  { id: '#S017', quantity: '20.00 L', state: 'Synced', note: 'Payment awaiting review' },
  { id: '#S016', quantity: '5.00 L', state: 'Pending sync' },
];
const tabs = [
  ['shift', 'Shift', CalendarDays],
  ['sales', 'Sales', Receipt],
  ['sync', 'Sync', RefreshCw],
  ['profile', 'Profile', UserRound],
];

export function Sales({ view }) {
  const [photo, setPhoto] = useState(() => {
    try { return localStorage.getItem(previewPhotoKey) || ''; } catch { return ''; }
  });
  const [online, setOnline] = useState(navigator.onLine);
  const [shift, setShift] = useState('active');
  const [task, setTask] = useState('');
  const [quantity, setQuantity] = useState('');
  const [notice, setNotice] = useState('');
  const [photoError, setPhotoError] = useState('');

  useEffect(() => {
    const connection = () => setOnline(navigator.onLine);
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    return () => {
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, []);
  useEffect(() => { setTask(''); setNotice(''); }, [view]);

  function selectPhoto(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Choose a photo under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setPhotoError('The photo could not be opened.');
    reader.onload = () => {
      setPhoto(reader.result);
      try {
        localStorage.setItem(previewPhotoKey, reader.result);
        setPhotoError('');
      } catch {
        setPhotoError('The photo could not be saved in this browser.');
      }
    };
    reader.readAsDataURL(file);
  }

  function submitShift(event) {
    event.preventDefault();
    if (task === 'start') {
      setShift('active');
      setNotice('Sample shift started. The opening reading is awaiting review.');
    } else if (task === 'close') {
      setShift('closed');
      setNotice('Sample shift closed. Manager review requires the station service.');
    } else {
      setNotice('Sample entry complete. Live sales submission requires the station service.');
    }
    setTask('');
  }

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
      {view === 'shift' && <>
        <section className="sales-card"><p>Assigned outlet</p><h2>{outlet.name}</h2><p>{staff.station} · {outlet.product}</p>
          <span className="sales-tag">{shift === 'active' ? 'Shift active' : 'Ready to start'}</span>
        </section>
        {shift === 'active' && <><p className="sales-alert">Opening reading awaiting manager review</p>
          <section className="sales-card"><p>Dispensed this shift</p><strong className="sales-volume">180.00 L</strong></section></>}
        <div className="sales-actions">
          {shift === 'active' ? <>
            <button className="btn pink" onClick={() => { setTask('sale'); setQuantity(''); setNotice(''); }}>New sale</button>
            <button className="btn outline" onClick={() => setTask('close')}>Close shift</button>
          </> : <button className="btn pink" onClick={() => setTask('start')}>Start shift</button>}
        </div>
        {notice && <p role="status">{notice}</p>}
        {task && <form className="sales-card sales-task" onSubmit={submitShift}>
          <h2>{{ sale: 'New sale', start: 'Start shift', close: 'Close shift' }[task]}</h2>
          {task === 'sale' ? <>
            <label>Quantity in litres<input type="number" min=".01" step=".01" value={quantity} onChange={event => setQuantity(event.target.value)} required /></label>
            <p>Transaction amount {new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(Number(quantity) * 950)}</p>
            <label>Payment method<select required name="payment"><option>Cash</option><option>Transfer</option><option>POS</option><option>Split</option></select></label>
          </> : <>
            <label>{task === 'start' ? 'Opening meter reading in litres' : 'Closing meter reading in litres'}<input type="number" min="0" step=".01" required /></label>
            {task === 'close' && <label>Cash counted (₦)<input type="number" min="0" step=".01" required /></label>}
          </>}
          <div className="sales-actions"><button className="btn pink" type="submit">
            {{ sale: 'Submit sale', start: 'Start shift', close: 'Submit for review' }[task]}
          </button><button className="btn outline" type="button" onClick={() => setTask('')}>Cancel</button></div>
        </form>}
      </>}
      {view === 'sales' && <>
        <section className="sales-card"><p>{outlet.product} · This shift</p><strong className="sales-volume">180.00 L</strong><p>Dispensed</p></section>
        <h2 className="sales-subheading">Dispensing history</h2>
        <ul className="sales-list">{sales.map(sale => <li key={sale.id} className="sales-card">
          <div><strong>{sale.id}</strong>{sale.note && <p>{sale.note}</p>}</div>
          <span>{sale.quantity}</span><span className={sale.state === 'Synced' ? 'sales-tag' : 'sales-tag pending'}>{sale.state}</span>
        </li>)}</ul>
      </>}
      {view === 'sync' && <>
        <p className={online ? 'sales-tag' : 'sales-tag pending'}>{online ? 'Online' : 'Offline'}</p>
        <p className="sales-alert">1 sample sale pending sync</p>
        <section className="sales-card"><h2>#S016</h2><p>{outlet.product} · 5.00 L</p></section>
        <p className="sales-help">Queued sales upload automatically on reconnection when the station service is connected.</p>
      </>}
      {view === 'profile' && <section className="sales-card sales-profile">
        <img className="sales-avatar profile" src={photo || defaultAvatar} alt="" />
        <h2>{staff.name}</h2><p>Sales attendant</p>
        <label className="sales-upload"><Camera aria-hidden="true" /> {photo ? 'Change profile photo' : 'Add profile photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPhoto} />
        </label>
        {photoError && <p role="alert">{photoError}</p>}
        <dl><dt>Work email</dt><dd>{staff.email}</dd><dt>Assigned station</dt><dd>{staff.station}</dd></dl>
        <a href="#/forgot-password">Reset password</a>
        <a href="#/login">Sign out of preview</a>
      </section>}
    </main>
  </div>;
}
