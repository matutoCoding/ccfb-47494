// 线段着色器(line-list),场景辅助线/网格/路径/危险圈
struct Camera {
  viewProj: mat4x4<f32>,
  eye: vec3<f32>,
  _c: f32,
};

struct SceneUniforms {
  camera: Camera,
  color: vec4<f32>,
  model: mat4x4<f32>,
  padTop: f32,
  _u0: f32,
  _u1: f32,
  _u2: f32,
};

@group(0) @binding(0) var<uniform> u: SceneUniforms;

struct VsIn {
  @location(0) position: vec3<f32>,
};
struct VsOut {
  @builtin(position) clip: vec4<f32>,
};

@vertex
fn vs(vin: VsIn) -> VsOut {
  var out: VsOut;
  out.clip = u.camera.viewProj * u.model * vec4<f32>(vin.position, 1.0);
  return out;
}

@fragment
fn fs(fin: VsOut) -> @location(0) vec4<f32> {
  return u.color;
}
