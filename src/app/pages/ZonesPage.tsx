/** 危险区页：阈值分区、行人区风速超限、松散物轨迹、进近方向对比。 */
import { useMemo, useState } from 'react';
import { useApp, getState, setState, currentPad, currentSite, currentHeli } from '../store';
import { putSetting, putReport } from '../db';
import { useAssessment } from '../hooks';
import { Card, Stat, Pill, Seg, Slider, formatNum, speedTone, NumberField } from '../../ui/components';
import { PlanCanvas } from '../../ui/PlanCanvas';
import { ZONE_STYLE, ZONE_ORDER, compareApproaches, verdictFor, compassLabel } from '../../physics/assess';
import { PERSONNEL_LIMITS } from '../../physics/rotorwash';
import { HeightChartLegend } from '../../ui/HeightChart';
import type { ApproachOption } from '../../physics/assess';

export function ZonesPage() {
  const summary = useApp((s) => s.summary);
  const pad = currentPad();
  const site = currentSite();
  const heli = currentHeli();
  const hover = useApp((s) => s.hoverHeight);
  const approach = useApp((s) => s.approach);
  const ambientSpeed = useApp((s) => s.ambientSpeed);
  const ambientFromDeg = useApp((s) => s.ambientFromDeg);
  const turbulence = useApp((s) => s.turbulence);
  const showDebris = useApp((s) => s.showDebris);
  const showZones = useApp((s) => s.showZones);
  const groundZones = useApp((s) => s.groundZones);
  const [mode, setMode] = useState<'zones' | 'debris' | 'approach'>('zones');
  const [dirStep, setDirStep] = useState(45);
  useAssessment();

  const speeds: Record<string, number> = {};
  summary?.pedestrians.forEach((p) => (speeds[p.zoneId] = p.speed));
  const R = (heli?.rotorDiameter ?? 14) / 2;

  const approaches: ApproachOption[] = useMemo(() => {
    if (!heli || !pad || !site) return [];
    const dirs: number[] = [];
    for (let d = 0; d < 360; d += dirStep) dirs.push(d);
    return compareApproaches(
      {
        heli,
        site,
        pad,
        hoverHeight: hover,
        ambientSpeed,
        ambientFromDeg,
        turbulence,
        descentAngle: approach.descentAngle,
        thresholdSpeed: approach.thresholdSpeed,
        offset: approach.offset,
      },
      dirs,
    ).sort((a, b) => a.score - b.score);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heli, pad, site, hover, ambientSpeed, ambientFromDeg, turbulence, approach.descentAngle, approach.thresholdSpeed, approach.offset, dirStep]);

  if (!pad || !site || !heli) return <div className="empty">请先选择停机坪</div>;
  const verdict = summary ? verdictFor(summary) : null;

  return (
    <div className="split">
      <div className="viewport-wrap" style={{ borderRight: '1px solid var(--line)' }}>
        <PlanCanvas
          site={site}
          pad={pad}
          zones={mode === 'debris' ? [] : summary?.zones ?? []}
          groundZones={pad.kind === 'rooftop' ? groundZones : undefined}
          plane="deck"
          debris={mode === 'debris' ? summary?.debris ?? [] : summary?.debris ?? []}
          speeds={speeds}
          approachDeg={mode === 'approach' ? approach.fromDeg : approach.fromDeg}
          showDebris={showDebris}
          showZones={showZones && mode !== 'debris'}
        />
        <div className="hud tl" style={{ pointerEvents: 'auto' }}>
          <div className="viewport-tools">
            <Seg
              value={mode}
              options={[
                { v: 'zones', label: '危险区' },
                { v: 'debris', label: '飞散轨迹' },
                { v: 'approach', label: '方向对比' },
              ]}
              onChange={(v) => setMode(v)}
            />
          </div>
          {mode === 'approach' && approaches.length > 0 && (
            <div style={{ marginTop: 8, maxWidth: 280 }}>
              <div className="xs faint" style={{ marginBottom: 4 }}>最优进近来向（按危险半径 + 行人峰值排序）</div>
              <div className="xs mono" style={{ color: 'var(--green)' }}>
                ✅ {compassLabel(approaches[0].fromDeg)} · 危险半径 {approaches[0].hazardRadius.toFixed(0)} m · 最大行人 {approaches[0].maxPedestrianSpeed.toFixed(1)} m/s
              </div>
            </div>
          )}
        </div>
        <div className="hud bl" style={{ pointerEvents: 'none' }}>
          <div className="legend">
            {(['comfort', 'caution', 'hazard'] as const).map((k) => (
              <div className="legend-row" key={k}>
                <span className="sw" style={{ background: ZONE_STYLE[k].color }} />
                {ZONE_STYLE[k].label}
                <span className="val">{ZONE_STYLE[k].limit >= 26 ? '26' : ZONE_STYLE[k].limit} m/s</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="side">
        {mode === 'zones' && (
          <>
            <Card title="危险区半径" tag="静风标注" tight>
              <div className="stack" style={{ gap: 8 }}>
                {ZONE_ORDER.map((k) => {
                  const z = summary?.zones.find((x) => x.key === k);
                  const style = ZONE_STYLE[k];
                  const kmh = (style.limit * 3.6).toFixed(0);
                  return (
                    <div key={k} className="stack" style={{ gap: 3 }}>
                      <div className="row small">
                        <span className="sw" style={{ width: 12, height: 8, background: style.color, borderRadius: 2 }} />
                        <span className="grow">{style.label}</span>
                        <span className="mono">{z ? `${z.radius.toFixed(0)} m` : '—'}</span>
                      </div>
                      <div className="xs faint" style={{ paddingLeft: 20 }}>
                        {kmh} km/h · {z ? `${(z.radius / R).toFixed(1)} R` : ''} · 甲板面
                      </div>
                    </div>
                  );
                })}
              </div>
              {verdict && (
                <div className={`alert ${verdict.level === 'fail' ? '' : verdict.level === 'warn' ? 'warn' : 'ok'}`} style={{ marginTop: 10 }}>
                  {verdict.text}
                </div>
              )}
            </Card>

            <Card title="行人区风速" tag={`${summary?.pedestrians.length ?? 0} 个区域`} tight>
              <div className="list">
                {summary?.pedestrians.map((p) => (
                  <div key={p.zoneId} className="list-row">
                    <span className="dot" style={{ background: speedTone(p.speed) }} />
                    <div className="grow">
                      <div className="row small">
                        <span className="grow">{p.name}</span>
                        <span className="mono" style={{ color: speedTone(p.speed) }}>{p.speed.toFixed(1)} m/s</span>
                      </div>
                      <div className="bar" style={{ marginTop: 4 }}>
                        <span style={{ width: `${Math.min(100, (p.speed / 32) * 100)}%`, background: speedTone(p.speed) }} />
                      </div>
                    </div>
                    <Pill tone={p.exceedsHazard ? 'bad' : p.exceedsCaution ? 'warn' : p.exceedsComfort ? 'none' : 'ok'}>
                      {p.exceedsHazard ? '超 26' : p.exceedsCaution ? '超 20' : p.exceedsComfort ? '超 15' : '合格'}
                    </Pill>
                  </div>
                ))}
              </div>
              {!summary?.pedestrians.length && <div className="empty" style={{ height: 80 }}>尚未设置行人区</div>}
            </Card>

            <Card title="阈值口径" tight>
              <div className="xs faint" style={{ lineHeight: 1.7 }}>
                15 m/s（54 km/h）：Ferguson / CAA 人员警戒限，站立或行走开始受扰；
                20 m/s（72 km/h）：危险限，人员明显失稳；
                26 m/s（≈94 km/h）：完全不适合行走、易发松散物抛掷，用作最内圈与飞散判据。
                危险区环按下洗本身（瞬时峰值）标定，与 CAA 半径表同口径；行人区峰值另计环境风矢量和。
              </div>
            </Card>
          </>
        )}

        {mode === 'debris' && (
          <>
            <Card title="松散物飞散" tag={`${summary?.debris.filter((d) => d.launched).length ?? 0}/${summary?.debris.length ?? 0} 被吹起`} tight>
              <div className="list">
                {summary?.debris.map((d) => (
                  <div key={d.objectId} className="stack" style={{ gap: 3, padding: '8px 6px', borderBottom: '1px solid var(--line)' }}>
                    <div className="row small">
                      <span className="dot" style={{ background: d.launched ? 'var(--red)' : 'var(--green)' }} />
                      <span className="grow">{d.name}</span>
                      <span className="mono" style={{ color: d.launched ? 'var(--red)' : 'var(--text-faint)' }}>
                        {d.launched ? '起飞' : '未动'}
                      </span>
                    </div>
                    <div className="xs faint" style={{ paddingLeft: 16 }}>
                      暴露风速 {d.exposureSpeed.toFixed(1)} m/s
                      {d.launched && (
                        <> · 起飞 {d.launchSpeed.toFixed(1)} m/s · 最大离地 {d.maxHeight.toFixed(1)} m · 飞行 {d.flightDistance.toFixed(0)} m · {d.outcome}</>
                      )}
                      {!d.launched && <> · {d.outcome}</>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card title="飞散判据" tight>
              <div className="xs faint" style={{ lineHeight: 1.7 }}>
                薄板/防雨布按 C_l≈0.62 计算气动升力，升力≥0.92 自重即掀起；其余按阻力对比静摩擦
                （μ·(W−L)）。起飞速度取 0.82×当地风速，之后按二次阻力 + 风速场积分弹道。
                空调外机罩这类薄板是最易被吹起的物体。
              </div>
            </Card>
          </>
        )}

        {mode === 'approach' && (
          <>
            <Card title="不同进近方向对比" tag={`${dirStep}° 间隔`} tight>
              <div className="row" style={{ marginBottom: 8, gap: 6 }}>
                <span className="xs faint">角度间隔</span>
                <div className="seg">
                  {[30, 45, 60].map((d) => (
                    <button key={d} className={dirStep === d ? 'on' : ''} onClick={() => setDirStep(d)}>{d}°</button>
                  ))}
                </div>
              </div>
              <div className="list">
                {approaches.slice(0, 12).map((a, i) => (
                  <div key={a.fromDeg} className="list-row">
                    <span className="mono xs faint" style={{ width: 18 }}>{i + 1}</span>
                    <span className="grow">
                      <div className="small">{a.label}</div>
                      <div className="xs faint">危险半径 {a.hazardRadius.toFixed(0)} m · 行人峰值 {a.maxPedestrianSpeed.toFixed(1)} m/s</div>
                    </span>
                    <button
                      className={'btn sm' + (Math.round(a.fromDeg) === Math.round(approach.fromDeg) ? ' primary' : '')}
                      onClick={() => setState({ approach: { ...approach, fromDeg: a.fromDeg } })}
                    >
                      采用
                    </button>
                  </div>
                ))}
              </div>
            </Card>
            <Card title="对比口径" tight>
              <div className="xs faint">
                对每个来向重建完整场（含进近走廊等效源），在 72 个方位上求 20 m/s 危险半径，并对全部行人区求峰值；
                排序分数 = 3×危险半径 + 5×行人峰值（越小越好）。含建筑遮挡与环境风矢量和。
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

void Slider;
void NumberField;
void formatNum;
void PERSONNEL_LIMITS;
void HeightChartLegend;
void putReport;
void putSetting;
void getState;
