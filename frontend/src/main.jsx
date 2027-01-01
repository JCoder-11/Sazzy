import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { currentUser, logOut, read } from './backend';
import { Header } from './components/Layout';
import { Landing, AdminTools, HowItWorks } from './pages/PublicPages';
import { Account, ChooseNewPassword } from './pages/Account';
import { Sales } from './pages/Sales';
import { Manager, managerViews } from './pages/Manager';
import { Owner, ownerViews } from './pages/Owner';
import { ITAdmin, itViews } from './pages/ITAdmin';
import './style.css';

const publicPages = { '/': Landing, '/admin-tools': AdminTools, '/how-it-works': HowItWorks };
const accountPages = { '/login': 'Log In', '/request-access': 'Sign up', '/forgot-password': 'Forgot password' };
const titles = { ...accountPages, '/': 'Station operations', '/how-it-works': 'How It Works', '/admin-tools': 'Admin Tools' };
const keys = views => views.map(([view]) => view);

// Each role opens only its own workspace. The first view is the one shown after login.
const workspaces = {
  sales: { role: 'attendant', title: 'Sales workspace', Page: Sales, views: ['shift', 'sales', 'sync', 'profile'] },
  manager: { role: 'manager', title: 'Branch Manager', Page: Manager, views: keys(managerViews) },
  owner: { role: 'owner', title: 'Owner workspace', Page: Owner, views: keys(ownerViews) },
  'it-admin': { role: 'it_admin', title: 'IT Admin', Page: ITAdmin, views: keys(itViews) },
};
// These still show sample data. Remove a name here once that page uses the backend.
const samplePages = ['sales', 'manager', 'owner'];
// Lets you open pages without logging in while designing. It never works on the live website.
const openPages = import.meta.env.DEV && import.meta.env.VITE_OPEN_PAGES === 'true';

const homeOf = user => {
  const found = Object.entries(workspaces).find(([, workspace]) => workspace.role === user?.role);
  return found ? '/' + found[0] + '/' + found[1].views[0] : '/login';
};
const clean = hash => {
  const path = hash.replace(/^#/, '') || '/';
  return ['/get-started', '/accept-invite', '/create-password'].includes(path) ? '/request-access' : path;
};
const workspaceOf = path => {
  const key = path.split('/')[1];
  return Object.hasOwn(workspaces, key) ? key : '';
};
const go = path => window.location.replace('#' + path);

function App() {
  const [path, setPath] = useState(() => clean(window.location.hash));
  const [, refresh] = useState(0);
  const user = currentUser();
  const key = workspaceOf(path);
  const workspace = workspaces[key];
  const view = workspace && (path.split('/')[2] || workspace.views[0]);

  // IT Admin has its own login page, so it is not redirected here.
  let redirect = '';
  if (path === '/login' && user && homeOf(user) !== '/login') redirect = homeOf(user);
  else if (workspace && key !== 'it-admin' && !openPages && user?.role !== workspace.role) redirect = homeOf(user);

  useEffect(() => {
    const navigate = event => {
      const next = clean(window.location.hash);
      // "Sign out" in a workspace is a link to the login page.
      if (next === '/login' && workspaceOf(clean(new URL(event.oldURL).hash)) && currentUser()) logOut();
      setPath(next);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    // Opening the app while logged in goes straight to work.
    if (clean(window.location.hash) === '/' && currentUser()) go(homeOf(currentUser()));
    // Ask the backend if this login is still allowed. Without internet, the saved login is kept.
    if (currentUser()) read('profiles', { user_id: currentUser().user_id, fields: 'user_id' }).catch(() => {}).finally(() => refresh(count => count + 1));
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => { if (redirect) go(redirect); }, [redirect]);
  useEffect(() => { document.title = (workspace?.title || titles[path] || 'Page unavailable') + ' | SAZY'; }, [path, workspace]);

  if (redirect) return null;
  if (Object.hasOwn(accountPages, path)) return <Account key={path} path={path} onLogin={() => go(homeOf(currentUser()))} />;
  if (workspace?.views.includes(view)) {
    if (key !== 'it-admin' && !openPages && user.must_change_password) {
      return <ChooseNewPassword onDone={() => refresh(count => count + 1)} onSignOut={() => go('/login')} />;
    }
    return <>{samplePages.includes(key) && <p className="sample-banner">Sample data. Do not record real sales here yet.</p>}<workspace.Page view={view} /></>;
  }
  const Page = Object.hasOwn(publicPages, path) ? publicPages[path] : null;
  return <div className="site"><Header key={path} path={path} /><main>{Page ? <Page /> : <section><h1>Page unavailable</h1><a href="#/">Return home</a></section>}</main></div>;
}
createRoot(document.getElementById('root')).render(<App />);