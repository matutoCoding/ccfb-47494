/**
 * 物理模型合理性校验（node --experimental-strip-types 运行）
 * 1. 诱导速度与手算一致
 * 2. 地面效应 Cheeseman-Bennett 单调性
 * 3. 地面最大风速随悬停高度的变化趋势：低→升→峰→缓降
 * 4. 三个坪/三种机型扫描不出现 NaN/负值
 */
import {
  buildFlowParams,
  groundEffectFactor,
  heightSensitivityCurve,
  inducedVelocityOGE,
  scanGroundMaxWind,
  wallJetPeak,
} from '../src/physics/downwash.ts';
import { buildSeedData } from '../src/core/seedData.ts';
import { PEDESTRIAN_HEIGHT } from '../src/physics/constants.ts';
import { criticalLiftWind, LOOSE_OBJECT_CATALOG } from '../src/physics/looseObject.ts';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

const seed = buildSeedData();
const aw139 = seed.aircraft[0];
const h135 = seed.aircraft[1];
const roofPad = seed.helipads[0];
const groundPad = seed.helipads[1];

// ---- 1. 动量理论手算：AW139 W=6400*9.80665=62762.6N, R=8.3, A=216.4 ----
const vi = inducedVelocityOGE(aw139.mtow, aw139.rotorDiameter);
const viManual = Math.sqrt((aw139.mtow * 9.80665) / (2 * 1.225 * Math.PI * 8.3 * 8.3));
check('AW139 诱导速度与手算一致', Math.abs(vi - viManual) < 1e-9, `vi=${vi.toFixed(3)} m/s (手算 ${viManual.toFixed(3)})`);
check('AW139 诱导速度落在经验区间 8~13 m/s', vi > 8 && vi < 13, vi.toFixed(2));
const vi2 = inducedVelocityOGE(h135.mtow, h135.rotorDiameter);
// 盘载荷 AW139≈29.6 kg/m² < H135≈36.4 kg/m²，小旋翼诱导速度反而更高（物理正确）
check('诱导速度随盘载荷增大而升高', vi2 > vi, `H135=${vi2.toFixed(2)} vs AW139=${vi.toFixed(2)}（H135 盘载荷更高）`);

// ---- 2. 地面效应单调性：h 越小 vi(h) 越小 ----
const R = aw139.rotorDiameter / 2;
const fLo = groundEffectFactor(0.5 * R, R);
const fMid = groundEffectFactor(1.0 * R, R);
const fHi = groundEffectFactor(3.0 * R, R);
check('GE 因子随高度单调上升', fLo < fMid && fMid < fHi, `${fLo.toFixed(3)} < ${fMid.toFixed(3)} < ${fHi.toFixed(3)}`);
check('GE 因子 h=3R 趋近 1', fHi > 0.96, fHi.toFixed(3));
check('GE 因子 h=0.5R 明显减小（Cheeseman-Bennett）', fLo < 0.8, fLo.toFixed(3));

// ---- 3. 高度敏感性曲线（核心指标） ----
console.log('\nAW139 @ 医院楼顶坪 — 地面(屋面行人高度)最大风速 vs 悬停高度:');
console.log(' h/R    h(m)   vi(h)   Umax(m/s)  峰值半径(m)');
const heights = [0.15, 0.25, 0.4, 0.6, 0.8, 1.0, 1.25, 1.5, 2, 2.5, 3].map((x) => x * R);
const curve = heightSensitivityCurve(aw139, roofPad, heights, PEDESTRIAN_HEIGHT);
for (const c of curve) {
  console.log(
    `${(c.h / R).toFixed(2).padStart(5)}  ${c.h.toFixed(1).padStart(6)}  ${c.viH.toFixed(2).padStart(6)}  ${c.maxWind.toFixed(2).padStart(9)}   ${c.radius.toFixed(1).padStart(6)}`,
  );
}
const winds = curve.map((c) => c.maxWind);
const peakIdx = winds.indexOf(Math.max(...winds));
check('无 NaN/负值', winds.every((w) => Number.isFinite(w) && w > 0));
check('极近地面 (0.15R) 风速低于峰值（射流未发展）', winds[0] < winds[peakIdx], `${winds[0].toFixed(2)} < 峰值 ${winds[peakIdx].toFixed(2)}`);
check('峰值出现在 0.6R~1.25R 工程区间', peakIdx >= 3 && peakIdx <= 6, `峰值 h/R=${(curve[peakIdx].h / R).toFixed(2)}`);
check('高高度 (3R) 风速较峰值明显衰减（扩散）', winds[winds.length - 1] < 0.85 * winds[peakIdx], `${winds[winds.length - 1].toFixed(2)} vs ${winds[peakIdx].toFixed(2)}`);
check('峰值风速量级 15~30 m/s（医疗中型机实测区间）', winds[peakIdx] >= 15 && winds[peakIdx] < 30, winds[peakIdx].toFixed(2));

// ---- 4. 三坪三机型全覆盖 ----
console.log('\n全组合峰值风速（m/s）:');
for (const pad of seed.helipads) {
  for (const ac of seed.aircraft) {
    const fp = buildFlowParams(ac, pad, ac.rotorDiameter * 0.6, 0, 0, 0);
    const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
    const ok = Number.isFinite(scan.maxSpeed) && scan.maxSpeed > 5;
    check(`${ac.name.slice(0, 12)} @ ${pad.name.slice(0, 10)}`, ok, scan.maxSpeed.toFixed(2));
  }
}

// ---- 5. 壁面射流峰值公式与扫描值自洽 ----
const fp = buildFlowParams(aw139, roofPad, 0.8 * R, 0, 0, 0);
const U0 = wallJetPeak(fp.viH, fp.h, R);
const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
check('扫描峰值与 U0 公式同量级（行人高度剖面/方位采样折减 0.4~1.0）',
  scan.maxSpeed <= U0 * 1.05 && scan.maxSpeed > U0 * 0.4,
  `scan=${scan.maxSpeed.toFixed(2)} U0=${U0.toFixed(2)}`);

// ---- 6. 松散物临界风速 ----
console.log('\n松散物体临界吹起风速:');
for (const c of LOOSE_OBJECT_CATALOG) {
  const uc = criticalLiftWind(c);
  console.log(`  ${c.label.padEnd(22)} ${uc.toFixed(1)} m/s`);
  check(`${c.label} 临界风速合理 (3~30)`, uc > 3 && uc < 30);
}
const cover = LOOSE_OBJECT_CATALOG[0];
check('空调外机罩在 15m/s 风下可被吹起（呼应题述）', criticalLiftWind(cover) < 15, criticalLiftWind(cover).toFixed(1));

// ---- 7. 环境风叠加：各向异性 ----
const fpWind = buildFlowParams(aw139, groundPad, R, 5, 90, 0);
const windy = scanGroundMaxWind(fpWind, PEDESTRIAN_HEIGHT);
const fpCalm = buildFlowParams(aw139, groundPad, R, 0, 0, 0);
const calm = scanGroundMaxWind(fpCalm, PEDESTRIAN_HEIGHT);
check('环境风 5m/s 叠加后峰值不低于静风', windy.maxSpeed >= calm.maxSpeed, `${windy.maxSpeed.toFixed(2)} >= ${calm.maxSpeed.toFixed(2)}`);

console.log(`\n${failures === 0 ? '✅ 全部通过' : `❌ ${failures} 项失败`}`);
process.exit(failures === 0 ? 0 : 1);
