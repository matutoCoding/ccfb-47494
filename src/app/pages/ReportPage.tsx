/** 报告页：生成安全距离报告、保存到 IndexedDB、导出（打印 / HTML / CSV）。 */
import { useMemo, useState } from 'react';
import { useApp, getState, setState, currentPad, currentSite, currentHeli } from '../store';
import { putReport, deleteReport } from '../db';
import { useAssessment } from '../hooks';
import { Card, Pill, formatNum, speedTone } from '../../ui/components';
import { ZONE_STYLE, ZONE_ORDER, verdictFor, compassLabel } from '../../physics/assess';
import { PERSONNEL_LIMITS } from '../../physics/rotorwash';
import { ReportPaper } from '../../ui/ReportPaper';
import type { ReportRecord } from '../../data/types';

export function ReportPage() {
  const summary = useApp((s) => s.summary);
  const reports = useApp((s) => s.project.reports);
  const pad = currentPad();
  const site = currentSite();
  const heli = currentHeli();
  const hover = useApp((s) => s.hoverHeight);
  const approach = useApp((s) => s.approach);
  const turbulence = useApp((s) => s.turbulence);
  const ambientSpeed = useApp((s) => s.ambientSpeed);
  const ambientFromDeg = useApp((s) => s.ambientFromDeg);
  const [note, setNote] = useState('');
  const [signer, setSigner] = useState('安全评估员');
  const [savedId, setSavedId] = useState<string | null>(null);
  useAssessment();

  const verdict = summary ? verdictFor(summary) : null;
  const generated = useMemo(() => new Date(), [summary?.timestamp]);
  if (!summary || !pad || !site || !heli) return <div className="empty">请先运行一次仿真后再生成报告</div>;

  const reportNo = `DW-${pad.id.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}-${dateStamp(generated)}`;

  const save = () => {
    const rec: ReportRecord = {
      id: `${Date.now()}`,
      siteName: site.name,
      padName: pad.name,
      helicopterName: heli.name,
      createdAt: Date.now(),
      summary,
      conclusion: note,
      generatedBy: signer,
    };
    const st = getState();
    setState({ project: { ...st.project, reports: [rec, ...st.project.reports] } });
    putReport(rec);
    setSavedId(rec.id);
  };

  const exportHtml = () => {
    const paper = document.querySelector('.report-paper');
    if (!paper) return;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${reportNo}</title>
<style>
body{margin:0;background:#fff;font-family:"Microsoft YaHei","PingFang SC",sans-serif;}
${reportCss()}
</style></head><body><div class="report-paper" style="box-shadow:none;margin:0 auto;">${paper.innerHTML}</div></body></html>`;
    download(`${reportNo}.html`, html, 'text/html');
  };

  const exportCsv = () => {
    const rows: string[][] = [['项目', '数值', '单位']];
    rows.push(['报告编号', reportNo, '']);
    rows.push(['场地', site.name, '']);
    rows.push(['停机坪', pad.name, '']);
    rows.push(['机型', heli.name, '']);
    rows.push(['旋翼直径', heli.rotorDiameter.toFixed(1), 'm']);
    rows.push(['悬停高度', hover.toFixed(1), 'm']);
    rows.push(['盘载荷', summary.discLoading.toFixed(1), 'kg/m2']);
    rows.push(['理论下洗 2Vi', summary.downwash2Vi.toFixed(1), 'm/s']);
    rows.push(['甲板峰值风速', summary.peakGroundSpeed.toFixed(1), 'm/s']);
    rows.push(['湍流强度 Ti', turbulence.toFixed(2), '']);
    for (const k of ZONE_ORDER) {
      rows.push([`${ZONE_STYLE[k].label} 半径`, (summary.zones.find((z) => z.key === k)?.radius ?? 0).toFixed(1), 'm']);
    }
    for (const p of summary.pedestrians) rows.push([`行人区 ${p.name} 峰值`, p.speed.toFixed(1), 'm/s']);
    for (const d of summary.debris) rows.push([`松散物 ${d.name}`, d.launched ? `起飞 ${d.launchSpeed.toFixed(1)} m/s` : d.outcome, '']);
    rows.push(['悬停高度扫描', '', '']);
    rows.push(['高度 m', '甲板峰值 m/s', '叠加环境风 m/s']);
    for (const p of summary.heightSweep) rows.push([p.height.toFixed(1), p.peakGroundSpeed.toFixed(1), p.peakWithWind.toFixed(1)]);
    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    download(`${reportNo}.csv`, '﻿' + csv, 'text/csv');
  };

  return (
    <div className="content">
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 330px', gap: 16, alignItems: 'start' }}>
        <div>
          <div className="row" style={{ marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={save}>保存到报告库</button>
            <button className="btn" onClick={exportHtml}>导出 HTML</button>
            <button className="btn" onClick={exportCsv}>导出 CSV</button>
            <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('print-report'))}>打印 / PDF</button>
            {savedId && <Pill tone="ok">已保存 #{savedId.slice(-4)}</Pill>}
          </div>
          <ReportPaper
            summary={summary}
            site={site}
            pad={pad}
            heli={heli}
            hover={hover}
            approachDeg={approach.fromDeg}
            turbulenceTi={turbulence}
            ambientSpeed={ambientSpeed}
            ambientFromDeg={ambientFromDeg}
            turbulence={turbulence}
            reportNo={reportNo}
            generated={generated}
            note={note}
            signer={signer}
            verdict={verdict}
          />
        </div>
        <div className="side" style={{ border: '1px solid var(--line)', borderRadius: 9, overflow: 'visible', padding: 14 }}>
          <Card title="报告信息" tight>
            <div className="stack">
              <div className="field">
                <label>评估结论备注</label>
                <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：建议进近期间封闭西侧通道，甲板松散物全部撤除或系留……" />
              </div>
              <div className="field">
                <label>评估人</label>
                <input value={signer} onChange={(e) => setSigner(e.target.value)} />
              </div>
              <div className="xs faint">
                报告编号 {reportNo}<br />
                数据来源：本机 IndexedDB（浏览器本地）
              </div>
            </div>
          </Card>

          <Card title="结论摘要" tight>
            <div className={`alert ${verdict?.level === 'fail' ? '' : verdict?.level === 'warn' ? 'warn' : 'ok'}`}>
              {verdict?.text}
            </div>
            <div className="kpi-grid" style={{ marginTop: 10 }}>
              <div className="kpi"><span className="v" style={{ color: speedTone(summary.peakGroundSpeed) }}>{formatNum(summary.peakGroundSpeed)}</span><span className="l">甲板峰值 m/s</span></div>
              <div className="kpi"><span className="v">{Math.round(summary.zones.find((z) => z.key === 'caution')?.radius ?? 0)}</span><span className="l">危险区半径 m</span></div>
            </div>
          </Card>

          <Card title="历史报告" tag={`${reports.length}`} tight>
            {reports.length ? (
              <div className="list">
                {reports.slice(0, 12).map((r) => (
                  <div key={r.id} className="list-row">
                    <span className="dot" style={{ background: verdictTone(r) }} />
                    <div className="grow">
                      <div className="small">{r.siteName} · {r.helicopterName}</div>
                      <div className="xs faint">{new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })} · H {r.summary.scenario.hoverHeight.toFixed(1)} m</div>
                    </div>
                    <button className="btn ghost sm icon" onClick={() => setState({ project: { ...getState().project, reports: reports.filter((x) => x.id !== r.id) }, summary: r.summary })} title="载入此报告">↺</button>
                    <button className="btn ghost sm icon" onClick={() => { deleteReport(r.id); const st = getState(); setState({ project: { ...st.project, reports: st.project.reports.filter((x) => x.id !== r.id) } }); }} title="删除">✕</button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="xs faint">还没有保存的报告。点击「保存到报告库」。</div>
            )}
          </Card>
          <div className="xs faint">
            历史报告须先点「↺」载入，再进入其他页才会切换场景。
          </div>
        </div>
      </div>
    </div>
  );
}

function verdictTone(r: ReportRecord): string {
  const worst = r.summary.pedestrians[0];
  if (worst && worst.speed >= PERSONNEL_LIMITS.hazard) return 'var(--red)';
  if (worst && worst.speed >= PERSONNEL_LIMITS.caution) return 'var(--orange)';
  return 'var(--green)';
}

function dateStamp(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function csvCell(s: string): string {
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function reportCss(): string {
  return `
.report-paper{background:#f6f4ef;color:#1d2027;padding:30px 34px;font-size:12.5px;line-height:1.65;font-family:"Microsoft YaHei","PingFang SC",sans-serif}
.report-paper h1{font-size:20px;color:#101319}
.report-paper h2{font-size:14px;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid #d9d5cb;color:#2a2f3a}
.report-paper h3{font-size:12.5px;margin:14px 0 5px;color:#333a47}
.report-paper .doc-meta{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px 18px;margin:14px 0 4px;font-size:11.5px;color:#4a5261}
.report-paper table{width:100%;border-collapse:collapse;margin:8px 0 4px;font-size:11.5px}
.report-paper th,.report-paper td{border:1px solid #ddd8ce;padding:5px 8px;text-align:left}
.report-paper th{background:#ebe7dd;font-weight:600}
.report-paper td.num{text-align:right;font-family:Consolas,monospace}
.report-paper .sev-fail{color:#b02020;font-weight:600}
.report-paper .sev-warn{color:#a06a00;font-weight:600}
.report-paper .sev-ok{color:#1f7a4d;font-weight:600}
.report-paper .sig{margin-top:26px;display:grid;grid-template-columns:1fr 1fr;gap:20px;color:#4a5261;font-size:11.5px}
.report-paper .sig .line{border-top:1px solid #bbb5a8;margin-top:28px;padding-top:5px}
`;
}

void compassLabel;
void setState;
