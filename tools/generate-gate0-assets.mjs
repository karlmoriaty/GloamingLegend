// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Generates deterministic Gate 0 PBR textures (albedo / normal / ORM) and an equirect HDRI sky for the Kyoto Lane v2 sample.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, "apps/interior-viewer/public/assets/gate0");
const mappingFile = resolve(root, "apps/interior-viewer/src/generatedAssets.ts");
const SIZE = 256;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm(x, y, seed, octaves = 4) {
  let total = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  for (let octave = 0; octave < octaves; octave++) {
    total += valueNoise(x * frequency, y * frequency, seed + octave * 101) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return total / norm;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index++) {
    crc ^= buffer[index];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    rgb.copy(raw, row + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function heightField(pattern, seed) {
  const size = SIZE;
  const heights = new Float32Array(size * size);
  const rand = mulberry32(seed);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let value;
      switch (pattern) {
        case "speckle": {
          const base = fbm(u * 14, v * 14, seed, 3);
          const grit = rand() < 0.08 ? 0.22 : 0;
          value = base * 0.8 + grit;
          break;
        }
        case "stone": {
          const blocks = Math.floor(v * 6);
          const offset = (blocks % 2) * 0.5;
          const seamU = Math.abs(((u * 4 + offset) % 1) - 0.5);
          const seamV = Math.abs((v * 6) % 1 - 0.5);
          const seam = Math.min(seamU, seamV) < 0.04 ? 0.45 : 1;
          value = (0.35 + fbm(u * 9, v * 9, seed, 4) * 0.65) * seam;
          break;
        }
        case "roof": {
          const rows = v * 10;
          const row = Math.floor(rows);
          const ridge = 0.5 + 0.35 * Math.sin((rows - row) * Math.PI) + 0.15 * Math.sin((u * 12 + (row % 2) * 0.5) * Math.PI * 2);
          value = clamp01(ridge * 0.85 + fbm(u * 18, v * 18, seed, 3) * 0.15);
          break;
        }
        case "plaster":
          value = 0.4 + fbm(u * 22, v * 22, seed, 4) * 0.45 + fbm(u * 4, v * 4, seed + 7, 2) * 0.15;
          break;
        case "wood": {
          const warp = fbm(u * 3, v * 2, seed, 2) * 2.4;
          const grain = 0.5 + 0.5 * Math.sin((u * 22 + warp) * Math.PI * 2);
          const knot = Math.sin(v * 14 + fbm(u * 6, v * 6, seed + 3, 2) * 5) * 0.12;
          value = clamp01(0.35 + grain * 0.4 + knot + fbm(u * 30, v * 4, seed, 2) * 0.2);
          break;
        }
        case "brushed": {
          const lines = 0.5 + 0.5 * Math.sin(v * 180 + fbm(u * 4, v * 12, seed, 2) * 6);
          value = clamp01(0.4 + lines * 0.25 + fbm(u * 16, v * 40, seed, 3) * 0.25);
          break;
        }
        case "foliage":
        default: {
          const blotch = fbm(u * 8, v * 8, seed, 3);
          const leaf = valueNoise(u * 26, v * 26, seed + 5);
          value = clamp01(blotch * 0.65 + leaf * 0.45);
          break;
        }
      }
      heights[y * size + x] = clamp01(value);
    }
  }
  return heights;
}

function writeFamilyTextures(family) {
  const heights = heightField(family.pattern, family.seed);
  const albedo = Buffer.alloc(SIZE * SIZE * 3);
  const normal = Buffer.alloc(SIZE * SIZE * 3);
  const orm = Buffer.alloc(SIZE * SIZE * 3);
  const at = (x, y) => heights[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const index = (y * SIZE + x) * 3;
      const height = at(x, y);
      const grain = hash2(x, y, family.seed + 999) - 0.5;
      const albedoValue = clamp01(family.base - family.variation * 0.5 + family.variation * height + grain * 0.03);
      const byte = Math.round(albedoValue * 255);
      albedo[index] = byte;
      albedo[index + 1] = byte;
      albedo[index + 2] = byte;

      const dx = (at(x + 1, y) - at(x - 1, y)) * family.normalStrength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * family.normalStrength;
      const length = Math.hypot(dx, dy, 1);
      normal[index] = Math.round(((-dx / length) * 0.5 + 0.5) * 255);
      normal[index + 1] = Math.round(((-dy / length) * 0.5 + 0.5) * 255);
      normal[index + 2] = Math.round(((1 / length) * 0.5 + 0.5) * 255);

      orm[index] = Math.round(clamp01(0.78 + (1 - height) * 0.22) * 255);
      orm[index + 1] = Math.round(clamp01(family.roughness + (height - 0.5) * 0.18) * 255);
      orm[index + 2] = Math.round(clamp01(family.metallic + (height - 0.5) * 0.06) * 255);
    }
  }
  writeFileSync(resolve(outputDir, `${family.id}-albedo.png`), encodePng(SIZE, SIZE, albedo));
  writeFileSync(resolve(outputDir, `${family.id}-normal.png`), encodePng(SIZE, SIZE, normal));
  writeFileSync(resolve(outputDir, `${family.id}-orm.png`), encodePng(SIZE, SIZE, orm));
}

