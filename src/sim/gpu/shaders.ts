/**
 * WGSL shaders for the downwash particle field.
 *
 * One compute pass per frame evolves N particles in the velocity field. The
 * field is evaluated in the shader (not on the CPU) so 200k particles stay
 * interactive; the analytic model mirrors src/physics/field.ts. Uniforms are
 * uploaded from the same JS numbers that drive the hazard zones, so the
 * visualisation and the report can never disagree.
 *
 * Uniform blocks are packed into vec4 groups so JS and WGSL layouts match
 * exactly (see src/sim/particles.ts writeParams()).
 */

export const PARTICLE_FLOATS = 8; // 2 vec4f per particle

export const COMPUTE_WGSL = /* wgsl */ `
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
  let sigma = select(0.85f, 1.15f, l <= 0.0);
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
    let rr = sqrt(h.y) * 0.42 * src.attrs.x;
    pos = vec3f(src.pos.x + cos(ang) * rr, src.pos.y + sin(ang) * rr, src.pos.z + src.pos.w * (0.25 + 0.7 * h.z));
    age = 0.0;
    rnd = fract(h.x + h.z * 3.17);
  }

  particles[idx * 2u + 0u] = vec4f(pos.x, pos.y, pos.z, age);
  particles[idx * 2u + 1u] = vec4f(speed, rnd, p1.z, life);
}
`;

export const RENDER_WGSL = /* wgsl */ `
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
  let size = cam.params.x * (0.42 + min(0.9, speed / 30.0)) * mix(0.55, 1.0, fade);

  let wp = pos + cam.right.xyz * c.x * size + cam.up.xyz * c.y * size;
  let nearFade = clamp(1.0 / (1.0 + length(pos - cam.eye.xyz) * cam.params.y), 0.2, 1.0);

  var out: VSOut;
  out.pos = cam.viewProj * vec4f(wp, 1.0);
  out.color = vec4f(hazardColor(speed), 0.035 * fade * nearFade);
  out.uv = c;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4f {
  let d = dot(in.uv, in.uv);
  let alpha = in.color.a * smoothstep(1.0, 0.15, d);
  return vec4f(in.color.rgb, alpha);
}
`;

/** Lit mesh shader for buildings, deck, ground and the hazard decal. */
export const MESH_WGSL = /* wgsl */ `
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
`;

/** Line shader: grid, axis, trail segments. */
export const LINE_WGSL = /* wgsl */ `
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
`;

/** Ground-plane heat map computed in the fragment shader from the same field. */
export const HEATMAP_WGSL = /* wgsl */ `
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
  let sigma = select(0.85f, 1.15f, l <= 0.0);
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
  return vec4f(mix(vec3f(0.80, 0.84, 0.88), ink, 0.35 + 0.65 * band), D.half.z * (0.55 * fill + 0.45 * band));
}
`;
