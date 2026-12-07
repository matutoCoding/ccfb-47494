// src/sim/gpu/shaders.ts
var COMPUTE_WGSL = (
  /* wgsl */
  `
struct Source {
  pos: vec4f,   // x, y, baseZ, hover
  attrs: vec4f,  // radius, vi2, isCorridor, unused
};

struct Params {
  counts: vec4u,   // count, sources, deckShape(0 circle/1 square), flagUseCorridor
  deck: vec4f,     // cx, cy, half, elevation
  ambient: vec4f,  // speed, dirX, dirY, deckAmbient
  timing: vec4f,   // dt, time, gust, turbulence
  misc: vec4f,     // padSimZ, seed, boundsHalf, spare
};

@group(0) @binding(0) var<storage, read_write> particles: array<vec4f>;
@group(0) @binding(1) var<uniform> P: Params;
@group(0) @binding(2) var<storage, read> sources: array<Source>;

fn hash3(p: vec3f) -> vec3f {
  var p3 = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

fn radialShape(xIn: f32) -> f32 {
  let x = max(0.02, xIn);
  let growth = pow(x / 1.7, 0.325);
  let decay = exp(-0.21 * abs(x - 1.7));
  let far = exp(-pow(x / 16.0, 6.0));
  let core = min(1.0, pow(x / 0.85, 1.6));
  return max(0.0, growth * decay * far * core);
}

// Ground-effect factor G(s); s = hub height / rotor radius. Must match
// groundSpeedFactor() in src/physics/rotorwash.ts (anchored to 1.0 at s = 1R).
fn groundFactor(sIn: f32) -> f32 {
  let s = max(0.02, sIn);
  let l = log(s);
  let sigma = select(0.85f, 0.62f, l <= 0.0);
  return exp(-0.5 * (l / sigma) * (l / sigma));
}

fn jetVertical(zr: f32, s: f32) -> f32 {
  let zp = 0.02 + 0.06 * clamp((s - 0.85) / 1.25, 0.0, 1.0);
  let inner = 0.11 + 0.015 * min(s, 3.0);
  let outer = 0.36 + 0.05 * min(s, 3.0);
  if (zr <= 0.0) { return exp(-0.5 * pow(zp / inner, 2.0)); }
  let dz = zr - zp;
  if (dz >= 0.0) { return exp(-pow(dz / outer, 1.2)); }
  return exp(-pow(dz / inner, 2.0));
}

fn coreSpeed(src: Source, rOverR: f32, zAboveBase: f32) -> f32 {
  if (rOverR > 1.12) { return 0.0; }
  let lateral = clamp((1.12 - rOverR) / 0.42, 0.0, 1.0);
  let aboveDisc = zAboveBase - src.pos.w;
  let radius = src.attrs.x;
  if (aboveDisc > 0.0) {
    return 0.55 * src.attrs.y * exp(-aboveDisc / (0.75 * radius)) * lateral;
  }
  let down = max(0.0, -aboveDisc);
  let accel = 0.55 + 0.45 * min(1.0, down / max(1e-3, src.pos.w) * 1.6);
  let decay = exp(-pow(max(0.0, down / radius - 2.6) / 7.2, 2.0));
  let turn = pow(min(1.0, max(0.0, zAboveBase) / (0.16 * radius)), 0.65);
  return src.attrs.y * accel * decay * pow(lateral, 0.7) * turn;
}

fn deckDistance(x: f32, y: f32) -> f32 {
  let dx = abs(x - P.deck.x);
  let dy = abs(y - P.deck.y);
  if (P.counts.z == 0u) { return max(0.0, sqrt(dx * dx + dy * dy) - P.deck.z); }
  return max(0.0, max(dx - P.deck.z, dy - P.deck.z));
}

fn velocityAt(x: f32, y: f32, z: f32) -> vec3f {
  var v = vec3f(0.0, 0.0, 0.0);
  var best = f32(0.0);
  for (var i: u32 = 0u; i < P.counts.y; i = i + 1u) {
    let src = sources[i];
    let dx = x - src.pos.x;
    let dy = y - src.pos.y;
    let r = sqrt(dx * dx + dy * dy);
    let zr = z - src.pos.z;
    if (zr < -0.05 || zr > src.pos.w + 3.0 * src.attrs.x) { continue; }
    let core = coreSpeed(src, r / src.attrs.x, zr);
    var vz = -core;
    var ux = f32(0.0);
    var uy = f32(0.0);
    if (r > 1e-6 && zr > -0.02 && zr < 0.55 * src.attrs.x) {
      let s = max(0.02, src.pos.w / src.attrs.x);
      let jet = src.attrs.y * groundFactor(s) * radialShape(r / src.attrs.x) * jetVertical(zr / src.attrs.x, s);
      if (jet > 0.0) {
        ux = dx / r * jet;
        uy = dy / r * jet;
      }
    }
    if (P.deck.w > 0.5 && z < P.deck.w - 0.2) {
      let edge = deckDistance(x, y);
      if (edge > 0.0) {
        let deckJet = src.attrs.y * 0.78 * exp(-edge / (2.6 * src.attrs.x)) * exp(-max(0.0, P.deck.w - z) / (2.2 * src.attrs.x));
        let re = max(1e-6, sqrt((x - P.deck.x) * (x - P.deck.x) + (y - P.deck.y) * (y - P.deck.y)));
        ux += (x - P.deck.x) / re * deckJet * 0.8;
        uy += (y - P.deck.y) / re * deckJet * 0.8;
        vz -= deckJet * 0.35;
      }
    }
    let mag = sqrt(ux * ux + uy * uy + vz * vz);
    if (mag >= best) {
      best = mag;
      v = vec3f(ux, uy, vz);
    }
  }
  v.x += P.ambient.x * P.ambient.y;
  v.y += P.ambient.x * P.ambient.z;
  v.z += P.ambient.w * 0.12;
  return v;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let idx = gid.x;
  if (idx >= P.counts.x) { return; }
  let p0 = particles[idx * 2u + 0u];
  let p1 = particles[idx * 2u + 1u];
  var pos = p0.xyz;
  var age = p0.w;
  var rnd = p1.y;
  let life = max(0.5, p1.w);

  let v = velocityAt(pos.x, pos.y, pos.z);
  let n = hash3(pos * 0.21 + vec3f(rnd * 7.3, P.timing.y * 0.6, rnd * 3.1)) - vec3f(0.5);
  let tScale = 3.2 * P.timing.w * P.timing.z;
  let local = min(1.0, length(v) / 12.0);
  let dv = n * (tScale * (0.35 + 0.65 * local));

  pos += (v + dv) * P.timing.x;
  age += P.timing.x;

  let deckZ = P.misc.x;
  if (pos.z < deckZ + 0.02) {
    pos.z = deckZ + 0.02;
    let dx = pos.x - P.deck.x;
    let dy = pos.y - P.deck.y;
    let r = max(0.5, sqrt(dx * dx + dy * dy));
    let push = 4.4 * P.timing.x;
    pos.x += dx / r * push;
    pos.y += dy / r * push;
  }
  let lim = P.misc.z;
  if (abs(pos.x - P.deck.x) > lim) { pos.x = P.deck.x + sign(pos.x - P.deck.x) * lim; }
  if (abs(pos.y - P.deck.y) > lim) { pos.y = P.deck.y + sign(pos.y - P.deck.y) * lim; }
  if (pos.z > deckZ + 4.5 * lim) { age = life; }

  let speed = length(v);

  if (age > life) {
    let h = hash3(vec3f(f32(idx) * 0.0137 + P.misc.y, f32(idx) * 0.091 + P.timing.y, rnd));
    let src = sources[0u];
    let ang = h.x * 6.2831853;
    let rr = sqrt(h.y) * 0.95 * src.attrs.x;
    pos = vec3f(src.pos.x + cos(ang) * rr, src.pos.y + sin(ang) * rr, src.pos.z + src.pos.w * (0.25 + 0.7 * h.z));
    age = 0.0;
    rnd = fract(h.x + h.z * 3.17);
  }

  particles[idx * 2u + 0u] = vec4f(pos.x, pos.y, pos.z, age);
  particles[idx * 2u + 1u] = vec4f(speed, rnd, p1.z, life);
}
`
);
var RENDER_WGSL = (
  /* wgsl */
  `
struct Camera {
  viewProj: mat4x4f,
  right: vec4f,   // camera right in world space (w unused)
  up: vec4f,      // camera up in world space
  eye: vec4f,
  params: vec4f,  // pointScale, fog, time, spare
};

@group(0) @binding(0) var<uniform> cam: Camera;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) uv: vec2f,
};

fn hazardColor(speed: f32) -> vec3f {
  if (speed >= 26.0) { return vec3f(0.92, 0.29, 0.31); }
  if (speed >= 20.0) { return vec3f(0.95, 0.55, 0.24); }
  if (speed >= 15.0) { return vec3f(0.97, 0.79, 0.27); }
  let t = clamp(speed / 15.0, 0.0, 1.0);
  return mix(vec3f(0.33, 0.57, 0.87), vec3f(0.37, 0.82, 0.79), t);
}

@vertex
fn vs_main(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VSOut {
  let p0 = particles[iid * 2u + 0u];
  let p1 = particles[iid * 2u + 1u];
  let pos = p0.xyz;
  let age = p0.w;
  let speed = p1.x;

  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let c = corners[vid];

  let life = max(0.5, p1.w);
  let fade = smoothstep(0.0, 0.3, age) * smoothstep(life, life * 0.5, age);
  let size = cam.params.x * (0.5 + min(1.5, speed / 22.0)) * mix(0.55, 1.0, fade);

  let wp = pos + cam.right.xyz * c.x * size + cam.up.xyz * c.y * size;
  let nearFade = clamp(1.0 / (1.0 + length(pos - cam.eye.xyz) * cam.params.y), 0.2, 1.0);

  var out: VSOut;
  out.pos = cam.viewProj * vec4f(wp, 1.0);
  out.color = vec4f(hazardColor(speed), 0.15 * fade * nearFade);
  out.uv = c;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4f {
  let d = dot(in.uv, in.uv);
  let alpha = in.color.a * smoothstep(1.0, 0.15, d);
  return vec4f(in.color.rgb, alpha);
}
`
);
var MESH_WGSL = (
  /* wgsl */
  `
struct Camera {
  viewProj: mat4x4f,
  right: vec4f,
  up: vec4f,
  eye: vec4f,
  params: vec4f,
};
@group(0) @binding(0) var<uniform> cam: Camera;

struct VSIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) emissive: f32,
};
struct VSOut {
  @builtin(position) clip: vec4f,
  @location(0) color: vec3f,
  @location(1) normal: vec3f,
  @location(2) emissive: f32,
};
@vertex
fn vs_main(in: VSIn) -> VSOut {
  var o: VSOut;
  o.clip = cam.viewProj * vec4f(in.pos, 1.0);
  o.color = in.color;
  o.normal = in.normal;
  o.emissive = in.emissive;
  return o;
}
@fragment
fn fs_main(in: VSOut) -> @location(0) vec4f {
  let keyDir = normalize(vec3f(-0.45, 0.62, 0.72));
  let shade = clamp(dot(in.normal, keyDir), 0.0, 1.0);
  let ambient = 0.55 + 0.25 * clamp(in.normal.z, 0.0, 1.0);
  let c = in.color * (ambient + 0.55 * shade);
  return vec4f(c, in.emissive);
}
`
);
var LINE_WGSL = (
  /* wgsl */
  `
struct Camera {
  viewProj: mat4x4f,
  right: vec4f,
  up: vec4f,
  eye: vec4f,
  params: vec4f,
};
@group(0) @binding(0) var<uniform> cam: Camera;
struct VSOut { @builtin(position) clip: vec4f, @location(0) color: vec4f };
@vertex
fn vs_main(@location(0) pos: vec3f, @location(1) color: vec4f) -> VSOut {
  var o: VSOut;
  o.clip = cam.viewProj * vec4f(pos, 1.0);
  o.color = color;
  return o;
}
@fragment
fn fs_main(in: VSOut) -> @location(0) vec4f { return in.color; }
`
);
var HEATMAP_WGSL = (
  /* wgsl */
  `
struct Source { pos: vec4f, attrs: vec4f };
struct Params {
  counts: vec4u,
  deck: vec4f,
  ambient: vec4f,
  timing: vec4f,
  misc: vec4f,
};
struct Draw {
  viewProj: mat4x4f,
  plane: vec4f,   // cx, cy, z, unused
  half: vec4f,    // halfX, halfY, alpha, gust
  opts: vec4f,    // gridN, ambientSpeed, unused, unused
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<uniform> D: Draw;
@group(0) @binding(2) var<storage, read> sources: array<Source>;

fn radialShape(xIn: f32) -> f32 {
  let x = max(0.02, xIn);
  let growth = pow(x / 1.7, 0.325);
  let decay = exp(-0.21 * abs(x - 1.7));
  let far = exp(-pow(x / 16.0, 6.0));
  let core = min(1.0, pow(x / 0.85, 1.6));
  return max(0.0, growth * decay * far * core);
}
// Ground-effect factor G(s); s = hub height / rotor radius. Must match
// groundSpeedFactor() in src/physics/rotorwash.ts (anchored to 1.0 at s = 1R).
fn groundFactor(sIn: f32) -> f32 {
  let s = max(0.02, sIn);
  let l = log(s);
  let sigma = select(0.85f, 0.62f, l <= 0.0);
  return exp(-0.5 * (l / sigma) * (l / sigma));
}
fn jetVertical(zr: f32, s: f32) -> f32 {
  let zp = 0.02 + 0.06 * clamp((s - 0.85) / 1.25, 0.0, 1.0);
  let inner = 0.11 + 0.015 * min(s, 3.0);
  let outer = 0.36 + 0.05 * min(s, 3.0);
  if (zr <= 0.0) { return exp(-0.5 * pow(zp / inner, 2.0)); }
  let dz = zr - zp;
  if (dz >= 0.0) { return exp(-pow(dz / outer, 1.2)); }
  return exp(-pow(dz / inner, 2.0));
}
fn deckDistance(x: f32, y: f32) -> f32 {
  let dx = abs(x - P.deck.x);
  let dy = abs(y - P.deck.y);
  if (P.counts.z == 0u) { return max(0.0, sqrt(dx * dx + dy * dy) - P.deck.z); }
  return max(0.0, max(dx - P.deck.z, dy - P.deck.z));
}
fn wallJetOnly(x: f32, y: f32, z: f32) -> f32 {
  var best = f32(0.0);
  for (var i: u32 = 0u; i < P.counts.y; i = i + 1u) {
    let src = sources[i];
    let dx = x - src.pos.x;
    let dy = y - src.pos.y;
    let r = sqrt(dx * dx + dy * dy);
    let zr = z - src.pos.z;
    if (zr < -0.02 || zr > 0.55 * src.attrs.x) { continue; }
    let s = max(0.02, src.pos.w / src.attrs.x);
    let v = src.attrs.y * groundFactor(s) * radialShape(r / src.attrs.x) * jetVertical(zr / src.attrs.x, s);
    if (v > best) { best = v; }
  }
  if (P.deck.w > 0.5 && z < P.deck.w - 0.2) {
    let edge = deckDistance(x, y);
    if (edge > 0.0) {
      let spill = sources[0u].attrs.y * 0.7 * exp(-edge / (2.6 * sources[0u].attrs.x));
      if (spill > best) { best = spill; }
    }
  }
  return best;
}

struct VSOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec2f,
};
// One quad ripple-grid: six vertices per cell, triangle-list.
@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  let n = u32(D.opts.x);
  let cell = vid / 6u;
  let corner = vid % 6u;
  let cx = cell % n;
  let cy = cell / n;
  // corners: (0,0) (1,0) (1,1) / (0,0) (1,1) (0,1)
  var ux = f32(corner == 1u || corner == 2u || corner == 4u);
  var uy = f32(corner == 2u || corner == 4u || corner == 5u);
  let u = (f32(cx) + ux) / f32(n);
  let v = (f32(cy) + uy) / f32(n);
  let wx = D.plane.x - D.half.x + u * 2.0 * D.half.x;
  let wy = D.plane.y - D.half.y + v * 2.0 * D.half.y;
  var o: VSOut;
  o.clip = D.viewProj * vec4f(wx, wy, D.plane.z, 1.0);
  o.world = vec2f(wx, wy);
  return o;
}
@fragment
fn fs_main(in: VSOut) -> @location(0) vec4f {
  var w = wallJetOnly(in.world.x, in.world.y, D.plane.z + 0.9);
  w = w * D.half.w + D.opts.y * 0.25;
  // Contour bands: the overlay is mostly transparent except near the 15/20/26
  // m/s contours, so the deck stays legible and the rings read as a wind map.
  // Beyond the zone the overlay is fully transparent; inside it fades in
  // toward the threshold colour so the deck stays readable.
  if (w < 12.0) { discard; }
  var ink = vec3f(0.97, 0.79, 0.27);
  var dist = abs(w - 15.0);
  if (w >= 26.0) { ink = vec3f(0.92, 0.29, 0.31); dist = abs(w - 26.0); }
  else if (w >= 20.0) { ink = vec3f(0.95, 0.55, 0.24); dist = abs(w - 20.0); }
  let band = exp(-pow(dist / 0.7, 2.0));
  let fill = 0.10 + 0.30 * smoothstep(15.0, 40.0, w);
  return vec4f(mix(vec3f(0.80, 0.84, 0.88), ink, 0.35 + 0.65 * band), D.half.z * (fill + 0.65 * band));
}
`
);

