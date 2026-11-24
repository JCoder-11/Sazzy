import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from './components/Layout';
import { Landing, AdminTools, HowItWorks } from './pages/PublicPages';
import { Account } from './pages/Account';
import { Sales } from './pages/Sales';
import './style.css';

const publicPages = { '/': Landing, '/admin-tools': AdminTools, '/how-it-works': HowItWorks };
const titles = { '/accept-invite': 'Accept invitation', '/create-password': 'Create password', '/': 'Station operations', '/how-it-works': 'How It Works', '/admin-tools': 'Admin Tools', '/login': 'Log In', '/forgot-password': 'Reset password', '/get-started': 'Get Started' };
const salesViews = new Set(['shift', 'sales', 'sync', 'profile']);
const locationPath = () => window.location.hash.slice(1) || '/';

function App() {
  const [path, setPath] = useState(locationPath);
  useEffect(() => {
    const navigate = () => { setPath(locationPath()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => { document.title = (titles[path] || (path.startsWith('/sales/') ? 'Sales workspace' : 'Page unavailable')) + ' | SAZY'; }, [path]);
  if (['/login', '/get-started', '/forgot-password', '/accept-invite', '/create-password'].includes(path)) return <Account key={path} path={path} />;
  const salesView = path.slice('/sales/'.length);
  if (path.startsWith('/sales/') && salesViews.has(salesView)) return <Sales view={salesView} />;
  const Page = Object.hasOwn(publicPages, path) ? publicPages[path] : null;
  return <div className="site"><Header key={path} path={path} /><main>{Page ? <Page /> : <section><h1>Page unavailable</h1><a href="#/">Return home</a></section>}</main></div>;
}
createRoot(document.getElementById('root')).render(<App />);
