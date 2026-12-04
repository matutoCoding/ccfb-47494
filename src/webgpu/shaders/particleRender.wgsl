// 粒子渲染:每粒子生成相机朝向四边形公告板(4 顶点),按速度着色
struct Camera {
  viewProj: mat4x4<f32>,
  eye: vec3<f32>,
  _c: f32,
  right: vec3<f32>,
  _r: f32,
  up: vec3<f32>,
  _u: f32,
};

struct Particle {
  pos: vec3<f32>,
  life: f32,
  vel: vec3<f32>,
  seed: f32,
};

@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct VsOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) speed: f32,
  @location(1) corner: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VsOut {
  let pIdx = vi / 4u;
  let corner = vi % 4u;
  let p = particles[pIdx];
  // 四角偏移(单位 m),公告板平行于近裁剪面
  let size = 0.55;
  var offset = vec2<f32>(0.0, 0.0);
  var c2 = vec2<f32>(0.0, 0.0);
  switch corner {
    case 0u: { offset = vec2<f32>(-size, -size); c2 = vec2<f32>(-1.0, -1.0); }
    case 1u: { offset = vec2<f32>(size, -size);  c2 = vec2<f32>(1.0, -1.0); }
    case 2u: { offset = vec2<f32>(-size, size);  c2 = vec2<f32>(-1.0, 1.0); }
    default: { offset = vec2<f32>(size, size);   c2 = vec2<f32>(1.0, 1.0); }
  }
  let world = p.pos + camera.right * offset.x + camera.up * offset.y;
  var out: VsOut;
  out.clip = camera.viewProj * vec4<f32>(world, 1.0);
  out.speed = length(p.vel);
  out.corner = c2;
  return out;
}

@fragment
fn fs(fin: VsOut) -> @location(0) vec4<f32> {
  // 圆形粒子:角距 >1 丢弃,边缘柔化
  let d2 = dot(fin.corner, fin.corner);
  if (d2 > 1.0) { discard; }
  let alpha = 0.62 * (1.0 - smoothstep(0.75, 1.0, d2));
  // 速度配色:慢=青,中=白,快=橙红
  let t = clamp(fin.speed / 28.0, 0.0, 1.0);
  let cLow = vec3<f32>(0.25, 0.85, 0.95);
  let cMid = vec3<f32>(0.95, 0.95, 0.9);
  let cHigh = vec3<f32>(1.0, 0.35, 0.12);
  var col: vec3<f32>;
  if (t < 0.5) {
    col = mix(cLow, cMid, t * 2.0);
  } else {
    col = mix(cMid, cHigh, (t - 0.5) * 2.0);
  }
  return vec4<f32>(col, alpha);
}
