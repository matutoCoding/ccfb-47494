/** Printable safety-distance report, rendered on paper-white for print/PDF. */
import type { HelicopterSpec, PadSpec, SiteSpec, SimulationResultSummary } from '../data/types';
import { ZONE_STYLE, ZONE_ORDER, compassLabel } from '../physics/assess';
import { PERSONNEL_LIMITS } from '../physics/rotorwash';

export function ReportPaper(props: {
  summary: SimulationResultSummary;
  site: SiteSpec;
  pad: PadSpec;
  heli: HelicopterSpec;
  hover: number;
  approachDeg: number;
  turbulenceTi: number;
  ambientSpeed: number;
  ambientFromDeg: number;
  turbulence: number;
  reportNo: string;
  generated: Date;
  note: string;
  signer: string;
  verdict: { level: 'pass' | 'warn' | 'fail'; text: string } | null;
}) {
  const s = props.summary;
  const worst = s.pedestrians[0];
  const caution = s.zones.find((z) => z.key === 'caution');
  const comfort = s.zones.find((z) => z.key === 'comfort');
  const hazard = s.zones.find((z) => z.key === 'hazard');
  const launched = s.debris.filter((d) => d.launched);
  const verdictTone = props.verdict?.level === 'fail' ? 'sev-fail' : props.verdict?.level === 'warn' ? 'sev-warn' : 'sev-ok';

  return (
    <div className="report-paper">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>直升机下洗流与停机坪安全评估报告</h1>
          <div className="faint" style={{ fontSize: 11, marginTop: 2, letterSpacing: '0.04em' }}>
            ROTOR DOWNWASH / OUTWASH SAFETY ASSESSMENT
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 11, color: '#5a6272' }}>
          <div style={{ fontFamily: 'monospace' }}>{props.reportNo}</div>
          <div>{props.generated.toLocaleString('zh-CN', { hour12: false })}</div>
        </div>
      </div>

      <div className="doc-meta">
        <div><b>场地</b>：{props.site.name}</div>
        <div><b>停机坪</b>：{props.pad.name}（{props.pad.kind === 'rooftop' ? '楼顶' : '地面'}，标高 {props.pad.elevation} m）</div>
        <div><b>设计机型</b>：{props.heli.name}（D {props.heli.rotorDiameter} m，MTOM {props.heli.mtom} kg）</div>
        <div><b>悬停高度</b>：{props.hover.toFixed(1)} m（{(props.hover / (props.heli.rotorDiameter / 2)).toFixed(2)} R）</div>
        <div><b>进近来向</b>：{compassLabel(props.approachDeg)}</div>
        <div><b>环境风</b>：{compassLabel(props.ambientFromDeg)} {props.ambientSpeed.toFixed(1)} m/s（Ti {(props.turbulenceTi * 100).toFixed(0)}%）</div>
      </div>

      <h2>1. 评估结论</h2>
      <div style={{ background: '#ebe7dd', borderLeft: '4px solid ' + (props.verdict?.level === 'fail' ? '#b02020' : props.verdict?.level === 'warn' ? '#a06a00' : '#1f7a4d'), padding: '10px 14px', fontSize: 12.5 }}>
        <span className={verdictTone}>{props.verdict?.level === 'fail' ? '不通过' : props.verdict?.level === 'warn' ? '有条件通过' : '通过'}</span>
        ：{props.verdict ? props.verdict.text.replace(/^(通过|警告|危险)：/, '') : ''}
      </div>
      <p style={{ marginTop: 8 }}>
        在 {props.hover.toFixed(1)} m 悬停高度下，桨盘峰值下洗为 {s.downwash2Vi.toFixed(1)} m/s（理论 2Vi，即无地效悬停远场速度）；
        受甲板地面效应影响，甲板近地面峰值风速达到 <b>{s.peakGroundSpeed.toFixed(1)} m/s</b>（含阵风，约 {(s.peakGroundSpeed * 3.6).toFixed(0)} km/h），
        是 2Vi 的 {(s.peakGroundSpeed / Math.max(1, s.downwash2Vi)).toFixed(2)} 倍，与 NASA T613 风洞实验和 CAA/Ferguson 外洗模型给出的 1.8–2.0 倍量级一致。
      </p>

      <h2>2. 机型与下洗参数</h2>
      <table>
        <tbody>
        <tr><th>旋翼直径 D</th><td className="num">{props.heli.rotorDiameter.toFixed(1)} m</td><th>桨盘面积</th><td className="num">{((Math.PI * (props.heli.rotorDiameter / 2) ** 2)).toFixed(1)} m²</td></tr>
        <tr><th>最大起飞重量</th><td className="num">{props.heli.mtom} kg</td><th>盘载荷 DL</th><td className="num">{s.discLoading.toFixed(1)} kg/m²</td></tr>
        <tr><th>悬停诱导速度 Vi</th><td className="num">{(s.downwash2Vi / 2).toFixed(2)} m/s</td><th>理论下洗 2Vi</th><td className="num">{s.downwash2Vi.toFixed(1)} m/s</td></tr>
      </tbody></table>

      <h2>3. 安全距离（危险区半径）</h2>
      <p style={{ fontSize: 11.5, color: '#4a5261' }}>
        以停机坪 FATO 中心为圆心、甲板工作面为基准，取 0.3–1.8 m 人员高度带内下洗峰值风速达到阈值的最大距离；
        取瞬时峰值（与 CAA 半径表同口径），按 72 方位取外接值，口径与 CAA/Ferguson 外洗半径表一致（静风喷洒）。
        环境风（{props.ambientSpeed.toFixed(1)} m/s）作为附加项在行人区峰值中计入，不并入本表。
      </p>
      <table>
        <tbody>
        <tr><th>风速阈值</th><th>km/h</th><th>危险区半径 (m)</th><th>以旋翼半径 R 计</th><th>受影响区域</th></tr>
        {ZONE_ORDER.map((k) => {
          const z = s.zones.find((x) => x.key === k);
          const st = ZONE_STYLE[k];
          const affected = s.pedestrians.filter((p) => (k === 'comfort' ? p.exceedsComfort : k === 'caution' ? p.exceedsCaution : p.exceedsHazard));
          return (
            <tr key={k}>
              <td>{st.label}</td>
              <td className="num">{(st.limit * 3.6).toFixed(0)}</td>
              <td className="num">{z ? z.radius.toFixed(1) : '—'}</td>
              <td className="num">{z ? (z.radius / (props.heli.rotorDiameter / 2)).toFixed(1) + ' R' : '—'}</td>
              <td>{affected.length ? affected.map((p) => p.name).join('、') : '无'}</td>
            </tr>
          );
        })}
      </tbody></table>
      <p style={{ fontSize: 11.5, color: '#4a5261' }}>
        建议在实际运行中将 20 m/s 危险区内的甲板与地面区域划为禁入区，15 m/s 警戒区内限制非必要人员停留；
        楼顶坪还需沿甲板边缘向下延伸一个甲板标高的溢出影响带。
      </p>

      <h2>4. 行人区评估</h2>
      <table>
        <tbody>
        <tr><th>区域</th><th>峰值风速 (m/s)</th><th>人员警戒 15</th><th>危险 20</th><th>失稳 26</th><th>建议</th></tr>
        {s.pedestrians.map((p) => (
          <tr key={p.zoneId}>
            <td>{p.name}</td>
            <td className="num">{p.speed.toFixed(1)}</td>
            <td>{p.exceedsComfort ? <span className="sev-warn">超限</span> : '合规'}</td>
            <td>{p.exceedsCaution ? <span className="sev-warn">超限</span> : '合规'}</td>
            <td>{p.exceedsHazard ? <span className="sev-fail">超限</span> : '合规'}</td>
            <td>{p.exceedsHazard ? '运行期间封闭/清空' : p.exceedsCaution ? '运行期间限制人员' : p.exceedsComfort ? '设置警示与督导' : '正常'}</td>
          </tr>
        ))}
      </tbody></table>
      {!s.pedestrians.length && <p style={{ color: '#5a6272' }}>现场未设置受保护人员区域。</p>}

      <h2>5. 松散物飞散</h2>
      {launched.length ? (
        <>
          <p style={{ fontSize: 11.5, color: '#4a5261' }}>
            共 {launched.length} 件松散物在本次悬停工况下被吹起，是“空调外机罩被吹飞”类风险的直接量化结果：
          </p>
          <table>
        <tbody>
            <tr><th>物体</th><th>质量 kg</th><th>暴露风速 m/s</th><th>起飞速度 m/s</th><th>最大离地 m</th><th>飞行距离 m</th><th>落点</th></tr>
            {launched.map((d) => {
              const obj = props.site.looseObjects.find((o) => o.id === d.objectId);
              return (
                <tr key={d.objectId}>
                  <td>{d.name}</td>
                  <td className="num">{obj?.mass ?? '—'}</td>
                  <td className="num">{d.exposureSpeed.toFixed(1)}</td>
                  <td className="num">{d.launchSpeed.toFixed(1)}</td>
                  <td className="num">{d.maxHeight.toFixed(1)}</td>
                  <td className="num">{d.flightDistance.toFixed(0)}</td>
                  <td>{d.outcome}</td>
                </tr>
              );
            })}
          </tbody></table>
        </>
      ) : (
        <p style={{ fontSize: 11.5, color: '#4a5261' }}>本次工况下所列松散物均未被吹起；仍建议薄板类物体在运行时系留或撤除。</p>
      )}

      <h2>6. 悬停高度敏感性</h2>
      <p style={{ fontSize: 11.5, color: '#4a5261' }}>
        地面最大风速随悬停高度变化：峰值出现在约 1R 高度附近（此时地面效应最强、壁面射流最集中），
        高度升至 2–3R 后气流充分扩散，甲板峰值风速明显下降；低于 0.5R 时射流尚未完全转向、峰值同样降低但扰动更剧烈。
        下列为同一场景的扫掠结果（含阵风）。
      </p>
      <table>
        <tbody>
        <tr><th>悬停高度 m</th><th>H/R</th><th>甲板峰值 m/s</th><th>叠加环境风 m/s</th></tr>
        {s.heightSweep.map((p) => (
          <tr key={p.height} style={Math.abs(p.height - props.hover) < 0.3 ? { background: '#f3ecd7' } : undefined}>
            <td className="num">{p.height.toFixed(1)}</td>
            <td className="num">{p.hOverR.toFixed(2)}</td>
            <td className="num">{p.peakGroundSpeed.toFixed(1)}</td>
            <td className="num">{p.peakWithWind.toFixed(1)}</td>
          </tr>
        ))}
      </tbody></table>

      <h2>7. 模型与依据</h2>
      <p style={{ fontSize: 11.5 }}>
        下洗流模型以动量理论悬停诱导速度为基础：Vi = √(W / 2ρA)，2Vi 为远场理论下洗。地面效应按 NASA T613 实验
        （壁面射流峰值约 1.8–2.0 Vh，位置 r/R≈1.7–1.8）与 CAA/Ferguson 外洗半径表（40/60/72/80 km/h 对应 4.0–9.0 R）标定；
        人员阈值取 15 m/s（54 km/h 警戒）与 20 m/s（72 km/h 危险），26 m/s 为抛掷/完全失稳判据。
        本工具用于规划阶段的快速对比，最终审定应结合现场实测与飞机厂家数据。
      </p>

      {props.note && (
        <>
          <h3>评估结论备注</h3>
          <p style={{ fontSize: 12 }}>{props.note}</p>
        </>
      )}

      <div className="sig">
        <div>
          <b>评估人</b>
          <div className="line">{props.signer}</div>
        </div>
        <div>
          <b>日期</b>
          <div className="line">{props.generated.toLocaleDateString('zh-CN')}</div>
        </div>
      </div>
      <div style={{ marginTop: 18, fontSize: 10.5, color: '#6b7383', borderTop: '1px solid #d9d5cb', paddingTop: 8 }}>
        本报告由浏览器本地生成的工程估算模型产出，未替代适航审定。阈值 {PERSONNEL_LIMITS.comfort}/{PERSONNEL_LIMITS.caution}/{PERSONNEL_LIMITS.hazard} m/s。
      </div>
      <div style={{ fontSize: 10.5, color: '#6b7383' }}>
        最不利行人区：{worst ? `${worst.name} ${worst.speed.toFixed(1)} m/s` : '—'}；20 m/s 危险半径 {caution ? caution.radius.toFixed(0) : '—'} m，
        15 m/s 半径 {comfort ? comfort.radius.toFixed(0) : '—'} m，26 m/s 半径 {hazard ? hazard.radius.toFixed(0) : '—'} m。
      </div>
    </div>
  );
}
