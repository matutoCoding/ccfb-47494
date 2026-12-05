// 列主序 4x4 矩阵（与 WGSL mat4x4<f32> 内存布局一致），Float32Array 长度 16

export type Mat4 = Float32Array;

export function mat4Identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** 透视投影（OpenGL 风格 NDC，z∈[-1,1]） */
export function mat4Perspective(fovyRad: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovyRad / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far * nf;
  m[11] = -1;
  m[14] = far * near * nf;
  return m;
}

/** 俯视正射投影（x 东、y 北，世界米直接映射 NDC） */
export function mat4Ortho(extent: number, aspect: number): Mat4 {
  const m = new Float32Array(16);
  const ex = extent * Math.max(1, aspect);
  const ey = extent;
  m[0] = 1 / ex;
  m[5] = 1 / ey;
  m[10] = -1 / 400;
  m[15] = 1;
  return m;
}

export function mat4LookAt(eye: [number, number, number], target: [number, number, number]): Mat4 {
  const [ex, ey, ez] = eye;
  const [tx, ty, tz] = target;
  // 相机 -z 轴（视线方向的反向）
  let zx = ex - tx;
  let zy = ey - ty;
  let zz = ez - tz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  // forward = -z；up=(0,0,1)，right = normalize(cross(up, forward))
  const fx = -zx, fy = -zy, fz = -zz;
  let rx = 0 * fz - 1 * fy;
  let ry = 1 * fx - 0 * fz;
  let rz = 0 * fy - 0 * fx;
  len = Math.hypot(rx, ry, rz) || 1;
  rx /= len; ry /= len; rz /= len;
  // 真正的 up = cross(forward, right)
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;
  const m = new Float32Array(16);
  m[0] = rx; m[1] = ux; m[2] = zx; m[3] = 0;
  m[4] = ry; m[5] = uy; m[6] = zy; m[7] = 0;
  m[8] = rz; m[9] = uz; m[10] = zz; m[11] = 0;
  m[12] = -(rx * ex + ry * ey + rz * ez);
  m[13] = -(ux * ex + uy * ey + uz * ez);
  m[14] = -(zx * ex + zy * ey + zz * ez);
  m[15] = 1;
  return m;
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        s += a[k * 4 + row] * b[col * 4 + k];
      }
      out[col * 4 + row] = s;
    }
  }
  return out;
}

/** 俯视正投影视图矩阵（视线沿 -z，避免 lookAt 与 up 轴平行退化）。
 *  约定：屏幕右=世界 +x（东），屏幕上=世界 +y（北），与 2D 叠加层一致 */
export function mat4TopDown(center: [number, number, number], extent: number, aspect: number): Mat4 {
  const ex = extent * Math.max(1, aspect);
  const ey = extent;
  const cx = center[0];
  const cy = center[1];
  const cz = center[2];
  // 直接构造 viewProj：NDC_x = (x-cx)/ex，NDC_y = (y-cy)/ey，NDC_z 为深度
  const m = new Float32Array(16);
  m[0] = 1 / ex;
  m[5] = 1 / ey;
  m[10] = -1 / 500;
  m[12] = -cx / ex;
  m[13] = -cy / ey;
  m[14] = -cz / 500;
  m[15] = 1;
  return m;
}

/** 相机环绕参数 → viewProj（plan 俯视正射 / orbit 透视） */
export function buildViewProj(opts: {
  mode: 'plan' | 'orbit';
  center: [number, number, number];
  extent: number;
  aspect: number;
  azimuthDeg?: number;
  elevationDeg?: number;
  distance?: number;
}): Mat4 {
  const { mode, center, extent, aspect } = opts;
  if (mode === 'plan') {
    return mat4TopDown(center, extent, aspect);
  }
  const az = ((opts.azimuthDeg ?? 45) * Math.PI) / 180;
  const el = ((opts.elevationDeg ?? 35) * Math.PI) / 180;
  const dist = opts.distance ?? extent * 2.4;
  const eye: [number, number, number] = [
    center[0] + dist * Math.cos(el) * Math.sin(az),
    center[1] + dist * Math.cos(el) * Math.cos(az),
    center[2] + dist * Math.sin(el),
  ];
  const view = mat4LookAt(eye, center);
  const proj = mat4Perspective((50 * Math.PI) / 180, aspect, 1, 2000);
  return mat4Multiply(proj, view);
}
