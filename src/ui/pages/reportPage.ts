// 评估报告页：生成 AssessmentReport、存 IndexedDB、打印/JSON 导出

import { h, clear, toast } from '../dom';
import { db, uid } from '../../core/db';
import { store } from '../../core/store';
import { buildFlowParams, scanGroundMaxWind, windAt } from '../../physics/downwash';
import { assessPedestrianZone, assessRoute, recommendedSafetyRadius, beaufort } from '../../physics/windGrid';
import { PEDESTRIAN_HEIGHT } from '../../physics/constants';
import { LOOSE_OBJECT_CATALOG, criticalLiftWind } from '../../physics/looseObject';
import type { AssessmentReport } from '../../core/types';

export function renderReportPage(root: HTMLElement): void {
  clear(root);
  const s = store.state;
  const wrap = h('div', { class: 'scroll-y', style: 'width:100%;padding:4px' });
  root.append(wrap);

  const toolbar = h('div', { class: 'btn-row', style: 'margin-bottom:14px' });
  const listBox = h('div', { class: 'sidebar', style: 'width:100%;max-height:260px' });

  async function drawList(): Promise<void> {
    clear(listBox);
    const reports = await db.getAll<AssessmentReport>('reports');
    listBox.append(h('div', { class: 'section-title' }, `已保存报告（${reports.length}）`));
    if (reports.length === 0) {
      listBox.append(h('div', { class: 'empty-hint' }, '暂无报告，点击上方按钮生成'));
      return;
    }
    reports.sort((a, b) => b.createdAt - a.createdAt);
    listBox.append(h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', {}, '标题'), h('th', {}, '生成时间'), h('th', {}, '峰值风速'), h('th', {}, '操作'))),
      h('tbody', {}, ...reports.map((r) =>
        h('tr', {},
          h('td', {}, r.title),
          h('td', {}, new Date(r.createdAt).toLocaleString('zh-CN')),
          h('td', { class: r.groundMaxWind > r.pedestrianThreshold ? 'danger-text' : '' }, `${r.groundMaxWind.toFixed(1)} m/s`),
          h('td', {},
            h('button', { class: 'btn small secondary', onClick: () => showReport(r) }, '查看'),
            ' ',
            h('button', { class: 'btn small danger', onClick: async () => {
              if (!confirm('删除该报告？')) return;
              await db.remove('reports', r.id);
              drawList();
            } }, '删除')),
        ))),
    ));
  }

  function generateReport(): AssessmentReport | null {
    const ac = s.currentAircraft;
    const pad = s.currentHelipad;
    if (!ac || !pad) { toast('请先选用机型与停机坪', 'error'); return null; }
    const cfg = s.config;
    const fp = buildFlowParams(ac, pad, cfg.hoverHeight, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence);
    const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
    const safety = recommendedSafetyRadius(fp, s.pedestrianLimit, s.buildings);

    const pedestrianResults = s.pedestrianZones.map((zone) => {
      const r = assessPedestrianZone(fp, zone, s.pedestrianLimit, s.buildings);
      return { zone, maxWind: r.maxWind, exceeded: r.exceeded };
    });

    const looseObjectResults = s.looseObjects.map((obj) => {
      const catalog = LOOSE_OBJECT_CATALOG.find((c) => c.type === obj.catalogType);
      if (!catalog) return null;
      const [wx, wy] = windAt(fp, obj.x, obj.y, obj.z + catalog.size * 0.5, 0);
      const local = Math.hypot(wx, wy);
      const uc = criticalLiftWind(catalog);
      return {
        obj, catalog,
        lifted: local >= uc,
        maxSpeed: local,
        maxHeight: obj.z,
        displacement: 0,
      };
    }).filter((x): x is NonNullable<typeof x> => x !== null);

    const approachMetrics = s.routes.map((route) =>
      assessRoute(
        route,
        (hh) => buildFlowParams(ac, pad, hh, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence),
        s.pedestrianZones, s.pedestrianLimit, s.buildings,
      ));

    const findings: string[] = [];
    const exceededZones = pedestrianResults.filter((p) => p.exceeded);
    if (excludedSafe()) findings.push(`安全半径 ${safety.radius.toFixed(1)}m（${(safety.radius / (ac.rotorDiameter / 2)).toFixed(2)}R）范围内须实施管控。`);
    if (exceededZones.length > 0) {
      findings.push(`【严重】${exceededZones.map((z) => z.zone.name).join('、')} 行人区最大风速超过 ${s.pedestrianLimit} m/s 阈值，直升机运行期间必须清场。`);
    } else {
      findings.push(`所有已登记行人区在 1.7m 高度的风速均低于 ${s.pedestrianLimit} m/s 阈值。`);
    }
    const lifted = looseObjectResults.filter((o) => o.lifted);
    if (lifted.length > 0) {
      findings.push(`【严重】${lifted.map((o) => o.catalog.label).join('、')} 等松散物体当地风速超过临界吹起风速，起飞前必须移除或锚固（题述空调外机罩风险）。`);
    }
    if (pad.type === 'rooftop') {
      findings.push(`楼顶坪下洗超出屋面边界后以约 50% 动量溢出至地面，地面 ${pad.roofHalfX * 2}m 范围外仍需警戒落物与阵风。`);
    }
    if (cfg.ambientWindSpeed > 0) {
      findings.push(`环境风 ${cfg.ambientWindSpeed} m/s（${cfg.ambientWindBearing}°）与下洗叠加，下风向安全距离应适当加大。`);
    }
    const best = approachMetrics.length ? approachMetrics.reduce((a, b) => (a.riskScore <= b.riskScore ? a : b)) : null;
    if (best) findings.push(`推荐进近方向：${best.route.name}（风险分 ${best.riskScore}），避开建筑与行人密集侧。`);
    findings.push(`地面峰值风速 ${scan.maxSpeed.toFixed(1)} m/s（${beaufort(scan.maxSpeed).label}），峰值半径约 ${scan.radius.toFixed(1)} m。`);

    return {
      id: uid('rpt'),
      title: `${pad.name} — ${ac.name} 下洗安全评估（h=${cfg.hoverHeight}m）`,
      createdAt: Date.now(),
      aircraft: ac,
      helipad: pad,
      config: { ...cfg },
      hoverInducedVelocity: fp.viH,
      groundMaxWind: scan.maxSpeed,
      groundMaxWindRadius: scan.radius,
      pedestrianThreshold: s.pedestrianLimit,
      pedestrianResults,
      looseObjectResults,
      approachMetrics,
      recommendedSafetyRadius: safety.radius,
      findings,
    };
  }

  function excludedSafe(): boolean {
    return true;
  }

  function showReport(r: AssessmentReport): void {
    const doc = h('div', { class: 'report-doc' });
    const printBtn = h('button', { class: 'btn ok' }, '打印 / 另存 PDF');
    printBtn.addEventListener('click', () => window.print());
    const jsonBtn = h('button', { class: 'btn secondary' }, '导出 JSON');
    jsonBtn.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${r.title.replace(/[\\/:*?"<>|]/g, '_')}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
    const csvBtn = h('button', { class: 'btn secondary' }, '导出安全距离 CSV');
    csvBtn.addEventListener('click', () => exportCsv(r));

    doc.append(
      h('div', { class: 'btn-row', style: 'float:right' }, printBtn, jsonBtn, csvBtn),
      h('h2', { style: 'margin-top:0' }, '直升机旋翼下洗流停机坪安全评估报告'),
      h('p', { class: 'meta' }, `报告编号：${r.id}　生成时间：${new Date(r.createdAt).toLocaleString('zh-CN')}`),

      h('h3', {}, '一、评估对象与工况'),
      h('table', {}, h('tbody', {},
        row('机型', `${r.aircraft.name}（旋翼直径 ${r.aircraft.rotorDiameter} m，MTOW ${r.aircraft.mtow} kg）`),
        row('停机坪', `${r.helipad.name}（${r.helipad.type === 'rooftop' ? '楼顶坪，标高 ' + r.helipad.z + 'm' : '地面坪'}）`),
        row('悬停高度', `${r.config.hoverHeight} m（${(r.config.hoverHeight / (r.aircraft.rotorDiameter / 2)).toFixed(2)} R）`),
        row('环境风', `${r.config.ambientWindSpeed} m/s，来流方位 ${r.config.ambientWindBearing}°；湍流强度 ${r.config.turbulence}`),
        row('粒子规模', `${r.config.particleCount.toLocaleString()} 粒子（WebGPU 实时仿真）`),
        row('GE 修正诱导速度', `${r.hoverInducedVelocity.toFixed(2)} m/s`),
      )),

      h('h3', {}, '二、地面风场关键指标'),
      h('table', {}, h('tbody', {},
        row('行人高度(1.7m)最大风速', `${r.groundMaxWind.toFixed(1)} m/s（${beaufort(r.groundMaxWind).label}）`),
        row('峰值出现半径', `${r.groundMaxWindRadius.toFixed(1)} m`),
        row('推荐安全管控半径', `${r.recommendedSafetyRadius.toFixed(1)} m（${(r.recommendedSafetyRadius / (r.aircraft.rotorDiameter / 2)).toFixed(2)} R）`),
        row('行人风速阈值', `${r.pedestrianThreshold} m/s`),
      )),

      h('h3', {}, '三、行人区评估'),
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '行人区'), h('th', {}, '标高(m)'), h('th', {}, '最大风速(m/s)'), h('th', {}, '蒲福级'), h('th', {}, '结论'))),
        h('tbody', {}, ...r.pedestrianResults.map((p) => h('tr', {},
          h('td', {}, p.zone.name), h('td', {}, String(p.zone.z)),
          h('td', {}, p.maxWind.toFixed(1)),
          h('td', {}, beaufort(p.maxWind).label),
          h('td', {}, p.exceeded ? '超限，须清场' : '符合阈值')))),
      ),

      h('h3', {}, '四、松散物体吹起评估'),
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '物体'), h('th', {}, '质量(kg)'), h('th', {}, '临界风速(m/s)'), h('th', {}, '当地风速(m/s)'), h('th', {}, '结论'))),
        h('tbody', {}, ...(r.looseObjectResults.length ? r.looseObjectResults.map((o) => h('tr', {},
          h('td', {}, o.catalog.label), h('td', {}, String(o.catalog.mass)),
          h('td', {}, criticalLiftWind(o.catalog).toFixed(1)),
          h('td', {}, o.maxSpeed.toFixed(1)),
          h('td', {}, o.lifted ? '会被吹起，须移除/锚固' : '保持稳定'))) : [h('tr', {}, h('td', { colspan: '5' }, '未布置松散物体'))])),
      ),

      h('h3', {}, '五、进近方向对比'),
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '路线'), h('th', {}, '方位'), h('th', {}, '地面峰值'), h('th', {}, '行人区峰值'), h('th', {}, '风险分'))),
        h('tbody', {}, ...(r.approachMetrics.length ? r.approachMetrics.map((m) => h('tr', {},
          h('td', {}, m.route.name), h('td', {}, `${m.route.bearingDeg}°`),
          h('td', {}, `${m.groundMaxWind.toFixed(1)} m/s`),
          h('td', {}, `${m.pedMaxWind.toFixed(1)} m/s`),
          h('td', {}, String(m.riskScore)))) : [h('tr', {}, h('td', { colspan: '5' }, '未设置进近路线'))])),
      ),

      h('h3', {}, '六、评估结论与管控建议'),
      ...r.findings.map((f, i) => h('div', {
        class: `finding ${f.startsWith('【严重】') ? 'bad' : i === 0 ? 'warn' : 'good'}`,
      }, `${i + 1}. ${f}`)),
      h('p', { class: 'meta', style: 'margin-top:24px' },
        '本报告基于动量理论+Cheeseman-Bennett 地面效应+壁面射流解析模型，WebGPU 粒子流场可视化，结果用于工程预评估，实际运行以现场气象与试飞验证为准。'),
    );

    const old = wrap.querySelector('.report-doc');
    old?.remove();
    wrap.append(doc);
    doc.scrollIntoView({ behavior: 'smooth' });
  }

  function exportCsv(r: AssessmentReport): void {
    const lines = [
      '对象,数值,单位',
      `机型,${r.aircraft.name},`,
      `旋翼直径,${r.aircraft.rotorDiameter},m`,
      `MTOW,${r.aircraft.mtow},kg`,
      `停机坪,${r.helipad.name},`,
      `悬停高度,${r.config.hoverHeight},m`,
      `GE诱导速度,${r.hoverInducedVelocity.toFixed(2)},m/s`,
      `地面最大风速,${r.groundMaxWind.toFixed(1)},m/s`,
      `峰值半径,${r.groundMaxWindRadius.toFixed(1)},m`,
      `推荐安全半径,${r.recommendedSafetyRadius.toFixed(1)},m`,
      '',
      '行人区,最大风速m/s,阈值m/s,结论',
      ...r.pedestrianResults.map((p) => `${p.zone.name},${p.maxWind.toFixed(1)},${r.pedestrianThreshold},${p.exceeded ? '超限' : '安全'}`),
      '',
      '松散物体,临界风速m/s,当地风速m/s,结论',
      ...r.looseObjectResults.map((o) => `${o.catalog.label},${criticalLiftWind(o.catalog).toFixed(1)},${o.maxSpeed.toFixed(1)},${o.lifted ? '吹起' : '稳定'}`),
    ];
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `安全距离报告_${r.helipad.name}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function row(k: string, v: string): HTMLTableRowElement {
    return h('tr', {}, h('th', { style: 'width:200px' }, k), h('td', {}, v));
  }

  toolbar.append(
    h('button', {
      class: 'btn ok',
      onClick: async () => {
        const r = generateReport();
        if (!r) return;
        await db.put('reports', r);
        showReport(r);
        drawList();
        toast('报告已生成并存入 IndexedDB', 'ok');
      },
    }, '生成并保存评估报告'),
    h('button', {
      class: 'btn secondary',
      onClick: () => {
        const r = generateReport();
        if (r) showReport(r);
      },
    }, '仅预览（不保存）'),
  );

  wrap.append(toolbar, listBox);
  drawList();
}
