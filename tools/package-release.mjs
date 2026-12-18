// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const options = { output: "artifacts/release", skipPublish: false, noZip: false };
for (let index = 2; index < process.argv.length; index += 1) {
  const key = process.argv[index];
  switch (key) {
    case "--output": options.output = process.argv[++index]; break;
    case "--skip-publish": options.skipPublish = true; break;
    case "--no-zip": options.noZip = true; break;
    default: throw new Error(`Unknown option '${key}'.`);
  }
}

const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = packageJson.version;
const stageName = `gloaming-${version}-win-x64`;
const outputRoot = resolve(root, options.output);
const stage = join(outputRoot, stageName);
const zipPath = join(outputRoot, `${stageName}.zip`);
const cliProject = join(root, "src", "GloamingLegend.Cli", "GloamingLegend.Cli.csproj");

function run(command, args, cwd = root) {
  return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function copyTree(source, destination, options = {}) {
  if (!existsSync(source)) throw new Error(`Missing source '${source}'.`);
  const skip = new Set(options.skip ?? []);
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) copyTree(from, to, options);
    else copyFileSync(from, to);
  }
}

function walkFiles(directory, base = directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full, base));
    else files.push(relative(base, full).split(sep).join("/"));
  }
  return files.sort();
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

rmSync(stage, { recursive: true, force: true });
rmSync(zipPath, { force: true });
mkdirSync(stage, { recursive: true });

if (options.skipPublish) {
  copyTree(join(root, "src", "GloamingLegend.Cli", "bin", "Release", "net10.0"), join(stage, "cli"));
} else {
  run("dotnet", ["publish", cliProject, "-c", "Release", "-r", "win-x64", "--self-contained", "true",
    "-o", join(stage, "cli")]);
}

copyTree(join(root, "apps", "interior-viewer", "dist"), join(stage, "viewer"));
copyTree(join(root, "docs"), join(stage, "docs"));
copyTree(join(root, "examples"), join(stage, "examples"));
copyTree(join(root, "samples"), join(stage, "samples"), { skip: ["bin", "obj", ".gloaming"] });
copyTree(join(root, "templates"), join(stage, "templates"));
for (const file of ["LICENSE", "NOTICE", "AUTHORS", "README.md", "CONTRIBUTING.md"]) {
  copyFileSync(join(root, file), join(stage, file));
}

const manifest = {
  name: "GloamingLegend",
  version,
  commit: run("git", ["rev-parse", "HEAD"]),
  buildTime: new Date().toISOString(),
  dotnetSdk: run("dotnet", ["--version"]),
  node: process.version,
  blenderLts: "4.5.10",
  recipes: ["normalize", "boolean", "material-cleanup", "lod", "uv-bake"],
  cacheKeyAlgorithm: "recipe+recipeVersion+inputSha256+paramsJson/v1",
};
writeFileSync(join(stage, "release-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const files = walkFiles(stage).filter((file) => file !== "SHA256SUMS");
const lines = files.map((file) => `${sha256(join(stage, file))}  ${file}`);
writeFileSync(join(stage, "SHA256SUMS"), `${lines.join("\n")}\n`);

if (!options.noZip) {
  const command = `Compress-Archive -Path '${stage}' -DestinationPath '${zipPath}' -Force`;
  execFileSync("powershell", ["-NoProfile", "-Command", command], { stdio: ["ignore", "pipe", "pipe"] });
}

console.log(`Release package: ${stage}`);
console.log(`Version: ${version}`);
console.log(`Files: ${files.length}`);
if (!options.noZip) console.log(`Zip: ${zipPath}`);