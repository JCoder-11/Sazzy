import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Layout';
import { newId, station, updateWorkspace } from '../workspace';

const screens = {
  '/login': ['Welcome', 'back.', 'Log in to your station workspace.', 'Log In'],
  '/request-access': ['Join your', 'station team.', 'Send an access request to your branch manager.', 'Request access'],
  '/accept-invite': ['Join your', 'station team.', 'Your branch manager invited you to Ugbowo Station.'],
  '/create-password': ['Create your', 'password.', 'Set up your SAZY staff account.', 'Create account'],
  '/forgot-password': ['Reset your', 'password.', 'Enter the email address for your station account.', 'Request reset link'],
};

function PasswordField({ name, label, autoComplete }) {
  const [visible, setVisible] = useState(false);
  return <>
    <label htmlFor={name}>{label}</label>
    <div className="password">
      <input id={name} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required />
      <button type="button" aria-label={visible ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  </>;
}

export function Account({ path }) {
  const [message, setMessage] = useState('');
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
      try {
        updateWorkspace(previous => {
          if ([...previous.staff, ...previous.invites, ...previous.requests.filter(request => request.status === 'Pending')]
            .some(person => person.email === email)) return previous;
          return { ...previous, requests: [...previous.requests, { id: newId(), email,
            name: String(fields.get('name')).trim(), station, status: 'Pending', at: new Date().toISOString() }] };
        });
        form.reset();
        setMessage('Request received in the preview. Your branch manager can review it under Staff.');
      } catch {
        setMessage('This browser could not save the request. Please try again.');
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
        {access && <label>Station or branch<select name="station" required defaultValue=""><option value="" disabled>Choose your branch</option><option>{station}</option></select></label>}
        {(login || setup) && <PasswordField name="password" label="Password" autoComplete={setup ? 'new-password' : 'current-password'} />}
        {setup && <PasswordField name="confirm-password" label="Confirm password" autoComplete="new-password" />}
        {login && <a className="forgot" href="#/forgot-password">Forgot password?</a>}
        <button className="btn dark submit" type="submit">{action}</button>
        {message && <p role="status" className="notice">{message}</p>}
      </form>}
      <p className="account-link">{login ? <>Need a staff account? <a href="#/request-access">Request access</a></> : <a href="#/login">Back to Log in</a>}</p>
    </section></main>;
}