// src/sim/scene.ts
var FLOATS_PER_VERTEX = 10;
var PALETTE = {
  ground: [0.72, 0.75, 0.78],
  deck: [0.24, 0.27, 0.31],
  deckRing: [0.96, 0.84, 0.35],
  building: [0.47, 0.52, 0.58],
  buildingTop: [0.56, 0.61, 0.66],
  carrier: [0.38, 0.43, 0.49],
  pedestrianOk: [0.31, 0.72, 0.55],
  pedestrianWarn: [0.95, 0.72, 0.25],
  pedestrianFail: [0.93, 0.31, 0.35],
  loose: [0.55, 0.44, 0.72],
  looseLaunched: [0.98, 0.42, 0.32],
  approach: [0.35, 0.78, 0.95],
  corridor: [0.3, 0.55, 0.85]
};
var MeshBuilder = class {
  verts = [];
  indices = [];
  base = 0;
  push(p, n, c, emissive = 1) {
    if (Array.isArray(p)) {
      this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], emissive);
    } else {
      this.verts.push(p.x, p.y, 0, n[0], n[1], n[2], c[0], c[1], c[2], emissive);
    }
    return this.base++;
  }
  quad(a, b, c, d, normal, color, emissive = 1) {
    const i0 = this.push(a, normal, color, emissive);
    const i1 = this.push(b, normal, color, emissive);
    const i2 = this.push(c, normal, color, emissive);
    const i3 = this.push(d, normal, color, emissive);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }
  /** Box without the bottom face (never seen). z0..z1 absolute. */
  box(cx, cy, w, d, z0, z1, color) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - d / 2;
    const y1 = cy + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [0, -1, 0], color);
    this.quad([x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [1, 0, 0], color);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], color);
  }
  disc(cx, cy, z, r2, segs, color, emissive = 1, down = false) {
    const n = [0, 0, down ? -1 : 1];
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2;
      const a1 = (i + 1) / segs * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r2, cy + Math.sin(a0) * r2, z];
      const p1 = [cx + Math.cos(a1) * r2, cy + Math.sin(a1) * r2, z];
      this.quad([cx, cy, z], p0, p1, p1, n, color, emissive);
    }
  }
  ring(cx, cy, z, r0, r1, segs, color, emissive = 1, down = false) {
    const n = [0, 0, down ? -1 : 1];
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2;
      const a1 = (i + 1) / segs * Math.PI * 2;
      const i0 = [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, z];
      const i1 = [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0, z];
      const o0 = [cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1, z];
      const o1 = [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1, z];
      this.quad(i0, o0, o1, i1, n, color, emissive);
    }
  }
  /** Flat polygon fill from an arbitrary plan polygon at height z. */
  poly(points, z, color, emissive, down = false) {
    const n = [0, 0, down ? -1 : 1];
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      this.quad([cx, cy, z], [a.x, a.y, z], [b.x, b.y, z], [b.x, b.y, z], n, color, emissive);
    }
  }
  /** Constant-width band along a closed plan polygon (a clean zone outline). */
  polyBand(points, z, width, color, emissive = 1) {
    const n = [0, 0, 1];
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b2 = points[(i + 1) % points.length];
      const mx = (a.x + b2.x) / 2;
      const my = (a.y + b2.y) / 2;
      const dx = a.x - b2.x;
      const dy = a.y - b2.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const sgn = Math.sign((a.x - cx) * nx + (a.y - cy) * ny) || 1;
      const ox = nx * width * sgn;
      const oy = ny * width * sgn;
      const i0 = [a.x - ox / 2, a.y - oy / 2, z];
      const i1 = [b2.x - ox / 2, b2.y - oy / 2, z];
      const o1 = [b2.x + ox / 2, b2.y + oy / 2, z];
      const o0 = [a.x + ox / 2, a.y + oy / 2, z];
      this.quad(i0, i1, o1, o0, n, color, emissive);
      void mx;
      void my;
    }
  }
  finish() {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint32Array(this.indices),
      indexCount: this.indices.length
    };
  }
};
function buildSiteMesh(args) {
  const b = new MeshBuilder();
  const { site, pad: pad2 } = args;
  const groundZ = 0;
  const extent = sceneExtent(site);
  b.quad(
    [-extent, -extent, groundZ],
    [extent, -extent, groundZ],
    [extent, extent, groundZ],
    [-extent, extent, groundZ],
    [0, 0, 1],
    PALETTE.ground,
    1
  );
  const gridCol = [0.62, 0.66, 0.7];
  const step = 10;
  const lineW = 0.12;
  for (let g = -extent; g <= extent; g += step) {
    b.quad([g - lineW, -extent, groundZ + 0.02], [g + lineW, -extent, groundZ + 0.02], [g + lineW, extent, groundZ + 0.02], [g - lineW, extent, groundZ + 0.02], [0, 0, 1], gridCol, 0.42);
    b.quad([-extent, g - lineW, groundZ + 0.02], [extent, g - lineW, groundZ + 0.02], [extent, g + lineW, groundZ + 0.02], [-extent, g + lineW, groundZ + 0.02], [0, 0, 1], gridCol, 0.42);
  }
  for (const bld of site.buildings) {
    const isCarrier = pad2.buildingId === bld.id;
    const col = isCarrier ? PALETTE.carrier : PALETTE.building;
    b.box(bld.center.x, bld.center.y, bld.width, bld.depth, 0, bld.height, col);
    b.quad(
      [bld.center.x - bld.width / 2 + 0.4, bld.center.y - bld.depth / 2 + 0.4, bld.height + 0.02],
      [bld.center.x + bld.width / 2 - 0.4, bld.center.y - bld.depth / 2 + 0.4, bld.height + 0.02],
      [bld.center.x + bld.width / 2 - 0.4, bld.center.y + bld.depth / 2 - 0.4, bld.height + 0.02],
      [bld.center.x - bld.width / 2 + 0.4, bld.center.y + bld.depth / 2 - 0.4, bld.height + 0.02],
      [0, 0, 1],
      isCarrier ? PALETTE.carrier : PALETTE.buildingTop
    );
  }
  const z = pad2.elevation + 0.06;
  if (pad2.shape === "circle") {
    b.disc(pad2.center.x, pad2.center.y, z, pad2.size / 2, 64, PALETTE.deck, 1);
    b.ring(pad2.center.x, pad2.center.y, z + 0.01, pad2.size / 2 - 0.5, pad2.size / 2 - 0.15, 64, PALETTE.deckRing, 1);
    b.ring(pad2.center.x, pad2.center.y, z + 0.012, 2.6, 3, 48, [0.96, 0.94, 0.9], 1);
    b.ring(pad2.center.x, pad2.center.y, z + 0.013, 1, 1.25, 32, [0.96, 0.94, 0.9], 1);
  } else {
    const h = pad2.size / 2;
    b.quad([pad2.center.x - h, pad2.center.y - h, z], [pad2.center.x + h, pad2.center.y - h, z], [pad2.center.x + h, pad2.center.y + h, z], [pad2.center.x - h, pad2.center.y + h, z], [0, 0, 1], PALETTE.deck, 1);
    b.quad([pad2.center.x - h + 0.5, pad2.center.y - h + 0.5, z + 0.01], [pad2.center.x + h - 0.5, pad2.center.y - h + 0.5, z + 0.01], [pad2.center.x + h - 0.5, pad2.center.y + h - 0.5, z + 0.01], [pad2.center.x - h + 0.5, pad2.center.y + h - 0.5, z + 0.01], [0, 0, 1], PALETTE.deckRing);
  }
  for (const zone2 of args.zones) {
    const color = zoneColor(zone2.key);
    const zz = z + 0.02 + (zone2.key === "hazard" ? 0 : zone2.key === "caution" ? 4e-3 : 8e-3);
    b.poly(zone2.polygon, zz, color, 0.1);
    b.polyBand(zone2.polygon, zz, zone2.key === "hazard" ? 0.55 : 0.35, color, 0.95);
  }
  for (const pz of site.pedestrianZones) {
    const speed = args.pedestrianSpeeds[pz.id] ?? 0;
    const color = speed >= 26 ? PALETTE.pedestrianFail : speed >= 15 ? PALETTE.pedestrianWarn : PALETTE.pedestrianOk;
    b.ring(pz.center.x, pz.center.y, 0.08, pz.radius - 0.25, pz.radius, 28, color, 1);
    b.disc(pz.center.x, pz.center.y, 0.06, pz.radius - 0.4, 20, color, 0.12);
  }
  for (const o of site.looseObjects) {
    const s = 0.6 + Math.min(1.4, Math.sqrt(o.area) * 0.6);
    b.box(o.position.x, o.position.y, s, s, pad2.elevation + 0.06, pad2.elevation + 0.06 + Math.max(0.5, o.mass / 18), PALETTE.loose);
  }
  return b.finish();
}
function zoneColor(key) {
  if (key === "hazard") return [0.92, 0.29, 0.31];
  if (key === "caution") return [0.95, 0.55, 0.24];
  return [0.97, 0.79, 0.27];
}
function sceneExtent(site) {
  let ext = 60;
  for (const bld of site.buildings) {
    ext = Math.max(ext, Math.abs(bld.center.x) + bld.width / 2 + 8, Math.abs(bld.center.y) + bld.depth / 2 + 8);
  }
  for (const pz of site.pedestrianZones) {
    ext = Math.max(ext, Math.abs(pz.center.x) + pz.radius + 8, Math.abs(pz.center.y) + pz.radius + 8);
  }
  return Math.min(220, ext);
}
function buildDebrisLines(debris, padElevation) {
  const verts = [];
  for (const d of debris) {
    if (!d.launched || d.points.length < 2) continue;
    const color = [0.99, 0.55, 0.25];
    for (let i = 0; i < d.points.length - 1; i++) {
      const a = d.points[i];
      const b = d.points[i + 1];
      verts.push(a.x, a.y, Math.max(a.z, padElevation + 0.05), ...color, 1);
      verts.push(b.x, b.y, Math.max(b.z, padElevation + 0.05), ...color, 1);
    }
  }
  return { vertices: new Float32Array(verts), count: verts.length / 7 };
}
function approachLine(pad2, fromDeg, length, offset, steps = 32) {
  const a = (fromDeg + 180) * Math.PI / 180;
  const dx = Math.sin(a);
  const dy = Math.cos(a);
  const nx = -dy;
  const ny = dx;
  const verts = [];
  const z = pad2.elevation + 0.12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = length * (1 - t);
    verts.push(
      pad2.center.x + dx * along + nx * offset,
      pad2.center.y + dy * along + ny * offset,
      z,
      ...PALETTE.approach,
      1
    );
    if (i > 0) {
      const px = pad2.center.x + dx * length * (1 - (i - 1) / steps) + nx * offset;
      const py = pad2.center.y + dy * length * (1 - (i - 1) / steps) + ny * offset;
      verts.push(px, py, z, ...PALETTE.approach, 1);
    }
  }
  return { vertices: new Float32Array(verts), count: verts.length / 7 };
}
function defaultCamera(site, pad2) {
  const ext = sceneExtent(site);
  return {
    target: { x: pad2.center.x, y: pad2.center.y, z: pad2.elevation * 0.62 },
    yaw: -1,
    pitch: 0.26,
    distance: Math.max(ext * 2.4, pad2.elevation * 3.1, 70),
    fov: 0.78
  };
}

