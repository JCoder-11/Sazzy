import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from './components/Layout';
import { Landing, AdminTools, HowItWorks } from './pages/PublicPages';
import { Account } from './pages/Account';
import { Sales } from './pages/Sales';
import { Manager, managerViews as managerTabs } from './pages/Manager';
import { Owner } from './pages/Owner';
import { ITAdmin, itViews as itTabs } from './pages/ITAdmin';
import './style.css';

const publicPages = { '/': Landing, '/admin-tools': AdminTools, '/how-it-works': HowItWorks };
const titles = { '/accept-invite': 'Accept invitation', '/create-password': 'Create password', '/': 'Station operations', '/how-it-works': 'How It Works', '/admin-tools': 'Admin Tools', '/login': 'Log In', '/forgot-password': 'Reset password', '/request-access': 'Request access' };
const itViews = new Set(itTabs.map(([view]) => view));
const managerViews = new Set(managerTabs.map(([view]) => view));
const ownerViews = new Set(['overview', 'branches', 'managers', 'approvals', 'history']);
const salesViews = new Set(['shift', 'sales', 'sync', 'profile']);
const locationPath = () => {
  const path = window.location.hash.slice(1) || '/';
  if (path === '/get-started') return '/request-access';
  if (path === '/it-admin/assets') return '/it-admin/devices';
  return path;
};

function App() {
  const [path, setPath] = useState(locationPath);
  useEffect(() => {
    const navigate = () => { setPath(locationPath()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    const title = titles[path] || (path.startsWith('/manager') ? 'Branch Manager'
      : path.startsWith('/sales/') ? 'Sales workspace' : path.startsWith('/owner') ? 'Owner workspace' : 'Page unavailable');
    document.title = (path.startsWith('/it-admin') ? 'IT Admin' : title) + ' | SAZY';
  }, [path]);
  if (['/login', '/request-access', '/forgot-password', '/accept-invite', '/create-password'].includes(path)) return <Account key={path} path={path} />;
  const salesView = path.slice('/sales/'.length);
  if (path.startsWith('/sales/') && salesViews.has(salesView)) return <Sales view={salesView} />;
  if (path === '/manager') return <Manager view="overview" />;
  const managerView = path.slice('/manager/'.length);
  if (path.startsWith('/manager/') && managerViews.has(managerView)) return <Manager view={managerView} />;
  if (path === '/owner') return <Owner view="overview" />;
  const ownerView = path.slice('/owner/'.length);
  if (path.startsWith('/owner/') && ownerViews.has(ownerView)) return <Owner view={ownerView} />;
  if (path === '/it-admin') return <ITAdmin view="health" />;
  const itView = path.slice('/it-admin/'.length);
  if (path.startsWith('/it-admin/') && itViews.has(itView)) return <ITAdmin view={itView} />;
  const Page = Object.hasOwn(publicPages, path) ? publicPages[path] : null;
  return <div className="site"><Header key={path} path={path} /><main>{Page ? <Page /> : <section><h1>Page unavailable</h1><a href="#/">Return home</a></section>}</main></div>;
}
createRoot(document.getElementById('root')).render(<App />);
