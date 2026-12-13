// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const root = resolve(import.meta.dirname, "..");
const fixtures = resolve(root, "tests/blender-fixtures");
const outputRoot = resolve(root, "artifacts/m7-b/golden");
const worker = resolve(root, "tools/blender-worker.py");

function findBlender() {
  if (process.env.GLOAMING_BLENDER) return process.env.GLOAMING_BLENDER;
  if (process.platform !== "win32") return null;
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const base = join(programFiles, "Blender Foundation");
  if (!existsSync(base)) return null;
  const candidates = [join(base, "Blender 4.5", "blender.exe"), join(base, "Blender 4.5.10", "blender.exe")];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const blender = findBlender();
if (!blender) {
  console.error("BL7003 Blender was not found. Set GLOAMING_BLENDER to blender.exe.");
  process.exit(2);
}

const cases = [
  {
    name: "normalize",
    input: "normalize.glb",
    recipe: "normalize",
    params: {},
    verify: async (document, result) => {
      if (result.metrics?.materials !== 2) throw new Error("normalize: expected 2 materials");
      const names = [...document.getRoot().listNodes(), ...document.getRoot().listMaterials()]
        .map((item) => item.getName())
        .filter(Boolean);
      const invalid = names.filter((name) => !/^[a-z0-9_]+$/.test(name));
      if (invalid.length > 0) throw new Error(`normalize: names are not snake_case: ${invalid.join(", ")}`);
    },
  },
  {
    name: "boolean",
    input: "boolean.glb",
    recipe: "boolean",
    params: { operation: "union", targets: ["BoxA", "BoxB"] },
    verify: async (_document, result) => {
      if (result.metrics?.nonManifold !== 0) throw new Error("boolean: result is non-manifold");
      if (!(result.metrics?.triangles > 0)) throw new Error("boolean: no triangles produced");
    },
  },
  {
    name: "material-cleanup",
    input: "material-cleanup.glb",
    recipe: "material-cleanup",
    params: {},
    verify: async (document, result) => {
      if (result.metrics?.materials !== 1) throw new Error("material-cleanup: expected 1 material");
      if (document.getRoot().listMaterials().length !== 1) {
        throw new Error("material-cleanup: output GLB still has duplicate materials");
      }
    },
  },
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const report = [];
let failed = false;
for (const item of cases) {
  const directory = join(outputRoot, item.name);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const jobPath = join(directory, "job.json");
  const resultPath = join(directory, "job.result.json");
  const outputPath = join(directory, "out.glb");
  writeFileSync(
    jobPath,
    JSON.stringify({
      version: 1,
      id: `${item.name}-golden`,
      input: join(fixtures, item.input).replaceAll("\\", "/"),
      output: outputPath.replaceAll("\\", "/"),
      recipe: item.recipe,
      params: item.params,
    }),
  );
  try {
    execFileSync(
      blender,
      ["--background", "--factory-startup", "--python", worker, "--", "--job", jobPath, "--result", resultPath],
      { stdio: "pipe", timeout: 300_000 },
    );
    const result = JSON.parse(readFileSync(resultPath, "utf8"));
    if (result.status !== "ok") throw new Error(`${item.name}: ${result.error?.code} ${result.error?.message}`);
    const document = await io.read(outputPath);
    await item.verify(document, result);
    report.push({ name: item.name, status: "ok", metrics: result.metrics });
    console.log(`PASS ${item.name}: ${JSON.stringify(result.metrics)}`);
  } catch (error) {
    failed = true;
    report.push({ name: item.name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL ${item.name}: ${error instanceof Error ? error.message : error}`);
  }
}
mkdirSync(outputRoot, { recursive: true });
writeFileSync(join(outputRoot, "golden-report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.exit(failed ? 1 : 0);