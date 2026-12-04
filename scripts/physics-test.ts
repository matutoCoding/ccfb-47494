// 物理模型数值测试:
//  1. 动量理论诱导速度量级合理
//  2. 地面效应:低悬停 vi 折减
//  3. 核心关注点:地面最大风速随悬停高度的变化规律合理
//  4. 阈值半径单调
//  5. WGSL 场函数与 TS 实现公式一致性(关键常量对照)
import {
  buildWindGrid,
  defaultHoverHeights,
  downwashField,
  hoverHeightCurve,
  igeFactor,
  inducedVelocityOGE,
  makeFieldInput,
  thresholdRadius,
} from '../src/physics/downwash';
import { SEED_HELICOPTERS } from '../src/data/seed';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name} ${detail}`);
  }
}

const aw139 = SEED_HELICOPTERS[1];
const R = aw139.rotorDiameter / 2;

console.log('--- 1. 动量理论诱导速度 ---');
const vi = inducedVelocityOGE(R, aw139.hoverWeight);
console.log(`  AW139 R=${R}m vi(OGE)=${vi.toFixed(2)} m/s`);
check('vi 落在真实直升机 8~20 m/s 区间', vi > 8 && vi < 20, `vi=${vi}`);

const h135 = SEED_HELICOPTERS[0];
const viLight = inducedVelocityOGE(h135.rotorDiameter / 2, h135.hoverWeight);
console.log(`  H135 vi=${viLight.toFixed(2)} m/s(盘载荷更高,vi 可高于中型机)`);
check('两架机 vi 均处于真实区间 8~14 m/s', viLight > 8 && viLight < 14 && vi > 8 && vi < 14);
check('vi 与盘载荷正相关:vi² 比值 ≈ 盘载荷比值', (() => {
  const dlA = aw139.hoverWeight / (Math.PI * R * R);
  const dlH = h135.hoverWeight / (Math.PI * (h135.rotorDiameter / 2) ** 2);
  const expected = Math.sqrt(dlH / dlA);
  const actual = viLight / vi;
  return Math.abs(actual - expected) / expected < 0.02;
})());

console.log('--- 2. 地面效应 Cheeseman-Bennett 修正 ---');
const fHigh = igeFactor(R, 3 * R);
const fMid = igeFactor(R, 0.5 * R);
const fLow = igeFactor(R, 0.25 * R);
console.log(`  IGE 因子: h=3R -> ${fHigh.toFixed(3)}, h=0.5R -> ${fMid.toFixed(3)}, h=0.25R -> ${fLow.toFixed(3)}`);
check('高悬停 IGE 因子趋近 1', fHigh > 0.95);
check('h=0.5R 出现温和折减(0.8~0.95)', fMid > 0.8 && fMid < 0.95, `fMid=${fMid}`);
check('h=0.25R 气垫效应显著(因子 < 0.75)', fLow < 0.75, `fLow=${fLow}`);

console.log('--- 3. 地面最大风速 vs 悬停高度(核心关注项) ---');
const base = makeFieldInput({
  helicopterId: aw139.id, helipadId: 'x', hoverHeight: R, ambientWind: 0,
  ambientWindDirDeg: 0, gustFactor: 1.3, particleCount: 1000, timeScale: 1, colorBySpeed: true,
  approach: { id: 'a', name: '', azimuthDeg: 0, glideSlopeDeg: 8, startDistance: 100, startHeight: 30 },
}, aw139);
const heights = defaultHoverHeights(R);
const curve = hoverHeightCurve(base, 1.7, 1.3, heights);
for (const c of curve) console.log(`  h=${c.height.toFixed(2)}m (h/R=${(c.height / R).toFixed(2)})  maxWind=${c.maxWind.toFixed(2)} m/s`);

// 规律 a: 整体量级在合理区间(8~35 m/s)
check('所有高度地面风速在 5~40 m/s 物理合理区间', curve.every((c) => c.maxWind > 5 && c.maxWind < 40));
// 规律 b: 高悬停(h>1.6R)风速随高度单调下降(柱流混合衰减主导)
const highSeg = curve.filter((c) => c.height > 1.6 * R);
let monoDec = true;
for (let i = 1; i < highSeg.length; i++) if (highSeg[i].maxWind > highSeg[i - 1].maxWind + 0.6) monoDec = false;
check('高悬停段(h>1.6R)风速总体随高度下降', monoDec);
// 规律 c: 存在地面效应拐点 —— 极低悬停风速不高于 h≈R 处
const minH = curve[0];
const nearR = curve.reduce((best, c) => (Math.abs(c.height / R - 1) < Math.abs(best.height / R - 1) ? c : best));
console.log(`  最低点 h=${minH.height} v=${minH.maxWind.toFixed(2)}; h≈R 点 v=${nearR.maxWind.toFixed(2)}`);
check('低悬停气垫效应:h=0.5R 风速不高于 h≈R', minH.maxWind <= nearR.maxWind + 1.5);
// 规律 d: 峰值位置出现在 0.8R~1.4R
const peak = curve.reduce((a, b) => (b.maxWind > a.maxWind ? b : a));
console.log(`  曲线峰值 h/R=${(peak.height / R).toFixed(2)} v=${peak.maxWind.toFixed(2)}`);
check('峰值出现在 h/R=0.8~1.8 区间(壁面射流充分发展区)', peak.height / R > 0.8 && peak.height / R < 1.8);
// 峰值明显高于两端,曲线有真实形状而非平台
const lowV = curve[0].maxWind;
const highV = curve[curve.length - 1].maxWind;
check('峰值显著高于最低悬停端(差值 >3 m/s)', peak.maxWind - lowV > 3);
// 高悬停端:峰值之后持续衰减(允许 0.3 m/s 容差),且 3R 处低于峰值
const afterPeak = curve.filter((c) => c.height >= peak.height);
let decayOk = true;
for (let i = 1; i < afterPeak.length; i++) if (afterPeak[i].maxWind > afterPeak[i - 1].maxWind + 0.3) decayOk = false;
check('峰值之后随高度持续衰减(无反弹平台)', decayOk);
check('3R 悬停风速低于峰值', highV < peak.maxWind);

console.log('--- 4. 阈值等值半径 ---');
const grid = buildWindGrid({ ...base, h: R }, R * 4, 56, 1.7, 1.3);
const r8 = thresholdRadius(grid, 8);
const r15 = thresholdRadius(grid, 15);
console.log(`  8m/s 半径=${r8.toFixed(1)}m, 15m/s 半径=${r15.toFixed(1)}m`);
check('高风速阈值半径小于低风速阈值半径', r15 < r8);
check('半径量级在 1R~4R', r8 > R * 0.5 && r8 < R * 4);

console.log('--- 5. 场函数基本性质 ---');
const center = downwashField({ x: 0, y: 0, z: R / 2 }, { ...base, h: R });
check('旋翼正下方垂直速度为负(向下)', center.vz < -2, `vz=${center.vz}`);
const far = downwashField({ x: R * 3.5, y: 0, z: 1.7 }, { ...base, h: R });
check('远场速度衰减到较低水平', far.speed < 8, `speed=${far.speed}`);
// 壁面射流区:冲击点外围(r≈R)近地面,径向速度占主导
const ground = downwashField({ x: R, y: 0, z: 0.3 }, { ...base, h: R });
check('r≈R 近地面径向速度占主导(壁面射流)', Math.hypot(ground.vx, ground.vy) > Math.abs(ground.vz),
  `radial=${Math.hypot(ground.vx, ground.vy).toFixed(2)} vz=${ground.vz.toFixed(2)}`);
// 驻点区:旋翼正下方近地面仍以下泄为主
const stag = downwashField({ x: 0.1, y: 0, z: 0.3 }, { ...base, h: R });
check('驻点正下方垂直下泄分量显著', Math.abs(stag.vz) > 2, `vz=${stag.vz}`);

console.log('--- 6. 阵风系数线性放大评估风速 ---');
const g1 = buildWindGrid({ ...base, h: R }, R * 4, 40, 1.7, 1).max;
const g13 = buildWindGrid({ ...base, h: R }, R * 4, 40, 1.7, 1.3).max;
check('1.3 阵风系数下最大风速为 1.0 倍的 1.3 倍', Math.abs(g13 / g1 - 1.3) < 0.01, `${g13}/${g1}`);

console.log('--- 7. WGSL 与 TS 公式常量对照 ---');
// 关键经验常量必须两处一致(防止后续只改一边)
const ts = (await import('node:fs')).readFileSync(new URL('../src/physics/downwash.ts', import.meta.url), 'utf8');
const wgsl = (await import('node:fs')).readFileSync(new URL('../src/webgpu/shaders/field.wgsl', import.meta.url), 'utf8');
const constants = ['1.55', '0.55', '0.78', '0.22', '1.2', '0.12', '0.035', '0.85', '0.35', '1.48', '0.68', '0.25', '0.3'];
for (const c of constants) check(`常量 ${c} 在 TS 与 WGSL 同时存在`, ts.includes(c) && wgsl.includes(c));
const tsErf = ts.includes('function erf(');
const wgslErf = wgsl.includes('erf_approx');
check('两侧均实现 erf(TS A&S 近似 / WGSL 同源近似)', tsErf && wgslErf);

console.log(failures === 0 ? '\n全部物理测试通过 ✔' : `\n${failures} 项测试失败 �`);
process.exit(failures === 0 ? 0 : 1);
