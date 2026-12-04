// 页面 6:安全距离报告(查看 / 导出 JSON / 打印 HTML / CSV)
import type { AssessmentResult } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, h, toast } from '../dom';

function fmtTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildJson(r: AssessmentResult) {
  return JSON.stringify(r, null, 2);
}

function buildCsv(r: AssessmentResult) {
  const lines: string[] = [];
  lines.push('直升机下洗安全距离报告');
  lines.push(`机型,${r.helicopterName}`);
  lines.push(`停机坪,${r.helipadName}`);
  lines.push(`生成时间,${fmtTime(r.createdAt)}`);
  lines.push(`悬停高度 m,${r.config.hoverHeight}`);
  lines.push(`阵风系数,${r.config.gustFactor}`);
  lines.push('');
  lines.push('风速阈值 m/s,安全距离半径 m');
  for (const d of r.safeDistances) lines.push(`${d.threshold},${d.radius}`);
  lines.push('');
  lines.push('行人区,平均风速,最大风速,等级');
  for (const z of r.zones) lines.push(`${z.zoneName},${z.meanWind},${z.maxWind},${z.level}`);
  lines.push('');
  lines.push('松散物,起吹阈值,是否吹起,最大高度 m,最大位移 m');
  for (const d of r.debris) lines.push(`${d.objectName},${d.liftWind},${d.lifted ? '是' : '否'},${d.maxHeight},${d.maxDistance}`);
  lines.push('');
  lines.push('进近方位°,路径峰值风速,峰值距离 m,等级,超限行人区');
  for (const a of r.approachRows) lines.push(`${a.azimuthDeg},${a.maxHeadWind},${a.maxWindDistance},${a.level},${a.zonesExceeded}`);
  return '﻿' + lines.join('\n');
}

