/**
 * Design tokens and base CSS. Dark, technical, low-glare: the 3-D viewport is
 * the hero, panels are quiet surfaces, and the only saturated colours in the UI
 * are the safety thresholds (amber / orange / red) so they mean the same thing
 * in the chart, the zone legend and the report.
 */
export const tokens = {
  amber: '#f5c542',
  orange: '#f08a3c',
  red: '#ef4444',
  green: '#34c98a',
  blue: '#4d9de0',
};

export const CSS = `
:root {
  --bg: #10131a;
  --panel: #161b24;
  --panel-2: #1c222d;
  --panel-3: #232b38;
  --line: #2a3242;
  --line-2: #3a4457;
  --text: #dfe6f1;
  --text-dim: #98a4b8;
  --text-faint: #697689;
  --accent: #5eb0f2;
  --amber: #f5c542;
  --orange: #f08a3c;
  --red: #ef4444;
  --green: #34c98a;
  --radius: 9px;
  --radius-sm: 6px;
  --shadow: 0 8px 28px rgba(0,0,0,0.45);
  --mono: "JetBrains Mono", "Cascadia Mono", Consolas, "SFMono-Regular", monospace;
  --sans: "Inter", -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
}
* { box-sizing: border-box; }
html, body, #app { height: 100%; margin: 0; }
body {
  background: var(--bg);
  color: var(--text);
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
}
button, input, select, textarea { font-family: inherit; font-size: inherit; color: inherit; }
button { cursor: pointer; }
a { color: var(--accent); }
h1, h2, h3, h4 { margin: 0; font-weight: 600; letter-spacing: -0.01em; }
p { margin: 0; }
`;

