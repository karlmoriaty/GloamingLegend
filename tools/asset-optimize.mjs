// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, instance, meshopt, prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SUPPORTED_TEXTURE_FORMATS = new Set(["jpeg", "png", "webp", "avif"]);

const args = process.argv.slice(2);
let input;
let output;
let profile = "web";
let ktx2 = false;
let report;
let textureMax;
let textureFormat;
for (let index = 0; index < args.length; index += 1) {
  switch (args[index]) {
    case "--input":
      input = args[++index];
      break;
    case "--output":
      output = args[++index];
      break;
    case "--profile":
      profile = args[++index];
      break;
    case "--ktx2":
      ktx2 = true;
      break;
    case "--texture-max":
      textureMax = Number(args[++index]);
      break;
    case "--texture-format":
      textureFormat = args[++index];
      break;
    case "--report":
      report = args[++index];
      break;
    default:
      throw new Error(`Unknown option '${args[index]}'`);
  }
}
if (!input || !output) throw new Error("--input and --output are required.");
if (textureMax !== undefined && (!Number.isInteger(textureMax) || textureMax <= 0)) {
  throw new Error("--texture-max requires a positive integer.");
}
if (textureFormat !== undefined && !SUPPORTED_TEXTURE_FORMATS.has(textureFormat)) {
  throw new Error(`--texture-format must be one of ${[...SUPPORTED_TEXTURE_FORMATS].join(", ")}.`);
}

const inputPath = resolve(input);
const outputPath = resolve(output);
mkdirSync(dirname(outputPath), { recursive: true });
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const document = await io.read(inputPath);
await document.transform(
  dedup(),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  instance(),
);

let textureCompression;
if (ktx2) {
  console.warn("KTX2 is not supported by @gltf-transform/functions textureCompress; --ktx2 degraded.");
}
if (textureMax !== undefined || textureFormat !== undefined) {
  const targetFormat = textureFormat ?? "webp";
  const textures = document.getRoot().listTextures();
  if (textures.length === 0) {
    textureCompression = { applied: false, targetFormat, maxSize: textureMax ?? null, reason: "no textures" };
  } else {
    try {
      const { default: sharp } = await import("sharp");
      const options = { encoder: sharp, targetFormat };
      if (textureMax !== undefined) options.resize = [textureMax, textureMax];
      await document.transform(textureCompress(options));
      textureCompression = { applied: true, targetFormat, maxSize: textureMax ?? null };
    } catch (error) {
      console.warn(`Texture compression skipped: ${error instanceof Error ? error.message : error}`);
      textureCompression = {
        applied: false,
        targetFormat,
        maxSize: textureMax ?? null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
await io.write(outputPath, document);

const before = statSync(inputPath).size;
const after = statSync(outputPath).size;
const ratio = before === 0 ? 0 : after / before;
const payload = {
  profile,
  input: inputPath,
  output: outputPath,
  beforeBytes: before,
  afterBytes: after,
  ratio: Number(ratio.toFixed(4)),
  reductionPercent: Number(((1 - ratio) * 100).toFixed(2)),
  ktx2,
  textureCompression: textureCompression ?? null,
};
if (report) {
  const reportPath = resolve(report);
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(payload, null, 2) + "\n");
}
console.log(JSON.stringify(payload));