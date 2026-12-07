/** 停机坪页：楼顶/地面建坪、TLOF 尺寸、甲板标高、进近基准方向。 */
import { useApp, setState, selectPad, getState, currentSite, currentHeli } from '../store';
import { putPad } from '../db';
import { Card, Field, NumberField, Slider, Pill, Stat } from '../../ui/components';
import { PlanFallback } from '../../ui/PlanFallback';
import type { PadSpec } from '../../data/types';

export function PadPage() {
  const pads = useApp((s) => s.project.pads);
  const padId = useApp((s) => s.padId);
  const approachDeg = useApp((s) => s.approach.fromDeg);
  const summary = useApp((s) => s.summary);
  const heli = useApp((s) => s.project.helicopters.find((h) => h.id === s.heliId));
  const pad = pads.find((p) => p.id === padId);
  const site = currentSite();

  if (!pad || !site) return <div className="empty">尚无停机坪</div>;

  const update = (p: PadSpec) => {
    const st = getState();
    setState({ project: { ...st.project, pads: st.project.pads.map((x) => (x.id === p.id ? p : x)) }, saved: false });
    putPad(p);
  };

  const zones = summary?.zones ?? [];
  const speeds: Record<string, number> = {};
  summary?.pedestrians.forEach((p) => (speeds[p.zoneId] = p.speed));

  const rotorD = heli?.rotorDiameter ?? 14;

  return (
    <div className="split">
      <div className="viewport-wrap" style={{ borderRight: '1px solid var(--line)' }}>
        <PlanFallback
          inputs={{
            site,
            pad,
            zones,
            debris: [],
            pedestrianSpeeds: speeds,
            approachFromDeg: approachDeg,
            showDebris: false,
            showZones: true,
          }}
        />
        <div className="hud tl" style={{ pointerEvents: 'none' }}>
          <div className="xs faint">平面布置 · 右侧切换停机坪</div>
        </div>
      </div>
      <div className="side">
        <Card title="停机坪列表" tag={`${pads.length} 个`}>
          <div className="list">
            {pads.map((p) => (
              <button
                key={p.id}
                className={'list-row' + (p.id === padId ? ' on' : '')}
                onClick={() => selectPad(p.id)}
                style={{ width: '100%', background: 'transparent', border: 0, textAlign: 'left' }}
              >
                <span className="dot" style={{ background: p.kind === 'rooftop' ? '#5eb0f2' : '#34c98a' }} />
                <div className="grow">
                  <div>{p.name}</div>
                  <div className="xs faint">
                    {p.kind === 'rooftop' ? '楼顶' : '地面'} · {p.shape === 'circle' ? `Ø${p.size} m` : `${p.size}×${p.size} m`}
                    {p.kind === 'rooftop' ? ` · 标高 ${p.elevation} m` : ''}
                  </div>
                </div>
                <span className="xs mono faint">{p.nominatedApproachDeg}°</span>
              </button>
            ))}
          </div>
        </Card>

        <Card title="坪体参数" tag={pad.id}>
          <div className="stack">
            <Field label="名称">
              <input value={pad.name} onChange={(e) => update({ ...pad, name: e.target.value })} />
            </Field>
            <Field label="建坪方式">
              <div className="seg">
                <button className={pad.kind === 'rooftop' ? 'on' : ''} onClick={() => update({ ...pad, kind: 'rooftop', elevation: pad.elevation || 30 })}>楼顶</button>
                <button className={pad.kind === 'ground' ? 'on' : ''} onClick={() => update({ ...pad, kind: 'ground', elevation: 0 })}>地面</button>
              </div>
            </Field>
            <div className="field-grid">
              <NumberField label="TLOF 尺寸" unit="m" value={pad.size} min={8} max={80} step={0.5} onChange={(v) => update({ ...pad, size: v })} />
              <Field label="形状">
                <div className="seg">
                  <button className={pad.shape === 'circle' ? 'on' : ''} onClick={() => update({ ...pad, shape: 'circle' })}>圆</button>
                  <button className={pad.shape === 'square' ? 'on' : ''} onClick={() => update({ ...pad, shape: 'square' })}>方</button>
                </div>
              </Field>
            </div>
            {pad.kind === 'rooftop' && (
              <NumberField label="甲板标高" unit="m" value={pad.elevation} min={3} max={260} step={1} onChange={(v) => update({ ...pad, elevation: v })} />
            )}
            <NumberField label="名义进近方向" unit="° 来向" value={pad.nominatedApproachDeg} min={0} max={359} step={5} onChange={(v) => update({ ...pad, nominatedApproachDeg: v })} />
            <Slider
              label="TLOF 尺寸 / 旋翼直径"
              value={pad.size / rotorD}
              min={0.4}
              max={4}
              step={0.05}
              format={(v) => `${v.toFixed(2)} × D`}
              onChange={(v) => update({ ...pad, size: Math.max(8, Math.min(80, v * rotorD)) })}
            />
            <div className="alert small" style={{ borderColor: 'var(--line)', background: 'var(--panel-2)', color: 'var(--text-dim)' }}>
              楼顶坪的甲板标高决定溢出流的下落高度：下洗粒子沿甲板边缘溢出，在下方楼面或地面形成二次落点，可在「危险区」页查看。
            </div>
          </div>
        </Card>

        <Card title="坪面指标">
          <div className="kpi-grid">
            <Stat value={pad.shape === 'circle' ? `Ø${pad.size}` : `${pad.size}²`} label={pad.shape === 'circle' ? 'TLOF 直径 m' : 'TLOF 边长 m'} />
            <Stat value={`${pad.elevation} m`} label="工作面标高" />
            <Stat value={pad.kind === 'rooftop' ? '楼顶' : '地面'} label="建坪方式" />
            <Stat value={`${pad.nominatedApproachDeg}°`} label="名义进近来向" />
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <Pill tone="none">{site.name}</Pill>
            <Pill tone="none">{site.buildings.length} 栋建筑</Pill>
            <Pill tone="none">{heli?.name ?? '—'} · D {rotorD} m</Pill>
          </div>
        </Card>
      </div>
    </div>
  );
}

void currentHeli;
