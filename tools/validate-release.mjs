// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = packageJson.version;
const options = { package: `artifacts/release/gloaming-${version}-win-x64` };
for (let index = 2; index < process.argv.length; index += 1) {
  if (process.argv[index] === "--package") options.package = process.argv[++index];
  else throw new Error(`Unknown option '${process.argv[index]}'.`);
}

const stage = resolve(root, options.package);
const failures = [];
const required = [
  "cli/gloaming.exe",
  "viewer/index.html",
  "docs/guide/quickstart.md",
  "examples/hello-cube/hello.scene.json",
  "samples/InteriorScene/interior.scene.json",
  "templates/index.json",
  "LICENSE",
  "NOTICE",
  "AUTHORS",
  "README.md",
  "SHA256SUMS",
  "release-manifest.json",
];

if (!existsSync(stage)) {
  console.error(`Missing package directory '${stage}'. Run npm run package:release first.`);
  process.exit(1);
}
for (const file of required) {
  if (!existsSync(join(stage, file))) failures.push(`missing required file '${file}'`);
}

const manifestPath = join(stage, "release-manifest.json");
if (existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (manifest.version !== version) failures.push(`manifest version '${manifest.version}' != package '${version}'`);
    for (const field of ["commit", "buildTime", "dotnetSdk", "node", "blenderLts", "recipes", "cacheKeyAlgorithm"]) {
      if (manifest[field] === undefined) failures.push(`manifest missing '${field}'`);
    }
    if (!Array.isArray(manifest.recipes) || manifest.recipes.length !== 5) {
      failures.push("manifest recipes must list five entries");
    }
  } catch (error) {
    failures.push(`manifest is not valid JSON: ${error instanceof Error ? error.message : error}`);
  }
}

const sumsPath = join(stage, "SHA256SUMS");
if (existsSync(sumsPath)) {
  const listed = new Set();
  for (const line of readFileSync(sumsPath, "utf8").split(/\r?\n/)) {
    if (line.trim().length === 0) continue;
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match) {
      failures.push(`malformed SHA256SUMS line '${line}'`);
      continue;
    }
    const file = match[2];
    listed.add(file);
    const path = join(stage, file);
    if (!existsSync(path)) {
      failures.push(`SHA256SUMS lists missing file '${file}'`);
      continue;
    }
    const actual = createHash("sha256").update(readFileSync(path)).digest("hex");
    if (actual !== match[1]) failures.push(`SHA-256 mismatch for '${file}'`);
  }
  const walk = (directory, base = stage) => {
    const files = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) files.push(...walk(full, base));
      else files.push(relative(base, full).split(sep).join("/"));
    }
    return files;
  };
  const present = walk(stage).filter((file) => file !== "SHA256SUMS");
  for (const file of present) {
    if (!listed.has(file)) failures.push(`file not listed in SHA256SUMS: '${file}'`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}
console.log(`Release package verified: ${stage}`);
console.log(`Version: ${version}; required files present; SHA256SUMS consistent.`);