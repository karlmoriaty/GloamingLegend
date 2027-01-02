// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Project-original procedural PBR texture generator (no external repositories, images or shader sources).
// Produces deterministic, tileable albedo/normal/roughness/metallic/ao/height PNG sets with Node built-ins only.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { decodePng } from "./lib/png-compare.mjs";
import { MATERIAL_IDS, MATERIAL_SPECS } from "./lib/pbr-materials.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_OUT = join(ROOT, "apps/interior-viewer/public/assets/materials");
export const DEFAULT_SIZE = 256;
export const MAP_NAMES = ["albedo", "normal", "orm", "roughness", "metallic", "ao", "height"];
export const MAP_CHANNELS = { albedo: 3, normal: 3, orm: 3, roughness: 1, metallic: 1, ao: 1, height: 1 };
export const RUNTIME_MAPS_PER_MATERIAL = 3;
export const PBR_BUDGET_PROFILES = {
  mobile: { maxResolution: 128, maxMaterials: 8, maxFileBytes: 2_500_000, maxGpuBytes: 6_000_000 },
  desktop: { maxResolution: 256, maxMaterials: 20, maxFileBytes: 6_000_000, maxGpuBytes: 16_000_000 },
  cinematic: { maxResolution: 512, maxMaterials: 32, maxFileBytes: 16_000_000, maxGpuBytes: 64_000_000 },
};
export { MATERIAL_IDS, MATERIAL_SPECS };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/** Encodes 8-bit grayscale (1 channel) or RGB (3 channels) pixels as a non-interlaced PNG. */
export function encodePng(width, height, channels, data) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("PNG dimensions must be positive integers.");
  }
  if (channels !== 1 && channels !== 3) throw new Error("PNG encoder supports 1 or 3 channels.");
  if (data.length !== width * height * channels) throw new Error("PNG pixel buffer size does not match dimensions.");
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1);
    raw[rowOffset] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, rowOffset + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

function getSpec(id) {
  const spec = MATERIAL_SPECS.find((entry) => entry.id === id);
  if (!spec) throw new Error(`Unknown procedural material '${id}'.`);
  return spec;
}

/**
 * Generates raw pixel buffers for one material. Returns maps keyed by MAP_NAMES; each entry has
 * `{ width, height, channels, data }` with 3 channels for albedo/normal and 1 channel for data maps.
 */
export function generateMaterial(id, size = DEFAULT_SIZE) {
  if (!Number.isInteger(size) || size < 32 || size > 1024) throw new Error("Texture size must be an integer in 32..1024.");
  const spec = getSpec(id);
  const count = size * size;
  const albedo = Buffer.alloc(count * 3);
  const roughness = Buffer.alloc(count);
  const metallic = Buffer.alloc(count);
  const ao = Buffer.alloc(count);
  const height = Buffer.alloc(count);
  const heights = new Float32Array(count);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const sample = spec.sample((x + 0.5) / size, (y + 0.5) / size);
      albedo[index * 3] = Math.round(clamp01(sample.color[0]) * 255);
      albedo[index * 3 + 1] = Math.round(clamp01(sample.color[1]) * 255);
      albedo[index * 3 + 2] = Math.round(clamp01(sample.color[2]) * 255);
      roughness[index] = Math.round(clamp01(sample.roughness) * 255);
      metallic[index] = Math.round(clamp01(sample.metallic) * 255);
      ao[index] = Math.round(clamp01(sample.ao) * 255);
      height[index] = Math.round(clamp01(sample.height) * 255);
      heights[index] = clamp01(sample.height);
    }
  }
  const normal = Buffer.alloc(count * 3);
  const strength = spec.normalStrength ?? 4;
  for (let y = 0; y < size; y += 1) {
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x += 1) {
      const left = (x - 1 + size) % size;
      const right = (x + 1) % size;
      const dx = (heights[y * size + right] - heights[y * size + left]) * strength;
      const dy = (heights[down + x] - heights[up + x]) * strength;
      const inv = 1 / Math.hypot(-dx, dy, 1);
      const index = y * size + x;
      normal[index * 3] = Math.round(clamp01((-dx * inv) * 0.5 + 0.5) * 255);
      normal[index * 3 + 1] = Math.round(clamp01((dy * inv) * 0.5 + 0.5) * 255);
      normal[index * 3 + 2] = Math.round(clamp01(inv * 0.5 + 0.5) * 255);
    }
  }
  // ORM packing for runtime efficiency: R = AO, G = roughness, B = metallic (glTF convention;
  // three.js aoMap/roughnessMap/metalnessMap read R/G/B respectively, so one texture serves all three).
  const orm = Buffer.alloc(count * 3);
  for (let index = 0; index < count; index += 1) {
    orm[index * 3] = ao[index];
    orm[index * 3 + 1] = roughness[index];
    orm[index * 3 + 2] = metallic[index];
  }
  const map = (channels, data) => ({ width: size, height: size, channels, data });
  return {
    id,
    title: spec.title,
    maps: {
      albedo: map(3, albedo),
      normal: map(3, normal),
      orm: map(3, orm),
      roughness: map(1, roughness),
      metallic: map(1, metallic),
      ao: map(1, ao),
      height: map(1, height),
    },
  };
}

export function materialPixelHash(material) {
  const hash = createHash("sha256");
  for (const name of MAP_NAMES) {
    const entry = material.maps[name];
    hash.update(name);
    hash.update(entry.data);
  }
  return hash.digest("hex");
}

