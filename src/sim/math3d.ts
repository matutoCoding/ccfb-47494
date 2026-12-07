/** Minimal column-major 4x4 matrix helpers (WebGPU layout). */
export type Mat4 = Float32Array;

export function identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (far * near) / (near - far);
  return m;
}

export function lookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const m = new Float32Array(16);
  m[0] = x.x;
  m[1] = y.x;
  m[2] = z.x;
  m[3] = 0;
  m[4] = x.y;
  m[5] = y.y;
  m[6] = z.y;
  m[7] = 0;
  m[8] = x.z;
  m[9] = y.z;
  m[10] = z.z;
  m[11] = 0;
  m[12] = -dot(x, eye);
  m[13] = -dot(y, eye);
  m[14] = -dot(z, eye);
  m[15] = 1;
  return m;
}

export function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}
export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function len(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}
export function norm(a: Vec3): Vec3 {
  const l = len(a) || 1;
  return scale(a, 1 / l);
}
export function clamp(x: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, x));
}

/** Orbit camera state, in site-plan metres. */
export interface OrbitCamera {
  target: Vec3;
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
}

export function orbitEye(c: OrbitCamera): Vec3 {
  return {
    x: c.target.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.distance,
    y: c.target.y - Math.cos(c.yaw) * Math.cos(c.pitch) * c.distance,
    z: c.target.z + Math.sin(c.pitch) * c.distance,
  };
}

export function orbitMatrices(c: OrbitCamera, aspect: number): {
  viewProj: Mat4;
  eye: Vec3;
  right: Vec3;
  up: Vec3;
} {
  const eye = orbitEye(c);
  const view = lookAt(eye, c.target, { x: 0, y: 0, z: 1 });
  const proj = perspective(c.fov, aspect, 0.5, 800);
  const viewProj = mul(proj, view);
  // right = normalised first row of the view basis, up = second row
  const right = norm({ x: view[0], y: view[4], z: view[8] });
  const up = norm({ x: view[1], y: view[5], z: view[9] });
  return { viewProj, eye, right, up };
}
