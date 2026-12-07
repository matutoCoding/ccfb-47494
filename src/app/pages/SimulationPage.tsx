/** 下洗仿真页：3D 粒子场 + 悬停高度/进近路线 + 实时地面风速。 */
import { useMemo, useState } from 'react';
import { useApp, getState, setState, currentPad, currentSite, currentHeli } from '../store';
import { putSetting } from '../db';
import { Viewport } from '../../ui/Viewport';
import { Card, Slider, Field, NumberField, Stat, Pill, Seg, formatNum, speedTone } from '../../ui/components';
import { useAssessment, useCamera } from '../hooks';
import { compassLabel, ZONE_STYLE, verdictFor } from '../../physics/assess';
import { inducedVelocity, PERSONNEL_LIMITS } from '../../physics/rotorwash';
import { HeightChart } from '../../ui/HeightChart';
import { defaultCamera } from '../../sim/scene';

export function SimulationPage() {
  const summary = useApp((s) => s.summary);
  const env = useApp((s) => s.env);
  const camera = useCamera();
  const hover = useApp((s) => s.hoverHeight);
  const approach = useApp((s) => s.approach);
  const playing = useApp((s) => s.playing);
  const particles = useApp((s) => s.particleCount);
  const heli = currentHeli();
  const pad = currentPad();
  const site = currentSite();
  const [mode, setMode] = useState<'3d' | 'plan'>('3d');
  useAssessment();

  const speeds: Record<string, number> = {};
  summary?.pedestrians.forEach((p) => (speeds[p.zoneId] = p.speed));
  const R = (heli?.rotorDiameter ?? 14) / 2;
  const vi2 = summary?.downwash2Vi ?? 0;
  const verdict = summary ? verdictFor(summary) : null;
  const worst = summary?.pedestrians[0] ?? null;
  const sweepMark = useMemo(() => {
    if (!summary) return undefined;
    const pts = summary.heightSweep;
    let bestIdx = 0;
    let d = Infinity;
    pts.forEach((p, i) => {
      const dd = Math.abs(p.height - hover);
      if (dd < d) {
        d = dd;
        bestIdx = i;
      }
    });
    return bestIdx;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary?.heightSweep, hover]);

  if (!pad || !site || !heli) return <div className="empty">请先选择停机坪与机型</div>;

  const resetView = () => {
    const st = getState();
    const s = st.project.sites.find((x) => x.id === st.siteId);
    const p = st.project.pads.find((x) => x.id === st.padId);
    if (s && p) setState({ camera: defaultCamera(s, p) });
  };

  const setHover = (v: number) => {
    setState({ hoverHeight: v });
    putSetting('hoverHeight', v);
  };

  return (
    <div className="split">
      <div className="viewport-wrap">
        {mode === '3d' ? (
          <Viewport
            inputs={{
              site,
              pad,
              env: env ?? null,
              zones: summary?.zones ?? [],
              debris: summary?.debris ?? [],
              pedestrianSpeeds: speeds,
              approachFromDeg: approach.fromDeg,
              hoverHeight: hover,
              camera,
            }}
          />
        ) : (
          <PlanViewInline />
        )}

        <div className="hud tl">
          <div className="viewport-tools">
            <Seg
              value={mode}
              options={[
                { v: '3d', label: '3D' },
                { v: 'plan', label: '平面' },
              ]}
              onChange={(v) => setMode(v)}
            />
            <button className={'btn sm' + (playing ? ' primary' : '')} onClick={() => setState({ playing: !playing })}>
              {playing ? '暂停' : '运行'}
            </button>
            <ParticleSeg />
            <button
              className="btn sm"
              title="重置视角"
              onClick={() => resetView()}
            >
              视角
            </button>
          </div>
        </div>

        <div className="hud bl" style={{ minWidth: 250 }}>
          <div className="xs faint" style={{ marginBottom: 6, letterSpacing: '0.05em' }}>甲板下洗峰值风速</div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 8 }}>
            <span className="big" style={{ color: speedTone(summary?.peakGroundSpeed ?? 0) }}>
              {formatNum(summary?.peakGroundSpeed ?? 0)}
            </span>
            <span className="small faint mono" style={{ paddingBottom: 3 }}>m/s</span>
            <span className="xs faint mono" style={{ paddingBottom: 4 }}>
              {(summary?.peakGroundSpeedKts ?? 0).toFixed(0)} kt
            </span>
          </div>
          <div className="legend" style={{ marginTop: 8 }}>
            {(['comfort', 'caution', 'hazard'] as const).map((k) => (
              <div className="legend-row" key={k}>
                <span className="sw" style={{ background: ZONE_STYLE[k].color }} />
                {ZONE_STYLE[k].label.split('（')[0]}
                <span className="val">{ZONE_STYLE[k].limit} m/s</span>
              </div>
            ))}
          </div>
        </div>

        <div className="hud tr" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="xs mono faint">H / R = {(hover / R).toFixed(2)}</div>
          <div className="xs mono faint">D = {(R * 2).toFixed(1)} m</div>
          <div className="xs mono faint">2Vi = {vi2.toFixed(1)} m/s</div>
          <div className="row" style={{ gap: 4, marginTop: 2 }}>
            <button className="btn ghost sm" onClick={() => setState({ showZones: !getState().showZones })} title="危险区">
              ⚠ {getState().showZones ? '开' : '关'}
            </button>
            <button className="btn ghost sm" onClick={() => setState({ showDebris: !getState().showDebris })} title="松散物轨迹">
              ✦ {getState().showDebris ? '开' : '关'}
            </button>
          </div>
        </div>
      </div>

      <div className="side" style={{ gap: 10 }}>
        <Card title="悬停高度" tag={`${hover.toFixed(1)} m · ${(hover / R).toFixed(2)} R`}>
          <Slider
            label="旋翼中心到甲板"
            unit="m"
            value={hover}
            min={Math.max(1.2, 0.25 * R)}
            max={Math.round(R * 6)}
            step={0.1}
            format={(v) => `${v.toFixed(1)}`}
            marks={[
              { at: 0, label: '0.25R' },
              { at: 0, label: `1R ${R.toFixed(1)}` },
              { at: 0, label: `3R` },
            ]}
            onChange={setHover}
          />
          <div className="row small" style={{ marginTop: 6 }}>
            <span className="grow faint xs">0.5R 贴地悬停 · 1R 接地带 · 3R 以上接近无地效</span>
          </div>
          <div className="seg" style={{ marginTop: 8, width: '100%' }}>
            {[0.5, 1, 1.5, 2, 3].map((k) => (
              <button key={k} className={Math.abs(hover - k * R) < 0.35 ? 'on' : ''} style={{ flex: 1 }} onClick={() => setHover(Math.round(k * R * 10) / 10)}>
                {k}R
              </button>
            ))}
          </div>
        </Card>

        <Card title="进近路线" tag={compassLabel(approach.fromDeg)}>
          <div className="stack">
            <Slider
              label="进近来向"
              value={approach.fromDeg}
              min={0}
              max={359}
              step={5}
              format={(v) => compassLabel(v)}
              onChange={(v) => setState({ approach: { ...approach, fromDeg: v } })}
            />
            <div className="field-grid">
              <NumberField label="下降角" unit="°" value={approach.descentAngle} min={2} max={18} step={0.5} onChange={(v) => setState({ approach: { ...approach, descentAngle: v } })} />
              <NumberField label="入口速度" unit="m/s" value={approach.thresholdSpeed} min={0} max={30} onChange={(v) => setState({ approach: { ...approach, thresholdSpeed: v } })} />
              <NumberField label="横向偏移" unit="m" value={approach.offset} min={-30} max={30} onChange={(v) => setState({ approach: { ...approach, offset: v } })} />
              <Field label="与名义方向">
                <button className="btn sm" onClick={() => setState({ approach: { ...approach, fromDeg: pad.nominatedApproachDeg } })}>
                  回到 {pad.nominatedApproachDeg}°
                </button>
              </Field>
            </div>
          </div>
        </Card>

        <Card title="高度–地面风速" tag="关键曲线" tight>
          {summary ? (
            <HeightChart
              points={summary.heightSweep.map((p) => ({ h: p.height, v: p.peakGroundSpeed, vw: p.peakWithWind }))}
              hoverHeight={hover}
              radius={R}
            />
          ) : (
            <div className="empty" style={{ height: 120 }}>计算中…</div>
          )}
        </Card>

        <Card title="实时指标" tight>
          <div className="kpi-grid">
            <Stat value={`${formatNum(summary?.peakGroundSpeed ?? 0)}`} label="甲板峰值 m/s" tone={speedTone(summary?.peakGroundSpeed ?? 0)} />
            <Stat value={worst ? `${worst.speed.toFixed(1)}` : '—'} label={`最不利行人区 ${worst ? 'm/s' : ''}`} tone={speedTone(worst?.speed ?? 0)} />
            <Stat value={`${summary ? Math.round(summary.zones.find((z) => z.key === 'caution')?.radius ?? 0) : '—'}`} label="危险区半径 m" />
            <Stat value={`${(summary?.debris.filter((d) => d.launched).length ?? 0)}/${summary?.debris.length ?? 0}`} label="飞散松散物" />
          </div>
          {verdict && (
            <div className={`alert ${verdict.level === 'fail' ? '' : verdict.level === 'warn' ? 'warn' : 'ok'}`} style={{ marginTop: 10 }}>
              {verdict.text}
            </div>
          )}
        </Card>

        {summary && summary.warnings.length > 0 && (
          <Card title="系统提示" tag={`${summary.warnings.length} 条`} tight>
            <div className="stack" style={{ gap: 6 }}>
              {summary.warnings.map((w, i) => (
                <div key={i} className="xs" style={{ color: 'var(--text-dim)' }}>
                  · {w}
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="xs faint" style={{ padding: '0 2px 4px' }}>
          粒子由 GPU 计算（WGSL compute），着色与解析场使用同一套 15/20/26 m/s 阈值（54/72/94 km/h）。
          粒子只负责可视化，报告与危险区一律由解析场给出，二者不会打架。
        </div>
      </div>
    </div>
  );
}

function PlanViewInline() {
  const summary = useApp((s) => s.summary);
  const pad = currentPad();
  const site = currentSite();
  const approachDeg = useApp((s) => s.approach.fromDeg);
  const showDebris = useApp((s) => s.showDebris);
  const showZones = useApp((s) => s.showZones);
  const speeds: Record<string, number> = {};
  summary?.pedestrians.forEach((p) => (speeds[p.zoneId] = p.speed));
  if (!pad || !site) return null;
  return (
    <PlanCanvas
      site={site}
      pad={pad}
      zones={summary?.zones ?? []}
      debris={summary?.debris ?? []}
      speeds={speeds}
      approachDeg={approachDeg}
      showDebris={showDebris}
      showZones={showZones}
    />
  );
}

import { PlanCanvas } from '../../ui/PlanCanvas';


function ParticleSeg() {
  const n = useApp((s) => s.particleCount);
  const opts = [50000, 120000, 200000, 262144];
  return (
    <div className="seg">
      {opts.map((k) => (
        <button
          key={k}
          className={n === k ? 'on' : ''}
          onClick={() => {
            setState({ particleCount: k });
            putSetting('particleCount', k);
          }}
        >
          {k >= 1000 ? `${(k / 1000).toFixed(0)}k` : k}
        </button>
      ))}
    </div>
  );
}
