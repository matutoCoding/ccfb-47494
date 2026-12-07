var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/data/scenarios.ts
var scenarios_exports = {};
__export(scenarios_exports, {
  ALL_PADS: () => ALL_PADS,
  ALL_SITES: () => ALL_SITES,
  HELICOPTERS: () => HELICOPTERS,
  SCENARIOS: () => SCENARIOS,
  siteForPad: () => siteForPad
});
function box(id, name, x, y, w, d, h, carry = false) {
  return { id, name, center: { x, y }, width: w, depth: d, height: h, carrier: carry };
}
function zone(id, name, x, y, r, occ) {
  return { id, name, center: { x, y }, radius: r, occupancy: occ, flowPerHour: Math.round(occ * 7.5) };
}
function loose(id, name, kind, x, y, mass, area, friction, tethered = false) {
  return { id, name, kind, position: { x, y }, mass, area, dragCoefficient: 1, friction, tethered };
}
function siteForPad(padId) {
  const s = SCENARIOS.find((x) => x.pads.some((p) => p.id === padId));
  return s ? s.site : hospitalSite;
}
var HELICOPTERS, hospitalBuildings, hospitalPads, hospitalSite, groundBuildings, groundPads, groundSite, riverBuildings, riverPads, riverSite, SCENARIOS, ALL_PADS, ALL_SITES;
var init_scenarios = __esm({
  "src/data/scenarios.ts"() {
    "use strict";
    HELICOPTERS = [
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
    hospitalBuildings = [
      box("hq-main", "\u95E8\u8BCA\u4E3B\u697C", 0, 0, 34, 26, 54, true),
      box("hq-east", "\u4F4F\u9662\u90E8\u4E1C\u5854", 30, -4, 18, 20, 46),
      box("hq-west", "\u540E\u52E4\u697C", -30, 2, 16, 18, 18),
      box("hq-north", "\u6025\u8BCA\u8FDE\u5ECA", 6, 24, 24, 10, 12)
    ];
    hospitalPads = [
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
    hospitalSite = {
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
    groundBuildings = [
      box("ge-helipad-house", "\u505C\u673A\u576A\u503C\u73ED\u623F", -26, 6, 8, 7, 4),
      box("ge-office", "\u6025\u6551\u4E2D\u5FC3\u4E1A\u52A1\u697C", 34, -10, 22, 26, 32),
      box("ge-warehouse", "\u7269\u8D44\u4ED3\u5E93", 30, 30, 18, 14, 8),
      box("ge-wall", "\u5DE5\u5730\u56F4\u6321\uFF08\u5317\uFF09", -6, 30, 40, 1, 3)
    ];
    groundPads = [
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
    groundSite = {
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
    riverBuildings = [
      box("rv-tower", "\u533B\u7597\u7EFC\u5408\u4F53\u4E3B\u5854", 0, 0, 28, 24, 96, true),
      box("rv-annex", "\u88D9\u623F", 0, 0, 46, 34, 22),
      box("rv-east", "\u4E1C\u4FA7\u8FDE\u5ECA\u5E73\u53F0", 20, -14, 14, 10, 30),
      box("rv-river", "\u6EE8\u6C5F\u89C2\u666F\u5E73\u53F0", 0, -34, 30, 6, 6)
    ];
    riverPads = [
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
    riverSite = {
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
    SCENARIOS = [
      { site: hospitalSite, pads: hospitalPads, idlePadId: "hq-roof", primaryPadId: "hq-roof" },
      { site: groundSite, pads: groundPads, idlePadId: "ge-pad", primaryPadId: "ge-pad" },
      { site: riverSite, pads: riverPads, idlePadId: "rv-roof", primaryPadId: "rv-roof" }
    ];
    ALL_PADS = SCENARIOS.flatMap((s) => s.pads);
    ALL_SITES = SCENARIOS.map((s) => s.site);
  }
});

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
function inducedVelocity(spec) {
  const w = spec.massKg * G;
  const a = discArea(spec.radius);
  return Math.sqrt(w / (2 * spec.rho * a));
}
function groundSpeedFactor(s) {
  const sc2 = Math.max(s, 0.02);
  const l = Math.log(sc2);
  const sigma = l <= 0 ? 1.15 : 0.85;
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
function ambientProfile(speed10, zMeters, exponent = 0.16) {
  const z = Math.max(0.1, zMeters);
  return speed10 * Math.pow(z / 10, exponent);
}
var PERSONNEL_LIMITS = {
  comfort: 15,
  caution: 20,
  hazard: 26
};

// src/physics/spill.ts
function spillEdgeDistance(g, x, y) {
  const dx = Math.abs(x - g.cx);
  const dy = Math.abs(y - g.cy);
  if (g.shape === "circle") return Math.max(0, Math.hypot(dx, dy) - g.half);
  return Math.max(0, dx - g.half, dy - g.half);
}
function spillAt(g, x, y, z) {
  if (g.elevation < 0.5) return null;
  if (z >= g.elevation - 0.15) return null;
  const edge = spillEdgeDistance(g, x, y);
  if (edge <= 0) return null;
  const edgeR = Math.max(0.5, Math.min(6, Math.max(1, g.half) / g.radius));
  const edgeSpeed = g.vi2 * 0.88 * radialShape(edgeR);
  const drop = g.elevation - z;
  const dilution = 1 / Math.sqrt(1 + drop / (3 * g.radius));
  const outwardDecay = Math.exp(-edge / (2.4 * g.radius));
  const turn = Math.min(1, drop / Math.max(4, g.elevation * 0.3));
  const nearWall = 1 + 0.25 * Math.exp(-edge / (1.4 * g.radius)) * Math.min(1, turn);
  const speed = edgeSpeed * 0.9 * dilution * outwardDecay * nearWall;
  const rx = x - g.cx;
  const ry = y - g.cy;
  const rl = Math.max(1e-6, Math.hypot(rx, ry));
  return {
    speed,
    ux: rx / rl * speed,
    uy: ry / rl * speed,
    vz: -speed * 0.55 * turn
  };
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
  const r = Math.hypot(dx, dy);
  if (r < 1e-6) return 0;
  const z = zAboveBase;
  if (z < -0.02 || z > 0.55 * src.radius) return 0;
  const vert = jetVerticalProfile(z / src.radius, Math.max(0.6, src.hover / src.radius));
  if (vert <= 0) return 0;
  const x = r / src.radius;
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
    const r = Math.hypot(dx, dy);
    const zr = z - src.baseZ;
    if (zr < -0.05 || zr > src.hover + 3 * src.radius) continue;
    const core = coreSpeed(src, r / src.radius, zr);
    let vz = -core;
    const jet = wallJet(src, dx, dy, zr);
    let ux = 0;
    let uy = 0;
    if (jet > 0 && r > 1e-6) {
      ux = dx / r * jet;
      uy = dy / r * jet;
    }
    const mag = Math.hypot(ux, uy, vz);
    if (mag >= bestMag) {
      bestMag = mag;
      out.x = ux;
      out.y = uy;
      out.z = vz;
    }
  }
  const primary = env2.sources[0];
  if (env2.deck.elevation > 0.5 && primary) {
    const spill = spillAt(
      {
        cx: env2.deck.cx,
        cy: env2.deck.cy,
        half: env2.deck.half,
        elevation: env2.deck.elevation,
        shape: env2.deck.shape,
        radius: primary.radius,
        vi2: primary.vi2
      },
      x,
      y,
      z
    );
    if (spill) {
      if (spill.speed > bestMag) {
        bestMag = spill.speed;
        out.x = spill.ux;
        out.y = spill.uy;
        out.z = spill.vz;
      }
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
function buildingShelter(env2, x, y, z, windTo) {
  let f = 1;
  for (const b of env2.buildings) {
    if (z > b.z1 + 0.5 || z < 0) continue;
    const rx = x - b.x;
    const ry = y - b.y;
    const along = rx * windTo.x + ry * windTo.y;
    const cross = -rx * windTo.y + ry * windTo.x;
    const halfC = 0.5 * (b.w * Math.abs(windTo.y) + b.d * Math.abs(windTo.x));
    if (along > 0 && along < 9 * b.z1 && Math.abs(cross) < halfC * 1.25) {
      const wake = 0.35 + 0.45 * Math.min(1, along / (9 * b.z1));
      const lateral = smoothstep(1.35 * halfC, 0.65 * halfC, Math.abs(cross));
      f = Math.min(f, 1 - wake * lateral);
    }
  }
  return f;
}

// src/physics/assess.ts
var ZONE_STYLE = {
  comfort: { label: "\u8B66\u6212\uFF0815 m/s\uFF0C54 km/h\uFF09", color: "#f5c542", limit: PERSONNEL_LIMITS.comfort },
  caution: { label: "\u5371\u9669\uFF0820 m/s\uFF0C72 km/h\uFF09", color: "#f08a3c", limit: PERSONNEL_LIMITS.caution },
  hazard: { label: "\u5931\u7A33/\u629B\u63B7\uFF0826 m/s\uFF0C94 km/h\uFF09", color: "#e5484d", limit: PERSONNEL_LIMITS.hazard }
};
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
  return { env: env2, spec, gust: 1 };
}

// scripts/probes/spill4-probe.ts
init_scenarios();
var sc = SCENARIOS[0];
var pad = sc.pads[0];
var { env } = makeField({ heli: SCENARIOS[0].pads[0] && (await Promise.resolve().then(() => (init_scenarios(), scenarios_exports))).HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach: { fromDeg: 350, descentAngle: 6, thresholdSpeed: 4, offset: 0 } });
console.log("elev", env.deck.elevation, "half", env.deck.half, "sources", env.sources.length, "vi2", env.sources[0]?.vi2);
for (const ang of [0, 90, 180, 270]) {
  const d = compassToUnit(ang);
  for (const r of [17, 18, 20, 24]) {
    const x = pad.center.x + d.x * r, y = pad.center.y + d.y * r;
    const v = velocityAt(env, x, y, 0.9);
    const vg = velocityAt(env, x, y, 0.05);
    console.log("ang", ang, "r", r, "x", x.toFixed(1), "y", y.toFixed(1), "spd0.9", Math.hypot(v.x, v.y, v.z).toFixed(2), "spd0.05", Math.hypot(vg.x, vg.y, vg.z).toFixed(2), "buildings", env.buildings.length);
  }
}
