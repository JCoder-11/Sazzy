import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Building2, ChevronDown, ClipboardCheck, Fuel, History, LayoutDashboard, ReceiptText, UserPlus, Users, X } from 'lucide-react';
import { Logo } from '../components/Layout';
import { newId, products, updateWorkspace, useWorkspace } from '../workspace';
import { approvalRequests, auditCsv, branchName, branches, dateTime, initialOwnerPreview, naira, recordDecision, recordInvitation } from './ownerPreview';
import './Owner.css';
import { decideBranchApproval, expectedStock } from '../operations';

const nav = [
  ['overview', 'Overview', LayoutDashboard], ['branches', 'Branches', Building2], ['managers', 'Managers', Users],
  ['approvals', 'Approvals', ClipboardCheck], ['history', 'Audit history', History],
];
const sum = (items, field) => items.reduce((total, item) => total + item[field], 0);
const ownerLink = view => '#/owner/' + view;

export function Owner({ view }) {
  const workspace = useWorkspace();
  const preview = workspace.owner || initialOwnerPreview;
  const [station, setStation] = useState('');
  const [item, setItem] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef(null);

  const overview = view === 'overview';
  const matchesStation = branch => !station || branch === station;
  const scopedBranches = branches.map(branch => branch.id === 'ugbowo' ? {
    ...branch,
    sales: sum(workspace.sales.filter(sale => sale.sync === 'shared'), 'amount') / 100,
    shifts: workspace.shifts.filter(shift => ['active', 'opening-review'].includes(shift.status)).length,
    status: workspace.sales.some(sale => sale.sync === 'queued') ? 'Sync delayed' : 'Up to date',
  } : branch);
  const maximumRevenue = Math.max(1, ...scopedBranches.map(branch => branch.sales));
  const selectedBranches = scopedBranches.filter(branch => matchesStation(branch.id));
  const allRequests = [...(workspace.branchApprovals || []).toReversed(), ...approvalRequests];
  const decisions = { ...preview.decisions, ...Object.fromEntries(allRequests.filter(request => request.decision).map(request => [request.id, request.decision])) };
  const requests = allRequests.filter(request => matchesStation(request.branch));
  const pendingRequests = requests.filter(request => request.kind !== 'outlet' && !decisions[request.id]);
  const resolvedRequests = requests.filter(request => decisions[request.id]);
  const invitations = preview.invitations.filter(invite => matchesStation(invite.branch));
  const outletHistory = workspace.outlets.filter(outlet => outlet.createdAt).map(outlet => ({
    id: 'outlet-' + outlet.id, branch: 'ugbowo', actor: outlet.createdBy, time: outlet.createdAt,
    action: 'Nozzle added: ' + outlet.name, note: outlet.tank + ' · ' + outlet.setupNote,
  }));
  const history = [...preview.audit, ...outletHistory].filter(event => matchesStation(event.branch))
    .sort((first, second) => second.time.localeCompare(first.time));
  const activeRequest = item?.kind === 'approval' ? allRequests.find(request => request.id === item.id) : null;
  const decision = activeRequest ? decisions[activeRequest.id] : null;

  useEffect(() => {
    if (item && !dialog.current.open) dialog.current.showModal();
  }, [item]);

  function open(next) {
    setError('');
    setNotice('');
    setItem(next);
  }

  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const time = new Date().toISOString();
    const audit = { id: newId(), actor: 'Company owner', time };
    const inviting = item.kind === 'invite';

    const outcome = event.nativeEvent.submitter?.value;
    const note = values.get('note');
    try {
      updateWorkspace(data => {
        const current = data.owner || initialOwnerPreview;
        if (!inviting && activeRequest.kind) {
          const changed = decideBranchApproval(data, activeRequest.id, outcome, note, time,
            (workspace, id) => expectedStock(workspace, products.find(product => product.id === id)));
          return { ...changed, owner: { ...current, audit: [
            { ...audit, branch: activeRequest.branch, action: outcome + ': ' + activeRequest.title, note: String(note).trim() },
            ...current.audit,
          ] } };
        }
        const owner = inviting
          ? recordInvitation(current, audit, Object.fromEntries(values))
          : recordDecision(current, audit, activeRequest.id, outcome, note);
        return { ...data, owner };
      });
    } catch (failure) {
      setError(failure.message);
      return;
    }

    setNotice(inviting ? 'Manager invitation saved in the preview. No email was sent.'
      : 'Decision saved to the preview audit history.');
    dialog.current.close();
  }

  function exportHistory() {
    const url = URL.createObjectURL(new Blob(['\uFEFF', auditCsv(history)], { type: 'text/csv;charset=utf-8' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'sazy-owner-audit-preview.csv';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <div className="owner-app">
    <aside className="owner-rail">
      <div className="owner-brand"><Logo /><span>Owner workspace</span></div>
      <nav aria-label="Owner workspace">{nav.map(([key, label, Icon]) => <a href={ownerLink(key)} key={key} aria-current={view === key ? 'page' : undefined}>
        <Icon size={20} aria-hidden="true" /><span>{label}</span></a>)}</nav>
      <div className="owner-rail-foot"><Fuel size={18} aria-hidden="true" /><span>SAZY Oil &amp; Gas</span></div>
    </aside>
    <main className="owner-main">
      <header className="owner-header"><p>COMPANY OPERATIONS</p><span>Frontend preview · Sample data</span></header>
      <div className="owner-heading">
        <div><h1>{overview ? 'Company overview' : nav.find(([key]) => key === view)[1]}</h1>
          <p>{overview ? 'Sales, branch activity and decisions that need your attention.' : 'Company oversight across your stations.'}</p></div>
        <button type="button" className="owner-primary" onClick={() => open({ kind: 'invite' })}><UserPlus size={19} aria-hidden="true" /> Invite manager</button>
      </div>
      <div className="owner-filter">
        <label>Station <span><select value={station} onChange={event => setStation(event.target.value)}><option value="">All branches</option>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><ChevronDown size={15} aria-hidden="true" /></span></label>
        <time dateTime="2026-11-24">24 November 2026</time>
      </div>
      {notice && <p className="owner-notice" role="status">{notice}</p>}
      {overview && <div className="owner-metrics" aria-label="Company metrics">
        {[
          ['Recorded revenue', naira(sum(selectedBranches, 'sales')), ReceiptText, 'Synced sales'],
          ['Branches shown', selectedBranches.length, Building2, selectedBranches.filter(branch => branch.status === 'Sync delayed').length + ' sync delayed'],
          ['Active shifts', sum(selectedBranches, 'shifts'), Users, 'Across selected branches'],
          ['Items to review', pendingRequests.length, ClipboardCheck, 'Owner review queue'],
        ].map(([label, value, Icon, detail]) => <div key={label}><Icon size={20} aria-hidden="true" /><dl><dt>{label}</dt><dd>{value}</dd></dl><p>{detail}</p></div>)}
      </div>}
      <div className={overview ? 'owner-columns' : 'owner-full'}>
        {(overview || view === 'branches') && <section className="owner-card">
          <div className="owner-card-head"><div><h2>Revenue by branch</h2><p>Recorded sales in naira</p></div>
            {overview && <a href={ownerLink('branches')} aria-label="View branches"><ArrowUpRight size={20} aria-hidden="true" /></a>}
          </div>
          <ul className="owner-branches">{selectedBranches.map(branch => <li key={branch.id}>
            <div><strong>{branch.name}</strong><strong>{naira(branch.sales)}</strong></div>
            <div className="owner-track" aria-hidden="true"><div style={{ width: 100 * branch.sales / maximumRevenue + '%' }} /></div>
            <div><span>{branch.location}{branch.id !== 'ugbowo' && ' · Sample figures'}</span><span className={branch.status === 'Sync delayed' ? 'owner-status delayed' : 'owner-status'}>{branch.status}</span></div>
          </li>)}</ul>
          {selectedBranches.some(branch => branch.status === 'Sync delayed') && <p className="owner-footnote">Figures for branches with delayed sync may change after reconnection.</p>}
        </section>}
        {(overview || view === 'approvals') && <section className="owner-card">
          <div className="owner-card-head"><div><h2>Needs your approval</h2><p>Requests from branch managers</p></div>
            {overview && <a href={ownerLink('approvals')} aria-label="View approvals"><ArrowUpRight size={20} aria-hidden="true" /></a>}</div>
          {pendingRequests.length ? <ApprovalList requests={pendingRequests} open={open} /> : <p>No pending requests for the selected branches.</p>}
        </section>}
      </div>
      {view === 'approvals' && resolvedRequests.length > 0 && <section className="owner-card owner-spaced"><h2>Decided requests</h2>
        <ApprovalList requests={resolvedRequests} open={open} decisions={decisions} />
      </section>}
      {(overview || view === 'managers') && <section className="owner-card owner-managers">
        <div className="owner-card-head"><div><h2>Branch managers</h2><p>Assignments and account access</p></div>
          {overview && <a href={ownerLink('managers')}>View managers <ArrowUpRight size={17} aria-hidden="true" /></a>}</div>
        <ul className="owner-manager-list">
          {selectedBranches.map(branch => <ManagerRow key={branch.id} name={branch.manager} branch={branch.id} />)}
          {invitations.map(invite => <ManagerRow key={invite.id} name={invite.name} branch={invite.branch} pending />)}
        </ul>
      </section>}
      {view === 'history' && <section className="owner-card">
        <div className="owner-card-head"><div><h2>Recent activity</h2><p>Who acted, what changed and when</p></div>
          <button type="button" className="owner-quiet" onClick={exportHistory}><ArrowDownToLine size={18} aria-hidden="true" /> Export CSV</button></div>
        <ul className="owner-events">{history.map(event => <li key={event.id}><History size={19} aria-hidden="true" />
          <div><strong>{event.action}</strong><p>{branchName(event.branch)} · {event.actor} · <time dateTime={event.time}>{dateTime(new Date(event.time))}</time></p>
            {event.note && <p>{event.note}</p>}</div></li>)}</ul>
      </section>}
      <dialog className="owner-dialog" ref={dialog} onClose={() => setItem(null)} aria-labelledby="owner-dialog-title">
        {item && <form onSubmit={save}>
          <div className="owner-card-head"><h2 id="owner-dialog-title">{activeRequest ? activeRequest.title : 'Invite branch manager'}</h2>
            <button type="button" className="owner-quiet" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={20} aria-hidden="true" /></button></div>
          {activeRequest ? <>
            <p>{branchName(activeRequest.branch)} · {activeRequest.type}</p><p>{activeRequest.detail}</p>{activeRequest.summary && <p><strong>Requested change:</strong> {activeRequest.summary} · {activeRequest.by}</p>}
            {decision ? <><p><strong>{decision.outcome}</strong> · {dateTime(new Date(decision.time))}</p><p>{decision.note}</p></>
              : <><label>Decision note<textarea name="note" rows="3" required maxLength="500" /></label>
                <p className="owner-footnote">This decision is saved locally for the preview.</p>
                <div className="owner-dialog-actions"><button type="submit" value="Declined" className="owner-quiet">Decline</button>
                  <button type="submit" value="Approved" className="owner-primary">Approve</button></div></>}
          </> : <>
            <label>Full name<input name="name" autoComplete="name" required maxLength="100" /></label>
            <label>Work email<input name="email" type="email" autoComplete="email" required maxLength="254" /></label>
            <label>Assigned branch<select name="branch" defaultValue={station} required><option value="">Choose a branch</option>
              {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            <p>Role · Branch Manager</p>
            <p className="owner-footnote">Creates a local preview record. Email delivery requires the station service.</p>
            <button type="submit" className="owner-primary">Save preview invitation</button>
          </>}
          {error && <p role="alert">{error}</p>}
        </form>}
      </dialog>
    </main>
  </div>;
}

function ApprovalList({ requests, open, decisions }) {
  return <ul className="owner-events">{requests.map(request => <li key={request.id}>
    <ClipboardCheck size={19} aria-hidden="true" /><div><strong>{request.title}</strong>
      <p>{branchName(request.branch)}{decisions && ' · ' + decisions[request.id].outcome}</p></div>
    <button type="button" aria-label={'Open ' + request.title} onClick={() => open({ kind: 'approval', id: request.id })}>
      <ArrowUpRight size={17} aria-hidden="true" /></button>
  </li>)}</ul>;
}

function ManagerRow({ name, branch, pending = false }) {
  return <li>
    <img className="owner-avatar" src="/images/default-avatar.jpg" width="34" height="34" alt="" />
    <div><strong>{name}</strong><p>{branchName(branch)} · Assigned by owner</p></div>
    <span className={pending ? 'owner-status delayed' : 'owner-status'}>{pending ? 'Invite pending' : 'Active'}</span>
  </li>;
}
