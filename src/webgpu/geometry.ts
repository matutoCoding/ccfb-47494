// CPU 端基础几何生成,交错顶点 pos(3) + normal(3),单位 m
export interface Geometry {
  vertices: Float32Array;
  indices: Uint32Array;
}

export function boxGeometry(w: number, d: number, h: number, center: [number, number, number]): Geometry {
  const [cx, cy, cz] = center;
  const x = w / 2, y = d / 2, z = h / 2;
  // 6 面,每面 4 顶点
  const faces: { n: [number, number, number]; p: [number, number, number][] }[] = [
    { n: [1, 0, 0], p: [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]] },
    { n: [-1, 0, 0], p: [[-x, y, -z], [-x, -y, -z], [-x, -y, z], [-x, y, z]] },
    { n: [0, 1, 0], p: [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]] },
    { n: [0, -1, 0], p: [[x, -y, -z], [-x, -y, -z], [-x, -y, z], [x, -y, z]] },
    { n: [0, 0, 1], p: [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]] },
    { n: [0, 0, -1], p: [[-x, y, -z], [x, y, -z], [x, -y, -z], [-x, -y, -z]] },
  ];
  const vertices: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const f of faces) {
    for (const p of f.p) {
      vertices.push(p[0] + cx, p[1] + cy, p[2] + cz, f.n[0], f.n[1], f.n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export function discGeometry(radius: number, z: number, segments = 64): Geometry {
  const vertices: number[] = [0, 0, z, 0, 0, 1];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    vertices.push(Math.cos(a) * radius, Math.sin(a) * radius, z, 0, 0, 1);
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i, i + 1);
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export function ringGeometry(radius: number, z: number, segments = 96, thickness = 0.18): Geometry {
  // 扁平圆环(用两圈三角带近似)
  const vertices: number[] = [];
  const indices: number[] = [];
  const rIn = radius - thickness;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    vertices.push(c * rIn, s * rIn, z, 0, 0, 1);
    vertices.push(c * radius, s * radius, z, 0, 0, 1);
  }
  for (let i = 0; i < segments; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** 地面参考网格线(线段列表,仅位置) */
export function gridLines(half: number, step: number, z: number): Float32Array {
  const pts: number[] = [];
  for (let v = -half; v <= half + 1e-6; v += step) {
    pts.push(-half, v, z, half, v, z);
    pts.push(v, -half, z, v, half, z);
  }
  return new Float32Array(pts);
}

/** 圆周线(危险区/安全距离圈) */
export function circleLine(radius: number, z: number, segments = 96): Float32Array {
  const pts: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    pts.push(Math.cos(a0) * radius, Math.sin(a0) * radius, z);
    pts.push(Math.cos(a1) * radius, Math.sin(a1) * radius, z);
  }
  return new Float32Array(pts);
}

/** 矩形周界线(行人区) */
export function rectLine(x: number, y: number, hx: number, hy: number, z: number): Float32Array {
  const c = [
    [x - hx, y - hy],
    [x + hx, y - hy],
    [x + hx, y + hy],
    [x - hx, y + hy],
  ];
  const pts: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i];
    const b = c[(i + 1) % 4];
    pts.push(a[0], a[1], z, b[0], b[1], z);
  }
  return new Float32Array(pts);
}

/** 折线(进近路径/松散物轨迹) */
export function polyline(points: { x: number; y: number; z: number }[]): Float32Array {
  const pts: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    pts.push(points[i].x, points[i].y, points[i].z, points[i + 1].x, points[i + 1].y, points[i + 1].z);
  }
  return new Float32Array(pts);
}