function buildHtml(r: AssessmentResult) {
  const zoneRows = r.zones.map((z) =>
    `<tr><td>${z.zoneName}</td><td>${z.meanWind}</td><td><b>${z.maxWind}</b></td><td>${z.level}</td></tr>`).join('');
  const distRows = r.safeDistances.map((d) => `<tr><td>≥ ${d.threshold} m/s</td><td><b>${d.radius} m</b></td></tr>`).join('');
  const debrisRows = r.debris.map((d) =>
    `<tr><td>${d.objectName}</td><td>${d.liftWind}</td><td>${d.lifted ? '是' : '否'}</td><td>${d.maxHeight}</td><td>${d.maxDistance}</td></tr>`).join('');
  const appRows = r.approachRows.map((a) =>
    `<tr><td>${a.azimuthDeg}°</td><td>${a.maxHeadWind}</td><td>${a.maxWindDistance}</td><td>${a.level}</td><td>${a.minBuildingClearance}</td></tr>`).join('');
  const curve = r.hoverCurve.map((c) => `${c.height}:${c.maxWind}`).join(', ');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>下洗安全评估报告 - ${r.helicopterName}</title>
<style>
body{font-family:"Microsoft YaHei",system-ui,sans-serif;max-width:900px;margin:32px auto;color:#1c2430;line-height:1.6}
h1{border-bottom:3px solid #1a5fb4;padding-bottom:8px}
table{border-collapse:collapse;width:100%;margin:14px 0}
th,td{border:1px solid #b9c4d2;padding:8px 10px;text-align:left;font-size:14px}
th{background:#eef3fa}
.meta{background:#f6f8fb;padding:14px;border-radius:8px}
.warn{color:#c0392b;font-weight:bold}
@media print{button{display:none}}
</style></head><body>
<h1>直升机旋翼下洗 · 停机坪安全距离评估报告</h1>
<div class="meta">
<p><b>机型:</b>${r.helicopterName} &nbsp; <b>停机坪:</b>${r.helipadName}</p>
<p><b>悬停高度:</b>${r.config.hoverHeight} m &nbsp; <b>环境风:</b>${r.config.ambientWind} m/s &nbsp; <b>阵风系数:</b>${r.config.gustFactor}</p>
<p><b>生成时间:</b>${fmtTime(r.createdAt)}</p>
<p><b>地面最大风速(人体高度):</b><span class="warn">${r.maxGroundWind} m/s</span> &nbsp; 推荐管控距离:<b>${r.recommendedControlDistance} m</b></p>
</div>
<h2>一、安全距离</h2><table><tr><th>风速阈值</th><th>等值半径</th></tr>${distRows}</table>
<h2>二、行人区评估</h2><table><tr><th>区域</th><th>平均 m/s</th><th>最大 m/s</th><th>等级</th></tr>${zoneRows}</table>
<h2>三、松散物吹起评估</h2><table><tr><th>物体</th><th>临界 m/s</th><th>吹起</th><th>最大高度 m</th><th>最大位移 m</th></tr>${debrisRows}</table>
<h2>四、进近方向对比</h2><table><tr><th>方位</th><th>峰值 m/s</th><th>峰值距离 m</th><th>等级</th><th>建筑净距 m</th></tr>${appRows}</table>
<h2>五、悬停高度曲线(h:maxWind)</h2><p>${curve}</p>
<button onclick="window.print()">打印 / 另存 PDF</button>
</body></html>`;
}

export function renderReports(root: HTMLElement) {
  clear(root);
  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '安全评估报告'),
    h('p', {}, '报告持久化于浏览器 IndexedDB,支持导出 JSON / CSV 与可打印 HTML(可另存 PDF)'),
  ));

  const list = store.state.assessments;
  if (list.length === 0) {
    root.append(h('div', { class: 'card empty-card' },
      h('p', {}, '暂无评估报告。请先在「危险区」页调整参数并点击「生成完整评估」。'),
    ));
    return;
  }

  for (const r of list) {
    const level = r.maxGroundWind >= r.config.gustFactor * 10 ? 'danger' : 'caution';
    const card = h('div', { class: 'card report-card' },
      h('div', { class: 'report-head' },
        h('div', {},
          h('h3', {}, `${r.helicopterName} @ ${r.helipadName}`),
          h('small', {}, fmtTime(r.createdAt)),
        ),
        h('div', { class: 'report-badges' },
          badge(`最大风速 ${r.maxGroundWind} m/s`, level),
          badge(`管控距离 ${r.recommendedControlDistance} m`, 'neutral'),
        ),
      ),
      h('div', { class: 'kpi-row' },
        ...r.safeDistances.map((d) => h('div', { class: 'kpi kpi-neutral' },
          h('label', {}, `${d.threshold} m/s 等值半径`), h('strong', {}, `${d.radius} m`))),
      ),
      h('details', {},
        h('summary', {}, '行人区 / 松散物 / 进近详情'),
        h('table', { class: 'data-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '行人区'), h('th', {}, '平均'), h('th', {}, '最大'), h('th', {}, '等级'))),
          h('tbody', {}, ...r.zones.map((z) => h('tr', { class: z.level === 'safe' ? '' : `row-${z.level}` },
            h('td', {}, z.zoneName), h('td', {}, `${z.meanWind}`), h('td', {}, `${z.maxWind}`), h('td', {}, z.level)))),
        ),
        h('table', { class: 'data-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '松散物'), h('th', {}, '临界'), h('th', {}, '吹起'), h('th', {}, '最大高度'), h('th', {}, '最大位移'))),
          h('tbody', {}, ...r.debris.map((d) => h('tr', {},
            h('td', {}, d.objectName), h('td', {}, `${d.liftWind}`),
            h('td', {}, d.lifted ? badge('是', 'danger') : badge('否', 'safe')),
            h('td', {}, `${d.maxHeight} m`), h('td', {}, `${d.maxDistance} m`)))),
        ),
      ),
      h('div', { class: 'btn-row' },
        btn('导出 JSON', () => { download(`${r.id}.json`, buildJson(r), 'application/json'); toast('JSON 已导出'); }, 'primary'),
        btn('导出 CSV', () => { download(`${r.id}.csv`, buildCsv(r), 'text/csv;charset=utf-8'); toast('CSV 已导出'); }),
        btn('打印 HTML / PDF', () => {
          const w = window.open('', '_blank');
          if (!w) return toast('浏览器拦截了弹窗');
          w.document.write(buildHtml(r));
          w.document.close();
        }),
        btn('删除报告', async () => {
          await store.deleteAssessment(r.id);
          toast('报告已删除');
          renderReports(root);
        }, 'danger'),
      ),
    );
    root.append(card);
  }
}
