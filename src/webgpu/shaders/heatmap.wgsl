// 地面风速热力图:实例化四边形网格,颜色由 storage 中的网格值映射
struct Camera {
  viewProj: mat4x4<f32>,
  eye: vec3<f32>,
  _c: f32,
};

struct HeatUniforms {
  camera: Camera,
  half: f32,
  cell: f32,
  n: u32,
  padTop: f32,
  safe: f32,
  caution: f32,
  alpha: f32,
};

@group(0) @binding(0) var<uniform> u: HeatUniforms;
@group(0) @binding(1) var<storage, read> winds: array<f32>;

struct VsOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) wind: f32,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let n = u.n;
  let col = ii % n;
  let row = ii / n;
  let x0 = -u.half + f32(col) * u.cell;
  let yTop = u.half - f32(row) * u.cell;
  let sx = f32(vi & 1u);
  let sy = f32((vi >> 1u) & 1u);
  let px = x0 + sx * u.cell;
  let py = yTop - sy * u.cell;
  var out: VsOut;
  out.clip = u.camera.viewProj * vec4<f32>(px, py, u.padTop + 0.08, 1.0);
  out.wind = winds[ii];
  return out;
}

fn ramp(t: f32) -> vec3<f32> {
  // 蓝(低) -> 青 -> 绿 -> 黄 -> 红(高)
  let stops = array<vec3<f32>, 5>(
    vec3<f32>(0.10, 0.25, 0.85),
    vec3<f32>(0.10, 0.80, 0.85),
    vec3<f32>(0.20, 0.80, 0.30),
    vec3<f32>(0.95, 0.85, 0.20),
    vec3<f32>(0.95, 0.18, 0.15),
  );
  let x = clamp(t, 0.0, 0.9999) * 4.0;
  let i = u32(x);
  return mix(stops[i], stops[i + 1u], x - f32(i));
}

@fragment
fn fs(fin: VsOut) -> @location(0) vec4<f32> {
  let t = fin.wind / (u.caution * 1.4);
  let col = ramp(t);
  // 阈值附近描边感:安全/警告边界加深
  var a = u.alpha;
  if (fin.wind < u.safe) { a = a * 0.45; }
  return vec4<f32>(col, a);
}
