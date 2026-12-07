/**
 * App shell: rail navigation, top bar, and page routing.
 */
import { useEffect } from 'react';
import { PAGES, getState, setState, useApp, currentHeli, currentPad, currentSite, siteForPad, selectPad } from './store';
import { loadProject, putSetting, reseedDemo } from './db';
import { APP_CSS, CSS } from '../ui/styles';
import { AircraftPage } from './pages/AircraftPage';
import { PadPage } from './pages/PadPage';
import { EnvironmentPage } from './pages/EnvironmentPage';
import { SimulationPage } from './pages/SimulationPage';
import { ZonesPage } from './pages/ZonesPage';
import { ReportPage } from './pages/ReportPage';

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const s = document.createElement('style');
  s.textContent = CSS + APP_CSS;
  document.head.appendChild(s);
}

export function App() {
  injectStyles();
  const page = useApp((s) => s.page);
  const project = useApp((s) => s.project);
  const padId = useApp((s) => s.padId);
  const saved = useApp((s) => s.saved);

  // initial load
  useEffect(() => {
    let alive = true;
    loadProject().then((p) => {
      if (!alive) return;
      const lastPad = (p.settings['padId'] as string) || p.pads[0]?.id;
      const pad = p.pads.find((x) => x.id === lastPad) ?? p.pads[0];
      const site = pad ? siteForPad(p.pads, p.sites, pad.id) : p.sites[0] ?? null;
      const heliId = (p.settings['heliId'] as string) || p.helicopters[0]?.id;
      setState({
        project: p,
        padId: pad ? pad.id : getState().padId,
        siteId: site ? site.id : getState().siteId,
        heliId,
        particleCount: Number(p.settings['particleCount']) || getState().particleCount,
        hoverHeight: Number(p.settings['hoverHeight']) || getState().hoverHeight,
        approach: pad ? { ...getState().approach, fromDeg: pad.nominatedApproachDeg } : getState().approach,
        saved: true,
        dirty: false,
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  // persist the active pad on change (cheap, keeps refresh stable)
  useEffect(() => {
    if (!padId) return;
    putSetting('padId', padId);
    putSetting('heliId', getState().heliId);
  }, [padId, project]);

  const heli = currentHeli();
  const pad = currentPad();
  const site = currentSite();

  const pageDef = PAGES.find((p) => p.key === page)!;
  const groups = groupPadsBySite(project);

  return (
    <div className="shell">
      <nav className="rail">
        <div className="brand">
          <div className="brand-mark">
            <span className="brand-dot" />
            <h1>旋翼下洗流评估</h1>
          </div>
          <div className="sub">DOWNWASH / OUTWASH · v1.0</div>
        </div>
        <div className="nav">
          {PAGES.map((p, i) => (
            <button key={p.key} className={'nav-item' + (page === p.key ? ' active' : '')} onClick={() => setState({ page: p.key })}>
              <span className="nav-ico">{p.icon}</span>
              <span>{p.label}</span>
              <span className="nav-num">{String(i + 1).padStart(2, '0')}</span>
            </button>
          ))}
        </div>
        <div className="rail-foot">
          <div className="xs faint" style={{ letterSpacing: '0.06em' }}>测试场景（3 个停机坪）</div>
          <div className="mini-scn">
            {groups.map((g) => (
              <button
                key={g.siteId}
                className={g.padIds.includes(padId) ? 'on' : ''}
                onClick={() => selectPad(g.padIds[0])}
                title={g.name}
              >
                {g.short}
              </button>
            ))}
          </div>
          <div className="row" style={{ marginTop: 2 }}>
            <span className="xs faint grow">{saved ? '已保存到 IndexedDB' : '有未保存更改'}</span>
            <button
              className="btn ghost sm"
              onClick={async () => {
                await reseedDemo();
                const p = await loadProject();
                setState({ project: p, saved: true, dirty: true });
              }}
              title="恢复三个示例场景（保留报告）"
            >
              重置
            </button>
          </div>
        </div>
      </nav>
      <div className="work">
        <div className="topbar">
          <h2>{pageDef.label}</h2>
          <span className="crumb">
            {site?.name ?? '—'} · {pad?.name ?? '—'} · {heli?.name ?? '—'}
          </span>
          <div className="topbar-right">
            <GpuStatus />
          </div>
        </div>
        <div className="body">
          {page === 'aircraft' && <AircraftPage />}
          {page === 'pad' && <PadPage />}
          {page === 'environment' && <EnvironmentPage />}
          {page === 'simulation' && <SimulationPage />}
          {page === 'zones' && <ZonesPage />}
          {page === 'report' && <ReportPage />}
        </div>
      </div>
    </div>
  );
}

function GpuStatus() {
  const ready = useApp((s) => s.gpuReady);
  const reason = useApp((s) => s.gpuReason);
  const fps = useApp((s) => s.fps);
  const n = useApp((s) => s.particleCount);
  return (
    <span className="gpu-badge" title={reason || 'WebGPU 渲染中'}>
      <span className="dot" style={{ background: ready ? 'var(--green)' : 'var(--amber)' }} />
      {ready ? `WebGPU · ${fps} fps · ${fmtK(n)} 粒子` : '2D 回退模式'}
    </span>
  );
}

function insideFootprint(p: { x: number; y: number }, b: { center: { x: number; y: number }; width: number; depth: number }): boolean {
  return Math.abs(p.x - b.center.x) <= b.width / 2 + 20 && Math.abs(p.y - b.center.y) <= b.depth / 2 + 20;
}

export function fmtK(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k';
  return String(n);
}

export function groupPadsBySite(project: { pads: Array<{ id: string; name: string; buildingId?: string; center?: { x: number; y: number } }>; sites: Array<{ id: string; name: string; buildings: Array<{ id: string; center: { x: number; y: number }; width: number; depth: number }> }> }) {
  return project.sites.map((s) => ({
    siteId: s.id,
    name: s.name,
    short: s.name.replace(/^市立|^城东|^滨江/, '').slice(0, 8),
    padIds: project.pads
      .filter((p) => {
        if (p.buildingId) return s.buildings.some((b) => b.id === p.buildingId);
        return s.buildings.some((b) => p.center && insideFootprint(p.center, b));
      })
      .map((p) => p.id),
  })).filter((g) => g.padIds.length);
}
