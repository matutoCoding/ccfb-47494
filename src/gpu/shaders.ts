// WGSL 着色器源码 —— 公式必须与 src/physics/downwash.ts 保持逐项一致
// 常量同步自 src/physics/constants.ts（改一处必须改另一处，validate-physics.ts 会校验）

/** 渲染/计算共用结构定义 */
export const COMMON_WGSL = /* wgsl */ `
struct Particle {
  pos: vec4<f32>,  // xyz 位置, w=life
  vel: vec4<f32>,  // xyz 速度, w=最大速度记录
  seed: vec4<f32>, // x=随机种子, y= respawn 类型, z/w 备用
};
`;

export const SIM_WGSL = /* wgsl */ `
${COMMON_WGSL}
// ===== 与 constants.ts 同步的标定常量 =====
const GE_COEFF: f32 = 0.5;
const JET_DEVELOP_C: f32 = 0.15;
const SPREAD_COEFF: f32 = 0.35;
const SPREAD_START: f32 = 1.0;
const WALL_JET_CJ: f32 = 1.15;
const R_PEAK_K: f32 = 1.75;
const R_PEAK_MIN_R: f32 = 0.75;
const DELTA_RPEAK: f32 = 0.25;
const DELTA_MIN_R: f32 = 0.05;
const WAKE_CONTRACT_R: f32 = 0.78;
const WAKE_CONTRACT_LEN_R: f32 = 0.4;
const WAKE_ACCEL_LEN_R: f32 = 0.3;
const WAKE_EDGE_SMOOTH_R: f32 = 0.08;
const ENTRAINMENT_K: f32 = 0.12;
const SPILL_KEEP: f32 = 0.5;
const SPILL_DECAY_R: f32 = 2.0;
const MAX_BUILDINGS: u32 = 12u;

struct SimUniforms {
  p0: vec4<f32>, // R, viOge, viH, h
  p1: vec4<f32>, // rotorX, rotorY, rotorZ, surfaceZ
  p2: vec4<f32>, // roofHalfX, roofHalfY, windSpeed, windBearingRad
  p3: vec4<f32>, // turbulence, time, dt, camMode
  p4: vec4<f32>, // particleCount(f32), extent, _, _
  buildings: array<vec4<f32>, 24>, // 每栋 2 个 vec4：(x,y,z,h) (halfX,halfY,height,_)
};

@group(0) @binding(0) var<uniform> U: SimUniforms;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> partials: array<vec2<f32>>; // (max, sum)

// workgroup 变量只能在模块作用域声明；仅供 reduceGroups 使用
var<workgroup> wgMax: array<f32, 256>;
var<workgroup> wgSum: array<f32, 256>;

fn R_() -> f32 { return U.p0.x; }
fn viOge() -> f32 { return U.p0.y; }
fn viH() -> f32 { return U.p0.z; }
fn h_() -> f32 { return U.p0.w; }
fn rotorX() -> f32 { return U.p1.x; }
fn rotorY() -> f32 { return U.p1.y; }
fn rotorZ() -> f32 { return U.p1.z; }
fn surfaceZ() -> f32 { return U.p1.w; }
fn roofHalfX() -> f32 { return U.p2.x; }
fn roofHalfY() -> f32 { return U.p2.y; }
fn windSpeed() -> f32 { return U.p2.z; }
fn windBearingRad() -> f32 { return U.p2.w; }
fn turb() -> f32 { return U.p3.x; }
fn simTime() -> f32 { return U.p3.y; }
fn dt() -> f32 { return U.p3.z; }

fn sstep(e0: f32, e1: f32, x: f32) -> f32 {
  let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

fn jetDevelopFactor(h: f32, R: f32) -> f32 {
  let x = h / R;
  return x / sqrt(x * x + JET_DEVELOP_C * JET_DEVELOP_C);
}

fn spreadFactor(h: f32, R: f32) -> f32 {
  let x = h / R;
  if (x <= SPREAD_START) { return 1.0; }
  return 1.0 / (1.0 + SPREAD_COEFF * (x - SPREAD_START));
}

fn wallJetPeak(v: f32, h: f32, R: f32) -> f32 {
  return WALL_JET_CJ * 2.0 * v * jetDevelopFactor(h, R) * spreadFactor(h, R);
}

fn peakRadius(h: f32, R: f32) -> f32 {
  return max(R_PEAK_MIN_R * R, R_PEAK_K * h);
}

fn jetDelta(r: f32, rPeak: f32, R: f32) -> f32 {
  return max(DELTA_MIN_R * R, DELTA_RPEAK * rPeak * (0.5 + 0.5 * (r / rPeak)));
}

// 确定性 hash 噪声（替代 TS 参考实现的三角函数 gust，统计幅度一致）
fn hash3(n: vec3<f32>) -> f32 {
  var p = fract(n * vec3<f32>(0.3183099, 0.3183099, 0.3183099) + vec3<f32>(0.11, 0.17, 0.23));
  p = p * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z)) * 2.0 - 1.0;
}

fn insideBuilding(x: f32, y: f32, z: f32) -> bool {
  for (var i: u32 = 0u; i < MAX_BUILDINGS; i = i + 1u) {
    let c = U.buildings[i * 2u];
    let e = U.buildings[i * 2u + 1u];
    if (e.x <= 0.0) { continue; }
    if (abs(x - c.x) <= e.x && abs(y - c.y) <= e.y && z >= c.z && z <= c.z + e.z) {
      return true;
    }
  }
  return false;
}

// 与 downwash.ts windAt 同构
fn windAt(x: f32, y: f32, z: f32) -> vec3<f32> {
  let dx = x - rotorX();
  let dy = y - rotorY();
  let r = length(vec2<f32>(dx, dy));
  let R = R_();
  var vx = 0.0;
  var vy = 0.0;
  var vz = 0.0;

  // 1. 收缩尾迹柱
  let below = rotorZ() - z;
  if (below > 0.0 && z > surfaceZ() - 0.01) {
    let s = min(below, 2.5 * R);
    let rWake = R * (WAKE_CONTRACT_R + (1.0 - WAKE_CONTRACT_R) * exp(-s / (WAKE_CONTRACT_LEN_R * R)));
    let wSpeed = 2.0 * viH() - viH() * exp(-s / (WAKE_ACCEL_LEN_R * R));
    let edge = rWake + WAKE_EDGE_SMOOTH_R * R;
    let coreFactor = 1.0 - sstep(rWake, edge, r);
    let entrainFactor = ENTRAINMENT_K * viOge() * exp(-max(0.0, r - rWake) / (0.5 * R));
    let rPk = peakRadius(h_(), R);
    let delta = jetDelta(max(r, 0.01), rPk, R);
    let zeta = (z - surfaceZ()) / delta;
    let colCut = 1.0 - exp(-zeta * zeta);
    vz = vz - wSpeed * coreFactor * colCut;
    if (r > rWake && r > 1e-3) {
      let pull = entrainFactor * colCut;
      vx = vx - (dx / r) * pull;
      vy = vy - (dy / r) * pull;
      vz = vz - 0.35 * pull;
    }
  }

  // 2. 地面壁面射流
  var U0 = wallJetPeak(viH(), h_(), R);
  let rPk = peakRadius(h_(), R);
  var localGround = surfaceZ();
  if (roofHalfX() > 0.0) {
    let ox = max(0.0, abs(dx) - roofHalfX());
    let oy = max(0.0, abs(dy) - roofHalfY());
    let beyond = length(vec2<f32>(ox, oy));
    if (beyond > 0.0) {
      localGround = 0.0;
      U0 = U0 * SPILL_KEEP * exp(-beyond / (SPILL_DECAY_R * R));
    }
  }
  if (r > 1e-3 && z >= localGround - 0.01) {
    let delta = jetDelta(r, rPk, R);
    let zeta = (z - localGround) / delta;
    let vertProfile = exp(-(zeta * zeta));
    var radial = 0.0;
    if (r <= rPk) {
      radial = 0.35 + 0.65 * (r / rPk);
    } else {
      let q = (r - rPk) / rPk;
      radial = exp(-0.5 * q * q);
    }
    let u = U0 * radial * vertProfile;
    vx = vx + (dx / r) * u;
    vy = vy + (dy / r) * u;
  }

  // 3. 环境风
  if (windSpeed() > 0.0) {
    vx = vx - windSpeed() * sin(windBearingRad());
    vy = vy - windSpeed() * cos(windBearingRad());
  }

  // 4. 湍流
  if (turb() > 0.0) {
    let g = turb() * viOge() * 0.25;
    let t = simTime();
    let sc = 1.0 / max(R, 1.0);
    vx = vx + g * hash3(vec3<f32>(x * 1.7 * sc + t * 3.1, y * 2.3 * sc - t * 2.3, z * 1.3 * sc));
    vy = vy + g * hash3(vec3<f32>((x + 11.3) * sc, (y - 7.1) * sc + t * 2.7, (z + 3.7) * sc));
    vz = vz + g * 0.6 * hash3(vec3<f32>((x - 5.9) * sc, (y + 8.2) * sc, (z + 13.1) * sc + t));
  }

  return vec3<f32>(vx, vy, vz);
}

fn randState(seed: f32) -> f32 {
  // 每次调用推进种子（靠调用点传入不同基数）
  return seed;
}

fn reseed(seedIn: f32, salt: f32) -> f32 {
  return fract(sin(seedIn * 127.1 + salt * 311.7) * 43758.5453);
}

// 粒子初始化：盘内均匀注入 + 尾迹体积填充
@compute @workgroup_size(256)
fn initParticles(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= u32(U.p4.x)) { return; }
  let seed = f32(idx) * 0.61803398875;
  let a = reseed(seed, 1.0) * 6.2831853;
  let rr = R_() * sqrt(reseed(seed, 2.0)) * 0.95;
  let frac = reseed(seed, 3.0);
  var pos: vec3<f32>;
  if (frac < 0.5) {
    // 旋翼盘上方注入层
    pos = vec3<f32>(rotorX() + rr * cos(a), rotorY() + rr * sin(a), rotorZ() + 0.15 * R_());
  } else {
    // 尾迹体积内均匀填充，首帧即有粒子
    let zf = reseed(seed, 4.0);
    pos = vec3<f32>(
      rotorX() + rr * 0.9 * cos(a),
      rotorY() + rr * 0.9 * sin(a),
      surfaceZ() + 0.5 * R_() + zf * max(0.1, rotorZ() - surfaceZ() - 0.5 * R_()),
    );
  }
  particles[idx].pos = vec4<f32>(pos, 0.0);
  particles[idx].vel = vec4<f32>(0.0, -viH(), 0.0, 0.0);
  particles[idx].seed = vec4<f32>(seed, reseed(seed, 5.0), 0.0, 0.0);
}

// 纯平流（无 barrier，可安全提前 return）
@compute @workgroup_size(256)
fn advect(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let n = u32(U.p4.x);
  if (idx >= n) { return; }

  var pt = particles[idx];
  let w = windAt(pt.pos.x, pt.pos.y, pt.pos.z);

  // 建筑内部：速度清零并向上挤出
  var vel = w;
  if (insideBuilding(pt.pos.x, pt.pos.y, pt.pos.z)) {
    vel = vec3<f32>(0.0, 0.0, 1.5);
  } else {
    // 轻度惯性混合，形成流线感
    let blend = clamp(dt() * 4.0, 0.0, 1.0);
    vel = mix(pt.vel.xyz, w, blend);
  }

  pt.pos = vec4<f32>(pt.pos.xyz + vel * dt(), pt.pos.w + dt());
  pt.vel = vec4<f32>(vel, max(pt.vel.w, length(vel)));

  // 边界 / 寿命 → 旋翼盘上方重生
  let horiz = length(vec2<f32>(pt.pos.x - rotorX(), pt.pos.y - rotorY()));
  let domainR = U.p4.y;
  let needRespawn = horiz > domainR
    || pt.pos.z < surfaceZ() - 0.2
    || pt.pos.z > rotorZ() + 1.5 * R_()
    || pt.pos.w > 8.0;
  if (needRespawn) {
    let s0 = pt.seed.x + simTime() * 0.013 + f32(idx) * 0.0007;
    let a = reseed(s0, 6.0) * 6.2831853;
    let rr = R_() * sqrt(reseed(s0, 7.0)) * 0.95;
    pt.pos = vec4<f32>(
      rotorX() + rr * cos(a),
      rotorY() + rr * sin(a),
      rotorZ() + (0.05 + 0.2 * reseed(s0, 8.0)) * R_(),
      0.0,
    );
    pt.vel = vec4<f32>(0.0, 0.0, -viH(), 0.0);
    pt.seed.x = s0;
  }
  particles[idx] = pt;
}

// workgroup 内归约：每个 workgroup 输出一个 (max, sum)
// 最后一个不满编的组，越界线程写 0（max 不受影响、sum 仅累加真实粒子）
@compute @workgroup_size(256)
fn reduceGroups(@builtin(global_invocation_id) gid: vec3<u32>,
                @builtin(local_invocation_id) lid: vec3<u32>,
                @builtin(workgroup_id) wid: vec3<u32>) {
  let n = u32(U.p4.x);
  let idx = gid.x;
  if (idx < n) {
    let sp = length(particles[idx].vel.xyz);
    wgMax[lid.x] = sp;
    wgSum[lid.x] = sp;
  } else {
    wgMax[lid.x] = 0.0;
    wgSum[lid.x] = 0.0;
  }
  workgroupBarrier();
  if (lid.x == 0u) {
    var m = 0.0;
    var sum = 0.0;
    let groupSize = min(256u, n - wid.x * 256u);
    for (var k: u32 = 0u; k < groupSize; k = k + 1u) {
      m = max(m, wgMax[k]);
      sum = sum + wgSum[k];
    }
    partials[wid.x] = vec2<f32>(m, sum);
  }
}

// 二次归约到单个 vec2（max, sum），写回 partials[0]
@compute @workgroup_size(256)
fn reducePartials(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x != 0u) { return; }
  let groups = (u32(U.p4.x) + 255u) / 256u;
  var m = 0.0;
  var sum = 0.0;
  for (var k: u32 = 0u; k < groups; k = k + 1u) {
    m = max(m, partials[k].x);
    sum = sum + partials[k].y;
  }
  partials[0] = vec2<f32>(m, sum);
}
`;