function writeSkyHdri() {
  const width = 256;
  const height = 128;
  const header = Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 128 +X 256\n", "ascii");
  const pixels = Buffer.alloc(width * height * 4);
  const sunAzimuth = 2.15;
  const sunElevation = 0.22;
  const sunDirection = [
    Math.cos(sunElevation) * Math.cos(sunAzimuth),
    Math.sin(sunElevation),
    Math.cos(sunElevation) * Math.sin(sunAzimuth),
  ];
  for (let y = 0; y < height; y++) {
    const theta = ((y + 0.5) / height) * Math.PI;
    const elevation = Math.cos(theta);
    const ring = Math.sin(theta);
    for (let x = 0; x < width; x++) {
      const phi = ((x + 0.5) / width) * Math.PI * 2;
      const dir = [ring * Math.cos(phi), elevation, ring * Math.sin(phi)];
      const up = clamp01(elevation);
      const horizonBlend = Math.exp(-Math.abs(elevation) * 7);
      let r = 0.05 + up * 0.32 + horizonBlend * 0.95;
      let g = 0.08 + up * 0.48 + horizonBlend * 0.62;
      let b = 0.16 + up * 0.85 + horizonBlend * 0.36;
      if (elevation < 0) {
        const ground = clamp01(-elevation);
        r = 0.16 * (1 - ground * 0.6) + 0.02;
        g = 0.13 * (1 - ground * 0.6) + 0.02;
        b = 0.11 * (1 - ground * 0.6) + 0.025;
      }
      const sunDot = Math.max(0, dir[0] * sunDirection[0] + dir[1] * sunDirection[1] + dir[2] * sunDirection[2]);
      const sunGlow = Math.pow(sunDot, 48) * 4.5 + Math.pow(sunDot, 6) * 0.55;
      r += sunGlow * 1.0;
      g += sunGlow * 0.72;
      b += sunGlow * 0.42;
      const maximum = Math.max(r, g, b);
      const offset = (y * width + x) * 4;
      if (maximum < 1e-32) {
        pixels[offset] = 0;
        pixels[offset + 1] = 0;
        pixels[offset + 2] = 0;
        pixels[offset + 3] = 0;
      } else {
        const exponent = Math.floor(Math.log2(maximum)) + 1;
        const scale = (256 / Math.pow(2, exponent)) * 0.999;
        pixels[offset] = Math.min(255, Math.floor(r * scale));
        pixels[offset + 1] = Math.min(255, Math.floor(g * scale));
        pixels[offset + 2] = Math.min(255, Math.floor(b * scale));
        pixels[offset + 3] = exponent + 128;
      }
    }
  }
  writeFileSync(resolve(outputDir, "sky.hdr"), Buffer.concat([header, pixels]));
}

const families = [
  { id: "asphalt", pattern: "speckle", seed: 11, base: 0.86, variation: 0.22, normalStrength: 1.4, roughness: 0.88, metallic: 0.0 },
  { id: "stone", pattern: "stone", seed: 23, base: 0.92, variation: 0.16, normalStrength: 2.2, roughness: 0.9, metallic: 0.0 },
  { id: "roof", pattern: "roof", seed: 37, base: 0.88, variation: 0.18, normalStrength: 2.6, roughness: 0.55, metallic: 0.06 },
  { id: "plaster", pattern: "plaster", seed: 41, base: 0.95, variation: 0.08, normalStrength: 0.9, roughness: 0.86, metallic: 0.0 },
  { id: "wood", pattern: "wood", seed: 53, base: 0.9, variation: 0.2, normalStrength: 1.8, roughness: 0.7, metallic: 0.0 },
  { id: "metal", pattern: "brushed", seed: 61, base: 0.92, variation: 0.1, normalStrength: 1.2, roughness: 0.5, metallic: 0.9 },
  { id: "foliage", pattern: "foliage", seed: 71, base: 0.86, variation: 0.24, normalStrength: 2.0, roughness: 0.82, metallic: 0.0 },
];

mkdirSync(outputDir, { recursive: true });
const mapping = {};
for (const family of families) {
  writeFamilyTextures(family);
  for (const kind of ["albedo", "normal", "orm"]) {
    mapping[`gate0-${family.id}-${kind}`] = `assets/gate0/${family.id}-${kind}.png`;
  }
}
writeSkyHdri();
mapping["gate0-sky-hdri"] = "assets/gate0/sky.hdr";

const mappingEntries = Object.entries(mapping)
  .map(([id, url]) => `  "${id}": "${url}",`)
  .join("\n");
writeFileSync(
  mappingFile,
  `// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>\n// SPDX-License-Identifier: Apache-2.0\n// Generated by tools/generate-gate0-assets.mjs. Do not edit by hand.\nexport const SCENE_ASSET_URLS: Record<string, string> = {\n${mappingEntries}\n};\n`,
);
console.log(`Generated ${Object.keys(mapping).length} Gate 0 assets in ${outputDir}`);
