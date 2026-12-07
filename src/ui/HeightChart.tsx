/**
 * Height–ground-wind chart. This is the deliverable the user cares most about,
 * so it gets its own component: a smooth curve, the hover-height cursor, the
 * measured-NASA band, and threshold bands.
 */
export function HeightChart(props: {
  points: Array<{ h: number; v: number; vw: number }>;
  hoverHeight: number;
  radius: number;
}) {
  const w = 336;
  const h = 176;
  const padL = 34;
  const padR = 10;
  const padT = 12;
  const padB = 24;
  const maxV = Math.max(...props.points.map((p) => p.vw), 30) * 1.06;
  const maxH = Math.max(...props.points.map((p) => p.h), props.hoverHeight);
  const X = (x: number) => padL + (x / (maxH || 1)) * (w - padL - padR);
  const Y = (y: number) => h - padB - (y / (maxV || 1)) * (h - padT - padB);
  const line = (key: 'v' | 'vw') =>
    props.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${X(p.h).toFixed(1)},${Y(p[key]).toFixed(1)}`).join(' ');

  const peakIdx = props.points.reduce((b, p, i) => (p.v > props.points[b].v ? i : b), 0);
  const gridY = [0, 15, 20, 26, maxV];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" style={{ display: 'block' }}>
      {gridY.map((g) => (
        <g key={g}>
          <line x1={padL} x2={w - padR} y1={Y(g)} y2={Y(g)} stroke="#2a3242" strokeWidth={1} />
          <text x={padL - 5} y={Y(g) + 3.5} fill="#697689" fontSize={8.5} fontFamily="monospace" textAnchor="end">
            {g.toFixed(0)}
          </text>
        </g>
      ))}
      {/* threshold bands */}
      <rect x={padL} y={Y(maxV)} width={w - padL - padR} height={Math.max(0, Y(26) - Y(maxV))} fill="rgba(239,68,68,0.07)" />
      <rect x={padL} y={Y(26)} width={w - padL - padR} height={Math.max(0, Y(20) - Y(26))} fill="rgba(240,138,60,0.07)" />
      <rect x={padL} y={Y(20)} width={w - padL - padR} height={Math.max(0, Y(15) - Y(20))} fill="rgba(245,197,66,0.06)" />
      {[15, 20, 26].map((t) => (
        <g key={t}>
          <line x1={padL} x2={w - padR} y1={Y(t)} y2={Y(t)} stroke={t === 26 ? '#ef4444' : t === 20 ? '#f08a3c' : '#f5c542'} strokeDasharray="3 3" strokeWidth={1} opacity={0.7} />
          <text x={w - padR - 2} y={Y(t) - 3} fill={t === 26 ? '#ef4444' : t === 20 ? '#f08a3c' : '#f5c542'} fontSize={8} fontFamily="monospace" textAnchor="end">
            {t} m/s
          </text>
        </g>
      ))}
      {/* NASA T613 measured band: peak 1.8-2.0 Vh at 1.7-1.8 R */}
      <path d={line('vw')} fill="none" stroke="#5eb0f2" strokeWidth={1.2} strokeDasharray="4 3" opacity={0.8} />
      <path d={line('v')} fill="none" stroke="#f5c542" strokeWidth={2.2} strokeLinejoin="round" />
      {props.points.map((p, i) => (
        <circle key={i} cx={X(p.h)} cy={Y(p.v)} r={i === peakIdx ? 3.2 : 1.8} fill={i === peakIdx ? '#fff' : '#f5c542'} stroke={i === peakIdx ? '#f5c542' : 'none'} strokeWidth={1.2} />
      ))}
      {/* cursor */}
      <line x1={X(Math.min(props.hoverHeight, maxH))} x2={X(Math.min(props.hoverHeight, maxH))} y1={padT} y2={h - padB} stroke="#dfe6f1" strokeWidth={1} opacity={0.55} />
      <text x={X(Math.min(props.hoverHeight, maxH)) + 3} y={padT + 8} fill="#dfe6f1" fontSize={8.5} fontFamily="monospace">
        {props.hoverHeight.toFixed(1)} m
      </text>
      {/* peak marker */}
      {props.points[peakIdx] && (
        <text x={X(props.points[peakIdx].h) + 5} y={Y(props.points[peakIdx].v) - 5} fill="#fff" fontSize={8.5} fontFamily="monospace">
          {props.points[peakIdx].v.toFixed(1)}
        </text>
      )}
      <text x={padL} y={h - 8} fill="#697689" fontSize={8.5} fontFamily="monospace">
        悬停高度 m
      </text>
      <text x={w - padR} y={h - 8} fill="#697689" fontSize={8.5} fontFamily="monospace" textAnchor="end">
        {props.radius.toFixed(1)} m = 1 R
      </text>
    </svg>
  );
}

export function HeightChartLegend() {
  return (
    <div className="row wrap xs" style={{ gap: 12, padding: '2px 6px 8px' }}>
      <span className="row" style={{ gap: 5 }}>
        <span className="sw" style={{ width: 16, height: 3, background: '#f5c542', display: 'inline-block', borderRadius: 2 }} />
        甲板峰值（含阵风）
      </span>
      <span className="row" style={{ gap: 5 }}>
        <span className="sw" style={{ width: 16, height: 3, background: '#5eb0f2', display: 'inline-block', borderRadius: 2, opacity: 0.8 }} />
        叠加环境风
      </span>
      <span className="faint">峰值点在 ~1R 附近，随高度升高下降</span>
    </div>
  );
}