// src/sim/math3d.ts
function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = far * near / (near - far);
  return m;
}
function lookAt(eye, target, up) {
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
function mul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r2 = 0; r2 < 4; r2++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r2] * b[c * 4 + k];
      out[c * 4 + r2] = s;
    }
  }
  return out;
}
function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}
function len(a) {
  return Math.hypot(a.x, a.y, a.z);
}
function norm(a) {
  const l = len(a) || 1;
  return scale(a, 1 / l);
}
function orbitEye(c) {
  return {
    x: c.target.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.distance,
    y: c.target.y - Math.cos(c.yaw) * Math.cos(c.pitch) * c.distance,
    z: c.target.z + Math.sin(c.pitch) * c.distance
  };
}
function orbitMatrices(c, aspect) {
  const eye = orbitEye(c);
  const view = lookAt(eye, c.target, { x: 0, y: 0, z: 1 });
  const proj = perspective(c.fov, aspect, 0.5, 800);
  const viewProj = mul(proj, view);
  const right = norm({ x: view[0], y: view[4], z: view[8] });
  const up = norm({ x: view[1], y: view[5], z: view[9] });
  return { viewProj, eye, right, up };
}

// src/physics/rotorwash.ts
var G = 9.80665;
function compassToUnit(deg) {
  const a = deg * Math.PI / 180;
  return { x: Math.sin(a), y: Math.cos(a) };
}
function airDensity(tempC, elevationM = 0, qnhHpa = 1013.25) {
  const t = 288.15 - 65e-4 * elevationM;
  const p = qnhHpa * 100 * Math.pow(t / 288.15, 5.2559);
  return p / (287.05 * (tempC + 273.15));
}
function discArea(radius) {
  return Math.PI * radius * radius;
}
function diskLoading(spec) {
  return spec.massKg / discArea(spec.radius);
}
function inducedVelocity(spec) {
  const w = spec.massKg * G;
  const a = discArea(spec.radius);
  return Math.sqrt(w / (2 * spec.rho * a));
}
function groundSpeedFactor(s) {
  const sc2 = Math.max(s, 0.02);
  const l = Math.log(sc2);
  const sigma = l <= 0 ? 0.62 : 0.85;
  return Math.exp(-0.5 * (l / sigma) * (l / sigma));
}
function radialShape(x) {
  const xr = Math.max(0.02, x);
  const growth = Math.pow(xr / 1.7, 0.325);
  const decay = Math.exp(-0.21 * Math.abs(xr - 1.7));
  const far = Math.exp(-Math.pow(xr / 16, 6));
  const core = Math.min(1, Math.pow(xr / 0.85, 1.6));
  return Math.max(0, growth * decay * far * core);
}
function jetPeakHeight(s) {
  return 0.02 + 0.06 * Math.max(0, Math.min(1, (s - 0.85) / 1.25));
}
function jetVerticalProfile(zOverR, s) {
  const zp = jetPeakHeight(s);
  const inner = 0.11 + 0.015 * Math.min(s, 3);
  const outer = 0.36 + 0.05 * Math.min(s, 3);
  if (zOverR <= 0) return Math.exp(-0.5 * Math.pow(zp / inner, 2));
  const dz = zOverR - zp;
  if (dz >= 0) return Math.exp(-Math.pow(dz / outer, 1.2));
  return Math.exp(-Math.pow(dz / inner, 2));
}
function peakPersonLevelMean(spec, s) {
  const vi2 = 2 * inducedVelocity(spec);
  const rMax = 8 * spec.radius;
  let best = 0;
  for (let i = 1; i <= 48; i++) {
    const r2 = i / 48 * rMax;
    const m = vi2 * groundSpeedFactor(s) * radialShape(r2 / spec.radius);
    for (let j = 0; j <= 6; j++) {
      const z = 0.3 + j / 6 * 1.5;
      const v = m * jetVerticalProfile(z / spec.radius, s);
      if (v > best) best = v;
    }
  }
  return best;
}
function ambientProfile(speed10, zMeters, exponent = 0.16) {
  const z = Math.max(0.1, zMeters);
  return speed10 * Math.pow(z / 10, exponent);
}
function gustFactor(turbulence) {
  const ti = Math.max(0, Math.min(0.4, turbulence));
  return 1 + 1.85 * ti;
}
var PERSONNEL_LIMITS = {
  comfort: 15,
  caution: 20,
  hazard: 26
};

