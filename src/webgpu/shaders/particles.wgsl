// 20 万粒子 GPU 计算着色器:双缓冲 ping-pong,每粒子 32 字节
// pos(16) + vel(12) + life(4)
struct SimParams {
  dt: f32,
  timeScale: f32,
  particleCount: u32,
  seed: u32,
  field: FieldInput,
  // 坪面边界与建筑碰撞(最多 8 个盒体)
  boxCount: u32,
  _p0: f32,
  _p1: f32,
  _p2: f32,
};

struct Box {
  minX: f32, maxX: f32,
  minY: f32, maxY: f32,
  minZ: f32, maxZ: f32,
  _b0: f32, _b1: f32,
};

struct Particle {
  pos: vec3<f32>,
  life: f32,
  vel: vec3<f32>,
  seed: f32,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> particlesIn: array<Particle>;
@group(0) @binding(2) var<storage, read_write> particlesOut: array<Particle>;
@group(0) @binding(3) var<storage, read> boxes: array<Box>;

fn hash3(n: u32) -> f32 {
  var x = n;
  x = x ^ (x << 13u);
  x = x ^ (x >> 17u);
  x = x ^ (x << 5u);
  return f32(x) / 4294967295.0;
}

fn respawn(idx: u32) -> Particle {
  // 在桨盘均匀撒点,带轻微下抛初速度
  let R = params.field.R;
  let a = hash3(idx * 7u + params.seed) * 6.2831853;
  let rr = R * sqrt(hash3(idx * 13u + params.seed * 3u + 1u));
  var p: Particle;
  // 世界坐标:坪面高度 + 局部悬停高度
  p.pos = vec3<f32>(cos(a) * rr, sin(a) * rr, params.field.padTop + params.field.h + 0.1);
  p.vel = vec3<f32>(0.0, 0.0, -params.field.vi * 0.6);
  p.life = hash3(idx * 17u + params.seed * 5u + 2u) * 2.0;
  p.seed = hash3(idx * 19u + 7u);
  return p;
}

fn collideBoxes(p: Particle) -> Particle {
  var out = p;
  let padTop = params.field.padTop;
  // 坪面(含楼顶):粒子不能下穿坪面
  if (out.pos.z < padTop + 0.05) {
    out.pos.z = padTop + 0.05;
    if (out.vel.z < 0.0) {
      out.vel.z = -out.vel.z * 0.25;
    }
    out.vel.x = out.vel.x * 0.82;
    out.vel.y = out.vel.y * 0.82;
  }
  // 建筑盒体:推出到最近面
  let n = min(params.boxCount, 8u);
  for (var k = 0u; k < n; k = k + 1u) {
    let b = boxes[k];
    if (out.pos.x > b.minX && out.pos.x < b.maxX &&
        out.pos.y > b.minY && out.pos.y < b.maxY &&
        out.pos.z > b.minZ && out.pos.z < b.maxZ) {
      let dLeft = out.pos.x - b.minX;
      let dRight = b.maxX - out.pos.x;
      let dFront = out.pos.y - b.minY;
      let dBack = b.maxY - out.pos.y;
      let dBottom = out.pos.z - b.minZ;
      let dTop = b.maxZ - out.pos.z;
      let m = min(min(min(dLeft, dRight), min(dFront, dBack)), min(dBottom, dTop));
      if (m == dLeft) { out.pos.x = b.minX - 0.05; out.vel.x = -abs(out.vel.x) * 0.3; }
      else if (m == dRight) { out.pos.x = b.maxX + 0.05; out.vel.x = abs(out.vel.x) * 0.3; }
      else if (m == dFront) { out.pos.y = b.minY - 0.05; out.vel.y = -abs(out.vel.y) * 0.3; }
      else if (m == dBack) { out.pos.y = b.maxY + 0.05; out.vel.y = abs(out.vel.y) * 0.3; }
      else if (m == dBottom) { out.pos.z = b.minZ - 0.05; out.vel.z = -abs(out.vel.z) * 0.3; }
      else { out.pos.z = b.maxZ + 0.05; out.vel.z = abs(out.vel.z) * 0.3; }
    }
  }
  return out;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= params.particleCount) { return; }
  var p = particlesIn[idx];
  let dt = params.dt * params.timeScale;

  // 复活
  p.life = p.life - dt;
  let farOut = length(p.pos.xy) > params.field.R * 6.0 || p.pos.z > params.field.h + params.field.R * 2.0;
  if (p.life <= 0.0 || farOut) {
    p = respawn(idx);
  }

  // 场驱动(半隐式欧拉,亚步长保证贴近地面时稳定)
  let sub = 2u;
  let sdt = dt / f32(sub);
  for (var k = 0u; k < sub; k = k + 1u) {
    let wind = field_at(p.pos.x, p.pos.y, p.pos.z, params.field);
    // 粒子对场的跟随系数(轻粒子近似),带少量惯性
    let follow = 2.4;
    p.vel = p.vel + (wind - p.vel) * min(follow * sdt, 1.0);
    // 小幅湍流扰动(仅视觉,用种子噪声)
    let turb = 0.35;
    p.vel.x = p.vel.x + (hash3(idx + k * 31u + params.seed) - 0.5) * turb * sdt * 10.0;
    p.vel.y = p.vel.y + (hash3(idx * 3u + k * 17u + params.seed) - 0.5) * turb * sdt * 10.0;
    p.pos = p.pos + p.vel * sdt;
    p = collideBoxes(p);
  }

  particlesOut[idx] = p;
}
