// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Project-original procedural PBR material recipes. Every pattern is tileable via periodic noise/integer cycles.

const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);
const lerp = (a, b, t) => a + (b - a) * t;
const fract = (value) => value - Math.floor(value);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smoothstep = (edge0, edge1, value) => {
  const t = clamp01((value - edge0) / Math.max(1e-9, edge1 - edge0));
  return t * t * (3 - 2 * t);
};

function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (value, period) => ((value % period) + period) % period;

function tileNoise(x, y, periodX, periodY, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = wrap(x0, periodX);
  const xb = wrap(x0 + 1, periodX);
  const ya = wrap(y0, periodY);
  const yb = wrap(y0 + 1, periodY);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u, v, periodX, periodY, octaves, seed, gain = 0.5) {
  let amplitude = 1;
  let sum = 0;
  let norm = 0;
  let px = periodX;
  let py = periodY;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += amplitude * tileNoise(u * px, v * py, px, py, seed + octave * 101);
    norm += amplitude;
    amplitude *= gain;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

function giftPaper(u, v, seedBase, baseDark, baseLight, stripeFn, dotGrid, dotParity, dotRadius) {
  const paper = fbm(u, v, 24, 24, 3, seedBase);
  const grain = fbm(u, v, 64, 24, 2, seedBase + 1);
  const gx = u * dotGrid;
  const gy = v * dotGrid;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix - 0.5;
  const fy = gy - iy - 0.5;
  const dot = (ix + iy) % 2 === dotParity && Math.hypot(fx, fy) < dotRadius ? 1 : 0;
  const gold = stripeFn(u, v) || dot ? 1 : 0;
  const base = mix3(baseDark, baseLight, clamp01(paper * 0.6 + grain * 0.4));
  const ink = mix3([0.74, 0.54, 0.18], [0.93, 0.78, 0.38], paper);
  return {
    color: gold ? ink : base,
    roughness: gold ? clamp01(0.37 + paper * 0.15) : clamp01(0.53 + grain * 0.12),
    metallic: gold ? clamp01(0.33 + paper * 0.2) : 0.03,
    height: clamp01(0.45 + paper * 0.2 + grain * 0.15 + gold * 0.2),
    ao: clamp01(0.855 + 0.145 * paper),
  };
}

/** Tileable material recipes; `sample(u, v)` returns linear-ish albedo (0..1), roughness, metallic, height, ao. */
export const MATERIAL_SPECS = [
  {
    id: "oak",
    title: "Warm oak wood",
    normalStrength: 5,
    sample(u, v) {
      const warp = fbm(u, v, 3, 3, 4, 11) - 0.5;
      const ring = 0.5 + 0.5 * Math.sin((v * 6 + warp * 1.4 + 0.4) * Math.PI * 2);
      const fibers = fbm(u, v, 6, 42, 4, 12);
      const pores = tileNoise(u * 40, v * 96, 40, 96, 13);
      const tone = clamp01(ring * 0.62 + fibers * 0.38);
      const base = mix3([0.21, 0.12, 0.055], [0.58, 0.38, 0.2], tone);
      const poreShade = pores < 0.18 ? 0.72 : 1;
      return {
        color: [base[0] * poreShade, base[1] * poreShade, base[2] * poreShade],
        roughness: clamp01(0.55 + fibers * 0.24 + (1 - ring) * 0.06),
        metallic: 0,
        height: clamp01(ring * 0.45 + fibers * 0.35 + pores * 0.2),
        ao: clamp01(0.84 + 0.16 * ring),
      };
    },
  },
  {
    id: "pine",
    title: "Evergreen pine needles",
    normalStrength: 4,
    sample(u, v) {
      const needles = fbm(u, v, 64, 40, 3, 21);
      const clusters = fbm(u, v, 8, 8, 4, 22);
      const tips = smoothstep(0.52, 0.78, needles);
      const tone = clamp01(tips * 0.7 + clusters * 0.3);
      return {
        color: mix3([0.035, 0.12, 0.06], [0.16, 0.34, 0.17], tone),
        roughness: clamp01(0.74 + clusters * 0.16),
        metallic: 0,
        height: clamp01(needles * 0.55 + clusters * 0.45),
        ao: clamp01(0.8 + 0.2 * clusters),
      };
    },
  },
  {
    id: "brass",
    title: "Brushed brass",
    normalStrength: 2.5,
    sample(u, v) {
      const brushed = fbm(u, v, 4, 64, 3, 31);
      const bands = tileNoise(u * 2, v * 96, 2, 96, 32);
      const patina = fbm(u, v, 6, 6, 4, 33);
      const tone = clamp01(0.45 * brushed + 0.3 * bands + 0.25 * patina);
      return {
        color: mix3([0.55, 0.38, 0.12], [0.92, 0.74, 0.34], tone),
        roughness: clamp01(0.22 + tone * 0.26 + (patina > 0.62 ? 0.08 : 0)),
        metallic: clamp01(0.92 + 0.08 * tone),
        height: clamp01(0.4 * brushed + 0.3 * bands + 0.3 * patina),
        ao: clamp01(0.9 + 0.1 * tone),
      };
    },
  },
  {
    id: "marble",
    title: "Cream marble",
    normalStrength: 3,
    sample(u, v) {
      const cloud = fbm(u, v, 4, 4, 5, 41);
      const turbulence = fbm(u, v, 8, 8, 4, 42) - 0.5;
      const phase = (u + v * 2 + turbulence * 0.7 + 0.25) * Math.PI * 2;
      const vein = Math.pow(1 - Math.abs(Math.sin(phase)), 7);
      const fine = fbm(u, v, 32, 32, 3, 43);
      const base = mix3([0.8, 0.77, 0.72], [0.93, 0.9, 0.85], cloud);
      const veinColor = mix3([0.32, 0.33, 0.35], [0.62, 0.52, 0.36], cloud);
      return {
        color: mix3(base, veinColor, clamp01(vein * 0.82 + (fine > 0.66 ? 0.07 : 0))),
        roughness: clamp01(0.2 + cloud * 0.1 + vein * 0.14),
        metallic: 0,
        height: clamp01(0.55 + cloud * 0.1 - vein * 0.35),
        ao: clamp01(0.86 + 0.14 * cloud),
      };
    },
  },
  {
    id: "velvet",
    title: "Crimson velvet",
    normalStrength: 4.5,
    sample(u, v) {
      const weaveU = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 32);
      const weaveV = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 32);
      const weave = weaveU * 0.55 + weaveV * 0.45;
      const nap = fbm(u, v, 8, 8, 4, 51);
      const sheen = fbm(u, v, 3, 3, 3, 52);
      const tone = clamp01(0.35 * weave + 0.4 * nap + 0.25 * sheen);
      return {
        color: mix3([0.22, 0.03, 0.055], [0.52, 0.075, 0.12], tone),
        roughness: clamp01(0.68 + 0.2 * nap + 0.08 * (1 - weave)),
        metallic: 0,
        height: clamp01(0.55 * weave + 0.45 * nap),
        ao: clamp01(0.8 + 0.2 * weave),
      };
    },
  },
  {
    id: "gift-red",
    title: "Red/gold gift wrapping paper",
    normalStrength: 2.5,
    sample(u, v) {
      return giftPaper(
        u,
        v,
        61,
        [0.47, 0.045, 0.065],
        [0.68, 0.09, 0.11],
        (x, y) => fract((x + y) * 3) < 0.14,
        6,
        0,
        0.17,
      );
    },
  },
  {
    id: "gift-green",
    title: "Green/gold gift wrapping paper",
    normalStrength: 2.5,
    sample(u, v) {
      return giftPaper(
        u,
        v,
        71,
        [0.035, 0.17, 0.095],
        [0.075, 0.3, 0.16],
        (x, y) => fract((x - y + 1) * 4) < 0.1,
        5,
        1,
        0.16,
      );
    },
  },
  {
    id: "plaster",
    title: "Warm lime plaster",
    normalStrength: 3,
    sample(u, v) {
      const cloud = fbm(u, v, 5, 5, 5, 81);
      const trowel = fbm(u, v, 12, 12, 3, 82);
      const pores = tileNoise(u * 72, v * 72, 72, 72, 83);
      const tone = clamp01(cloud * 0.55 + trowel * 0.45);
      const base = mix3([0.62, 0.56, 0.47], [0.82, 0.77, 0.67], tone);
      const speck = pores < 0.08 ? 0.88 : 1;
      return {
        color: [base[0] * speck, base[1] * speck, base[2] * speck],
        roughness: clamp01(0.78 + trowel * 0.16),
        metallic: 0,
        height: clamp01(0.5 * cloud + 0.35 * trowel + 0.15 * (1 - pores)),
        ao: clamp01(0.86 + 0.14 * cloud),
      };
    },
  },
  {
    id: "stone",
    title: "Honed warm limestone",
    normalStrength: 4,
    sample(u, v) {
      const strata = fbm(u, v, 4, 10, 4, 91);
      const grain = fbm(u, v, 40, 40, 3, 92);
      const pits = tileNoise(u * 48, v * 48, 48, 48, 93);
      const tone = clamp01(strata * 0.65 + grain * 0.35);
      const base = mix3([0.42, 0.38, 0.32], [0.68, 0.63, 0.54], tone);
      const pitShade = pits < 0.12 ? 0.85 : 1;
      return {
        color: [base[0] * pitShade, base[1] * pitShade, base[2] * pitShade],
        roughness: clamp01(0.55 + grain * 0.22 + strata * 0.12),
        metallic: 0,
        height: clamp01(0.45 * strata + 0.35 * grain + 0.2 * (1 - pits)),
        ao: clamp01(0.84 + 0.16 * tone),
      };
    },
  },
  {
    id: "terracotta",
    title: "Glazed terracotta",
    normalStrength: 3,
    sample(u, v) {
      const clay = fbm(u, v, 6, 6, 4, 101);
      const glaze = fbm(u, v, 18, 18, 3, 102);
      const crack = Math.pow(1 - Math.abs(Math.sin((u * 2 + v * 3 + clay * 0.4) * Math.PI)), 12);
      const tone = clamp01(clay * 0.6 + glaze * 0.4);
      const base = mix3([0.42, 0.17, 0.09], [0.72, 0.36, 0.19], tone);
      const glazed = mix3([0.55, 0.26, 0.13], [0.85, 0.55, 0.3], glaze);
      const surface = mix3(base, glazed, 0.45);
      const crackShade = 1 - crack * 0.2;
      return {
        color: [surface[0] * crackShade, surface[1] * crackShade, surface[2] * crackShade],
        roughness: clamp01(0.3 + clay * 0.15 + crack * 0.12),
        metallic: 0,
        height: clamp01(0.5 + clay * 0.15 - crack * 0.3),
        ao: clamp01(0.86 + 0.14 * clay),
      };
    },
  },
  {
    id: "linen",
    title: "Oatmeal linen weave",
    normalStrength: 4.5,
    sample(u, v) {
      const weaveU = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 48);
      const weaveV = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 48);
      const weave = weaveU * 0.5 + weaveV * 0.5;
      const slub = fbm(u, v, 16, 16, 3, 111);
      const fleck = tileNoise(u * 24, v * 24, 24, 24, 112);
      const tone = clamp01(0.45 * weave + 0.35 * slub + 0.2 * fleck);
      return {
        color: mix3([0.58, 0.52, 0.42], [0.84, 0.79, 0.68], tone),
        roughness: clamp01(0.78 + 0.14 * slub),
        metallic: 0,
        height: clamp01(0.55 * weave + 0.3 * slub + 0.15 * fleck),
        ao: clamp01(0.8 + 0.2 * weave),
      };
    },
  },
  {
    id: "walnut",
    title: "Dark walnut wood",
    normalStrength: 5,
    sample(u, v) {
      const warp = fbm(u, v, 3, 3, 4, 121) - 0.5;
      const swirl = Math.sin((v * 4 + warp * 2.2 + 0.2 * Math.sin(u * Math.PI * 2 * 2)) * Math.PI * 2);
      const ring = 0.5 + 0.5 * swirl;
      const fibers = fbm(u, v, 8, 48, 4, 122);
      const pores = tileNoise(u * 44, v * 104, 44, 104, 123);
      const tone = clamp01(ring * 0.55 + fibers * 0.45);
      const base = mix3([0.12, 0.065, 0.035], [0.42, 0.24, 0.12], tone);
      const poreShade = pores < 0.16 ? 0.7 : 1;
      return {
        color: [base[0] * poreShade, base[1] * poreShade, base[2] * poreShade],
        roughness: clamp01(0.48 + fibers * 0.22 + (1 - ring) * 0.08),
        metallic: 0,
        height: clamp01(ring * 0.45 + fibers * 0.35 + pores * 0.2),
        ao: clamp01(0.82 + 0.18 * ring),
      };
    },
  },
  {
    id: "leather",
    title: "Caramel pebbled leather",
    normalStrength: 4,
    sample(u, v) {
      const pebble = fbm(u, v, 48, 48, 3, 131);
      const crease = Math.abs(fbm(u, v, 10, 10, 3, 132) - 0.5) * 2;
      const wear = fbm(u, v, 5, 5, 3, 133);
      const tone = clamp01(pebble * 0.55 + wear * 0.45);
      const creaseShade = crease < 0.12 ? 0.78 : 1;
      const base = mix3([0.22, 0.105, 0.05], [0.56, 0.31, 0.16], tone);
      return {
        color: [base[0] * creaseShade, base[1] * creaseShade, base[2] * creaseShade],
        roughness: clamp01(0.42 + wear * 0.22 + (1 - pebble) * 0.1),
        metallic: 0,
        height: clamp01(0.55 * pebble + 0.25 * (1 - crease) + 0.2 * wear),
        ao: clamp01(0.82 + 0.18 * pebble),
      };
    },
  },
  {
    id: "ceramic",
    title: "Speckled indigo ceramic glaze",
    normalStrength: 2,
    sample(u, v) {
      const glaze = fbm(u, v, 6, 6, 4, 141);
      const pool = fbm(u, v, 16, 16, 3, 142);
      const speck = tileNoise(u * 96, v * 96, 96, 96, 143);
      const fleck = speck < 0.09;
      const base = mix3([0.07, 0.16, 0.24], [0.18, 0.36, 0.5], clamp01(glaze * 0.65 + pool * 0.35));
      return {
        color: fleck ? mix3(base, [0.72, 0.62, 0.46], 0.85) : base,
        roughness: clamp01(0.16 + pool * 0.12 + (fleck ? 0.35 : 0)),
        metallic: 0,
        height: clamp01(0.5 + glaze * 0.2 - (fleck ? 0.2 : 0)),
        ao: clamp01(0.9 + 0.1 * pool),
      };
    },
  },
  {
    id: "knit",
    title: "Nordic crimson knit",
    normalStrength: 5,
    sample(u, v) {
      const rib = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 16);
      const columnPhase = fract(u * 16) - 0.5;
      const stitch = 0.5 + 0.5 * Math.sin((v * 24 * 2 + Math.abs(columnPhase) * 1.6) * Math.PI * 2);
      const fuzz = fbm(u, v, 40, 40, 3, 151);
      const weave = clamp01(0.55 * rib + 0.3 * stitch + 0.15 * fuzz);
      const fairIsle = fract(u * 5 + v * 5) < 0.18 || fract(u * 5 - v * 5) < 0.18;
      const base = mix3([0.42, 0.06, 0.08], [0.62, 0.13, 0.12], weave);
      return {
        color: fairIsle ? mix3(base, [0.9, 0.84, 0.72], 0.8) : base,
        roughness: clamp01(0.78 + fuzz * 0.15),
        metallic: 0,
        height: clamp01(0.7 * weave + (fairIsle ? 0.15 : 0) + 0.15 * fuzz),
        ao: clamp01(0.82 + 0.18 * weave),
      };
    },
  },
  {
    id: "brick",
    title: "Weathered red clay brick",
    normalStrength: 6,
    sample(u, v) {
      const cols = 4;
      const rows = 8;
      const row = Math.floor(v * rows);
      const offset = row % 2 === 0 ? 0 : 0.5;
      const column = Math.floor(u * cols + offset);
      const fx = fract(u * cols + offset);
      const fy = fract(v * rows);
      const edgeX = Math.min(fx, 1 - fx);
      const edgeY = Math.min(fy, 1 - fy);
      const mortar = edgeX < 0.06 || edgeY < 0.12;
      const grain = fbm(u, v, 24, 24, 3, 161);
      const pit = tileNoise(u * 40, v * 40, 40, 40, 162);
      const brickTone = hash2(wrap(column, cols), wrap(row, rows), 163);
      const face = mix3([0.38, 0.13, 0.09], [0.62, 0.27, 0.17], clamp01(brickTone * 0.65 + grain * 0.35));
      const mortarColor = mix3([0.6, 0.57, 0.52], [0.76, 0.72, 0.66], grain);
      const pitted = !mortar && pit < 0.08;
      return {
        color: mortar ? mortarColor : face,
        roughness: clamp01(mortar ? 0.94 : 0.8 + grain * 0.12 - (pitted ? 0.08 : 0)),
        metallic: 0,
        height: clamp01((mortar ? 0.25 : 0.75) + grain * 0.15 - (pitted ? 0.14 : 0)),
        ao: clamp01(mortar ? 0.68 + 0.12 * grain : 0.88 + 0.1 * grain),
      };
    },
  },
  {
    id: "snow",
    title: "Drifted fresh snow",
    normalStrength: 3,
    sample(u, v) {
      const drift = fbm(u, v, 6, 6, 4, 171);
      const powder = fbm(u, v, 32, 32, 3, 172);
      const sparkle = tileNoise(u * 96, v * 96, 96, 96, 173);
      const glint = sparkle > 0.93;
      const base = mix3([0.76, 0.83, 0.92], [0.97, 0.98, 1.0], clamp01(drift * 0.55 + powder * 0.45));
      return {
        color: glint ? mix3(base, [1.0, 0.98, 0.9], 0.7) : base,
        roughness: clamp01(0.62 + powder * 0.2 - (glint ? 0.35 : 0)),
        metallic: 0,
        height: clamp01(drift * 0.65 + powder * 0.35),
        ao: clamp01(0.84 + 0.16 * drift),
      };
    },
  },
  {
    id: "frost",
    title: "Crystalline blue window frost",
    normalStrength: 4,
    sample(u, v) {
      const warp = fbm(u, v, 8, 8, 4, 181) - 0.5;
      const feather = fbm(u, v, 16, 16, 3, 182);
      const crystal = 0.5 + 0.5 * Math.sin((u * 8 + v * 6 + warp * 1.6) * Math.PI * 2);
      const veins = tileNoise(u * 56, v * 56, 56, 56, 183);
      const frost = clamp01(crystal * 0.45 + feather * 0.4 + veins * 0.15);
      const base = mix3([0.68, 0.83, 0.94], [0.96, 0.99, 1.0], frost);
      return {
        color: base,
        roughness: clamp01(0.16 + (1 - frost) * 0.34 + veins * 0.08),
        metallic: 0,
        height: clamp01(frost * 0.75 + veins * 0.25),
        ao: clamp01(0.86 + 0.14 * frost),
      };
    },
  },
];

export const MATERIAL_IDS = MATERIAL_SPECS.map((spec) => spec.id);
