// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const cliFlag = process.argv.indexOf("--cli");
const cliPath = resolve(root, cliFlag > 0
  ? process.argv[cliFlag + 1]
  : "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll");
if (!existsSync(cliPath)) {
  console.error(`CLI not found: ${cliPath}`);
  process.exit(2);
}

const fixtures = resolve(root, "tests/blender-fixtures");
const base = resolve(root, "artifacts/m7-d/check");
const cache = join(base, "cache");
const library = join(base, "library");
rmSync(base, { recursive: true, force: true });
mkdirSync(base, { recursive: true });

const cases = [
  { name: "normalize", input: "normalize.glb", recipe: "normalize", params: {} },
  { name: "boolean", input: "boolean.glb", recipe: "boolean", params: { operation: "union", targets: ["BoxA", "BoxB"] } },
  { name: "material-cleanup", input: "material-cleanup.glb", recipe: "material-cleanup", params: {} },
];
const jobRelatives = [];
for (const item of cases) {
  const directory = join(base, item.name);
  mkdirSync(directory, { recursive: true });
  const output = join(directory, "out.glb").replaceAll("\\", "/");
  writeFileSync(join(directory, "job.json"), JSON.stringify({
    version: 1,
    id: `${item.name}-batch-check`,
    input: join(fixtures, item.input).replaceAll("\\", "/"),
    output,
    recipe: item.recipe,
    params: item.params,
  }));
  jobRelatives.push(`${item.name}/job.json`);
}
const batchPath = join(base, "batch.json");
writeFileSync(batchPath, JSON.stringify({ jobs: jobRelatives }, null, 2));

function run(args) {
  return execFileSync("dotnet", ["exec", cliPath, ...args], { cwd: root, stdio: "pipe" }).toString("utf8");
}

try {
  const report1 = join(base, "report1.json");
  const report2 = join(base, "report2.json");
  run(["blender", "batch", batchPath, "--cache-dir", cache, "--report", report1]);
  run(["blender", "batch", batchPath, "--cache-dir", cache, "--report", report2]);
  const report = JSON.parse(readFileSync(report2, "utf8"));
  if (report.failed !== 0) throw new Error(`batch failed: ${report.failed} jobs`);
  if (!(report.cacheHitRate >= 0.7)) throw new Error(`cache hit rate ${report.cacheHitRate} is below 0.70`);

  run(["asset", "import", join(fixtures, "boolean.glb"), "--library", library]);
  const manifestPath = join(library, "assets.json");
  const assetId = JSON.parse(readFileSync(manifestPath, "utf8")).assets[0].id;
  run([
    "asset", "variant", "add", assetId,
    "--file", join(base, "boolean", "out.glb"),
    "--profile", "lod0",
    "--library", library,
  ]);
  const variant = JSON.parse(readFileSync(manifestPath, "utf8")).assets[0].variants?.[0];
  if (variant?.profile !== "lod0") throw new Error("variant registration did not persist lod0");

  const summary = {
    total: report.total,
    cacheHits: report.cacheHits,
    cacheHitRate: report.cacheHitRate,
    retried: report.retried,
    variant: variant.profile,
  };
  writeFileSync(join(base, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`Batch cache check passed: ${JSON.stringify(summary)}`);
} catch (error) {
  console.error(`Batch cache check failed: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}