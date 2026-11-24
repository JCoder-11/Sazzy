import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';

export function Logo() {
  return <a href="#/" className="logo" aria-label="SAZY home"><img src="/images/sazy-logo.png" alt="SAZY" /></a>;
}

const navigation = [
  ['For Sales Team', '/'], ['How It Works', '/how-it-works'],
  ['Admin Tools', '/admin-tools'], ['Log In', '/login'], ['Get Started', '/get-started'],
];

export function Header({ path }) {
  const [open, setOpen] = useState(false);
  return <header className="bar"><Logo />
    <button className="menu" aria-controls="navigation" aria-expanded={open}
      aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
      {open ? <X /> : <Menu />}
    </button>
    <nav id="navigation" aria-label="Main navigation" className={open ? 'open' : ''}>
      {navigation.map(([label, url]) => <a key={url} href={'#' + url}
        aria-current={path === url ? 'page' : undefined} onClick={() => setOpen(false)}
        className={url === '/get-started' ? 'btn pink' : ''}>{label}</a>)}
    </nav></header>;
}

export function Features({ items }) {
  return <section className="feature-strip" aria-label="Features">{items.map(([Icon, title, copy]) =>
    <article key={title}><span className="icon"><Icon aria-hidden="true" /></span>
      <div><h2>{title}</h2><p>{copy}</p></div></article>)}</section>;
}