// src/sim/renderer.ts
var MAX_PARTICLES = 262144;
var SOURCE_SLOTS = 8;
var SOURCE_BYTES = SOURCE_SLOTS * 32;
var PARAMS_BYTES = 80;
var CAM_BYTES = 160;
var HEAT_BYTES = 112;
var DownwashRenderer = class {
  ready = false;
  reason = "";
  device = null;
  ctx = null;
  format = "bgra8unorm";
  canvas;
  particleBuf = null;
  paramsBuf = null;
  sourceBuf = null;
  camBuf = null;
  heatBuf = null;
  meshBuf = null;
  meshIdx = null;
  lineBuf = null;
  debBuf = null;
  appBuf = null;
  computePipeline = null;
  particlePipeline = null;
  meshPipeline = null;
  linePipeline = null;
  heatPipeline = null;
  computeBG = null;
  particleBG = null;
  meshBG = null;
  lineBG = null;
  heatBG = null;
  heatDraws = [];
  counts = { mesh: 0, indices: 0, debris: 0, approach: 0 };
  heatN = 96;
  depthTex = null;
  constructor(canvas2) {
    this.canvas = canvas2;
  }
  async init() {
    if (!navigator.gpu) {
      this.reason = "\u6D4F\u89C8\u5668\u4E0D\u652F\u6301 WebGPU\uFF08navigator.gpu \u7F3A\u5931\uFF09";
      return false;
    }
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) {
        this.reason = "\u672A\u83B7\u53D6\u5230 GPU \u9002\u914D\u5668\uFF08\u53EF\u80FD\u88AB\u9A71\u52A8\u6216\u7B56\u7565\u7981\u7528\uFF09";
        return false;
      }
      const device = await adapter.requestDevice();
      this.device = device;
      device.lost.then((info) => {
        this.ready = false;
        this.reason = `GPU \u8BBE\u5907\u4E22\u5931\uFF1A${info.reason} ${info.message}`;
      });
      const ctx = this.canvas.getContext("webgpu");
      if (!ctx) {
        this.reason = 'canvas.getContext("webgpu") \u8FD4\u56DE\u7A7A';
        return false;
      }
      this.ctx = ctx;
      this.format = navigator.gpu.getPreferredCanvasFormat();
      ctx.configure({
        device,
        format: this.format,
        alphaMode: "opaque"
      });
      await this.createResources(device);
      this.resize();
      this.ready = true;
      return true;
    } catch (e) {
      this.reason = `WebGPU \u521D\u59CB\u5316\u5931\u8D25\uFF1A${e.message}`;
      return false;
    }
  }
  async createResources(device) {
    const compMod = device.createShaderModule({ code: COMPUTE_WGSL, label: "downwash-compute" });
    const rendMod = device.createShaderModule({ code: RENDER_WGSL, label: "particle-render" });
    const meshMod = device.createShaderModule({ code: MESH_WGSL, label: "mesh" });
    const lineMod = device.createShaderModule({ code: LINE_WGSL, label: "lines" });
    const heatMod = device.createShaderModule({ code: HEATMAP_WGSL, label: "heatmap" });
    for (const [m, name] of [
      [compMod, "compute"],
      [rendMod, "particle-render"],
      [meshMod, "mesh"],
      [lineMod, "lines"],
      [heatMod, "heatmap"]
    ]) {
      const info = await m.getCompilationInfo();
      const errs = info.messages.filter((x) => x.type === "error");
      if (errs.length) {
        console.error(`[${name}] shader errors`, errs.map((e) => `${e.lineNum}:${e.message}`).join("\n"));
        this.reason = `\u7740\u8272\u5668\u7F16\u8BD1\u5931\u8D25\uFF08${name}\uFF09\uFF1A${errs[0].message}`;
        throw new Error(this.reason);
      }
    }
    this.particleBuf = device.createBuffer({
      size: MAX_PARTICLES * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      label: "particles"
    });
    this.paramsBuf = device.createBuffer({
      size: PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.sourceBuf = device.createBuffer({
      size: SOURCE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.camBuf = device.createBuffer({
      size: CAM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.heatBuf = device.createBuffer({
      size: HEAT_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.meshBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      label: "mesh-vertices"
    });
    this.meshIdx = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
    });
    this.lineBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.debBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.appBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.computePipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module: compMod, entryPoint: "main" }
    });
    this.particlePipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: rendMod, entryPoint: "vs_main" },
      fragment: {
        module: rendMod,
        entryPoint: "fs_main",
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" }
            }
          }
        ]
      },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "less-equal"
      }
    });
    this.meshPipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: meshMod, entryPoint: "vs_main", buffers: vertexLayouts() },
      fragment: {
        module: meshMod,
        entryPoint: "fs_main",
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" }
            }
          }
        ]
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less"
      }
    });
    this.linePipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: {
        module: lineMod,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 28,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x4" }
            ]
          }
        ]
      },
      fragment: {
        module: lineMod,
        entryPoint: "fs_main",
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" }
            }
          }
        ]
      },
      primitive: { topology: "line-list" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" }
    });
    this.heatPipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: heatMod, entryPoint: "vs_main" },
      fragment: {
        module: heatMod,
        entryPoint: "fs_main",
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" }
            }
          }
        ]
      },
      primitive: { topology: "triangle-list" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" }
    });
    this.computeBG = device.createBindGroup({
      layout: this.computePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.particleBuf } },
        { binding: 1, resource: { buffer: this.paramsBuf } },
        { binding: 2, resource: { buffer: this.sourceBuf } }
      ]
    });
    this.particleBG = device.createBindGroup({
      layout: this.particlePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.camBuf } },
        { binding: 1, resource: { buffer: this.particleBuf } }
      ]
    });
    this.meshBG = device.createBindGroup({
      layout: this.meshPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.camBuf } }]
    });
    this.lineBG = device.createBindGroup({
      layout: this.linePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.camBuf } }]
    });
    this.heatBG = device.createBindGroup({
      layout: this.heatPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuf } },
        { binding: 1, resource: { buffer: this.heatBuf } },
        { binding: 2, resource: { buffer: this.sourceBuf } }
      ]
    });
  }
  /** Recompute the heat-grid vertex count for the extent. */
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, this.canvas.clientWidth);
    const h = Math.max(240, this.canvas.clientHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (!this.depthTex || this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      if (this.device) {
        this.depthTex?.destroy();
        this.depthTex = this.device.createTexture({
          size: [pw, ph],
          format: "depth24plus",
          usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
      }
    }
    return { width: w, height: h, dpr };
  }
  ensureSize(buf, bytes, usage, device, old) {
    if (buf && buf.size >= bytes) return buf;
    const nb = device.createBuffer({ size: Math.max(256, bytes), usage });
    if (old) old.destroy();
    return nb;
  }
  uploadMesh(mesh2) {
    if (!this.device) return;
    const d = this.device;
    this.meshBuf = this.ensureSize(this.meshBuf, mesh2.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.meshBuf);
    d.queue.writeBuffer(this.meshBuf, 0, mesh2.vertices, 0, mesh2.vertices.length);
    this.counts.mesh = mesh2.vertices.length / FLOATS_PER_VERTEX;
    if (mesh2.indices.length % 2 === 1) {
    }
    this.meshIdx = this.ensureSize(this.meshIdx, mesh2.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, d, this.meshIdx);
    d.queue.writeBuffer(this.meshIdx, 0, mesh2.indices, 0, mesh2.indices.length);
    this.counts.indices = mesh2.indices.length;
  }
  uploadDebris(debris, padElevation) {
    if (!this.device) return;
    const data = buildDebrisLines(debris, padElevation);
    const d = this.device;
    this.debBuf = this.ensureSize(this.debBuf, data.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.debBuf);
    if (data.count) d.queue.writeBuffer(this.debBuf, 0, data.vertices, 0, data.vertices.length);
    this.counts.debris = data.count;
  }
  uploadApproach(pad2, fromDeg, length, offset) {
    if (!this.device) return;
    const data = approachLine(pad2, fromDeg, length, offset);
    const d = this.device;
    this.appBuf = this.ensureSize(this.appBuf, data.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.appBuf);
    if (data.count) d.queue.writeBuffer(this.appBuf, 0, data.vertices, 0, data.vertices.length);
    this.counts.approach = data.count;
  }
  /** Clear/reset the particle buffer (call when the field changes materially). */
  resetParticles(inputs2) {
    if (!this.device || !this.particleBuf) return;
    const n = Math.min(inputs2.particleCount, MAX_PARTICLES);
    const data = new Float32Array(n * 8);
    const srcX = inputs2.pad.center.x;
    const srcY = inputs2.pad.center.y;
    const R = inputs2.env.sources[0]?.radius ?? 5;
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * R * 0.95;
      data[i * 8] = srcX + Math.cos(ang) * rr;
      data[i * 8 + 1] = srcY + Math.sin(ang) * rr;
      data[i * 8 + 2] = inputs2.pad.elevation + inputs2.hoverHeight * (0.25 + 0.7 * Math.random());
      data[i * 8 + 3] = Math.random() * 3;
      data[i * 8 + 4] = 0;
      data[i * 8 + 5] = Math.random();
      data[i * 8 + 6] = 0;
      data[i * 8 + 7] = 2.4 + 2.2 * Math.random();
    }
    this.device.queue.writeBuffer(this.particleBuf, 0, data, 0, data.length);
  }
  writeParams(inputs2, dt, time, simTime) {
    if (!this.device) return;
    const p = new ArrayBuffer(PARAMS_BYTES);
    const u32 = new Uint32Array(p);
    const f32 = new Float32Array(p);
    const env2 = inputs2.env;
    const n = Math.min(inputs2.particleCount, MAX_PARTICLES);
    const useCorr = env2.sources.length > 1 ? 1 : 0;
    u32[0] = n;
    u32[1] = Math.min(env2.sources.length, SOURCE_SLOTS);
    u32[2] = inputs2.pad.shape === "square" ? 1 : 0;
    u32[3] = useCorr;
    f32[4] = inputs2.pad.center.x;
    f32[5] = inputs2.pad.center.y;
    f32[6] = Math.max(inputs2.pad.size * 0.75, (env2.sources[0]?.radius ?? 5) * 2);
    f32[7] = inputs2.pad.elevation;
    const gust = gustFactor(env2.turbulence);
    const windTo = compassToUnit(env2.ambientFromDeg + 180);
    f32[8] = env2.ambientSpeed;
    f32[9] = windTo.x;
    f32[10] = windTo.y;
    f32[11] = env2.ambientSpeed * 0.4;
    f32[12] = dt;
    f32[13] = simTime;
    f32[14] = gust;
    f32[15] = env2.turbulence;
    f32[16] = inputs2.pad.elevation;
    f32[17] = time;
    f32[18] = Math.max(sceneExtent(inputs2.site), 70);
    f32[19] = 0;
    this.device.queue.writeBuffer(this.paramsBuf, 0, p);
    const sb = new Float32Array(SOURCE_SLOTS * 8);
    env2.sources.slice(0, SOURCE_SLOTS).forEach((s, i) => {
      sb[i * 8] = s.x;
      sb[i * 8 + 1] = s.y;
      sb[i * 8 + 2] = s.baseZ;
      sb[i * 8 + 3] = s.hover;
      sb[i * 8 + 4] = s.radius;
      sb[i * 8 + 5] = s.vi2;
      sb[i * 8 + 6] = i === 0 ? 0 : 1;
      sb[i * 8 + 7] = 0;
    });
    this.device.queue.writeBuffer(this.sourceBuf, 0, sb, 0, sb.length);
  }
  writeCamera(c, aspect, pointScale) {
    if (!this.device) return;
    const { viewProj, eye, right, up } = orbitMatrices(c, aspect);
    const buf = new ArrayBuffer(CAM_BYTES);
    const f = new Float32Array(buf);
    f.set(viewProj, 0);
    f[16] = right.x;
    f[17] = right.y;
    f[18] = right.z;
    f[19] = 0;
    f[20] = up.x;
    f[21] = up.y;
    f[22] = up.z;
    f[23] = 0;
    f[24] = eye.x;
    f[25] = eye.y;
    f[26] = eye.z;
    f[27] = 0;
    f[28] = pointScale;
    f[29] = 0.02;
    f[30] = 0;
    f[31] = 0;
    this.device.queue.writeBuffer(this.camBuf, 0, buf);
  }
  writeHeat(camera, aspect, gust, ambient, draw) {
    if (!this.device) return;
    const { viewProj } = orbitMatrices(camera, aspect);
    const buf = new ArrayBuffer(HEAT_BYTES);
    const f = new Float32Array(buf);
    f.set(viewProj, 0);
    f[16] = draw.x;
    f[17] = draw.y;
    f[18] = draw.z;
    f[19] = 0;
    f[20] = draw.hx;
    f[21] = draw.hy;
    f[22] = draw.alpha;
    f[23] = gust;
    f[24] = this.heatN;
    f[25] = ambient;
    this.device.queue.writeBuffer(this.heatBuf, 0, buf);
  }
  /** Plan the heat overlay planes for a scene (deck level + ground spill). */
  planHeat(inputs2) {
    const pad2 = inputs2.pad;
    const R = inputs2.env.sources[0]?.radius ?? pad2.size / 2;
    const extent = Math.min(sceneExtent(inputs2.site) * 0.8, 130);
    const deckHalf = Math.min(Math.max(pad2.size * 1.15, 3.4 * R), extent);
    const carrier = inputs2.site.buildings.find((b) => b.id === pad2.buildingId);
    const draws = [];
    if (pad2.kind === "rooftop") {
      const hx = Math.min(deckHalf, (carrier?.width ?? pad2.size * 1.4) / 2 + 1);
      const hy = Math.min(deckHalf, (carrier?.depth ?? pad2.size * 1.4) / 2 + 1);
      draws.push({ x: pad2.center.x, y: pad2.center.y, z: pad2.elevation + 0.035, hx, hy, alpha: 0.55 });
      const toDir = compassToUnit(inputs2.env.ambientFromDeg + 180);
      const reach = Math.min(extent, Math.max(5 * R, pad2.elevation * 0.55));
      draws.push({ x: pad2.center.x + toDir.x * reach * 0.3, y: pad2.center.y + toDir.y * reach * 0.3, z: 0.04, hx: reach, hy: reach, alpha: 0.34 });
    } else {
      draws.push({ x: pad2.center.x, y: pad2.center.y, z: 0.04, hx: extent, hy: extent, alpha: 0.42 });
    }
    this.heatDraws = draws;
  }
  /** One frame: compute particles, then draw. */
  frame(inputs2, dtMs, elapsed) {
    if (!this.ready || !this.device || !this.ctx) return { fps: 0, particles: 0, gpuMs: 0 };
    const size = this.resize();
    const aspect = size.width / Math.max(1, size.height);
    const simTime = elapsed;
    const clampDt = Math.min(0.05, dtMs / 1e3);
    this.writeParams(inputs2, clampDt, elapsed, simTime);
    this.writeCamera(inputs2.camera, aspect, 0.085 * inputs2.camera.distance / 60);
    this.planHeat(inputs2);
    const enc = this.device.createCommandEncoder();
    const n = Math.min(inputs2.particleCount, MAX_PARTICLES);
    if (inputs2.playing && n > 0) {
      const cp = enc.beginComputePass();
      cp.setPipeline(this.computePipeline);
      cp.setBindGroup(0, this.computeBG);
      cp.dispatchWorkgroups(Math.ceil(n / 64));
      cp.end();
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: this.ctx.getCurrentTexture().createView(),
          clearValue: { r: 0.055, g: 0.063, b: 0.079, a: 1 },
          loadOp: "clear",
          storeOp: "store"
        }
      ],
      depthStencilAttachment: {
        view: this.depthTex.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "discard"
      }
    });
    if (this.heatDraws.length) {
      pass.setPipeline(this.heatPipeline);
      pass.setBindGroup(0, this.heatBG);
      for (const d of this.heatDraws) {
        this.writeHeat(inputs2.camera, aspect, gustFactor(inputs2.env.turbulence), inputs2.env.ambientSpeed, d);
        pass.draw(this.heatN * this.heatN * 6);
      }
    }
    if (this.counts.mesh > 0) {
      pass.setPipeline(this.meshPipeline);
      pass.setBindGroup(0, this.meshBG);
      pass.setVertexBuffer(0, this.meshBuf);
      pass.setIndexBuffer(this.meshIdx, "uint32");
      pass.drawIndexed(this.counts.indices);
    }
    if (this.counts.debris > 0) {
      pass.setPipeline(this.linePipeline);
      pass.setBindGroup(0, this.lineBG);
      pass.setVertexBuffer(0, this.debBuf);
      pass.draw(this.counts.debris);
    }
    if (this.counts.approach > 0) {
      pass.setPipeline(this.linePipeline);
      pass.setBindGroup(0, this.lineBG);
      pass.setVertexBuffer(0, this.appBuf);
      pass.draw(this.counts.approach);
    }
    if (n > 0) {
      pass.setPipeline(this.particlePipeline);
      pass.setBindGroup(0, this.particleBG);
      pass.draw(6, n);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return { fps: 0, particles: n, gpuMs: 0 };
  }
  destroy() {
    this.depthTex?.destroy();
    for (const b of [this.particleBuf, this.paramsBuf, this.sourceBuf, this.camBuf, this.heatBuf, this.meshBuf, this.meshIdx, this.lineBuf, this.debBuf, this.appBuf]) b?.destroy();
    this.device?.destroy();
    this.ready = false;
  }
};
function vertexLayouts() {
  return [
    {
      arrayStride: FLOATS_PER_VERTEX * 4,
      attributes: [
        { shaderLocation: 0, offset: 0, format: "float32x3" },
        { shaderLocation: 1, offset: 12, format: "float32x3" },
        { shaderLocation: 2, offset: 24, format: "float32x3" },
        { shaderLocation: 3, offset: 36, format: "float32" }
      ]
    }
  ];
}

