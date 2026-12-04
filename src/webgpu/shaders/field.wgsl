// 下洗速度场 WGSL 实现 —— 与 src/physics/downwash.ts 的 downwashField 逐行对应
// 修改公式时两处必须同步(scripts/physics-test.ts 会做数值一致性校验)

struct FieldInput {
  R: f32,        // 旋翼半径
  h: f32,        // 悬停高度
  vi: f32,       // 桨盘诱导速度(已含 IGE 修正)
  ambient: f32,  // 环境风速
  ambientDir: f32, // 环境风弧度
  padTop: f32,   // 坪面世界高度(楼顶坪=楼高度)
  _pad0: f32,
  _pad1: f32,
};

fn erf_approx(x: f32) -> f32 {
  // Abramowitz-Stegun 7.1.26,精度 1.5e-7,与 JS Math.erf 行为一致
  let sign = sign(x);
  let ax = abs(x);
  let t = 1.0 / (1.0 + 0.3275911 * ax);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-ax * ax);
  return sign * y;
}

fn field_at(px: f32, py: f32, pzWorld: f32, fin: FieldInput) -> vec3<f32> {
  // 转到坪面局部坐标
  let z = max(pzWorld - fin.padTop, 0.0);
  let r = length(vec2<f32>(px, py));
  let R = fin.R;
  let h = fin.h;
  let vi = fin.vi;
  let wInf = 2.0 * vi;

  var v = vec3<f32>(0.0, 0.0, 0.0);

  // 1. 下洗柱流
  if (z <= h + R * 0.25) {
    let s = h - z;
    if (s > 0.0) {
      let contraction = 0.78 + 0.22 * exp(-s / (0.5 * R));
      let spread = 0.12 * s;
      let b = R * contraction + spread;
      let centerline = wInf * (1.0 - 0.5 * exp(-s / (0.3 * R))) * exp(-0.035 * s / R);
      let gauss = exp(-((r * r) / (b * b)) * 1.55);
      v.z = v.z - centerline * gauss;
      if (r > 1e-4) {
        let entrain = 0.08 * abs(centerline) * (r / b) * exp(-(r * r) / (b * b));
        v.x = v.x - entrain * (px / r);
        v.y = v.y - entrain * (py / r);
      }
    }
  }

  // 2. 地面壁面射流
  let vImpact = wInf * 0.85;
  let kh = 1.0 / (1.0 + 0.22 * pow(h / R, 1.2));
  let r0 = 0.35 * R;
  var kr: f32;
  if (r > r0) {
    kr = pow(r0 / r, 0.85);
  } else {
    kr = sin(((r / r0) * 3.14159265) / 2.0);
  }
  let umax = vImpact * kh * kr;
  let delta = 0.12 * R + 0.1 * max(r, 0.0);

  if (z < delta * 1.6 && r > 1e-3 && umax > 0.05) {
    let eta = z / delta;
    let profile = 1.48 * pow(eta, 0.25) * (1.0 - erf_approx(0.68 * eta));
    let uRad = umax * profile;
    v.x = v.x + uRad * (px / r);
    v.y = v.y + uRad * (py / r);
    let stag = exp(-(r * r) / ((0.55 * R) * (0.55 * R)));
    v.z = v.z - 0.25 * umax * stag * exp(-eta * 0.5);
    if (r < r0 * 2.5) {
      v.z = v.z + 0.12 * umax * (1.0 - stag) * exp(-eta);
    }
  }

  // 3. 环境风
  if (fin.ambient > 0.0) {
    v.x = v.x - fin.ambient * sin(fin.ambientDir);
    v.y = v.y - fin.ambient * cos(fin.ambientDir);
  }

  return v;
}
