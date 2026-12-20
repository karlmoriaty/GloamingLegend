// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const root = resolve(import.meta.dirname, "..");
const fixtures = resolve(root, "tests/blender-fixtures");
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
    outputRoot: "artifacts/m7-b/golden",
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
    outputRoot: "artifacts/m7-b/golden",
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
    outputRoot: "artifacts/m7-b/golden",
    verify: async (document, result) => {
      if (result.metrics?.materials !== 1) throw new Error("material-cleanup: expected 1 material");
      if (document.getRoot().listMaterials().length !== 1) {
        throw new Error("material-cleanup: output GLB still has duplicate materials");
      }
    },
  },
  {
    name: "lod-chain",
    input: "lod.glb",
    recipe: "lod-chain",
    params: { sceneType: "interior" },
    outputRoot: "artifacts/m7-c/golden",
    verify: async (_document, result) => {
      const levels = result.metrics?.lodLevels ?? [];
      if (levels.length !== 2) throw new Error("lod-chain: expected 2 levels for interior");
      if (!(levels[0].triangles > 0)) throw new Error("lod-chain: L0 has no triangles");
      if (levels[1].actualRatio > 0.55) throw new Error(`lod-chain: L1 ratio ${levels[1].actualRatio}`);
    },
  },
  {
    name: "uv-bake",
    input: "uv-bake.glb",
    recipe: "uv-bake",
    params: { resolution: 512 },
    outputRoot: "artifacts/m7-c/golden",
    verify: async (document, result) => {
      if (!result.metrics?.uvBaked) throw new Error("uv-bake: not baked");
      if (result.metrics?.bakeResolution !== 512) throw new Error("uv-bake: wrong resolution");
      if (!(result.metrics?.bakeMean > 0)) throw new Error("uv-bake: empty bake");
      if (document.getRoot().listTextures().length < 1) throw new Error("uv-bake: texture missing");
    },
  },
  {
    name: "collision-interior",
    input: "collision-interior.glb",
    recipe: "collision",
    params: { mode: "interior" },
    outputRoot: "artifacts/m7-e/golden",
    verify: async (document, result) => {
      if (!(result.metrics?.deviationMedian <= 0.05)) {
        throw new Error(`collision: deviation ${result.metrics?.deviationMedian} exceeds 0.05m`);
      }
      if (!(result.metrics?.collisionTriangles > 0)) throw new Error("collision: no triangles");
      const nodes = document.getRoot().listNodes();
      if (!nodes.some((node) => node.getName().endsWith("_col_convex"))) {
        throw new Error("collision: convex node missing");
      }
      if (!nodes.some((node) => node.getExtras()?.collision_type === "convex")) {
        throw new Error("collision: convex extras missing");
      }
    },
  },
  {
    name: "collision-map",
    input: "collision-map.glb",
    recipe: "collision",
    params: { mode: "map", chunkSize: 32 },
    outputRoot: "artifacts/m7-e/golden",
    verify: async (document, result) => {
      if (!(result.metrics?.maxChunkTriangles <= 20000)) {
        throw new Error(`collision-map: chunk ${result.metrics?.maxChunkTriangles} exceeds 20000`);
      }
      if (!(result.metrics?.collisionChunks >= 1)) throw new Error("collision-map: no chunks");
      const names = document.getRoot().listNodes().map((node) => node.getName());
      if (!names.some((name) => name.endsWith("_col_trimesh"))) {
        throw new Error("collision-map: trimesh node missing");
      }
      if (!names.some((name) => name.endsWith("_col_convex"))) {
        throw new Error("collision-map: convex node missing");
      }
    },
  },
  {
    name: "polycount",
    input: "lod.glb",
    recipe: "polycount",
    params: { targetTriangles: 1000 },
    outputRoot: "artifacts/m7-e/golden",
    verify: async (_document, result) => {
      if (!(result.metrics?.polycountError <= 0.10)) {
        throw new Error(`polycount: error ${result.metrics?.polycountError}`);
      }
      if (!(result.metrics?.polycountActual > 0)) throw new Error("polycount: no triangles");
    },
  },
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const report = [];
let failed = false;
for (const item of cases) {
  const directory = join(resolve(root, item.outputRoot ?? "artifacts/m7-b/golden"), item.name);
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
      { stdio: "pipe", timeout: 600_000 },
    );
    const result = JSON.parse(readFileSync(resultPath, "utf8"));
    if (result.status !== "ok") throw new Error(`${item.name}: ${result.error?.code} ${result.error?.message}`);
    const produced = result.outputs?.[0] ?? outputPath;
    const document = await io.read(produced);
    await item.verify(document, result);
    report.push({ name: item.name, status: "ok", metrics: result.metrics });
    console.log(`PASS ${item.name}: ${JSON.stringify(result.metrics)}`);
  } catch (error) {
    failed = true;
    report.push({ name: item.name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL ${item.name}: ${error instanceof Error ? error.message : error}`);
  }
}
mkdirSync(resolve(root, "artifacts/m7-c"), { recursive: true });
writeFileSync(resolve(root, "artifacts/m7-c/golden-report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.exit(failed ? 1 : 0);