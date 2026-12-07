/** 机型页：录旋翼直径、重量（MTOM），派生盘载荷 / 悬停诱导速度。 */
import { useState } from 'react';
import { setState, useApp, currentHeli } from '../store';
import { putHeli } from '../db';
import { Card, Field, NumberField, Stat, Pill } from '../../ui/components';
import { airDensity, inducedVelocity, diskLoading } from '../../physics/rotorwash';
import { ZONE_STYLE } from '../../physics/assess';
import type { HelicopterSpec } from '../../data/types';

export function AircraftPage() {
  const helis = useApp((s) => s.project.helicopters);
  const heliId = useApp((s) => s.heliId);
  const pad = useApp((s) => s.project.pads.find((p) => p.id === s.padId));
  const heli = currentHeli();
  const [editing, setEditing] = useState<string | null>(null);

  const elevation = pad?.elevation ?? 0;
  const rho = airDensity(15, elevation);
  const spec = heli ? { radius: heli.rotorDiameter / 2, massKg: heli.mtom, rho } : null;
  const vi = spec ? inducedVelocity(spec) : 0;
  const dl = spec ? diskLoading(spec) : 0;
  const discArea = spec ? Math.PI * spec.radius ** 2 : 0;
  const twoVi = 2 * vi;

  return (
    <div className="content">
      <div className="page-grid">
        <Card
          title="机型库"
          tag={`${helis.length} 个机型`}
          right={
            <button
              className="btn sm"
              onClick={() => {
                const id = `custom-${Date.now()}`;
                const h: HelicopterSpec = {
                  id,
                  name: '新型号',
                  manufacturer: '自建',
                  rotorDiameter: 12,
                  mtom: 4500,
                  blades: 4,
                  note: '手动录入',
                  color: '#9aa7bb',
                };
                setState({ project: { ...useApp.getState().project, helicopters: [...helis, h] }, heliId: id });
                putHeli(h);
                setEditing(id);
              }}
            >
              + 新增机型
            </button>
          }
        >
          <div className="list">
            {helis.map((h) => {
              const s = { radius: h.rotorDiameter / 2, massKg: h.mtom, rho };
              const v = inducedVelocity(s);
              const loading = diskLoading(s);
              return (
                <div key={h.id} className={'list-row' + (h.id === heliId ? ' on' : '')}>
                  <span className="dot" style={{ background: h.color }} />
                  <button
                    className="btn ghost"
                    style={{ padding: 0, textAlign: 'left', flex: 1 }}
                    onClick={() => setState({ heliId: h.id })}
                  >
                    <div style={{ fontWeight: 600 }}>{h.name}</div>
                    <div className="xs faint">
                      {h.manufacturer} · D {h.rotorDiameter} m · {h.mtom} kg · {h.blades} 桨叶
                    </div>
                  </button>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono small">{twoVi.toFixed(1)} m/s</div>
                    <div className="xs faint">{loading.toFixed(0)} kg/m²</div>
                  </div>
                  <button className="btn ghost sm icon" onClick={() => setEditing(editing === h.id ? null : h.id)}>
                    ✎
                  </button>
                </div>
              );
            })}
          </div>
        </Card>

        <Card title="当前机型参数" tag={heli ? heli.id : '—'}>
          {heli ? (
            <div className="stack">
              <Field label="型号名称">
                <input value={heli.name} onChange={(e) => updateHeli({ ...heli, name: e.target.value })} />
              </Field>
              <div className="field-grid">
                <NumberField
                  label="旋翼直径 D"
                  unit="m"
                  value={heli.rotorDiameter}
                  min={4}
                  max={36}
                  step={exactStep(heli.rotorDiameter)}
                  onChange={(v) => updateHeli({ ...heli, rotorDiameter: v })}
                />
                <NumberField
                  label="最大起飞重量 MTOM"
                  unit="kg"
                  value={heli.mtom}
                  min={200}
                  max={60000}
                  step={50}
                  onChange={(v) => updateHeli({ ...heli, mtom: v })}
                />
                <NumberField label="主旋翼桨叶数" unit="片" value={heli.blades} min={2} max={12} onChange={(v) => updateHeli({ ...heli, blades: Math.round(v) })} />
                <Field label="配色">
                  <input
                    type="color"
                    value={heli.color}
                    onChange={(e) => updateHeli({ ...heli, color: e.target.value })}
                    style={{ width: '100%', height: 32, background: 'transparent', border: '1px solid var(--line-2)', borderRadius: 6 }}
                  />
                </Field>
              </div>
              <Field label="备注">
                <input
                  type="text"
                  value={heli.note ?? ''}
                  onChange={(e) => updateHeli({ ...heli, note: e.target.value })}
                />
              </Field>
              <div className="hr" />
              <div className="kpi-grid">
                <Stat value={`${discArea.toFixed(1)} m²`} label="桨盘面积" />
                <Stat value={`${dl.toFixed(1)} kg/m²`} label="盘载荷 DL" />
                <Stat value={`${vi.toFixed(2)} m/s`} label="悬停诱导速度 Vi" tone="var(--accent)" />
                <Stat value={`${twoVi.toFixed(1)} m/s`} label="理论下洗 2Vi" tone="var(--amber)" />
              </div>
              <div className="alert ok small">
                按动量理论，2Vi 是无地效悬停时桨盘下方远场的理论最大下洗速度。贴近甲板后的实际地面风速由
                地面效应系数放大，峰值出现在 r/R≈1.7 处，见「下洗仿真」页。
              </div>
              {editing === heli.id && (
                <div className="alert warn small">
                  编辑会立即影响所有停机坪评估；恢复默认可在左侧「重置」。
                </div>
              )}
            </div>
          ) : (
            <div className="empty">先在机型库中选择一个机型</div>
          )}
        </Card>

        <Card title="机型对比" tag="按 2Vi 排序（同一密度）">
          <div className="list">
            {[...helis]
              .sort((a, b) => b.rotorDiameter / b.mtom - a.rotorDiameter / a.mtom)
              .map((h) => {
                const s = { radius: h.rotorDiameter / 2, massKg: h.mtom, rho };
                const v = 2 * inducedVelocity(s);
                const max = Math.max(...helis.map((x) => 2 * inducedVelocity({ radius: x.rotorDiameter / 2, massKg: x.mtom, rho })));
                const pct = (v / max) * 100;
                const tone = v >= ZONE_STYLE.hazard.limit ? 'var(--red)' : v >= ZONE_STYLE.caution.limit ? 'var(--orange)' : v >= ZONE_STYLE.comfort.limit ? 'var(--amber)' : 'var(--green)';
                return (
                  <div key={h.id} className="stack" style={{ gap: 4, marginBottom: 8 }}>
                    <div className="row small">
                      <span className="grow">{h.name}</span>
                      <span className="mono" style={{ color: tone }}>{v.toFixed(1)} m/s</span>
                      <span className="xs faint">{v >= ZONE_STYLE.hazard.limit ? '≥26 抛掷' : v >= ZONE_STYLE.caution.limit ? '≥20 危险' : v >= ZONE_STYLE.comfort.limit ? '≥15 警戒' : '安全'}</span>
                    </div>
                    <div className="bar">
                      <span style={{ width: `${pct}%`, background: tone }} />
                    </div>
                  </div>
                );
              })}
          </div>
        </Card>
      </div>
      {heli && (
        <div style={{ marginTop: 14, display: 'flex', gap: 8 }}>
          <Pill tone="none">
            密度 ρ = {rho.toFixed(3)} kg/m³（15 °C，海拔 {elevation} m）
          </Pill>
          <Pill tone="none">评估按 MTOM 保守取重</Pill>
        </div>
      )}
    </div>
  );
}

function exactStep(v: number): number {
  return v < 10 ? 0.1 : 0.2;
}

function updateHeli(h: HelicopterSpec) {
  const st = useApp.getState();
  setState({
    project: { ...st.project, helicopters: st.project.helicopters.map((x) => (x.id === h.id ? h : x)) },
    saved: false,
    dirty: true,
  });
  putHeli(h);
}
