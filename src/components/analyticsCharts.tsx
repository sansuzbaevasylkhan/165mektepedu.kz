import { useId } from 'react';

export interface TrendSeries {
  name: string;
  color: string;
  values: (number | null)[];
}

/** Сызықтық/аймақтық график — null мәндер үзіліс ретінде көрсетіледі. */
export function TrendChart({
  labels, series, suffix = '%', max,
}: {
  labels: string[];
  series: TrendSeries[];
  suffix?: string;
  max?: number;
}) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const W = 620;
  const H = 240;
  const P = 34;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v != null);
  const top = Math.max(max ?? 0, 100, ...all);
  const n = Math.max(labels.length, 1);
  const x = (i: number) => (n <= 1 ? P : P + ((W - 2 * P) * i) / (n - 1));
  const y = (v: number) => H - P - ((H - 2 * P) * v) / top;
  const grid = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Динамика графигі">
        <defs>
          {series.map((s, si) => (
            <linearGradient id={`g${gid}-${si}`} key={s.name} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.26" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>
        {grid.map((g) => (
          <g key={g}>
            <line x1={P} x2={W - P} y1={y(top * g)} y2={y(top * g)} className="chart-grid" />
            <text x={P - 8} y={y(top * g) + 4} className="chart-tick" textAnchor="end">{Math.round(top * g)}</text>
          </g>
        ))}
        {labels.map((label, i) => (
          (n <= 8 || i % Math.ceil(n / 8) === 0) && (
            <text key={`${label}-${i}`} x={x(i)} y={H - 10} className="chart-tick" textAnchor="middle">{label}</text>
          )
        ))}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => (v == null ? null : ([x(i), y(Math.min(v, top))] as const)));
          const segments: (readonly [number, number])[][] = [];
          let cur: (readonly [number, number])[] = [];
          pts.forEach((p) => {
            if (p) cur.push(p);
            else if (cur.length) { segments.push(cur); cur = []; }
          });
          if (cur.length) segments.push(cur);
          return (
            <g key={s.name}>
              {segments.map((seg, i) => (
                seg.length > 1 && (
                  <path key={`a${i}`}
                    d={`M ${seg[0][0]} ${H - P} ${seg.map((p) => `L ${p[0]} ${p[1]}`).join(' ')} L ${seg[seg.length - 1][0]} ${H - P} Z`}
                    fill={`url(#g${gid}-${si})`} />
                )
              ))}
              {segments.map((seg, i) => (
                <path key={`l${i}`}
                  d={seg.map((p, j) => `${j === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')}
                  fill="none" stroke={s.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {pts.map((p, i) => (p ? <circle key={i} cx={p[0]} cy={p[1]} r="3" fill={s.color} /> : null))}
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
        <span className="muted small">макс: {Math.round(top)}{suffix}</span>
      </div>
    </div>
  );
}

/** 0..100 пайыз шкаласымен көлденең бағандар. */
export function PercentBars({
  items, suffix = '%', max = 100, color = 'var(--gold)',
}: {
  items: { label: string; value: number | null; hint?: string }[];
  suffix?: string;
  max?: number;
  color?: string;
}) {
  if (!items.length) return <p className="muted small">Дерек жоқ.</p>;
  return (
    <div className="bar-list">
      {items.map((it) => {
        const v = it.value == null ? 0 : Math.max(0, Math.min(max, it.value));
        return (
          <div className="bar-row" key={it.label}>
            <span className="bar-label" title={it.label}>{it.label}</span>
            <span className="bar-track" aria-hidden="true">
              <span className="bar-fill" style={{ width: `${(v / max) * 100}%`, background: color }} />
            </span>
            <b className="bar-value">{it.value == null ? '—' : `${it.value}${suffix}`}</b>
            {it.hint && <span className="muted small bar-hint">{it.hint}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Donut диаграмма + аңыз. */
export function DonutChart({
  items, size = 168,
}: {
  items: { label: string; value: number; color: string }[];
  size?: number;
}) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const r = size / 2 - 10;
  const c = size / 2;
  let angle = -Math.PI / 2;

  if (total <= 0) return <p className="muted small">Дерек жоқ.</p>;

  const arcs = items.map((it) => {
    const a0 = angle;
    const a1 = angle + (it.value / total) * Math.PI * 2;
    angle = a1;
    const x0 = c + r * Math.cos(a0);
    const y0 = c + r * Math.sin(a0);
    const x1 = c + r * Math.cos(a1);
    const y1 = c + r * Math.sin(a1);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return { ...it, d: `M ${c} ${c} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z` };
  });

  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Диаграмма">
        {arcs.map((a) => <path key={a.label} d={a.d} fill={a.color} />)}
        <circle cx={c} cy={c} r={r * 0.58} fill="var(--surface)" />
        <text x={c} y={c - 2} textAnchor="middle" className="donut-total">{total}</text>
        <text x={c} y={c + 16} textAnchor="middle" className="chart-tick">барлығы</text>
      </svg>
      <div className="donut-legend">
        {items.map((it) => (
          <span key={it.label}>
            <i style={{ background: it.color }} />
            {it.label} <b>{it.value}</b>
            <span className="muted small">({Math.round((it.value / total) * 100)}%)</span>
          </span>
        ))}
      </div>
    </div>
  );
}