export function buildManifest(size = DEFAULT_SIZE) {
  const materials = MATERIAL_SPECS.map((spec) => {
    const generated = generateMaterial(spec.id, size);
    return { id: spec.id, title: spec.title, maps: MAP_NAMES, pixelHash: materialPixelHash(generated) };
  });
  return {
    version: 1,
    generator: "tools/pbr-texture-gen.mjs",
    origin: "procedural-original",
    license: "Apache-2.0",
    resolution: size,
    tileable: true,
    maps: MAP_NAMES,
    materials,
  };
}

/** Writes (or with `check`, verifies decoded pixels of) every PNG and manifest under `outDir`. */
export function generateToDirectory(outDir, options = {}) {
  const size = options.size ?? DEFAULT_SIZE;
  const check = options.check === true;
  let totalBytes = 0;
  for (const spec of MATERIAL_SPECS) {
    const generated = generateMaterial(spec.id, size);
    for (const name of MAP_NAMES) {
      const entry = generated.maps[name];
      const file = join(outDir, spec.id, `${name}.png`);
      if (check) {
        if (!existsSync(file)) throw new Error(`Missing texture '${file}'.`);
        const existing = decodePng(readFileSync(file));
        if (existing.width !== size || existing.height !== size || existing.channels !== entry.channels
          || Buffer.compare(Buffer.from(existing.data), entry.data) !== 0) {
          throw new Error(`Texture '${file}' is stale or corrupted; rerun tools/pbr-texture-gen.mjs.`);
        }
        totalBytes += readFileSync(file).length;
      } else {
        mkdirSync(dirname(file), { recursive: true });
        const encoded = encodePng(size, size, entry.channels, entry.data);
        writeFileSync(file, encoded);
        totalBytes += encoded.length;
      }
    }
  }
  const manifest = `${JSON.stringify(buildManifest(size), null, 2)}\n`;
  const manifestPath = join(outDir, "manifest.json");
  if (check) {
    if (!existsSync(manifestPath) || readFileSync(manifestPath, "utf8") !== manifest) {
      throw new Error("Material manifest is stale; rerun tools/pbr-texture-gen.mjs.");
    }
    totalBytes += Buffer.byteLength(manifest);
  } else {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(manifestPath, manifest);
    totalBytes += Buffer.byteLength(manifest);
  }
  return {
    mode: check ? "check" : "write",
    materials: MATERIAL_IDS.length,
    maps: MATERIAL_IDS.length * MAP_NAMES.length,
    resolution: size,
    bytes: totalBytes,
    gpuBytes: MATERIAL_IDS.length * RUNTIME_MAPS_PER_MATERIAL * size * size * 4,
  };
}

/** Evaluates generated PBR library size against a named budget profile. */
export function evaluatePbrBudget(summary, profileId) {
  const profile = PBR_BUDGET_PROFILES[profileId];
  if (!profile) throw new Error(`Unknown PBR budget profile '${profileId}'.`);
  const checks = [
    { name: "resolution", actual: summary.resolution, limit: profile.maxResolution, ok: summary.resolution <= profile.maxResolution },
    { name: "materials", actual: summary.materials, limit: profile.maxMaterials, ok: summary.materials <= profile.maxMaterials },
    { name: "fileBytes", actual: summary.bytes, limit: profile.maxFileBytes, ok: summary.bytes <= profile.maxFileBytes },
    { name: "gpuBytes", actual: summary.gpuBytes, limit: profile.maxGpuBytes, ok: summary.gpuBytes <= profile.maxGpuBytes },
  ];
  return { profile: profileId, status: checks.every((check) => check.ok) ? "ok" : "fail", checks };
}

function main(argv) {
  const args = argv.slice(2);
  let outDir = DEFAULT_OUT;
  let size = DEFAULT_SIZE;
  let check = false;
  let budgetProfile = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--check") check = true;
    else if (arg === "--out") {
      if (index + 1 >= args.length) throw new Error("--out requires a directory.");
      outDir = resolve(args[++index]);
    } else if (arg === "--size") {
      if (index + 1 >= args.length) throw new Error("--size requires an integer resolution.");
      size = Number(args[++index]);
      if (!Number.isInteger(size)) throw new Error("--size must be an integer.");
    } else if (arg === "--budget-profile") {
      if (index + 1 >= args.length) throw new Error("--budget-profile requires mobile|desktop|cinematic.");
      budgetProfile = args[++index];
    } else {
      throw new Error(`Unknown option '${arg}'.`);
    }
  }
  const summary = generateToDirectory(outDir, { size, check });
  let budget = null;
  if (budgetProfile) {
    budget = evaluatePbrBudget(summary, budgetProfile);
    if (budget.status !== "ok") {
      const failures = budget.checks.filter((item) => !item.ok).map((item) => `${item.name} ${item.actual}>${item.limit}`).join(", ");
      process.stderr.write(`PBRT1002: PBR budget '${budgetProfile}' exceeded: ${failures}\n`);
      process.exitCode = 1;
      return;
    }
  }
  process.stdout.write(
    `pbr-textures: ok mode=${summary.mode} materials=${summary.materials} maps=${summary.maps} resolution=${summary.resolution} bytes=${summary.bytes} gpuBytes=${summary.gpuBytes}${budget ? ` budget=${budget.profile}:ok` : ""}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv);
  } catch (error) {
    process.stderr.write(`PBRT1001: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
