// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { parsePly, parseSpz, SplatError } from "./splat-import.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const work = join(root, "artifacts/m12/splat-tests");
const baseProperties = [
  ["float", "x"], ["float", "y"], ["float", "z"],
  ["float", "f_dc_0"], ["float", "f_dc_1"], ["float", "f_dc_2"],
  ["float", "opacity"],
  ["float", "scale_0"], ["float", "scale_1"], ["float", "scale_2"],
  ["float", "rot_0"], ["float", "rot_1"], ["float", "rot_2"], ["float", "rot_3"],
];

function binaryPly(restCount) {
  const properties = [...baseProperties, ...Array.from({ length: restCount }, (_, index) => ["float", `f_rest_${index}`])];
  const header = [
    "ply",
    "format binary_little_endian 1.0",
    `element vertex 2`,
    ...properties.map(([type, name]) => `property ${type} ${name}`),
    "end_header",
    "",
  ].join("\n");
  const stride = properties.length * 4;
  const data = Buffer.alloc(stride * 2);
  const rows = [
    [1.5, -2.0, 0.25, 0.1, 0.2, 0.3, 0.9, -3.0, -2.5, -2.0, 1, 0, 0, 0],
    [-0.5, 4.0, 3.25, 0.4, 0.5, 0.6, -1.5, -4.0, -3.5, -3.0, 0, 1, 0, 0],
  ];
  rows.forEach((row, rowIndex) => {
    const values = [...row, ...Array.from({ length: restCount }, (_, index) => index * 0.01)];
    values.forEach((value, index) => data.writeFloatLE(value, rowIndex * stride + index * 4));
  });
  return Buffer.concat([Buffer.from(header, "utf8"), data]);
}

test("parses binary little-endian 3DGS PLY with SH degree 1", () => {
  const summary = parsePly(binaryPly(3));
  assert.equal(summary.format, "ply");
  assert.equal(summary.plyFormat, "binary_little_endian");
  assert.equal(summary.gaussianCount, 2);
  assert.equal(summary.shDegree, 1);
  assert.deepEqual(summary.bounds.min, [-0.5, -2, 0.25]);
  assert.deepEqual(summary.bounds.max, [1.5, 4, 3.25]);
  assert.deepEqual(summary.bounds.size, [2, 6, 3]);
  assert.equal(summary.opacity.mean, -0.3);
  assert.equal(summary.logScale.mean, -3);
  assert.deepEqual(summary.runtimeAttributes, { restCoefficients: 3, estimatedBytes: 136 });
});

test("parses ASCII PLY and rejects non-3DGS or truncated PLY", () => {
  const header = [
    "ply",
    "format ascii 1.0",
    "element vertex 1",
    ...baseProperties.map(([type, name]) => `property ${type} ${name}`),
    "end_header",
    "1 2 3 0.1 0.2 0.3 0.5 -1 -1 -1 1 0 0 0",
    "",
  ].join("\n");
  const summary = parsePly(Buffer.from(header, "utf8"));
  assert.equal(summary.shDegree, 0);
  assert.equal(summary.gaussianCount, 1);
  assert.deepEqual(summary.bounds.size, [0, 0, 0]);

  const missing = "ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n1\n";
  assert.throws(() => parsePly(Buffer.from(missing, "utf8")), (error) => error instanceof SplatError && error.code === "SPL1002" && /missing properties/.test(error.message));
  const truncated = binaryPly(0).subarray(0, 40);
  assert.throws(() => parsePly(truncated), (error) => error instanceof SplatError && error.code === "SPL1002");
});

test("parses gzip SPZ header and rejects corrupt input", () => {
  const raw = Buffer.alloc(24);
  raw.write("NGSP", 0, "ascii");
  raw.writeUInt32LE(3, 4);
  raw.writeUInt32LE(1200, 8);
  raw.writeUInt8(1, 12);
  raw.writeUInt8(12, 13);
  raw.writeUInt8(2, 14);
  raw.writeUInt8(0, 15);
  const summary = parseSpz(gzipSync(raw));
  assert.equal(summary.format, "spz");
  assert.equal(summary.spzVersion, 3);
  assert.equal(summary.gaussianCount, 1200);
  assert.equal(summary.shDegree, 1);
  assert.equal(summary.runtimeAttributes.estimatedBytes, 1200 * 4 * 17);
  assert.ok(summary.compressedBytes > 0);
  assert.equal(summary.uncompressedBytesGlobals, 24);
  assert.throws(() => parseSpz(Buffer.from("not gzip")), (error) => error instanceof SplatError && error.code === "SPL1002");
  const wrongMagic = Buffer.alloc(16);
  wrongMagic.write("NOPE", 0, "ascii");
  assert.throws(() => parseSpz(gzipSync(wrongMagic)), (error) => error instanceof SplatError && error.code === "SPL1002");
});

test("CLI prints summary JSON, writes output and reports SPL errors", () => {
  mkdirSync(work, { recursive: true });
  const plyPath = join(work, "sample.ply");
  const spzPath = join(work, "sample.spz");
  const outputPath = join(work, "out/summary.json");
  writeFileSync(plyPath, binaryPly(3));
  const raw = Buffer.alloc(16);
  raw.write("NGSP", 0, "ascii");
  raw.writeUInt32LE(2, 4);
  raw.writeUInt32LE(8, 8);
  writeFileSync(spzPath, gzipSync(raw));

  const ok = spawnSync(process.execPath, ["tools/splat-import.mjs", plyPath, "--json", "--output", outputPath], { cwd: root, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const parsed = JSON.parse(ok.stdout);
  assert.equal(parsed.gaussianCount, 2);
  assert.deepEqual(JSON.parse(readFileSync(outputPath, "utf8")), parsed);

  const spz = spawnSync(process.execPath, ["tools/splat-import.mjs", spzPath], { cwd: root, encoding: "utf8" });
  assert.equal(spz.status, 0, spz.stderr);
  assert.match(spz.stdout, /splat: ok format=spz version=2 gaussians=8/);

  const missing = spawnSync(process.execPath, ["tools/splat-import.mjs", join(work, "missing.ply")], { cwd: root, encoding: "utf8" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /SPL1001/);
  const wrongExtension = spawnSync(process.execPath, ["tools/splat-import.mjs", join(work, "sample.txt")], { cwd: root, encoding: "utf8" });
  assert.equal(wrongExtension.status, 1);
  assert.match(wrongExtension.stderr, /SPL1001/);
});
