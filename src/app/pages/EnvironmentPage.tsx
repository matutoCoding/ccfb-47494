/** 周边环境页：可摆放周边建筑、行人区与松散物，并实时预览风向影响。 */
import { useEffect, useRef, useState } from 'react';
import { useApp, getState, setState, currentSite, currentPad } from '../store';
import { putSite, withBuilding, removeBuilding, withPedestrian, removePedestrian, withLoose, removeLoose, moveLoose } from '../db';
import { Card, Field, NumberField, Slider, Pill, Modal } from '../../ui/components';
import { drawPlan } from '../../ui/PlanFallback';
import { compassLabel } from '../../physics/assess';
import type { BuildingSpec, LooseObjectSpec, PedestrianZone, Vec2 } from '../../data/types';

type Tool = 'none' | 'building' | 'pedestrian' | 'loose';

export function EnvironmentPage() {
  const site = currentSite();
  const pad = currentPad();
  const summary = useApp((s) => s.summary);
  const ambientSpeed = useApp((s) => s.ambientSpeed);
  const ambientFromDeg = useApp((s) => s.ambientFromDeg);
  const turbulence = useApp((s) => s.turbulence);
  const approachDeg = useApp((s) => s.approach.fromDeg);
  const [tool, setTool] = useState<Tool>('none');
  const [sel, setSel] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const zones = summary?.zones ?? [];
  const speeds: Record<string, number> = {};
  summary?.pedestrians.forEach((p) => (speeds[p.zoneId] = p.speed));

  // draw
  useEffect(() => {
    const canvas = canvasRef.current;
    const box = wrapRef.current;
    if (!canvas || !box || !site || !pad) return;
    let raf = 0;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPlan(ctx, w, h, {
        site,
        pad,
        zones,
        debris: [],
        pedestrianSpeeds: speeds,
        approachFromDeg: approachDeg,
        showDebris: false,
        showZones: true,
      });
      // wind arrow from the ambient direction
      drawWind(ctx, w, ambientFromDeg, ambientSpeed);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site, pad, zones, ambientSpeed, ambientFromDeg, approachDeg]);

  if (!site || !pad) return <div className="empty">请先选择停机坪</div>;

  const persist = (s: typeof site) => {
    const st = getState();
    setState({ project: { ...st.project, sites: st.project.sites.map((x) => (x.id === s.id ? s : x)) }, saved: false, dirty: true });
    putSite(s);
  };

  const toWorld = (clientX: number, clientY: number): Vec2 => {
    const box = wrapRef.current!;
    const rect = box.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    let ext = 52;
    for (const b of site.buildings) ext = Math.max(ext, Math.abs(b.center.x) + b.width / 2 + 6, Math.abs(b.center.y) + b.depth / 2 + 6);
    for (const z of site.pedestrianZones) ext = Math.max(ext, Math.abs(z.center.x) + z.radius + 6, Math.abs(z.center.y) + z.radius + 6);
    for (const z of zones) ext = Math.max(ext, z.radius + 6);
    ext = Math.min(200, Math.max(ext * 1.06, 30));
    const scale = Math.min(w, h) / (2 * ext);
    const x = (clientX - rect.left - w / 2) / scale;
    const y = -(clientY - rect.top - h / 2) / scale;
    return { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 };
  };

  const onCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e.clientX, e.clientY);
    if (tool === 'building') {
      const b: BuildingSpec = {
        id: `b-${Date.now()}`,
        name: `周边建筑 ${site.buildings.length + 1}`,
        center: p,
        width: 16,
        depth: 12,
        height: 18,
      };
      persist(withBuilding(site, b));
      setSel(b.id);
      setTool('none');
    } else if (tool === 'pedestrian') {
      const z: PedestrianZone = {
        id: `pz-${Date.now()}`,
        name: `行人区 ${site.pedestrianZones.length + 1}`,
        center: p,
        radius: 8,
        occupancy: 15,
        flowPerHour: 110,
      };
      persist(withPedestrian(site, z));
      setSel(z.id);
      setTool('none');
    } else if (tool === 'loose') {
      const o: LooseObjectSpec = {
        id: `lo-${Date.now()}`,
        name: `松散物 ${site.looseObjects.length + 1}`,
        kind: 'cover',
        position: p,
        mass: 8,
        area: 1.8,
        dragCoefficient: 1,
        friction: 0.32,
        tethered: false,
      };
      persist(withLoose(site, o));
      setSel(o.id);
      setTool('none');
    } else {
      // hit test: nearest object
      let best: { id: string; d: number } | null = null;
      for (const b of site.buildings) {
        const d = Math.hypot(b.center.x - p.x, b.center.y - p.y);
        if (d < Math.max(b.width, b.depth) / 2) best = pick(best, b.id, d);
      }
      for (const z of site.pedestrianZones) {
        const d = Math.hypot(z.center.x - p.x, z.center.y - p.y);
        if (d < z.radius) best = pick(best, z.id, d);
      }
      for (const o of site.looseObjects) {
        const d = Math.hypot(o.position.x - p.x, o.position.y - p.y);
        if (d < 2.5) best = pick(best, o.id, d);
      }
      const chosen = best ? (best as { id: string; d: number }).id : null;
      setSel(chosen);
      if (chosen && site.looseObjects.some((o) => o.id === chosen)) setDragId(chosen);
    }
  };

  const selectedBuilding = site.buildings.find((b) => b.id === sel);
  const selectedZone = site.pedestrianZones.find((z) => z.id === sel);
  const selectedLoose = site.looseObjects.find((o) => o.id === sel);
  const selectedDebris = summary?.debris.find((d) => d.objectId === sel);

  return (
    <div className="split">
      <div className="viewport-wrap" ref={wrapRef} style={{ borderRight: '1px solid var(--line)' }}>
        <canvas
          ref={canvasRef}
          className="viewport"
          style={{ cursor: tool !== 'none' ? 'crosshair' : 'pointer' }}
          onPointerDown={onCanvasDown}
          onPointerMove={(e) => {
            if (dragId) {
              const p = toWorld(e.clientX, e.clientY);
              persist(moveLoose(site, dragId, p));
            }
          }}
          onPointerUp={() => setDragId(null)}
          onPointerLeave={() => setDragId(null)}
        />
        <div className="hud tl" style={{ pointerEvents: 'auto' }}>
          <div className="viewport-tools">
            <button className={'btn sm' + (tool === 'building' ? ' primary' : '')} onClick={() => setTool('building')}>+ 建筑</button>
            <button className={'btn sm' + (tool === 'pedestrian' ? ' primary' : '')} onClick={() => setTool('pedestrian')}>+ 行人区</button>
            <button className={'btn sm' + (tool === 'loose' ? ' primary' : '')} onClick={() => setTool('loose')}>+ 松散物</button>
            {tool !== 'none' && <button className="btn sm ghost" onClick={() => setTool('none')}>取消</button>}
          </div>
          {tool !== 'none' && <div className="xs faint" style={{ marginTop: 6 }}>在平面图上点击放置</div>}
        </div>
        <div className="hud br" style={{ pointerEvents: 'none' }}>
          <div className="xs mono">
            风向 {compassLabel(ambientFromDeg)} · {ambientSpeed.toFixed(1)} m/s · Ti {turbulence.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="side">
        <Card title="环境气象" tag={site.id}>
          <div className="stack">
            <Field label="场地名称">
              <input value={site.name} onChange={(e) => persist({ ...site, name: e.target.value })} />
            </Field>
            <Slider
              label="环境风速（10 m 参考高度）"
              unit="m/s"
              value={ambientSpeed}
              min={0}
              max={20}
              step={0.1}
              onChange={(v) => {
                const st = getState();
                setState({ ambientSpeed: v, project: { ...st.project, sites: st.project.sites.map((s) => (s.id === site.id ? { ...s, ambientWindSpeed: v } : s)) }, saved: false });
                putSite({ ...site, ambientWindSpeed: v });
              }}
            />
            <Slider
              label="风向（来向）"
              value={ambientFromDeg}
              min={0}
              max={359}
              step={5}
              format={(v) => compassLabel(v)}
              onChange={(v) => {
                const st = getState();
                setState({ ambientFromDeg: v });
                putSite({ ...site, ambientWindFromDeg: v });
                void st;
              }}
            />
            <Slider
              label="湍流强度 Ti"
              value={turbulence}
              min={0}
              max={0.35}
              step={0.01}
              onChange={(v) => {
                setState({ turbulence: v });
                putSite({ ...site, turbulence: v });
              }}
            />
            <div className="xs faint">
              湍流强度用于粒子场的脉动幅度与暂时性阵风描述；下洗峰值本身已是瞬时峰值（Ferguson 口径），
              因此不在此重复放大。环境风在行人区风速中按矢量和计入。
            </div>
          </div>
        </Card>

        {selectedBuilding && (
          <Card title="选中建筑" tag={selectedBuilding.id} right={<button className="btn sm danger" onClick={() => { persist(removeBuilding(site, selectedBuilding.id)); setSel(null); }}>删除</button>}>
            <div className="stack">
              <Field label="名称"><input value={selectedBuilding.name} onChange={(e) => persist(withBuilding(site, { ...selectedBuilding, name: e.target.value }))} /></Field>
              <div className="field-grid">
                <NumberField label="长（东西）" unit="m" value={selectedBuilding.width} min={3} max={120} onChange={(v) => persist(withBuilding(site, { ...selectedBuilding, width: v }))} />
                <NumberField label="宽（南北）" unit="m" value={selectedBuilding.depth} min={3} max={120} onChange={(v) => persist(withBuilding(site, { ...selectedBuilding, depth: v }))} />
                <NumberField label="高度" unit="m" value={selectedBuilding.height} min={2} max={260} onChange={(v) => persist(withBuilding(site, { ...selectedBuilding, height: v }))} />
                <NumberField label="位置 X" unit="m" value={selectedBuilding.center.x} step={0.5} onChange={(v) => persist(withBuilding(site, { ...selectedBuilding, center: { ...selectedBuilding.center, x: v } }))} />
                <NumberField label="位置 Y" unit="m" value={selectedBuilding.center.y} step={0.5} onChange={(v) => persist(withBuilding(site, { ...selectedBuilding, center: { ...selectedBuilding.center, y: v } }))} />
              </div>
            </div>
          </Card>
        )}

        {selectedZone && (
          <Card title="选中行人区" tag={selectedZone.id} right={<button className="btn sm danger" onClick={() => { persist(removePedestrian(site, selectedZone.id)); setSel(null); }}>删除</button>}>
            <div className="stack">
              <Field label="名称"><input value={selectedZone.name} onChange={(e) => persist(withPedestrian(site, { ...selectedZone, name: e.target.value }))} /></Field>
              <div className="field-grid">
                <NumberField label="半径" unit="m" value={selectedZone.radius} min={2} max={40} onChange={(v) => persist(withPedestrian(site, { ...selectedZone, radius: v }))} />
                <NumberField label="人数（高峰）" unit="人" value={selectedZone.occupancy} min={0} max={500} onChange={(v) => persist(withPedestrian(site, { ...selectedZone, occupancy: v }))} />
              </div>
              <Pill tone={speeds[selectedZone.id] >= 26 ? 'bad' : speeds[selectedZone.id] >= 20 ? 'warn' : 'ok'}>
                当前峰值 {speeds[selectedZone.id]?.toFixed(1) ?? '—'} m/s
              </Pill>
            </div>
          </Card>
        )}

        {selectedLoose && (
          <Card
            title="选中松散物"
            tag={selectedLoose.id}
            right={<button className="btn sm danger" onClick={() => { persist(withLoose(site, { ...selectedLoose, id: '__del' }) as LooseObjectSpec); const st = getState(); setState({ project: { ...st.project, sites: st.project.sites.map((s) => (s.id === site.id ? { ...s, looseObjects: s.looseObjects.filter((o) => o.id !== selectedLoose.id) } : s)) } }); setSel(null); }}>删除</button>}
          >
            <div className="stack">
              <Field label="名称"><input value={selectedLoose.name} onChange={(e) => persist(withLoose(site, { ...selectedLoose, name: e.target.value }))} /></Field>
              <div className="field-grid">
                <Field label="类型">
                  <select value={selectedLoose.kind} onChange={(e) => persist(withLoose(site, { ...selectedLoose, kind: e.target.value as LooseObjectSpec['kind'] }))}>
                    <option value="cover">薄板/外机罩</option>
                    <option value="bin">箱体/垃圾桶</option>
                    <option value="cone">路锥</option>
                    <option value="tarp">防雨布/网</option>
                    <option value="cart">推车/框架</option>
                  </select>
                </Field>
                <NumberField label="质量" unit="kg" value={selectedLoose.mass} min={0.5} max={500} onChange={(v) => persist(withLoose(site, { ...selectedLoose, mass: v }))} />
                <NumberField label="迎风面积" unit="m²" value={selectedLoose.area} min={0.05} max={30} step={0.05} onChange={(v) => persist(withLoose(site, { ...selectedLoose, area: v }))} />
                <NumberField label="摩擦系数" value={selectedLoose.friction} min={0} max={1} step={0.01} onChange={(v) => persist(withLoose(site, { ...selectedLoose, friction: v }))} />
              </div>
              <label className="chk">
                <input type="checkbox" checked={selectedLoose.tethered} onChange={(e) => persist(withLoose(site, { ...selectedLoose, tethered: e.target.checked }))} />
                已系留固定（不评估飞散）
              </label>
              {selectedDebris && (
                <div className={`alert ${selectedDebris.launched ? '' : 'ok'} small`}>
                  {selectedDebris.launched
                    ? `被吹起：起飞速度 ${selectedDebris.launchSpeed.toFixed(1)} m/s，最大离地 ${selectedDebris.maxHeight.toFixed(1)} m，飞行 ${selectedDebris.flightDistance.toFixed(0)} m，${selectedDebris.outcome}`
                    : selectedDebris.outcome}
                </div>
              )}
            </div>
          </Card>
        )}

        {!sel && (
          <Card title="环境对象统计">
            <div className="stack">
              <div className="row small"><span className="grow">建筑</span><span className="mono">{site.buildings.length}</span></div>
              <div className="row small"><span className="grow">行人区</span><span className="mono">{site.pedestrianZones.length}</span></div>
              <div className="row small"><span className="grow">松散物</span><span className="mono">{site.looseObjects.length}</span></div>
              <div className="xs faint">点击平面图上的对象可选中并编辑；拖拽松散物可在甲板上移动。</div>
            </div>
          </Card>
        )}
        {!sel && site.looseObjects.length > 0 && (
          <Card title="松散物清单" tag="点击选中">
            <div className="list">
              {site.looseObjects.map((o) => (
                <button key={o.id} className="list-row" style={{ width: '100%', background: 'transparent', border: 0, textAlign: 'left' }} onClick={() => setSel(o.id)}>
                  <span className="dot" style={{ background: '#967dce' }} />
                  <span className="grow small">{o.name}</span>
                  <span className="xs mono faint">{o.mass}kg</span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function pick(cur: { id: string; d: number } | null, id: string, d: number): { id: string; d: number } {
  if (!cur || d < cur.d) return { id, d };
  return cur;
}

function drawWind(ctx: CanvasRenderingContext2D, w: number, fromDeg: number, speed: number) {
  const a = (fromDeg * Math.PI) / 180;
  const cx = w - 64;
  const cy = 64;
  const toX = Math.sin(a) * -1;
  const toY = Math.cos(a) * -1;
  ctx.save();
  ctx.strokeStyle = 'rgba(150,205,250,0.9)';
  ctx.fillStyle = 'rgba(150,205,250,0.9)';
  ctx.lineWidth = 1.6;
  const len = 16 + Math.min(20, speed * 1.8);
  ctx.beginPath();
  ctx.moveTo(cx - toX * len * 0.5, cy + toY * len * 0.5);
  ctx.lineTo(cx + toX * len * 0.5, cy - toY * len * 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + toX * (len * 0.5 + 5), cy - toY * (len * 0.5 + 5));
  ctx.lineTo(cx + toX * len * 0.5 + toY * 5, cy - toY * len * 0.5 + toX * 5);
  ctx.lineTo(cx + toX * len * 0.5 - toY * 5, cy - toY * len * 0.5 - toX * 5);
  ctx.closePath();
  ctx.fill();
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillText(`${speed.toFixed(1)} m/s`, cx - 22, cy + 30);
  ctx.restore();
}

void Modal;