// src/physics/field.ts
function buildField(args) {
  const vi2 = 2 * inducedVelocity(args.rotor);
  const R = args.rotor.radius;
  const dir = compassToUnit(args.approachFromDeg + 180);
  const normal = { x: -dir.y, y: dir.x };
  const sources = [
    {
      x: args.padCenter.x + normal.x * args.lateralOffset,
      y: args.padCenter.y + normal.y * args.lateralOffset,
      baseZ: args.deckElevation,
      hover: args.hover,
      radius: R,
      vi2
    }
  ];
  const tanA = Math.tan(args.descentAngle * Math.PI / 180);
  const steps = args.includeCorridor ? 6 : 0;
  for (let i = 1; i <= steps; i++) {
    const d = i / steps * args.corridorLength;
    const base = 0;
    sources.push({
      x: args.padCenter.x + dir.x * d + normal.x * args.lateralOffset,
      y: args.padCenter.y + dir.y * d + normal.y * args.lateralOffset,
      baseZ: base,
      hover: Math.max(args.hover, args.deckElevation + args.hover) + tanA * d * 0.55,
      radius: R,
      vi2
    });
  }
  return {
    sources,
    ambientSpeed: args.ambientSpeed,
    ambientFromDeg: args.ambientFromDeg,
    turbulence: args.turbulence,
    buildings: args.buildings,
    deck: {
      cx: args.padCenter.x,
      cy: args.padCenter.y,
      half: args.deckHalf,
      elevation: args.deckElevation,
      shape: args.deckShape
    },
    rho: args.rotor.rho
  };
}
function insideBuilding(env2, x, y, z) {
  for (const b of env2.buildings) {
    if (x >= b.x - b.w / 2 && x <= b.x + b.w / 2 && y >= b.y - b.d / 2 && y <= b.y + b.d / 2 && z >= b.z0 && z <= b.z1) {
      return b;
    }
  }
  return null;
}
function coreSpeed(src, rOverR, zAboveBase) {
  if (rOverR > 1.12) return 0;
  const lateral = clamp01((1.12 - rOverR) / 0.42);
  const aboveDisc = zAboveBase - src.hover;
  if (aboveDisc > 0) {
    return 0.55 * src.vi2 * Math.exp(-aboveDisc / (0.75 * src.radius)) * lateral;
  }
  const down = Math.max(0, -aboveDisc);
  const accel = 0.55 + 0.45 * Math.min(1, down / Math.max(1e-3, src.hover) * 1.6);
  const decay = Math.exp(-Math.pow(Math.max(0, down / src.radius - 2.6) / 7.2, 2));
  const turn = Math.pow(Math.min(1, Math.max(0, zAboveBase) / (0.16 * src.radius)), 0.65);
  return src.vi2 * accel * decay * Math.pow(lateral, 0.7) * turn;
}
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function wallJet(src, dx, dy, zAboveBase) {
  const r2 = Math.hypot(dx, dy);
  if (r2 < 1e-6) return 0;
  const z = zAboveBase;
  if (z < -0.02 || z > 0.55 * src.radius) return 0;
  const vert = jetVerticalProfile(z / src.radius, Math.max(0.6, src.hover / src.radius));
  if (vert <= 0) return 0;
  const x = r2 / src.radius;
  const radial = radialShape(x);
  const groundFactor = groundSpeedFactor(src.hover / src.radius);
  return src.vi2 * groundFactor * radial * vert;
}
function velocityAt(env2, x, y, z, out = { x: 0, y: 0, z: 0 }) {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  let bestMag = 0;
  for (const src of env2.sources) {
    const dx = x - src.x;
    const dy = y - src.y;
    const r2 = Math.hypot(dx, dy);
    const zr = z - src.baseZ;
    if (zr < -0.05 || zr > src.hover + 3 * src.radius) continue;
    const core = coreSpeed(src, r2 / src.radius, zr);
    let vz = -core;
    const jet = wallJet(src, dx, dy, zr);
    let ux = 0;
    let uy = 0;
    if (jet > 0 && r2 > 1e-6) {
      ux = dx / r2 * jet;
      uy = dy / r2 * jet;
    }
    if (env2.deck.elevation > 0.5 && z < env2.deck.elevation - 0.2) {
      const edge = deckDistance(env2.deck, x, y);
      if (edge > 0) {
        const deckJet = src.vi2 * 0.78 * Math.exp(-edge / (2.6 * src.radius)) * Math.exp(-Math.max(0, env2.deck.elevation - z) / (2.2 * src.radius));
        const rEdge = Math.max(1e-6, Math.hypot(x - env2.deck.cx, y - env2.deck.cy));
        ux += (x - env2.deck.cx) / rEdge * deckJet * 0.8;
        uy += (y - env2.deck.cy) / rEdge * deckJet * 0.8;
        vz -= deckJet * 0.35;
      }
    }
    const mag = Math.hypot(ux, uy, vz);
    if (mag >= bestMag) {
      bestMag = mag;
      out.x = ux;
      out.y = uy;
      out.z = vz;
    }
  }
  if (env2.ambientSpeed > 0) {
    const windTo = compassToUnit(env2.ambientFromDeg + 180);
    let speed = ambientProfile(env2.ambientSpeed, Math.max(0.4, z - env2.deck.elevation * 0.02));
    const shelter = buildingShelter(env2, x, y, z, windTo);
    speed *= shelter;
    out.x += windTo.x * speed;
    out.y += windTo.y * speed;
  }
  if (insideBuilding(env2, x, y, z)) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
  }
  return out;
}
function deckDistance(deck, x, y) {
  const dx = Math.abs(x - deck.cx);
  const dy = Math.abs(y - deck.cy);
  if (deck.shape === "circle") {
    return Math.max(0, Math.hypot(dx, dy) - deck.half);
  }
  return Math.max(0, dx - deck.half, dy - deck.half);
}
function buildingShelter(env2, x, y, z, windTo) {
  let f = 1;
  for (const b of env2.buildings) {
    if (z > b.z1 + 0.5 || z < 0) continue;
    const rx = x - b.x;
    const ry = y - b.y;
    const along = rx * windTo.x + ry * windTo.y;
    const cross2 = -rx * windTo.y + ry * windTo.x;
    const halfC = 0.5 * (b.w * Math.abs(windTo.y) + b.d * Math.abs(windTo.x));
    if (along > 0 && along < 9 * b.z1 && Math.abs(cross2) < halfC * 1.25) {
      const wake = 0.35 + 0.45 * Math.min(1, along / (9 * b.z1));
      const lateral = smoothstep(1.35 * halfC, 0.65 * halfC, Math.abs(cross2));
      f = Math.min(f, 1 - wake * lateral);
    }
  }
  return f;
}
function jetOnlyAt(env2, x, y, z) {
  const full = velocityAt(env2, x, y, z);
  if (env2.ambientSpeed <= 0) return full;
  const windTo = compassToUnit(env2.ambientFromDeg + 180);
  let speed = ambientProfile(env2.ambientSpeed, Math.max(0.4, z - env2.deck.elevation * 0.02));
  speed *= buildingShelter(env2, x, y, z, windTo);
  return { x: full.x - windTo.x * speed, y: full.y - windTo.y * speed, z: full.z };
}
function personSpeedAt(env2, x, y, groundZ, gust, includeAmbient = true) {
  let best = 0;
  for (let i = 0; i <= 4; i++) {
    const z = groundZ + 0.3 + i / 4 * 1.5;
    const v = includeAmbient ? velocityAt(env2, x, y, z) : jetOnlyAt(env2, x, y, z);
    const s = Math.hypot(v.x, v.y, 0.5 * v.z);
    if (s > best) best = s;
  }
  return best * gust;
}
function sectorRadius(env2, sectorDeg, thresholdMean, groundZ, gust, maxRadius, stepMeters) {
  const dir = compassToUnit(sectorDeg);
  let last = 0;
  for (let r2 = stepMeters; r2 <= maxRadius; r2 += stepMeters) {
    const x = env2.deck.cx + dir.x * r2;
    const y = env2.deck.cy + dir.y * r2;
    if (env2.deck.elevation > 0 && groundZ < env2.deck.elevation - 1) {
      if (deckDistance(env2.deck, x, y) <= 0) continue;
    }
    const v = personSpeedAt(env2, x, y, groundZ, gust);
    if (v >= thresholdMean) last = r2;
  }
  return last;
}
function zoneMaxSpeed(env2, center, radius, groundZ, gust) {
  const n = Math.max(9, Math.min(48, Math.round(radius * 2)));
  let max = 0;
  let sum = 0;
  let count = 0;
  let over = 0;
  const limit = 15;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = center.x - radius + (i + 0.5) / n * 2 * radius;
      const y = center.y - radius + (j + 0.5) / n * 2 * radius;
      const d = Math.hypot(x - center.x, y - center.y);
      if (d > radius) continue;
      const v = personSpeedAt(env2, x, y, groundZ, gust);
      if (v > max) max = v;
      sum += v;
      count++;
      if (v >= limit) over++;
    }
  }
  return { max, avg: count ? sum / count : 0, fractionOver: count ? over / count : 0, limit };
}

