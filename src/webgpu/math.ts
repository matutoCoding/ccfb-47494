// 列主序 mat4 (与 WebGPU/WGSL 一致)
export type Mat4 = Float32Array;
export type Vec3 = [number, number, number];

export function mat4Identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function mat4Perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far * nf;
  m[11] = -1;
  m[14] = far * near * nf;
  return m;
}

export function mat4LookAt(eye: Vec3, target: Vec3, up: Vec3 = [0, 0, 1]): Mat4 {
  const zx = eye[0] - target[0];
  const zy = eye[1] - target[1];
  const zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  const z0 = zx / len, z1 = zy / len, z2 = zz / len;
  // x = up × z
  const x0 = up[1] * z2 - up[2] * z1;
  const x1 = up[2] * z0 - up[0] * z2;
  const x2 = up[0] * z1 - up[1] * z0;
  len = Math.hypot(x0, x1, x2) || 1;
  const xx = x0 / len, xy = x1 / len, xz = x2 / len;
  // y = z × x
  const y0 = z1 * xz - z2 * xy;
  const y1 = z2 * xx - z0 * xz;
  const y2 = z0 * xy - z1 * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = y0; m[2] = z0; m[3] = 0;
  m[4] = xy; m[5] = y1; m[6] = z1; m[7] = 0;
  m[8] = xz; m[9] = y2; m[10] = z2; m[11] = 0;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]);
  m[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]);
  m[15] = 1;
  return m;
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/** 轨道相机:方位角/仰角/距离,焦点可调(楼顶坪抬升焦点) */
export class OrbitCamera {
  azimuth = -Math.PI * 0.18;
  elevation = Math.PI * 0.28;
  distance = 90;
  target: Vec3 = [0, 0, 10];
  fovy = Math.PI / 4;
  near = 0.5;
  far = 2000;

  eye(): Vec3 {
    const ce = Math.cos(this.elevation);
    return [
      this.target[0] + this.distance * ce * Math.sin(this.azimuth),
      this.target[1] + this.distance * ce * Math.cos(this.azimuth),
      this.target[2] + this.distance * Math.sin(this.elevation),
    ];
  }

  /** 相机右方向(世界坐标,单位向量) */
  right(): Vec3 {
    const f = this.forward();
    const up: Vec3 = [0, 0, 1];
    const x0 = up[1] * f[2] - up[2] * f[1];
    const x1 = up[2] * f[0] - up[0] * f[2];
    const x2 = up[0] * f[1] - up[1] * f[0];
    const len = Math.hypot(x0, x1, x2) || 1;
    return [x0 / len, x1 / len, x2 / len];
  }

  /** 相机上方向(世界坐标,单位向量) */
  up(): Vec3 {
    const f = this.forward();
    const r = this.right();
    return [
      f[1] * r[2] - f[2] * r[1],
      f[2] * r[0] - f[0] * r[2],
      f[0] * r[1] - f[1] * r[0],
    ];
  }

  /** 视线前向(单位向量,从眼指向目标) */
  forward(): Vec3 {
    const e = this.eye();
    const dx = this.target[0] - e[0];
    const dy = this.target[1] - e[1];
    const dz = this.target[2] - e[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    return [dx / len, dy / len, dz / len];
  }

  viewProj(aspect: number): Mat4 {
    const proj = mat4Perspective(this.fovy, aspect, this.near, this.far);
    const view = mat4LookAt(this.eye(), this.target);
    return mat4Multiply(proj, view);
  }

  attach(canvas: HTMLCanvasElement): () => void {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.azimuth -= dx * 0.006;
      this.elevation = Math.max(0.08, Math.min(Math.PI / 2 - 0.04, this.elevation + dy * 0.005));
    };
    const up = () => {
      dragging = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.distance = Math.max(8, Math.min(600, this.distance * (1 + Math.sign(e.deltaY) * 0.08)));
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
    };
  }
}

export function deg(a: number): number {
  return (a * Math.PI) / 180;
}

/** 平移矩阵 */
export function mat4Translate(x: number, y: number, z: number): Mat4 {
  const m = mat4Identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

/** 绕 Z 轴旋转(用于旋翼动画) */
export function mat4RotZ(rad: number): Mat4 {
  const m = mat4Identity();
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  m[0] = c;
  m[1] = s;
  m[4] = -s;
  m[5] = c;
  return m;
}

/** 绕 Y 轴旋转(朝向进近方位) */
export function mat4RotY(rad: number): Mat4 {
  const m = mat4Identity();
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}

/** 组合:先 translate 再旋转(列主序相乘) */
export function compose(t: Mat4, r: Mat4): Mat4 {
  return mat4Multiply(t, r);
}
