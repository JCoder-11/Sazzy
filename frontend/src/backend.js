// Talks to the SAZY backend. Any page can use this.
// On your own computer (npm run dev) it uses localhost. The live website uses the live backend.
const url = (import.meta.env.VITE_API_URL
  || (import.meta.env.DEV ? 'http://localhost:3000' : 'https://sazzy-lac.vercel.app')).replace(/\/+$/, '');
const key = 'sazy-session';
let accessToken = '';
let refreshing = null;
let sessionEnded = null;

export class BackendError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function saved() {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(session) {
  accessToken = session?.access_token || '';
  try {
    if (session) localStorage.setItem(key, JSON.stringify({ refresh_token: session.refresh_token, user: session.user }));
    else localStorage.removeItem(key);
  } catch { /* the browser blocks storage: the login lasts until the page closes */ }
}

async function send(method, path, body) {
  let response;
  try {
    response = await fetch(url + path, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(accessToken && { Authorization: 'Bearer ' + accessToken }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new BackendError(0, 'Cannot reach SAZY. Check your internet and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(response.status, data.error || 'Something went wrong. Please try again.');
  return data;
}

// The login lasts 15 minutes at a time. This renews it once, even if several requests ask together.
function renew() {
  refreshing ||= (async () => {
    const session = saved();
    if (!session?.refresh_token) throw new BackendError(401, 'Please log in.');
    accessToken = '';
    try {
      save(await send('POST', '/auth/refresh', { refresh_token: session.refresh_token }));
    } catch (error) {
      if (error.status === 401) {
        await sessionEnded?.(session).catch(() => {});
        save(null);
      }
      throw error;
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function request(method, path, body) {
  if (!accessToken) await renew();
  try {
    return await send(method, path, body);
  } catch (error) {
    if (error.status !== 401) throw error;
    await renew();
    return send(method, path, body);
  }
}

export const currentUser = () => saved()?.user || null;

export async function logIn(email, password) {
  save(null);
  const session = await send('POST', '/auth/login', { email, password });
  save(session);
  return session.user;
}

export async function logOut() {
  const session = saved();
  save(null);
  if (session?.refresh_token) await send('POST', '/auth/logout', { refresh_token: session.refresh_token }).catch(() => {});
}

// Sign-up needs no login. The branch manager must approve the person before they can log in.
export const publicBranches = () => send('GET', '/public/branches');
export const signUp = details => send('POST', '/auth/register-attendant', details);

// Runs when the backend refuses a saved login, for example after an account is disabled.
export const onSessionEnd = action => { sessionEnded = action; };
// A disabled sales rep can still hand in unsent sales. The owner decides what happens to them.
export const sendHeldSales = async (refreshToken, sales) =>
  (await send('POST', '/auth/held-sales', { refresh_token: refreshToken, sales })).results;

// Runs a backend action, for example run('it_unlock', { p_user_id: id, p_reason: 'Called me' })
export const run = async (name, details = {}) => (await request('POST', '/rpc/' + name, details)).result;

// Reads records, for example read('error_log', { order: 'created_at.desc', limit: 50 })
export const read = (name, filters = {}) => request('GET', '/data/' + name + '?' + new URLSearchParams(filters));