export const RENDER_WGSL = /* wgsl */ `
${COMMON_WGSL}
struct Camera {
  viewProj: mat4x4<f32>,
  p1: vec4<f32>, // particleCount, mode(0=plan 1=3d), _, _
};
@group(0) @binding(0) var<uniform> cam: Camera;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct VsOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) speed: f32,
  @location(1) vz: f32,
};

fn speedRamp(t: f32) -> vec3<f32> {
  // 蓝 → 青 → 绿 → 黄 → 红
  let c0 = vec3<f32>(0.10, 0.35, 0.95);
  let c1 = vec3<f32>(0.10, 0.85, 0.90);
  let c2 = vec3<f32>(0.35, 0.85, 0.30);
  let c3 = vec3<f32>(0.98, 0.80, 0.20);
  let c4 = vec3<f32>(0.95, 0.22, 0.18);
  if (t < 0.25) { return mix(c0, c1, t / 0.25); }
  if (t < 0.5) { return mix(c1, c2, (t - 0.25) / 0.25); }
  if (t < 0.75) { return mix(c2, c3, (t - 0.5) / 0.25); }
  return mix(c3, c4, (t - 0.75) / 0.25);
}

@vertex
fn vsMain(@builtin(vertex_index) vi: u32) -> VsOut {
  var out: VsOut;
  let pt = particles[vi];
  out.clip = cam.viewProj * vec4<f32>(pt.pos.xyz, 1.0);
  let sp = length(pt.vel.xyz);
  out.speed = sp;
  out.vz = pt.vel.z;
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let t = clamp(in.speed / 22.0, 0.0, 1.0);
  let col = speedRamp(t);
  // 下洗段偏冷、径向出流偏暖：用垂直速度微调
  let warmth = clamp(-in.vz / 12.0, 0.0, 1.0);
  let finalCol = mix(col, vec3<f32>(0.35, 0.65, 1.0), warmth * 0.35);
  return vec4<f32>(finalCol, 0.78);
}

// ===== 参考线（地面圆/旋翼圆/屋面框/建筑框） =====
struct LineVertex {
  @location(0) pos: vec4<f32>,
  @location(1) color: vec4<f32>,
};
@group(1) @binding(0) var<uniform> cam2: Camera;
@group(1) @binding(1) var<storage, read> lineVerts: array<LineVertex>;

@vertex
fn lineVs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4<f32> {
  return cam2.viewProj * lineVerts[vi].pos;
}
@fragment
fn lineFs() -> @location(0) vec4<f32> {
  return vec4<f32>(0.85, 0.88, 0.95, 0.9);
}
`;
