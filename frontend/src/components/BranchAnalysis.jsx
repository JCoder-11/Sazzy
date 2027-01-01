import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import './BranchAnalysis.css';

// Each branch keeps its own colour, even when other branches are hidden. The order was tested for colour-blind readers.
const colours = ['#d50064', '#00a0a0', '#4a3aa7', '#eda100', '#2a78d6', '#eb6834'];
const height = 210;
const top = 12;
const bottom = 8;
const left = 42;
const right = 20;
// Percentages stay at 0 when there is nothing to compare with.
const percent = (part, whole) => whole ? part / whole * 100 : 0;
const full = value => '₦' + Math.round(value).toLocaleString('en-NG');
const short = value => value ? '₦' + Number((value / 1e6).toFixed(2)) + 'm' : '₦0';
const add = values => values.reduce((total, value) => total + value, 0);

function niceStep(highest) {
  const rough = highest / 4 || 1;
  const unit = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map(factor => factor * unit).find(step => step >= rough);
}

// periods: [{ key, label, unit: 'day' | 'month', points: [{ label, name, running }], sales: { branchId: [naira, one per point] } }]
export function BranchAnalysis({ periods, branches, note }) {
  const [periodKey, setPeriodKey] = useState(periods[1].key);
  const [hidden, setHidden] = useState([]);
  const [picked, setPicked] = useState(null);
  const [width, setWidth] = useState(320);
  const plot = useRef(null);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watcher.observe(plot.current);
    return () => watcher.disconnect();
  }, []);

  const period = periods.find(entry => entry.key === periodKey);
  const { points, unit } = period;
  const last = points.length - 1;
  const active = picked ?? last;
  const lines = branches.map((branch, index) => ({ ...branch, short: branch.name.replace(' Station', ''),
    colour: colours[index] || '#667080', sales: period.sales[branch.id] }));
  const shown = lines.filter(line => !hidden.includes(line.id));
  const totals = points.map((_, index) => add(shown.map(line => line.sales[index])));
  const grandTotal = add(totals);
  // The average starts from the first sale, and leaves out the day or month still going on.
  const started = totals.findIndex(value => value !== 0);
  const finished = totals.filter((_, index) => started >= 0 && index >= started && !points[index].running);
  const bestPoint = totals.indexOf(Math.max(...totals));
  const ranking = shown.map(line => ({ ...line, total: add(line.sales) })).toSorted((one, two) => two.total - one.total);

  const highest = Math.max(400000, ...shown.flatMap(line => line.sales));
  const step = niceStep(highest);
  const ceiling = Math.ceil(highest / step) * step;
  const gap = (width - left - right) / Math.max(1, last);
  const x = index => left + index * gap;
  const y = value => top + (height - top - bottom) * (1 - value / ceiling);
  const change = active > 0 && !points[active].running && totals[active - 1] ? Math.round((totals[active] - totals[active - 1]) / totals[active - 1] * 100) : null;
  const ranked = shown.toSorted((one, two) => two.sales[active] - one.sales[active]);
  const ticks = points.map((_, index) => index).filter(index => unit === 'month' || index === 0 || (index + 1) % 5 === 0);

  function toggle(id) {
    if (hidden.includes(id)) setHidden(hidden.filter(entry => entry !== id));
    else if (shown.length > 1) setHidden([...hidden, id]);
  }

  function pickNearest(event) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setPicked(Math.min(last, Math.max(0, Math.round((position - left) / gap))));
  }

  return <>
    <div className="mgr-chips" role="group" aria-label="Period">{periods.map(entry => <button key={entry.key} type="button"
      aria-pressed={entry.key === periodKey} onClick={() => { setPeriodKey(entry.key); setPicked(null); }}>{entry.label}</button>)}</div>
    <div className="chart-branches" role="group" aria-label="Branches to compare">
      <button type="button" aria-pressed={!hidden.length} onClick={() => setHidden([])}>All branches</button>
      {lines.map(line => <button key={line.id} type="button" aria-pressed={!hidden.includes(line.id)} onClick={() => toggle(line.id)}>
        <i style={{ background: line.colour }}>{!hidden.includes(line.id) && <Check aria-hidden="true" />}</i>{line.short}</button>)}
    </div>

    <dl className="analysis-stats">
      <div><dt>Total sales</dt><dd>{full(grandTotal)}</dd></div>
      <div><dt>Average per {unit}</dt><dd>{finished.length ? full(add(finished) / finished.length) : 'Not yet'}</dd></div>
      <div><dt>Best branch</dt><dd>{grandTotal ? ranking[0].short : 'None yet'}</dd></div>
      <div><dt>Best {unit}</dt><dd>{grandTotal ? points[bestPoint].name.replace(/ \d{4}$/, '') : 'None yet'}</dd></div>
    </dl>

    <section className="sales-card chart-card">
      <h2>{unit === 'day' ? 'Sales per day' : 'Sales per month'}</h2>
      <div className="chart-plot" ref={plot} onPointerMove={pickNearest} onPointerDown={pickNearest}>
        <svg width={width} height={height} role="img" aria-label={'Sales per ' + unit + ' for ' + shown.map(line => line.name).join(', ')}>
          {Array.from({ length: Math.round(ceiling / step) + 1 }, (_, index) => index * step).map(value => <g key={value}>
            <line className={value ? 'grid' : 'grid base'} x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
            <text x={left - 7} y={y(value)} textAnchor="end" dominantBaseline="middle">{short(value)}</text></g>)}
          <line className="picked" x1={x(active)} x2={x(active)} y1={top} y2={height - bottom} />
          {shown.map(line => <polyline key={line.id} stroke={line.colour} points={line.sales.map((value, index) => x(index) + ',' + y(value)).join(' ')} />)}
          {shown.map(line => <circle key={line.id} cx={x(active)} cy={y(line.sales[active])} r="5" fill={line.colour} />)}
        </svg>
      </div>
      <div className="chart-months">{ticks.map(index => <button key={index} type="button" aria-label={points[index].name} aria-pressed={active === index}
        style={{ left: x(index), width: Math.min(unit === 'day' ? 32 : gap, 56) }} onClick={() => setPicked(index)}>
        {unit === 'month' && gap < 32 ? points[index].label[0] : points[index].label}</button>)}</div>

      <div className="chart-figures">
        <div className="chart-pick">
          <button type="button" aria-label={'Previous ' + unit} disabled={active === 0} onClick={() => setPicked(active - 1)}><ChevronLeft aria-hidden="true" /></button>
          <div className="chart-total" aria-live="polite"><span>{points[active].name}{points[active].running && ' so far'}</span><strong>{full(totals[active])}</strong>
            {change !== null && <em className={change >= 0 ? 'trend up' : 'trend'}>{(change > 0 ? '+' : '') + change}% vs {points[active - 1].name.replace(/ \d{4}$/, '')}</em>}</div>
          <button type="button" aria-label={'Next ' + unit} disabled={active === last} onClick={() => setPicked(active + 1)}><ChevronRight aria-hidden="true" /></button>
        </div>
        <ul>{ranked.map(line => <li key={line.id}><i style={{ background: line.colour }} /><span>{line.name}</span><strong>{full(line.sales[active])}</strong></li>)}</ul>
      </div>
    </section>

    <section className="sales-card"><h2>Branch ranking</h2><p className="analysis-hint">Total for {period.phrase}</p>
      <ol className="branch-ranking">{ranking.map((line, index) => <li key={line.id}>
        <div><span>{index + 1}. {line.name}</span><strong>{full(line.total)}</strong></div>
        <div className="sales-track" aria-hidden="true"><i style={{ width: percent(line.total, ranking[0].total) + '%', background: line.colour }} /></div>
        <small>{Math.round(percent(line.total, grandTotal))}% of these sales</small></li>)}</ol></section>

    <details className="sales-card chart-details"><summary>See all figures</summary>
      <div className="chart-table"><table><thead><tr><th scope="col">{unit === 'day' ? 'Day' : 'Month'}</th>{shown.map(line => <th key={line.id} scope="col">{line.short}</th>)}</tr></thead>
        <tbody>{points.map((point, index) => <tr key={point.name}><th scope="row">{point.label}</th>
          {shown.map(line => <td key={line.id}>{full(line.sales[index])}</td>)}</tr>).toReversed()}</tbody></table></div></details>
    {note && <small className="chart-note">{note}</small>}
  </>;
}