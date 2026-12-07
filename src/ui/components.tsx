/** Small shared UI atoms used by every page. */
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Card(props: { title: ReactNode; tag?: ReactNode; children: ReactNode; tight?: boolean; right?: ReactNode }) {
  return (
    <div className="card">
      <div className="card-h">
        <h3>{props.title}</h3>
        {props.right}
        {props.tag ? <span className="tag">{props.tag}</span> : null}
      </div>
      <div className={'card-b' + (props.tight ? ' tight' : '')}>{props.children}</div>
    </div>
  );
}

export function Field(props: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>
        {props.label}
        {props.hint ? <span className="unit">{props.hint}</span> : null}
      </label>
      {props.children}
    </div>
  );
}

export function NumberField(props: {
  label: ReactNode;
  unit?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const [text, setText] = useState(String(props.value));
  useEffect(() => {
    setText(formatNum(props.value));
  }, [props.value]);
  const commit = (raw: string) => {
    const v = Number(raw);
    if (!Number.isFinite(v)) {
      setText(formatNum(props.value));
      return;
    }
    let x = v;
    if (props.min !== undefined) x = Math.max(props.min, x);
    if (props.max !== undefined) x = Math.min(props.max, x);
    props.onChange(x);
    setText(formatNum(x));
  };
  return (
    <div className="field">
      <label>
        {props.label}
        {props.unit ? <span className="unit">{props.unit}</span> : null}
      </label>
      <input
        type="number"
        value={text}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
      />
      {props.hint ? <span className="xs faint">{props.hint}</span> : null}
    </div>
  );
}

export function Slider(props: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  marks?: Array<{ at: number; label: string }>;
}) {
  return (
    <div className="field">
      <label>
        {props.label}
        <span className="unit grow" />
        <span className="mono" style={{ color: 'var(--text)' }}>
          {props.format ? props.format(props.value) : formatNum(props.value)}
          {props.unit ? ` ${props.unit}` : ''}
        </span>
      </label>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 0.1}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      {props.marks ? (
        <div className="row xs faint" style={{ justifyContent: 'space-between' }}>
          {props.marks.map((m) => (
            <span key={m.label}>{m.label}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Seg<T extends string>(props: { value: T; options: Array<{ v: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {props.options.map((o) => (
        <button key={o.v} className={props.value === o.v ? 'on' : ''} onClick={() => props.onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pill(props: { tone?: 'ok' | 'warn' | 'bad' | 'none'; children: ReactNode }) {
  return <span className={'pill' + (props.tone && props.tone !== 'none' ? ' ' + props.tone : '')}>{props.children}</span>;
}

export function Stat(props: { value: ReactNode; label: ReactNode; tone?: string }) {
  return (
    <div className="kpi">
      <span className="v" style={props.tone ? { color: props.tone } : undefined}>{props.value}</span>
      <span className="l">{props.label}</span>
    </div>
  );
}

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div className="modal" ref={ref}>
        <div className="modal-h">
          <h3 className="grow">{props.title}</h3>
          <button className="btn ghost icon" onClick={props.onClose} aria-label="关闭">✕</button>
        </div>
        <div className="modal-b">{props.children}</div>
        {props.footer ? <div className="modal-f">{props.footer}</div> : null}
      </div>
    </div>
  );
}

export function formatNum(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  if (Math.abs(v) >= 100) return v.toFixed(1);
  return v.toFixed(2).replace(/\.?0+$/, '') || '0';
}

export function speedTone(v: number): string {
  if (v >= 26) return 'var(--red)';
  if (v >= 20) return 'var(--orange)';
  if (v >= 15) return 'var(--amber)';
  return 'var(--green)';
}

/** Sparkline-ish line chart drawn with SVG, no library. */
export function LineChart(props: {
  points: Array<{ x: number; y: number }>;
  width?: number;
  height?: number;
  yMax?: number;
  xLabel?: string;
  yLabel?: string;
  thresholdLines?: Array<{ y: number; color: string; label: string }>;
  markIndex?: number;
}) {
  const w = props.width ?? 320;
  const h = props.height ?? 150;
  const padL = 36;
  const padR = 10;
  const padT = 10;
  const padB = 24;
  const pts = props.points;
  if (!pts.length) return null;
  const x0 = Math.min(...pts.map((p) => p.x));
  const x1 = Math.max(...pts.map((p) => p.x));
  const y1 = props.yMax ?? Math.max(...pts.map((p) => p.y)) * 1.08;
  const X = (x: number) => padL + ((x - x0) / (x1 - x0 || 1)) * (w - padL - padR);
  const Y = (y: number) => h - padB - (y / (y1 || 1)) * (h - padT - padB);
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const thresh = props.thresholdLines ?? [];
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ height: h }}>
      {thresh.map((t: { y: number; color: string; label: string }) => (
        <g key={t.label}>
          <line x1={padL} x2={w - padR} y1={Y(t.y)} y2={Y(t.y)} stroke={t.color} strokeWidth={1} strokeDasharray="4 3" opacity={0.75} />
          <text x={w - padR - 2} y={Y(t.y) - 3} fill={t.color} fontSize={9} textAnchor="end" fontFamily="monospace">
            {t.label}
          </text>
        </g>
      ))}
      <line x1={padL} x2={w - padR} y1={h - padB} y2={h - padB} stroke="#3a4457" strokeWidth={1} />
      <path d={path} fill="none" stroke="var(--amber)" strokeWidth={2} strokeLinejoin="round" />
      {pts.map((p, i) => (
        <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={props.markIndex === i ? 4 : 2} fill={props.markIndex === i ? '#fff' : 'var(--amber)'} />
      ))}
      {props.markIndex !== undefined && pts[props.markIndex] && (
        <g>
          <line x1={X(pts[props.markIndex].x)} x2={X(pts[props.markIndex].x)} y1={padT} y2={h - padB} stroke="#fff" strokeWidth={1} opacity={0.35} />
          <text x={X(pts[props.markIndex].x)} y={padT + 9} fill="#fff" fontSize={9.5} textAnchor="middle" fontFamily="monospace">
            {formatNum(pts[props.markIndex].x)}
          </text>
        </g>
      )}
      <text x={padL - 6} y={padT + 8} fill="#98a4b8" fontSize={9} textAnchor="end" fontFamily="monospace">
        {formatNum(y1)}
      </text>
      <text x={padL - 6} y={h - padB} fill="#98a4b8" fontSize={9} textAnchor="end" fontFamily="monospace">
        0
      </text>
      <text x={w - padR} y={h - 7} fill="#98a4b8" fontSize={9} textAnchor="end">
        {props.xLabel ?? ''}
      </text>
    </svg>
  );
}

export { };
