import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Layout';
import { newId, station, updateWorkspace } from '../workspace';

const screens = {
  '/login': ['Welcome', 'back.', 'Log in to your station workspace.', 'Log In'],
  '/request-access': ['Create your', 'account.', 'Your branch manager must approve you before you can log in.', 'Sign up'],
  '/accept-invite': ['Join your', 'station team.', 'Your branch manager invited you to Ugbowo Station.'],
  '/create-password': ['Create your', 'password.', 'Set up your SAZY staff account.', 'Create account'],
  '/forgot-password': ['Reset your', 'password.', 'Enter the email address for your station account.', 'Request reset link'],
};

function PasswordField({ name, label, autoComplete, hint }) {
  const isNew = autoComplete === 'new-password';
  const [visible, setVisible] = useState(false);
  return <>
    <label htmlFor={name}>{label}</label>
    <div className="password">
      <input id={name} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required
        minLength={isNew ? 10 : undefined} maxLength={isNew ? 128 : undefined} aria-describedby={hint ? name + '-hint' : undefined} />
      <button type="button" aria-label={visible ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
    {hint && <small id={name + '-hint'}>{hint}</small>}
  </>;
}

export function Account({ path }) {
  const [message, setMessage] = useState('');
  const [waitingName, setWaitingName] = useState('');
  const [title, accent, intro, action] = screens[path];
  const login = path === '/login';
  const access = path === '/request-access';
  const invitation = path === '/accept-invite';
  const setup = path === '/create-password';

  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (access) {
      const fields = new FormData(form);
      const email = String(fields.get('email')).trim().toLowerCase();
      const name = String(fields.get('name')).trim();
      const password = fields.get('password');
      if (password !== fields.get('confirm-password')) {
        setMessage('The passwords do not match.');
        form.elements.namedItem('confirm-password').focus();
        return;
      }
      if (password.toLowerCase() === email) {
        setMessage('Your password cannot be your email address.');
        form.elements.namedItem('password').focus();
        return;
      }
      let used = false;
      // The password is not saved here. The backend will receive it once login is connected.
      try {
        updateWorkspace(previous => {
          if ([...previous.staff, ...previous.invites, ...previous.requests.filter(request => request.status === 'Pending')]
            .some(person => person.email === email)) {
            used = true;
            return previous;
          }
          return { ...previous, requests: [...previous.requests, { id: newId(), email, name,
            phone: String(fields.get('phone')).trim(), station, status: 'Pending', at: new Date().toISOString() }] };
        });
        if (used) setMessage('This email is already in use. Log in, or ask your branch manager.');
        else setWaitingName(name.split(' ')[0]);
      } catch {
        setMessage('This browser could not save your sign-up. Please try again.');
      }
      return;
    }
    if (setup) {
      const values = new FormData(form);
      if (values.get('password') !== values.get('confirm-password')) {
        setMessage('Passwords must match.');
        form.elements.namedItem('confirm-password').focus();
        return;
      }
      form.reset();
      setMessage('Password matched. Account creation requires the authentication service.');
      return;
    }
    setMessage(login ? 'Staff sign-in requires the authentication service.' : 'Password resets require the authentication service.');
  }

  if (waitingName) return <main className="account"><div className="account-brand"><Logo /></div>
    <section className="account-card" role="status"><h1>Almost there, <span>{waitingName}.</span></h1>
      <p>Your branch manager at {station} must approve you. After that, log in with your email and the password you created.</p>
      <a className="btn dark submit" href="#/login">Go to Log in</a>
    </section></main>;

  return <main className="account"><div className="account-brand"><Logo /></div>
    <section className="account-card"><h1>{title} <span>{accent}</span></h1><p>{intro}</p>
      {invitation && <div className="account-invitation">
        <img src="/images/default-avatar.jpg" alt="" width="64" height="64" />
        <strong>Ada Okafor</strong>
        <dl className="invite-details"><dt>Work email</dt><dd>ada@sazy.example</dd>
          <dt>Assigned station</dt><dd>Ugbowo Station</dd></dl>
        <a className="btn dark submit" href="#/create-password">Continue</a>
      </div>}
      {action && <form onSubmit={submit}>
        {access && <label>Full name<input name="name" autoComplete="name" required pattern=".*\S.*" maxLength="100" /></label>}
        {!setup && <label>Email address<input type="email" name="email" autoComplete="email" placeholder="Enter your email address" required /></label>}
        {access && <label>Phone number<input type="tel" name="phone" autoComplete="tel" inputMode="tel" placeholder="0803 123 4567" pattern="[+0-9 \-]{7,20}" title="Enter a valid phone number" required /></label>}
        {access && <label>Station or branch<select name="station" required defaultValue=""><option value="" disabled>Choose your branch</option><option>{station}</option></select></label>}
        {login && <PasswordField name="password" label="Password" autoComplete="current-password" />}
        {(access || setup) && <PasswordField name="password" label="Create password" autoComplete="new-password" hint="Use at least 10 characters." />}
        {(access || setup) && <PasswordField name="confirm-password" label="Confirm password" autoComplete="new-password" />}
        {login && <a className="forgot" href="#/forgot-password">Forgot password?</a>}
        <button className="btn dark submit" type="submit">{action}</button>
        {message && <p role="status" className="notice">{message}</p>}
      </form>}
      <p className="account-link">{login ? <>New here? <a href="#/request-access">Sign up</a></> : <>Already have an account? <a href="#/login">Log in</a></>}</p>
    </section></main>;
}