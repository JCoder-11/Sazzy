import React, { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Eye, EyeOff } from 'lucide-react';
import { currentUser, logIn, logOut, publicBranches, run, signUp } from '../backend';
import { Logo } from '../components/Layout';
import { PasswordRules, passwordIsStrong } from '../components/PasswordRules';
import './Account.css';

function Card({ title, accent, intro, children }) {
  return <main className="account"><div className="account-brand"><Logo /></div>
    <section className="account-card"><h1>{title} <span>{accent}</span></h1>{intro && <p>{intro}</p>}{children}</section></main>;
}

function PasswordField({ name, label, autoComplete, describedBy, ...input }) {
  const [visible, setVisible] = useState(false);
  return <>
    <label htmlFor={name}>{label}</label>
    <div className="password">
      <input id={name} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required
        aria-describedby={describedBy} {...input} />
      <button type="button" aria-label={visible ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  </>;
}

function NewPasswordFields({ label, password, setPassword, confirm, setConfirm }) {
  const matches = password === confirm;
  return <>
    <PasswordField name="password" label={label} autoComplete="new-password" maxLength="128" describedBy="password-rules"
      value={password} onChange={event => setPassword(event.target.value)} />
    <PasswordRules id="password-rules" value={password} />
    <PasswordField name="confirm-password" label="Confirm password" autoComplete="new-password" maxLength="128" describedBy="password-match"
      value={confirm} onChange={event => setConfirm(event.target.value)} />
    {confirm && <p id="password-match" className={'password-match' + (matches ? ' done' : '')}>
      {matches ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}{matches ? 'Passwords match' : 'Passwords do not match yet'}</p>}
  </>;
}

// Returns what is wrong with a new password, or an empty text.
function passwordProblem(password, confirm, email) {
  if (!passwordIsStrong(password)) return 'Your password must meet every rule in the list.';
  if (password !== confirm) return 'The passwords do not match.';
  return password.toLowerCase() === email ? 'Your password cannot be your email address.' : '';
}

const ErrorText = ({ children }) => children ? <p role="alert" className="notice">{children}</p> : null;
const Submit = ({ busy, label, busyLabel, disabled }) =>
  <button className="btn dark submit" type="submit" disabled={busy || disabled}>{busy ? busyLabel : label}</button>;

function Login({ onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await logIn(fields.get('email'), fields.get('password'));
      onLogin();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <Card title="Welcome" accent="back." intro="Log in to your station workspace.">
    <form onSubmit={submit}>
      <label>Email address<input type="email" name="email" autoComplete="email" placeholder="Enter your email address" required /></label>
      <PasswordField name="password" label="Password" autoComplete="current-password" />
      <a className="forgot" href="#/forgot-password">Forgot password?</a>
      <Submit busy={busy} label="Log In" busyLabel="Logging in..." />
      <ErrorText>{error}</ErrorText>
    </form>
    <p className="account-link">New here? <a href="#/request-access">Sign up</a></p>
  </Card>;
}

function SignUp() {
  const [branches, setBranches] = useState(null);
  const [branchError, setBranchError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(null);

  async function loadBranches() {
    setBranchError('');
    try { setBranches(await publicBranches()); } catch (failure) { setBranchError(failure.message); }
  }
  useEffect(() => { loadBranches(); }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const text = name => String(fields.get(name)).trim();
    const problem = passwordProblem(password, confirm, text('email').toLowerCase());
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      await signUp({ full_name: text('name'), email: text('email'), phone: text('phone'), branch_id: text('branch'), password });
      setWaiting({ name: text('name').split(' ')[0], branch: branches.find(branch => branch.id === text('branch'))?.name });
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  if (waiting) return <Card title="Almost there," accent={waiting.name + '.'}
    intro={'The branch manager at ' + waiting.branch + ' must approve you. After that, log in with your email and the password you created.'}>
    <a className="btn dark submit" href="#/login">Go to Log in</a></Card>;

  return <Card title="Create your" accent="account." intro="Your branch manager must approve you before you can log in.">
    <form onSubmit={submit} onChange={() => setError('')}>
      <label>Full name<input name="name" autoComplete="name" required pattern=".*\S.*" maxLength="100" /></label>
      <label>Email address<input type="email" name="email" autoComplete="email" placeholder="Enter your email address" required /></label>
      <label>Phone number<input type="tel" name="phone" autoComplete="tel" inputMode="tel" placeholder="0803 123 4567" pattern="[+0-9 \-]{7,20}" title="Enter a valid phone number" required /></label>
      <label>Station or branch<select name="branch" required defaultValue="" disabled={!branches?.length}>
        <option value="" disabled>{branches ? branches.length ? 'Choose your branch' : 'No branches yet' : branchError ? 'Branches did not load' : 'Loading branches...'}</option>
        {branches?.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
      {branchError && <p role="alert" className="notice">{branchError} <button type="button" className="account-retry" onClick={loadBranches}>Try again</button></p>}
      <NewPasswordFields label="Create password" password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
      <Submit busy={busy} label="Sign up" busyLabel="Signing up..." disabled={!branches?.length} />
      <ErrorText>{error}</ErrorText>
    </form>
    <p className="account-link">Already have an account? <a href="#/login">Log in</a></p>
  </Card>;
}

function ForgotPassword() {
  return <Card title="Forgot your" accent="password?" intro="SAZY does not send emails. Someone in charge can give you a temporary password.">
    <dl className="account-help">
      <div><dt>Sales rep</dt><dd>Ask your branch manager.</dd></div>
      <div><dt>Branch manager</dt><dd>Ask the owner or IT Admin.</dd></div>
      <div><dt>Owner</dt><dd>Contact SAZY support.</dd></div>
    </dl>
    <ol className="account-steps">
      <li>Get your temporary password by phone or in person.</li>
      <li>Log in with it.</li>
      <li>Choose your own new password.</li>
    </ol>
    <p>After 5 wrong passwords, your account locks for 15 minutes.</p>
    <a className="btn dark submit" href="#/login">Back to Log in</a>
  </Card>;
}

// Shown after logging in with a temporary password. Nothing else opens until this is done.
export function ChooseNewPassword({ onDone, onSignOut }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const { email } = currentUser();
    const old = new FormData(event.currentTarget).get('old-password');
    const problem = passwordProblem(password, confirm, email) || (password === old ? 'Choose a password different from the temporary one.' : '');
    setError(problem);
    if (problem) return;
    setBusy(true);
    let changed = false;
    try {
      await run('change_my_password', { p_old_password: old, p_new_password: password });
      changed = true;
      // The backend ends every old login after a change, so log in again with the new password.
      await logIn(email, password);
      onDone();
    } catch (failure) {
      if (changed || failure.status === 401) { await logOut(); onSignOut(); return; }
      setError(failure.message);
      setBusy(false);
    }
  }

  return <Card title="Choose a new" accent="password." intro="You logged in with a temporary password.">
    <form onSubmit={submit} onChange={() => setError('')}>
      <PasswordField name="old-password" label="Temporary password" autoComplete="current-password" />
      <NewPasswordFields label="New password" password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
      <Submit busy={busy} label="Save password" busyLabel="Saving..." />
      <ErrorText>{error}</ErrorText>
    </form>
    <p className="account-link"><button type="button" className="account-retry" onClick={async () => { await logOut(); onSignOut(); }}>Sign out</button></p>
  </Card>;
}

export function Account({ path, onLogin }) {
  if (path === '/request-access') return <SignUp />;
  if (path === '/forgot-password') return <ForgotPassword />;
  return <Login onLogin={onLogin} />;
}