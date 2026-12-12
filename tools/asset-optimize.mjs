// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, instance, meshopt, prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
let input;
let output;
let profile = "web";
let ktx2 = false;
let report;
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
    case "--report":
      report = args[++index];
      break;
    default:
      throw new Error(`Unknown option '${args[index]}'`);
  }
}
if (!input || !output) throw new Error("--input and --output are required.");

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

if (ktx2) {
  const textures = document.getRoot().listTextures();
  if (textures.length > 0) {
    try {
      await document.transform(textureCompress({ targetFormat: "ktx2", resize: [2048, 2048] }));
    } catch (error) {
      console.warn(`KTX2 compression skipped: ${error instanceof Error ? error.message : error}`);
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
};
if (report) {
  const reportPath = resolve(report);
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(payload, null, 2) + "\n");
}
console.log(JSON.stringify(payload));