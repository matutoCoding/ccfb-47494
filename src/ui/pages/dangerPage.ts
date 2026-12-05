// 危险区分析页：行人区超限标红、松散物吹起状态、进近方向对比、推荐安全半径

import { h, clear, labeledField, toast } from '../dom';
import { store } from '../../core/store';
import { SimViewController } from '../SimViewController';
import { buildFlowParams, scanGroundMaxWind, windAt } from '../../physics/downwash';
import { assessPedestrianZone, assessRoute, recommendedSafetyRadius, beaufort } from '../../physics/windGrid';
import { PEDESTRIAN_HEIGHT } from '../../physics/constants';
import { criticalLiftWind } from '../../physics/looseObject';
import type { Aircraft, Helipad } from '../../core/types';
import { LOOSE_OBJECT_CATALOG } from '../../physics/looseObject';

export function renderDangerPage(root: HTMLElement, controller: SimViewController | null): SimViewController | null {
  clear(root);
  const s = store.state;
  const aircraft: Aircraft = s.currentAircraft!;
  const helipad: Helipad = s.currentHelipad!;
  if (!s.currentAircraft || !s.currentHelipad) {
    root.append(h('div', { class: 'empty-hint' }, '请先完成机型与停机坪选用'));
    return controller;
  }
  const cfg = s.config;
  const fp = buildFlowParams(aircraft, helipad, cfg.hoverHeight, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence);
  const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
  const safety = recommendedSafetyRadius(fp, s.pedestrianLimit, s.buildings);

  // ===== 视口（复用控制器） =====
  const viewport = h('div', { class: 'viewport' });
  const canvas = h('canvas', { class: 'gpu-canvas' }) as HTMLCanvasElement;
  const overlay = h('canvas', { class: 'overlay' }) as HTMLCanvasElement;
  viewport.append(canvas, overlay);
  viewport.append(
    h('div', { class: 'hud' },
      h('div', { class: 'chip' }, '当前悬停 ', h('b', {}, `${cfg.hoverHeight.toFixed(1)}m (${(cfg.hoverHeight / (aircraft.rotorDiameter / 2)).toFixed(2)}R)`)),
      h('div', { class: 'chip' }, '地面峰值 ', h('b', { class: scan.maxSpeed > s.pedestrianLimit ? 'danger-text' : '' }, `${scan.maxSpeed.toFixed(1)} m/s`)),
      h('div', { class: 'chip' }, '峰值半径 ', h('b', {}, `${scan.radius.toFixed(1)}m`)),
    ),
    h('div', { class: 'legend' },
      h('div', {}, '行人区判定（1.7m 高度）'),
      h('div', { style: 'display:flex;gap:10px;margin-top:6px' },
        h('span', { style: 'color:#ff6b62' }, '● 超限标红'),
        h('span', { style: 'color:#ffe08a' }, '● 安全')),
    ),
  );

  // ===== 侧栏 =====
  const side = h('div', { class: 'sidebar wide scroll-y' });

  // 行人区
  const zoneSection = h('div', {});
  function drawZones(): void {
    clear(zoneSection);
    zoneSection.append(h('div', { class: 'section-title' }, `行人区风速超限判定（阈值 ${s.pedestrianLimit} m/s）`));
    if (s.pedestrianZones.length === 0) {
      zoneSection.append(h('div', { class: 'empty-hint' }, '尚未布置行人区'));
      return;
    }
    const rows = s.pedestrianZones.map((z) => ({ z, r: assessPedestrianZone(fp, z, s.pedestrianLimit, s.buildings) }));
    const anyExceed = rows.some((x) => x.r.exceeded);
    zoneSection.append(
      h('div', { class: 'card', style: anyExceed ? 'border-color:var(--danger)' : 'border-color:var(--ok)' },
        h('div', { style: `font-size:15px;font-weight:700;color:${anyExceed ? 'var(--danger)' : 'var(--ok)'}` },
          anyExceed ? `⚠ ${rows.filter((x) => x.r.exceeded).length} 个行人区风速超限，须清场或改向` : '✓ 所有行人区均在阈值内'),
      ),
      h('table', { class: 'data' },
        h('thead', {}, h('tr', {}, h('th', {}, '行人区'), h('th', {}, '最大风速'), h('th', {}, '蒲福级'), h('th', {}, '状态'))),
        h('tbody', {}, ...rows.map(({ z, r }) =>
          h('tr', {},
            h('td', {}, z.name),
            h('td', { class: r.exceeded ? 'danger-text' : '' }, `${r.maxWind.toFixed(1)} m/s`),
            h('td', {}, beaufort(r.maxWind).label),
            h('td', {}, h('span', { class: 'badge-pill ' + (r.exceeded ? 'red' : 'green') }, r.exceeded ? '超限' : '安全')),
          ))),
      ),
    );
  }

  // 松散物
  const objSection = h('div', {});
  function drawObjects(): void {
    clear(objSection);
    objSection.append(h('div', { class: 'section-title' }, '松散物体吹起风险'));
    if (s.looseObjects.length === 0) {
      objSection.append(h('div', { class: 'empty-hint' }, '尚未布置松散物体'));
      return;
    }
    objSection.append(h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', {}, '物体'), h('th', {}, '临界风速'), h('th', {}, '当地风速'), h('th', {}, '判定'))),
      h('tbody', {}, ...s.looseObjects.map((o) => {
        const cat = LOOSE_OBJECT_CATALOG.find((c) => c.type === o.catalogType);
        if (!cat) return h('tr', {}, h('td', { colspan: '4' }, '未知类型'));
        const uc = criticalLiftWind(cat);
        const [wx, wy] = windAt(fp, o.x, o.y, o.z + cat.size * 0.5, 0);
        const local = Math.hypot(wx, wy);
        const lifted = local >= uc;
        return h('tr', {},
          h('td', {}, cat.label),
          h('td', {}, `${uc.toFixed(1)}`),
          h('td', { class: lifted ? 'danger-text' : '' }, `${local.toFixed(1)}`),
          h('td', {}, h('span', { class: 'badge-pill ' + (lifted ? 'red' : 'green') }, lifted ? '会吹起' : '稳定')),
        );
      })),
    ));
  }

  // 进近方向对比
  const routeSection = h('div', {});
  function drawRoutes(): void {
    clear(routeSection);
    routeSection.append(h('div', { class: 'section-title' }, '进近方向对比（沿下滑路径全段最坏情况）'));
    if (s.routes.length === 0) {
      routeSection.append(h('div', { class: 'empty-hint' }, '暂无进近路线'));
      return;
    }
    const metrics = s.routes.map((route) =>
      assessRoute(
        route,
        (h) => buildFlowParams(aircraft, helipad, h, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence),
        s.pedestrianZones, s.pedestrianLimit, s.buildings,
      ));
    const best = metrics.reduce((a, b) => (a.riskScore <= b.riskScore ? a : b));
    routeSection.append(
      h('table', { class: 'data' },
        h('thead', {}, h('tr', {},
          h('th', {}, '进近路线'), h('th', {}, '方位'), h('th', {}, '地面峰值'),
          h('th', {}, '行人区峰值'), h('th', {}, '超限点'), h('th', {}, '风险分'), h('th', {}, '结论'))),
        h('tbody', {}, ...metrics.map((m) =>
          h('tr', { style: m === best ? 'background:rgba(53,208,127,0.08)' : '' },
            h('td', {}, m.route.name),
            h('td', {}, `${m.route.bearingDeg}°`),
            h('td', {}, `${m.groundMaxWind.toFixed(1)}`),
            h('td', { class: m.pedMaxWind > s.pedestrianLimit ? 'danger-text' : '' }, `${m.pedMaxWind.toFixed(1)}`),
            h('td', {}, String(m.exceedCount)),
            h('td', {}, h('b', { class: m.riskScore > 60 ? 'danger-text' : m.riskScore > 35 ? 'warn' : 'ok-text' }, String(m.riskScore))),
            h('td', {}, m === best ? h('span', { class: 'badge-pill green' }, '推荐') : ''),
          ))),
      ),
    );
  }

  // 安全距离
  const safetySection = h('div', { class: 'card' },
    h('div', { class: 'section-title' }, '推荐安全距离（8 方位最保守值）'),
    h('div', { class: 'stat-grid' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, '安全半径'),
        h('div', { class: 'v warn' }, `${safety.radius.toFixed(1)} `, h('span', { class: 'unit' }, 'm'))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, '折合旋翼半径'),
        h('div', { class: 'v' }, `${(safety.radius / (aircraft.rotorDiameter / 2)).toFixed(2)} R`)),
    ),
    h('div', { style: 'margin-top:8px' },
      h('div', { class: 'muted', style: 'font-size:11px;margin-bottom:4px' }, '各方位安全半径（北/东北/东…顺时针）'),
      h('div', { style: 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px;font-size:11px' },
        ...safety.perBearing.map((r, i) => h('div', { class: 'stat', style: 'padding:5px' },
          h('div', { class: 'k' }, `${['北', '东北', '东', '东南', '南', '西南', '西', '西北'][i]}`),
          h('div', {}, `${r.toFixed(0)}m`)))),
    ),
    labeledField('行人风速阈值 (m/s)', h('input', {
      type: 'range', min: 8, max: 25, step: 0.5, value: s.pedestrianLimit,
      onInput(e: Event) {
        const v = Number((e.target as HTMLInputElement).value);
        store.setPedestrianLimit(v);
        drawZones(); drawObjects(); drawSafetyOnly();
      },
    })),
  );

  function drawSafetyOnly(): void {
    const fp2 = buildFlowParams(aircraft, helipad, cfg.hoverHeight, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence);
    const sf = recommendedSafetyRadius(fp2, store.state.pedestrianLimit, s.buildings);
    const vals = safetySection.querySelectorAll('.stat .v');
    if (vals[0]) vals[0].innerHTML = `${sf.radius.toFixed(1)} <span class="unit">m</span>`;
    if (vals[1]) vals[1].textContent = `${(sf.radius / (aircraft.rotorDiameter / 2)).toFixed(2)} R`;
  }

  side.append(
    h('div', { class: 'section-title' }, '危险区分析'),
    h('div', { class: 'muted', style: 'font-size:12px' },
      `机型 ${aircraft.name} · ${helipad.name} · 采样高度 ${PEDESTRIAN_HEIGHT}m`),
    zoneSection,
    objSection,
    routeSection,
    safetySection,
    h('button', {
      class: 'btn', style: 'width:100%',
      onClick: () => { drawZones(); drawObjects(); drawRoutes(); toast('已按当前参数重新评估', 'ok'); },
    }, '重新评估'),
  );

  drawZones();
  drawObjects();
  drawRoutes();
  root.append(side, viewport);

  let ctl = controller;
  if (ctl) ctl.destroy();
  ctl = new SimViewController(canvas, overlay);
  ctl.showHeatmap = true;
  ctl.init().then(() => {
    ctl!.applyConfig(true);
    ctl!.start();
  }).catch((err) => {
    viewport.append(h('div', { style: 'padding:30px;color:#ff7b73' }, `WebGPU 不可用：${err.message}`));
  });
  return ctl;
}