// src/physics/debris.ts
var AIR = 1.225;
function cdFor(kind) {
  switch (kind) {
    case "cover":
      return 1.1;
    // flat sheet, normal to the flow
    case "bin":
      return 0.85;
    // bluff body
    case "cone":
      return 0.6;
    // conical, self-aligning
    case "tarp":
      return 1.25;
    // flexible sheet, always perpendicular
    case "cart":
      return 1;
  }
}
function frictionOf(o) {
  return o.friction > 0 ? o.friction : 0.35;
}
function objectExposure(env2, o, deckZ, gust) {
  const h = Math.max(0.15, 0.55);
  const z = deckZ + h;
  const v = velocityAt(env2, o.position.x, o.position.y, z);
  const speed = Math.hypot(v.x, v.y) * gust;
  return { speed, height: h };
}
function launchCheck(o, speed) {
  const q = 0.5 * AIR * speed * speed;
  const cd = cdFor(o.kind) * (o.dragCoefficient > 0 ? o.dragCoefficient : 1);
  const drag = q * o.area * cd;
  const cl = o.kind === "cover" || o.kind === "tarp" ? 0.62 : 0.25;
  const lift = q * o.area * cl;
  const weight = o.mass * 9.80665;
  const friction = frictionOf(o) * Math.max(0, weight - lift);
  const margin = drag / Math.max(1e-6, weight * 0.5 + friction);
  if (o.tethered) {
    return { launched: false, reason: "\u7CFB\u7559\u56FA\u5B9A\uFF0C\u672A\u8131\u843D", drag, lift, friction, weight, margin };
  }
  if (lift > weight * 0.92) {
    return { launched: true, reason: "\u6C14\u52A8\u5347\u529B\u8D85\u8FC7\u81EA\u91CD\uFF0C\u76F4\u63A5\u6380\u8D77", drag, lift, friction, weight, margin };
  }
  if (drag > friction) {
    return { launched: true, reason: "\u6C14\u52A8\u963B\u529B\u8D85\u8FC7\u6469\u64E6\u529B\uFF0C\u88AB\u5439\u79BB\u7532\u677F", drag, lift, friction, weight, margin };
  }
  if (margin > 0.75) {
    return { launched: false, reason: "\u63A5\u8FD1\u5931\u7A33\u4F46\u5C1A\u672A\u8131\u79BB", drag, lift, friction, weight, margin };
  }
  return { launched: false, reason: "\u98CE\u901F\u4E0D\u8DB3\u4EE5\u5439\u52A8", drag, lift, friction, weight, margin };
}
function simulateDebris(env2, o, deckZ, gust, bounds) {
  const ex = objectExposure(env2, o, deckZ, gust);
  const chk = launchCheck(o, ex.speed);
  const base = {
    objectId: o.id,
    name: o.name,
    kind: o.kind,
    launched: chk.launched,
    launchSpeed: 0,
    exposureSpeed: ex.speed,
    maxHeight: 0,
    flightDistance: 0,
    points: [],
    outcome: chk.launched ? "" : chk.reason
  };
  if (!chk.launched) return base;
  const v0 = velocityAt(env2, o.position.x, o.position.y, deckZ + ex.height);
  const dir = Math.atan2(v0.y, v0.x);
  const launch = 0.82 * ex.speed;
  let px = o.position.x;
  let py = o.position.y;
  let pz = deckZ + ex.height;
  let vx = Math.cos(dir) * launch;
  let vy = Math.sin(dir) * launch;
  let vz = 0.12 * launch + (chk.lift > chk.weight ? 0.12 * launch : 0);
  const mass = o.mass;
  const area = o.area;
  const cd = cdFor(o.kind) * (o.dragCoefficient > 0 ? o.dragCoefficient : 1);
  const k = 0.5 * AIR * area * cd / mass;
  const dt = 0.04;
  const pts = [{ x: px, y: py, z: pz }];
  let maxH = 0;
  let travelled = 0;
  let outcome = "";
  for (let step = 0; step < 900; step++) {
    const w = velocityAt(env2, px, py, Math.max(0.05, pz));
    const rx = vx - w.x;
    const ry = vy - w.y;
    const rz = vz - w.z;
    const rel = Math.hypot(rx, ry, rz);
    const ax = -k * rel * rx;
    const ay = -k * rel * ry;
    const az = -k * rel * rz - 9.80665;
    vx += ax * dt;
    vy += ay * dt;
    vz += az * dt;
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    travelled += Math.hypot(vx, vy, vz) * dt;
    if (pz > maxH) maxH = pz - deckZ;
    if (pz <= (deckZ > 0 && insidePad(px, py, bounds) ? deckZ + 0.05 : 0.05)) {
      pz = deckZ > 0 && insidePad(px, py, bounds) ? deckZ + 0.05 : 0.05;
      pts.push({ x: px, y: py, z: pz });
      outcome = deckZ > 0 && insidePad(px, py, bounds) ? "\u843D\u5728\u7532\u677F\u8303\u56F4\u5185" : deckZ > 0 ? `\u5760\u843D\u5230\u697C\u9876\u4EE5\u4E0B\uFF08\u843D\u5DEE ${deckZ.toFixed(1)} m\uFF09` : "\u843D\u5728\u573A\u5730\u5730\u9762";
      break;
    }
    if (Math.hypot(px - bounds.cx, py - bounds.cy) > bounds.half * 1.8) {
      pts.push({ x: px, y: py, z: pz });
      outcome = "\u98DE\u51FA\u8BC4\u4F30\u8FB9\u754C";
      break;
    }
    if (step % 3 === 0) pts.push({ x: px, y: py, z: pz });
  }
  if (!outcome) outcome = "\u4ECD\u5904\u4E8E\u7A7A\u4E2D\uFF08\u672A\u5728\u6A21\u62DF\u65F6\u957F\u5185\u843D\u5730\uFF09";
  base.launchSpeed = launch;
  base.maxHeight = maxH;
  base.flightDistance = travelled;
  base.points = pts;
  base.outcome = outcome;
  return base;
}
function insidePad(x, y, bounds) {
  return Math.abs(x - bounds.cx) <= bounds.half && Math.abs(y - bounds.cy) <= bounds.half;
}

