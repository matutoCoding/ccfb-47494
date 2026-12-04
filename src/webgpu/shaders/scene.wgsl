// 通用实体渲染:不透明盒子(建筑)/线框(网格、路径、危险圈)/地面,带 model 矩阵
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
  @location(0) local: vec3<f32>,
};

@vertex
fn vs(vin: VsIn) -> VsOut {
  var out: VsOut;
  out.clip = u.camera.viewProj * u.model * vec4<f32>(vin.position, 1.0);
  out.local = vin.position;
  return out;
}

@fragment
fn fs(fin: VsOut) -> @location(0) vec4<f32> {
  let shade = 0.72 + 0.28 * normalize(vec3<f32>(0.4, 0.6, 0.8)).y;
  return vec4<f32>(u.color.rgb * shade, u.color.a);
}