export const APP_CSS = `
.shell { display: grid; grid-template-columns: 236px 1fr; grid-template-rows: 1fr; height: 100%; min-height: 0; }

/* ---------------- rail ---------------- */
.rail {
  background: var(--panel);
  border-right: 1px solid var(--line);
  display: flex; flex-direction: column; min-height: 0; overflow-y: auto;
}
.brand { padding: 18px 18px 14px; border-bottom: 1px solid var(--line); }
.brand-mark { display: flex; align-items: center; gap: 10px; }
.brand-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--amber); box-shadow: 0 0 12px rgba(245,197,66,0.7); }
.brand h1 { font-size: 14px; letter-spacing: 0.02em; }
.brand .sub { color: var(--text-faint); font-size: 11px; margin-top: 3px; font-family: var(--mono); }
.nav { padding: 8px; display: flex; flex-direction: column; gap: 2px; }
.nav-item {
  display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: var(--radius-sm);
  background: transparent; border: 1px solid transparent; color: var(--text-dim); text-align: left;
  transition: background 0.12s, color 0.12s, border-color 0.12s; width: 100%; position: relative;
}
.nav-item:hover { background: var(--panel-2); color: var(--text); }
.nav-item.active { background: var(--panel-3); color: var(--text); border-color: var(--line-2); }
.nav-item.active::before { content: ""; position: absolute; left: -1px; top: 8px; bottom: 8px; width: 2px; border-radius: 2px; background: var(--amber); }
.nav-ico { width: 20px; text-align: center; color: var(--text-faint); font-size: 15px; }
.nav-item.active .nav-ico { color: var(--amber); }
.nav-num { margin-left: auto; font-family: var(--mono); font-size: 10px; color: var(--text-faint); }
.rail-foot { margin-top: auto; padding: 12px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.mini-scn { display: flex; gap: 6px; flex-wrap: wrap; }
.mini-scn button { flex: 1 1 0; min-width: 0; padding: 7px 6px; border-radius: var(--radius-sm); background: var(--panel-2); border: 1px solid var(--line); color: var(--text-dim); font-size: 11px; line-height: 1.25; text-align: left; }
.mini-scn button.on { border-color: var(--line-2); color: var(--text); background: var(--panel-3); }
.mini-scn button:hover { border-color: var(--text-faint); }

/* ---------------- workspace ---------------- */
.work { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.topbar {
  display: flex; align-items: center; gap: 14px; padding: 0 16px; height: 52px; flex: 0 0 52px;
  border-bottom: 1px solid var(--line); background: var(--panel); min-width: 0;
}
.topbar h2 { font-size: 15px; }
.topbar .crumb { color: var(--text-faint); font-size: 11px; font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.topbar-right { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

.body { flex: 1; min-height: 0; overflow: auto; }
.split { display: grid; grid-template-columns: minmax(0, 1fr) 372px; min-height: 0; height: 100%; }
.viewport-wrap { position: relative; min-width: 0; min-height: 0; overflow: hidden; background: #0b0e13; }
.viewport { width: 100%; height: 100%; display: block; touch-action: none; }
.side { border-left: 1px solid var(--line); background: var(--panel); overflow-y: auto; min-height: 0; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.content { padding: 16px 20px 40px; }
.page-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }

/* ---------------- primitives ---------------- */
.card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.card-h { display: flex; align-items: center; gap: 8px; padding: 11px 14px; border-bottom: 1px solid var(--line); background: var(--panel-2); }
.card-h h3 { font-size: 12.5px; }
.card-h .tag { margin-left: auto; font-family: var(--mono); font-size: 10px; color: var(--text-faint); }
.card-b { padding: 13px 14px; }
.card-b.tight { padding: 9px 12px; }
.stack { display: flex; flex-direction: column; gap: 12px; }
.row { display: flex; align-items: center; gap: 8px; }
.row.wrap { flex-wrap: wrap; }
.grow { flex: 1; min-width: 0; }
.muted { color: var(--text-dim); }
.faint { color: var(--text-faint); }
.mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.small { font-size: 11px; }
.xs { font-size: 10px; }
.big { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.hr { height: 1px; background: var(--line); margin: 2px 0; }

.btn {
  border: 1px solid var(--line-2); background: var(--panel-3); color: var(--text);
  padding: 7px 12px; border-radius: var(--radius-sm); white-space: nowrap; transition: background 0.12s, border-color 0.12s;
  display: inline-flex; align-items: center; gap: 7px;
}
.btn:hover { background: #2b3444; border-color: var(--text-faint); }
.btn:active { transform: translateY(1px); }
.btn.primary { background: #2d4a6b; border-color: #3f6b97; }
.btn.primary:hover { background: #36577d; }
.btn.danger { border-color: #6d2a2a; background: #3a2023; color: #ff9d9d; }
.btn.ghost { background: transparent; border-color: transparent; color: var(--text-dim); }
.btn.ghost:hover { background: var(--panel-3); color: var(--text); }
.btn.sm { padding: 4px 9px; font-size: 11.5px; }
.btn.icon { padding: 5px 8px; }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.seg { display: inline-flex; background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; }
.seg button { padding: 5px 10px; background: transparent; border: 0; color: var(--text-dim); border-right: 1px solid var(--line); }
.seg button:last-child { border-right: 0; }
.seg button.on { background: var(--panel-3); color: var(--text); box-shadow: inset 0 -2px 0 var(--amber); }

.field { display: flex; flex-direction: column; gap: 5px; }
.field label { font-size: 11px; color: var(--text-dim); display: flex; align-items: center; gap: 5px; }
.field .unit { color: var(--text-faint); font-family: var(--mono); font-size: 10px; }
input[type="text"], input[type="number"], select, textarea {
  background: var(--panel-2); border: 1px solid var(--line-2); border-radius: var(--radius-sm);
  padding: 7px 9px; outline: none; width: 100%; transition: border-color 0.12s;
}
input:focus, select:focus, textarea:focus { border-color: var(--accent); }
input[type="range"] { width: 100%; accent-color: var(--amber); height: 22px; }
select { appearance: none; background-image: linear-gradient(45deg, transparent 50%, var(--text-faint) 50%), linear-gradient(135deg, var(--text-faint) 50%, transparent 50%); background-position: calc(100% - 15px) 15px, calc(100% - 10px) 15px; background-size: 5px 5px; background-repeat: no-repeat; padding-right: 26px; }
.chk { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--text-dim); cursor: pointer; }
.chk input { accent-color: var(--amber); width: 14px; height: 14px; }
.field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

.pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-family: var(--mono); border: 1px solid var(--line-2); color: var(--text-dim); white-space: nowrap; }
.pill.ok { color: var(--green); border-color: rgba(52,201,138,0.35); background: rgba(52,201,138,0.08); }
.pill.warn { color: var(--amber); border-color: rgba(245,197,66,0.35); background: rgba(245,197,66,0.08); }
.pill.bad { color: #ff8f8f; border-color: rgba(239,68,68,0.4); background: rgba(239,68,68,0.1); }
.dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }

.kpi { display: flex; flex-direction: column; gap: 2px; }
.kpi .v { font-family: var(--mono); font-size: 19px; font-weight: 600; }
.kpi .l { font-size: 10.5px; color: var(--text-faint); }
.kpi-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 10px; }

.legend { display: flex; flex-direction: column; gap: 6px; }
.legend-row { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--text-dim); }
.legend-row .sw { width: 14px; height: 8px; border-radius: 2px; flex-shrink: 0; }
.legend-row .val { margin-left: auto; font-family: var(--mono); color: var(--text); }

.viewport-overlay { position: absolute; inset: 0; pointer-events: none; }
.hud {
  position: absolute; background: rgba(15,19,26,0.82); backdrop-filter: blur(6px);
  border: 1px solid var(--line-2); border-radius: var(--radius); padding: 9px 11px; pointer-events: auto;
}
.hud.tl { top: 12px; left: 12px; }
.hud.tr { top: 12px; right: 12px; }
.hud.bl { bottom: 12px; left: 12px; }
.hud.br { bottom: 12px; right: 12px; }
.viewport-tools { display: flex; gap: 6px; }
.viewport-tools .btn { background: rgba(35,43,56,0.9); }
.gpu-badge { font-family: var(--mono); font-size: 10.5px; display: flex; align-items: center; gap: 6px; }
.gpu-badge .dot { background: var(--green); }

.alert { border: 1px solid rgba(239,68,68,0.4); background: rgba(239,68,68,0.09); color: #ffb3b3; padding: 9px 11px; border-radius: var(--radius-sm); font-size: 11.5px; }
.alert.warn { border-color: rgba(245,197,66,0.35); background: rgba(245,197,66,0.07); color: #ffe49a; }
.alert.ok { border-color: rgba(52,201,138,0.35); background: rgba(52,201,138,0.07); color: #9df0c6; }

.list { display: flex; flex-direction: column; gap: 1px; }
.list-row { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: var(--radius-sm); }
.list-row:hover { background: var(--panel-2); }
.list-row.on { background: var(--panel-3); }

.bar { height: 6px; border-radius: 3px; background: var(--panel-3); overflow: hidden; position: relative; }
.bar > span { position: absolute; inset: 0 auto 0 0; border-radius: 3px; }

.chart { width: 100%; display: block; }

.tabs { display: flex; gap: 1px; border-bottom: 1px solid var(--line); margin: -2px -2px 8px; flex-wrap: wrap; }
.tabs button { padding: 7px 12px; background: transparent; border: 0; border-bottom: 2px solid transparent; color: var(--text-dim); font-size: 12px; }
.tabs button.on { color: var(--text); border-bottom-color: var(--amber); }
.tabs button:hover { color: var(--text); }

.report-paper {
  background: #f6f4ef; color: #1d2027; border-radius: var(--radius); padding: 30px 34px; max-width: 900px;
  font-size: 12.5px; line-height: 1.65; box-shadow: var(--shadow);
}
.report-paper h1 { font-size: 20px; letter-spacing: 0; color: #101319; }
.report-paper h2 { font-size: 14px; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #d9d5cb; color: #2a2f3a; }
.report-paper h3 { font-size: 12.5px; margin: 14px 0 5px; color: #333a47; }
.report-paper .doc-meta { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px,1fr)); gap: 4px 18px; margin: 14px 0 4px; font-size: 11.5px; color: #4a5261; }
.report-paper table { width: 100%; border-collapse: collapse; margin: 8px 0 4px; font-size: 11.5px; }
.report-paper th, .report-paper td { border: 1px solid #ddd8ce; padding: 5px 8px; text-align: left; }
.report-paper th { background: #ebe7dd; font-weight: 600; }
.report-paper td.num { text-align: right; font-family: var(--mono); }
.report-paper .sev-fail { color: #b02020; font-weight: 600; }
.report-paper .sev-warn { color: #a06a00; font-weight: 600; }
.report-paper .sev-ok { color: #1f7a4d; font-weight: 600; }
.report-paper .sig { margin-top: 26px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; color: #4a5261; font-size: 11.5px; }
.report-paper .sig .line { border-top: 1px solid #bbb5a8; margin-top: 28px; padding-top: 5px; }

.empty { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; gap: 10px; color: var(--text-faint); text-align: center; padding: 24px; }

.fallback2d { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: #0b0e13; }
.fallback2d canvas { width: 100%; height: 100%; }

.modal-back { position: fixed; inset: 0; background: rgba(6,8,12,0.72); display: flex; align-items: center; justify-content: center; z-index: 50; backdrop-filter: blur(2px); }
.modal { background: var(--panel); border: 1px solid var(--line-2); border-radius: var(--radius); width: min(520px, 92vw); max-height: 86vh; overflow: auto; box-shadow: var(--shadow); }
.modal-h { padding: 13px 16px; border-bottom: 1px solid var(--line); display: flex; align-items: center; }
.modal-b { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.modal-f { padding: 12px 16px; border-top: 1px solid var(--line); display: flex; gap: 8px; justify-content: flex-end; }

.toast { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); background: var(--panel-3); border: 1px solid var(--line-2); border-radius: var(--radius-sm); padding: 8px 14px; font-size: 12px; box-shadow: var(--shadow); z-index: 60; }

@media (max-width: 1080px) {
  .shell { grid-template-columns: 186px 1fr; }
  .split { grid-template-columns: minmax(0,1fr) 320px; }
}
@media (max-width: 860px) {
  .shell { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .rail { flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--line); }
  .brand, .rail-foot { display: none; }
  .nav { flex-direction: row; }
  .nav-item { white-space: nowrap; }
  .split { grid-template-columns: 1fr; grid-template-rows: minmax(320px, 1fr) auto; }
  .side { border-left: 0; border-top: 1px solid var(--line); max-height: 45vh; }
}
`;