// src/physics/assess.ts
var ZONE_STYLE = {
  comfort: { label: "\u8B66\u6212\uFF0815 m/s\uFF0C54 km/h\uFF09", color: "#f5c542", limit: PERSONNEL_LIMITS.comfort },
  caution: { label: "\u5371\u9669\uFF0820 m/s\uFF0C72 km/h\uFF09", color: "#f08a3c", limit: PERSONNEL_LIMITS.caution },
  hazard: { label: "\u5931\u7A33/\u629B\u63B7\uFF0826 m/s\uFF0C94 km/h\uFF09", color: "#e5484d", limit: PERSONNEL_LIMITS.hazard }
};
var ZONE_ORDER = ["comfort", "caution", "hazard"];
function rotorFor(h, elevationM = 0, tempC = 15) {
  return { radius: h.rotorDiameter / 2, massKg: h.mtom, rho: airDensity(tempC, elevationM) };
}
function buildingsFor(site, pad2) {
  return site.buildings.map((b) => {
    const isCarrier = pad2.buildingId === b.id;
    return {
      id: b.id,
      x: b.center.x,
      y: b.center.y,
      w: b.width,
      d: b.depth,
      z0: 0,
      z1: isCarrier ? Math.max(0, b.height - 0.4) : b.height,
      flatTop: isCarrier
    };
  });
}
function deckHalfFor(pad2) {
  return pad2.kind === "rooftop" ? pad2.size * 0.75 : pad2.size * 0.62;
}
function makeField(args) {
  const spec = rotorFor(args.heli, args.pad.elevation);
  const site = args.site;
  const turbulence = args.turbulence ?? site.turbulence;
  const ambientSpeed = args.ambientSpeed ?? site.ambientWindSpeed;
  const ambientFromDeg = args.ambientFromDeg ?? site.ambientWindFromDeg;
  const env2 = buildField({
    rotor: spec,
    padCenter: args.pad.center,
    deckElevation: args.pad.elevation,
    deckHalf: deckHalfFor(args.pad),
    deckShape: args.pad.shape,
    hover: args.hoverHeight,
    approachFromDeg: args.approach.fromDeg,
    descentAngle: args.approach.descentAngle,
    lateralOffset: args.approach.offset,
    corridorLength: args.corridorLength ?? Math.max(2.2 * args.heli.rotorDiameter, 30),
    ambientSpeed,
    ambientFromDeg,
    turbulence,
    buildings: buildingsFor(site, args.pad),
    includeCorridor: args.includeCorridor === true
  });
  return { env: env2, spec, gust: gustFactor(turbulence) };
}
function computeZones(env2, args) {
  const { pad: pad2, gust, discRadius } = args;
  const zones = [];
  const n = 72;
  const maxRadius = Math.max(14 * discRadius, 90);
  for (const key of ZONE_ORDER) {
    const style = ZONE_STYLE[key];
    const polygon = [];
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const ang = i / n * 360;
      const r2 = sectorRadius(env2, ang, style.limit, pad2.elevation, gust, maxRadius, 1);
      worst = Math.max(worst, r2);
      const d = compassToUnit(ang);
      polygon.push({ x: pad2.center.x + d.x * r2, y: pad2.center.y + d.y * r2 });
    }
    zones.push({ key, radius: worst, polygon });
  }
  return zones;
}
function assessPedestrians(env2, args) {
  const gust = args.gust;
  return args.site.pedestrianZones.map((pz) => {
    const r2 = zoneMaxSpeed(env2, pz.center, pz.radius, 0, gust);
    return {
      zoneId: pz.id,
      name: pz.name,
      speed: r2.max,
      utilisation: r2.max / PERSONNEL_LIMITS.hazard,
      exceedsComfort: r2.max >= PERSONNEL_LIMITS.comfort,
      exceedsCaution: r2.max >= PERSONNEL_LIMITS.caution,
      exceedsHazard: r2.max >= PERSONNEL_LIMITS.hazard,
      exposure: r2.fractionOver
    };
  }).sort((a, b) => b.speed - a.speed);
}
function peakGroundWind(env2, args) {
  const { pad: pad2, gust, discRadius } = args;
  const rr = Math.min(3.2 * discRadius, 45);
  const N = 28;
  let best = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = pad2.center.x - rr + (i + 0.5) / N * 2 * rr;
      const y = pad2.center.y - rr + (j + 0.5) / N * 2 * rr;
      if (Math.hypot(x - pad2.center.x, y - pad2.center.y) > rr) continue;
      const v = personSpeedAt(env2, x, y, pad2.elevation, gust, args.includeAmbient);
      if (v > best) best = v;
    }
  }
  return best;
}
function runDebris(env2, args) {
  const { site, pad: pad2, gust, discRadius } = args;
  const bounds = { cx: pad2.center.x, cy: pad2.center.y, half: Math.max(deckHalfFor(pad2), 2.2 * discRadius) };
  return site.looseObjects.map((o) => simulateDebris(env2, o, pad2.elevation, gust, bounds));
}
function heightSweep(args, heights) {
  const spec = rotorFor(args.heli, args.pad.elevation);
  const gust = gustFactor(args.turbulence ?? args.site.turbulence);
  const discR = args.heli.rotorDiameter / 2;
  return heights.map((h) => {
    const env2 = makeField({ ...args, hoverHeight: h }).env;
    const jetOnly = peakGroundWind(env2, { pad: args.pad, gust, discRadius: discR, includeAmbient: false });
    const withWind = peakGroundWind(env2, { pad: args.pad, gust, discRadius: discR, includeAmbient: true });
    return {
      height: h,
      hOverR: h / discR,
      peakGroundSpeed: jetOnly,
      peakWithWind: Math.max(withWind, jetOnly),
      discInflow: inducedVelocity(spec),
      groundJetSpeed: peakPersonLevelMean(spec, h / discR)
    };
  });
}
function assess(args) {
  const { env: env2, spec, gust } = makeField({ ...args });
  const discR = args.heli.rotorDiameter / 2;
  const zones = computeZones(env2, { pad: args.pad, gust, discRadius: discR, ambientSpeed: args.ambientSpeed });
  const pedestrians = assessPedestrians(env2, { site: args.site, gust });
  const debris = runDebris(env2, { site: args.site, pad: args.pad, gust, discRadius: discR });
  const heights = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5].map((x) => x * discR);
  const sweep = heightSweep({ ...args }, heights);
  const jetOnly = peakGroundWind(env2, { pad: args.pad, gust, discRadius: discR, includeAmbient: false });
  const withWind = peakGroundWind(env2, { pad: args.pad, gust, discRadius: discR, includeAmbient: true });
  const vi2 = 2 * inducedVelocity(spec);
  const dl = diskLoading(spec);
  const warnings = [];
  const near = pedestrians[0];
  if (near && near.exceedsHazard) warnings.push(`\u300A${near.name}\u300B\u5CF0\u503C\u98CE\u901F\u8FBE\u5230 ${near.speed.toFixed(1)} m/s\uFF0C\u8D85\u8FC7\u5931\u7A33\u9608\u503C 26 m/s\uFF0C\u9700\u4E34\u65F6\u758F\u5BFC\u3002`);
  else if (near && near.exceedsCaution) warnings.push(`\u300A${near.name}\u300B\u5CF0\u503C\u98CE\u901F ${near.speed.toFixed(1)} m/s\uFF0C\u8D85\u8FC7\u5371\u9669\u9608\u503C 20 m/s\uFF0C\u5EFA\u8BAE\u8FD0\u884C\u671F\u95F4\u9650\u5236\u4EBA\u5458\u3002`);
  const launched = debris.filter((d) => d.launched);
  if (launched.length) warnings.push(`${launched.length} \u4EF6\u677E\u6563\u7269\u5728 ${args.hoverHeight.toFixed(1)} m \u60AC\u505C\u9AD8\u5EA6\u4E0B\u88AB\u5439\u8D77\uFF1A${launched.map((d) => d.name).join("\u3001")}\u3002`);
  if (args.pad.kind === "rooftop") warnings.push("\u697C\u9876\u7532\u677F\u4E0B\u6D17\u6C14\u6D41\u6CBF\u8FB9\u7F18\u6EA2\u51FA\uFF0C\u4E0B\u65B9\u697C\u9762\u4EBA\u7FA4\u4F1A\u540C\u65F6\u53D7\u5230\u6EA2\u51FA\u6D41\u4E0E\u80CC\u666F\u98CE\uFF0C\u5EFA\u8BAE\u505A\u5730\u9762\u590D\u6838\u3002");
  if (launched.some((d) => d.kind === "cover")) warnings.push("\u7A7A\u8C03\u5916\u673A\u7F69\u7B49\u8584\u677F\u5347\u529B\u7CFB\u6570\u9AD8\uFF0C\u6700\u5BB9\u6613\u5728\u4E2D\u7B49\u60AC\u505C\u9AD8\u5EA6\u88AB\u6380\u8D77\u3002");
  const summary2 = {
    rotorRadius: discR,
    discLoading: dl,
    downwash2Vi: vi2,
    peakGroundSpeed: jetOnly,
    peakWithWind: Math.max(withWind, jetOnly),
    peakGroundSpeedKts: Math.max(withWind, jetOnly) * 1.94384,
    zones,
    pedestrians,
    debris,
    heightSweep: sweep,
    warnings,
    scenario: {
      helicopterName: args.heli.name,
      padName: args.pad.name,
      siteName: args.site.name,
      hoverHeight: args.hoverHeight,
      approachDeg: args.approach.fromDeg,
      ambientWindSpeed: args.ambientSpeed,
      ambientWindFromDeg: args.ambientFromDeg
    },
    timestamp: Date.now()
  };
  return { summary: summary2, env: env2 };
}

