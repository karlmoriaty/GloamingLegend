// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { listTextureSlots } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SUPPORTED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const args = process.argv.slice(2);
let input;
let report;
let maxSize = 4096;
for (let index = 0; index < args.length; index += 1) {
  switch (args[index]) {
    case "--input":
      input = args[++index];
      break;
    case "--report":
      report = args[++index];
      break;
    case "--max-size":
      maxSize = Number(args[++index]);
      break;
    default:
      throw new Error(`Unknown option '${args[index]}'`);
  }
}
if (!input) throw new Error("--input is required.");
if (!Number.isInteger(maxSize) || maxSize <= 0) throw new Error("--max-size requires a positive integer.");

const inputPath = resolve(input);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const document = await io.read(inputPath);
const root = document.getRoot();
const textures = root.listTextures();

const entries = textures.map((texture, index) => {
  const image = texture.getImage();
  const size = texture.getSize();
  const mimeType = texture.getMimeType() ?? "";
  const bytes = image?.byteLength ?? 0;
  const sha256 = image ? createHash("sha256").update(image).digest("hex") : "";
  return {
    index,
    name: texture.getName() || `texture-${index}`,
    mimeType,
    width: size?.[0] ?? 0,
    height: size?.[1] ?? 0,
    bytes,
    sha256,
    slots: listTextureSlots(texture),
  };
});

const warnings = [];
for (const entry of entries) {
  if (entry.width >= maxSize || entry.height >= maxSize) {
    warnings.push({
      code: "GL8001",
      message: `Texture '${entry.name}' is ${entry.width}x${entry.height}, at or above the ${maxSize}px limit.`,
      texture: entry.index,
    });
  }
  if (!SUPPORTED_MIME_TYPES.has(entry.mimeType)) {
    warnings.push({
      code: "GL8003",
      message: `Texture '${entry.name}' uses unsupported mime type '${entry.mimeType || "unknown"}'.`,
      texture: entry.index,
    });
  }
}

const groups = new Map();
for (const entry of entries) {
  if (!entry.sha256) continue;
  const group = groups.get(entry.sha256) ?? [];
  group.push(entry);
  groups.set(entry.sha256, group);
}
const duplicateGroups = [];
for (const [sha256, group] of groups) {
  if (group.length < 2) continue;
  const reclaimableBytes = group[0].bytes * (group.length - 1);
  duplicateGroups.push({
    sha256,
    textures: group.map((entry) => entry.index),
    count: group.length,
    reclaimableBytes,
  });
  warnings.push({
    code: "GL8002",
    message: `Duplicate texture group '${sha256.slice(0, 12)}' appears ${group.length} times; ` +
      `${reclaimableBytes} bytes reclaimable.`,
    texture: group[0].index,
  });
}

const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
const uniqueBytes = entries.reduce((sum, entry) => sum + (entry.sha256 ? entry.bytes : 0), 0) -
  duplicateGroups.reduce((sum, group) => sum + group.reclaimableBytes, 0);
const payload = {
  input: inputPath,
  maxSize,
  textures: entries,
  duplicateGroups,
  warnings,
  summary: {
    count: entries.length,
    totalBytes,
    uniqueBytes,
    duplicateGroups: duplicateGroups.length,
    warningCount: warnings.length,
  },
};

if (report) {
  const reportPath = resolve(report);
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(payload, null, 2)}\n`);
}
console.log(JSON.stringify(payload));
