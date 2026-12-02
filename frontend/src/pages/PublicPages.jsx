import React from 'react';
import { Fuel, ChartNoAxesCombined, Users, ClipboardCheck, Warehouse, Network, Handshake } from 'lucide-react';
import { Features } from '../components/Layout';

const homeFeatures = [
  [Fuel, 'Log With Ease', 'Record pump readings and fuel sales in a few taps.'],
  [ChartNoAxesCombined, 'See The Full Picture', 'See sales, stock and shift activity in one view.'],
  [Users, 'One Team, One Rhythm', 'Keep attendants, managers and owners on the same page.'],
];
const adminFeatures = [
  [ClipboardCheck, 'Review handovers', 'See shift handovers and stay aligned across teams.'],
  [Warehouse, 'Track fuel stock', 'Keep an eye on fuel stock across your branch.'],
  [Network, 'Compare branch activity', 'Get a clear view of station activity across your branches.'],
];
const steps = [
  [ClipboardCheck, 'Open your shift', 'Start a new shift and capture opening meter readings.'],
  [Fuel, 'Record fuel sales', 'Log each pump sale in a few taps.'],
  [Handshake, 'Close and reconcile', 'Capture closing readings, review your shift summary and hand over.'],
];

export function Landing() {
  return <><section className="hero"><div className="copy">
    <p className="eyebrow">Station &amp; shift operations, simplified</p>
    <h1 className="home-title">FUEL FASTER<span>TRACK EVERY LITRE</span></h1>
    <p>A mobile and web workspace for attendants, branch managers, and owners to log shifts, record sales, and manage stock across branches.</p>
    <div className="actions"><a className="btn dark" href="#/login">Log In</a><a className="btn outline" href="#/sales/shift">Preview sales workspace</a></div>
  </div><img className="art" src="/images/station-phone.webp" alt="SAZY mobile sales screen at the station" /></section>
    <Features items={homeFeatures} /></>;
}

export function AdminTools() {
  return <><section className="hero"><div className="copy">
    <h1>A clearer view of <span>every shift.</span></h1>
    <p>Tools for branch managers to review handovers, track stock and oversee station activity.</p>
    <div className="actions"><a href="#/login" className="btn dark">Staff Log In</a><a href="#/manager/overview" className="btn outline">Preview manager dashboard</a><a href="#/owner/overview" className="btn outline">Preview owner dashboard</a><a href="#/it-admin/health" className="btn outline">Preview IT Admin dashboard</a></div>
  </div><img className="art" src="/images/station-manager.webp" alt="Station manager reviewing a shift on her tablet" /></section>
    <Features items={adminFeatures} /></>;
}

export function HowItWorks() {
  return <section className="hero guide"><div className="copy"><p className="eyebrow">How it works</p>
    <h1>From pump to <span>handover.</span></h1>
    <ol className="steps">{steps.map(([Icon, title, detail], index) =>
      <li key={title}><span className="icon"><Icon aria-hidden="true" /><b aria-hidden="true">{index + 1}</b></span>
        <div><h2>{title}</h2><p>{detail}</p></div></li>)}</ol>
  </div><img className="art" src="/images/shift-logbook.webp" alt="Open SAZY shift logbook, pen and meter receipt" /></section>;
}