// src/data/scenarios.ts
var HELICOPTERS = [
  {
    id: "aw139",
    name: "AW139",
    manufacturer: "Leonardo",
    rotorDiameter: 13.8,
    mtom: 6800,
    blades: 5,
    note: "\u4E2D\u578B\u53CC\u53D1\uFF0C\u533B\u9662\u8F6C\u8FD0\u4E3B\u529B",
    color: "#f2a33c"
  },
  {
    id: "h145",
    name: "H145 / EC145",
    manufacturer: "Airbus",
    rotorDiameter: 11,
    mtom: 3800,
    blades: 4,
    note: "\u8F7B\u578B\u53CC\u53D1\uFF0C\u77ED\u7A0B\u533B\u7597",
    color: "#5fb3f3"
  },
  {
    id: "aw169",
    name: "AW169",
    manufacturer: "Leonardo",
    rotorDiameter: 12.1,
    mtom: 4800,
    blades: 5,
    note: "\u4E2D\u578B\uFF0C\u6D77\u4E0A/\u57CE\u5E02\u6DF7\u5408",
    color: "#7fd1a6"
  },
  {
    id: "s92",
    name: "Sikorsky S-92",
    manufacturer: "Sikorsky",
    rotorDiameter: 17.2,
    mtom: 12565,
    blades: 4,
    note: "\u91CD\u578B\uFF0C\u6D77\u4E0A\u77F3\u6CB9",
    color: "#c8a2e8"
  },
  {
    id: "aw101",
    name: "AW101",
    manufacturer: "Leonardo",
    rotorDiameter: 18.6,
    mtom: 15600,
    blades: 5,
    note: "\u91CD\u578B\uFF0C\u641C\u6551/\u519B\u7528",
    color: "#e88f8f"
  },
  {
    id: "bell412",
    name: "Bell 412",
    manufacturer: "Bell",
    rotorDiameter: 14,
    mtom: 5398,
    blades: 4,
    note: "\u901A\u7528\u4E2D\u578B\uFF0C\u8BAD\u7EC3\u5E38\u89C1",
    color: "#e8d28f"
  }
];
function box(id, name, x, y, w, d, h, carry = false) {
  return { id, name, center: { x, y }, width: w, depth: d, height: h, carrier: carry };
}
function zone(id, name, x, y, r2, occ) {
  return { id, name, center: { x, y }, radius: r2, occupancy: occ, flowPerHour: Math.round(occ * 7.5) };
}
function loose(id, name, kind, x, y, mass, area, friction, tethered = false) {
  return { id, name, kind, position: { x, y }, mass, area, dragCoefficient: 1, friction, tethered };
}
var hospitalBuildings = [
  box("hq-main", "\u95E8\u8BCA\u4E3B\u697C", 0, 0, 34, 26, 54, true),
  box("hq-east", "\u4F4F\u9662\u90E8\u4E1C\u5854", 30, -4, 18, 20, 46),
  box("hq-west", "\u540E\u52E4\u697C", -30, 2, 16, 18, 18),
  box("hq-north", "\u6025\u8BCA\u8FDE\u5ECA", 6, 24, 24, 10, 12)
];
var hospitalPads = [
  {
    id: "hq-roof",
    name: "\u95E8\u8BCA\u4E3B\u697C\u697C\u9876 TLOF",
    kind: "rooftop",
    center: { x: 0, y: 0 },
    size: 20,
    shape: "circle",
    elevation: 54,
    buildingId: "hq-main",
    nominatedApproachDeg: 350,
    note: "\u697C\u9876\u5468\u8FB9\u4E3A\u7A7A\u8C03\u5916\u673A\u9635\u5217\u4E0E\u68C0\u4FEE\u901A\u9053\uFF0C\u897F\u5317\u4FA7\u7D27\u90BB\u4F4F\u9662\u90E8\u5854\u697C"
  }
];
var hospitalSite = {
  id: "site-hospital",
  name: "\u5E02\u7ACB\u533B\u9662\u95E8\u8BCA\u4E3B\u697C",
  location: "\u57CE\u5E02\u4E2D\u5FC3\uFF0C\u5EFA\u7B51\u5BC6\u5EA6\u9AD8\uFF0C\u5E38\u6709\u4FA7\u98CE",
  buildings: hospitalBuildings,
  pedestrianZones: [
    zone("pz-emerg", "\u6025\u8BCA\u51FA\u5165\u53E3\u4EBA\u884C\u9053", 10, 30, 8, 40),
    zone("pz-west", "\u897F\u4FA7\u5458\u5DE5\u901A\u9053", -22, 14, 7, 12),
    zone("pz-east", "\u4E1C\u4FA7\u8BBF\u5BA2\u5E7F\u573A", 22, 12, 9, 25),
    zone("pz-south", "\u5357\u4FA7\u81EA\u884C\u8F66\u68DA", -6, -20, 6, 8)
  ],
  looseObjects: [
    loose("lo-ac-cover-a", "\u7A7A\u8C03\u5916\u673A\u7F69 A", "cover", 11.5, 3.2, 9, 1.9, 0.3),
    loose("lo-ac-cover-b", "\u7A7A\u8C03\u5916\u673A\u7F69 B", "cover", 12.8, -2.4, 9, 1.9, 0.3),
    loose("lo-cone", "\u9525\u5F62\u7B52", "cone", -7.5, 6.5, 4.5, 0.25, 0.5),
    loose("lo-bin", "\u5206\u7C7B\u5783\u573E\u6876", "bin", -10.5, -6, 26, 0.8, 0.55),
    loose("lo-tarp", "\u4E34\u65F6\u9632\u96E8\u5E03", "tarp", 8.5, -8.2, 12, 4.2, 0.38)
  ],
  ambientWindSpeed: 5.4,
  ambientWindFromDeg: 300,
  turbulence: 0.14,
  note: "\u697C\u9876\u4F5C\u4E1A\u9762\u72ED\u7A84\uFF0C\u76F4\u5347\u673A\u8FDB\u5165\u65F6\u897F\u4FA7\u901A\u9053\u6709\u4EBA\u5728\u8D70\u52A8"
};
var groundBuildings = [
  box("ge-helipad-house", "\u505C\u673A\u576A\u503C\u73ED\u623F", -26, 6, 8, 7, 4),
  box("ge-office", "\u6025\u6551\u4E2D\u5FC3\u4E1A\u52A1\u697C", 34, -10, 22, 26, 32),
  box("ge-warehouse", "\u7269\u8D44\u4ED3\u5E93", 30, 30, 18, 14, 8),
  box("ge-wall", "\u5DE5\u5730\u56F4\u6321\uFF08\u5317\uFF09", -6, 30, 40, 1, 3)
];
var groundPads = [
  {
    id: "ge-pad",
    name: "\u6025\u6551\u4E2D\u5FC3\u5730\u9762 FATO",
    kind: "ground",
    center: { x: 0, y: 0 },
    size: 26,
    shape: "circle",
    elevation: 0,
    nominatedApproachDeg: 340,
    note: "\u4E1C\u4FA7\u7D27\u90BB\u5728\u5EFA\u5DE5\u5730\uFF0C\u6B63\u5317\u8FDB\u8FD1\u9700\u7ED5\u8FC7\u56F4\u6321\u4E0E\u503C\u73ED\u623F"
  }
];
var groundSite = {
  id: "site-ground",
  name: "\u57CE\u4E1C\u65B0\u533A\u6025\u6551\u4E2D\u5FC3",
  location: "\u57CE\u90CA\u7ED3\u5408\u90E8\uFF0C\u4E1C\u5317\u4FA7\u4E3A\u5728\u5EFA\u4F4F\u5B85\u5DE5\u5730\uFF0C\u897F\u98CE\u4E3A\u4E3B",
  buildings: groundBuildings,
  pedestrianZones: [
    zone("gz-office", "\u4E1A\u52A1\u697C\u524D\u5E7F\u573A", 18, -12, 9, 30),
    zone("gz-site-workers", "\u5DE5\u5730\u51FA\u5165\u53E3\uFF08\u5DE5\u4EBA\u805A\u96C6\uFF09", 20, 26, 10, 45),
    zone("gz-bike", "\u81EA\u884C\u8F66\u505C\u653E\u70B9", -18, -18, 7, 10),
    zone("gz-house", "\u503C\u73ED\u623F\u95E8\u53E3", -24, 2, 5, 6)
  ],
  looseObjects: [
    loose("go-hoarding", "\u56F4\u6321\u5E7F\u544A\u677F\uFF08\u677E\u8131\uFF09", "cover", 4, 28, 15, 3.2, 0.32),
    loose("go-bucket", "\u5DE5\u5730\u7070\u6876", "bin", 12, 20, 18, 0.55, 0.5),
    loose("go-cone", "\u8DEF\u9525\uFF08\u4E09\u53EA\u4E00\u7EC4\uFF09", "cone", -14, 8, 3.2, 0.22, 0.45),
    loose("go-cart", "\u5DE5\u5177\u624B\u63A8\u8F66", "cart", -20, -8, 55, 1.4, 0.6)
  ],
  ambientWindSpeed: 4.6,
  ambientWindFromDeg: 250,
  turbulence: 0.18,
  note: "\u5730\u9762\u505C\u673A\u576A\u56DB\u5468\u65E0\u906E\u6321\uFF0C\u5DE5\u5730\u6750\u6599\u968F\u610F\u5806\u653E"
};
var riverBuildings = [
  box("rv-tower", "\u533B\u7597\u7EFC\u5408\u4F53\u4E3B\u5854", 0, 0, 28, 24, 96, true),
  box("rv-annex", "\u88D9\u623F", 0, 0, 46, 34, 22),
  box("rv-east", "\u4E1C\u4FA7\u8FDE\u5ECA\u5E73\u53F0", 20, -14, 14, 10, 30),
  box("rv-river", "\u6EE8\u6C5F\u89C2\u666F\u5E73\u53F0", 0, -34, 30, 6, 6)
];
var riverPads = [
  {
    id: "rv-roof",
    name: "\u4E3B\u5854\u697C\u9876\u9AD8\u67B6 FATO",
    kind: "rooftop",
    center: { x: 0, y: 0 },
    size: 22,
    shape: "circle",
    elevation: 96,
    buildingId: "rv-tower",
    nominatedApproachDeg: 180,
    note: "96 m \u9AD8\u5854\u697C\u9876\uFF0C\u6C5F\u9762\u6765\u98CE\u5F3A\uFF0C\u7532\u677F\u8FB9\u7F18\u6709\u7EF4\u62A4\u680F\u6746\u4E0E\u6742\u7269"
  }
];
var riverSite = {
  id: "site-river",
  name: "\u6EE8\u6C5F\u533B\u7597\u76F4\u5347\u673A\u57FA\u5730",
  location: "\u6CBF\u6C5F\u9AD8\u5C42\u7247\u533A\uFF0C\u4E3B\u5BFC\u98CE\u4E3A\u5357\u5230\u897F\u5357\u98CE",
  buildings: riverBuildings,
  pedestrianZones: [
    zone("rz-platform", "\u6EE8\u6C5F\u89C2\u666F\u5E73\u53F0", 0, -34, 10, 35),
    zone("rz-entrance", "\u7EFC\u5408\u4F53\u897F\u5165\u53E3", -24, 10, 8, 28),
    zone("rz-east", "\u4E1C\u4FA7\u8FDE\u5ECA", 22, -14, 8, 12),
    zone("rz-parking", "\u5730\u9762\u4E34\u65F6\u505C\u8F66\u573A", 24, 16, 12, 30)
  ],
  looseObjects: [
    loose("ro-cover", "\u68C0\u4FEE\u53E3\u76D6\u677F", "cover", 9.5, 5.5, 22, 2.6, 0.4),
    loose("ro-cone", "\u7532\u677F\u8FB9\u7F18\u9525\u6807", "cone", -9.2, 4.5, 3.5, 0.22, 0.52),
    loose("ro-tarp", "\u62A4\u680F\u9632\u5C18\u7F51", "tarp", 10.2, -6.5, 9, 5.5, 0.3, true),
    loose("ro-bin", "\u5783\u573E\u6876", "bin", -6, -9, 20, 0.7, 0.5)
  ],
  ambientWindSpeed: 8.2,
  ambientWindFromDeg: 200,
  turbulence: 0.2,
  note: "\u697C\u9876\u9AD8\u3001\u98CE\u901F\u5927\uFF0C\u7532\u677F\u7269\u54C1\u5FC5\u987B\u8BC4\u4F30\u7CFB\u7559"
};
var SCENARIOS = [
  { site: hospitalSite, pads: hospitalPads, idlePadId: "hq-roof", primaryPadId: "hq-roof" },
  { site: groundSite, pads: groundPads, idlePadId: "ge-pad", primaryPadId: "ge-pad" },
  { site: riverSite, pads: riverPads, idlePadId: "rv-roof", primaryPadId: "rv-roof" }
];
var ALL_PADS = SCENARIOS.flatMap((s) => s.pads);
var ALL_SITES = SCENARIOS.map((s) => s.site);

// scripts/probes/gpu-probe.ts
var canvas = document.createElement("canvas");
canvas.width = 960;
canvas.height = 600;
Object.defineProperty(canvas, "clientWidth", { value: 960 });
Object.defineProperty(canvas, "clientHeight", { value: 600 });
document.body.appendChild(canvas);
var r = new DownwashRenderer(canvas);
var ok = await r.init();
console.log("init", ok, r.reason);
if (!ok) {
  window.__probe = { ok, reason: r.reason };
  throw new Error(r.reason);
}
var sc = SCENARIOS[0];
var pad = sc.pads[0];
var heli = HELICOPTERS[0];
var { summary, env } = assess({ heli, site: sc.site, pad, hoverHeight: 7, approach: { fromDeg: 350, descentAngle: 6, thresholdSpeed: 4, offset: 0 }, ambientSpeed: sc.site.ambientWindSpeed, ambientFromDeg: sc.site.ambientWindFromDeg, turbulence: sc.site.turbulence });
var speeds = {};
for (const p of summary.pedestrians) speeds[p.zoneId] = p.speed;
var mesh = buildSiteMesh({ site: sc.site, pad, zones: summary.zones, pedestrianSpeeds: speeds });
r.uploadMesh(mesh);
r.uploadDebris(summary.debris, pad.elevation);
r.uploadApproach(pad, 350, 40, 0);
var inputs = { site: sc.site, pad, env, zones: summary.zones, debris: summary.debris, approachFromDeg: 350, corridorLength: 40, hoverHeight: 7, camera: defaultCamera(sc.site, pad), particleCount: 2e5, playing: true };
r.resetParticles(inputs);
var t0 = performance.now();
var frames = 0;
for (let i = 0; i < 12; i++) {
  r.frame(inputs, 16.7, i * 16.7);
  frames++;
}
await r.device.queue.onSubmittedWorkDone();
var t1 = performance.now();
console.log("frames", frames, "ms/frame", ((t1 - t0) / frames).toFixed(2));
window.__probe = { ok: true, reason: "", msPerFrame: (t1 - t0) / frames, particles: 2e5, triangles: mesh.vertices.length / 10 };
