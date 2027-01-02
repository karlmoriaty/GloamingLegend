// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Gate 0 automated evidence for the Kyoto Lane v2 sample: static texture coverage, deterministic GLB, browser render stats & screenshot.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { compareScreenshots, decodePng } from "./lib/png-compare.mjs";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scenePath = resolve(root, "samples/KyotoLaneV2/kyoto-v2.scene.json");
const assetsRoot = resolve(root, "apps/interior-viewer/public");
const mappingFile = resolve(root, "apps/interior-viewer/src/generatedAssets.ts");
const glbPath = resolve(root, "artifacts/m11-gate0/a.glb");
const outDir = resolve(root, "artifacts/m11-gate0");
const servedGlb = resolve(root, "apps/interior-viewer/dist/scenes/interior/interior.glb");
const baselinePath = resolve(root, "tests/visual-baselines/m11-gate0/kyoto-v2.png");
const updateBaseline = process.argv.includes("--update");
const thresholdIndex = process.argv.indexOf("--threshold");
const thresholdPercent = thresholdIndex > 0 && process.argv[thresholdIndex + 1]
  ? Number(process.argv[thresholdIndex + 1])
  : 2;
if (!Number.isFinite(thresholdPercent) || thresholdPercent < 0) {
  throw new Error("--threshold must be a non-negative number");
}

mkdirSync(outDir, { recursive: true });
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

const scene = JSON.parse(readFileSync(scenePath, "utf8"));
const mapping = {};
for (const match of readFileSync(mappingFile, "utf8").matchAll(/"([^"]+)":\s*"([^"]+)"/g)) {
  mapping[match[1]] = match[2];
}
const materials = new Map(scene.materials.map((material) => [material.id, material]));
let meshCount = 0;
let texturedMeshCount = 0;
const usedAssets = new Set();
for (const node of scene.nodes) {
  if (node.kind !== "mesh") continue;
  meshCount++;
  const material = materials.get(node.materialId);
  const textures = material?.textures;
  const ok =
    Boolean(textures) &&
    ["baseColor", "normal", "metallicRoughness", "occlusion"].every((slot) => Boolean(textures[slot]?.assetId));
  if (ok) {
    texturedMeshCount++;
    for (const slot of ["baseColor", "normal", "metallicRoughness", "occlusion"]) usedAssets.add(textures[slot].assetId);
  }
}
check(meshCount > 0 && texturedMeshCount === meshCount, `textured meshes ${texturedMeshCount}/${meshCount} do not cover 100%`);
check(scene.schemaVersion === 2, "scene is not schemaVersion 2");
check(scene.environment?.toneMapping === "agx", "toneMapping is not agx");
check(typeof scene.environment?.hdri === "string" && mapping[scene.environment.hdri], "HDRI asset is not mapped");
check(Boolean(scene.environment?.post?.bloom) && Boolean(scene.environment?.post?.ao) && scene.environment?.post?.smaa === true, "post chain is not configured");
for (const assetId of usedAssets) {
  const relative = mapping[assetId];
  check(Boolean(relative), `asset '${assetId}' is missing from the viewer mapping`);
  if (relative) {
    const file = resolve(assetsRoot, relative);
    check(existsSync(file) && statSync(file).size > 0, `asset file missing or empty: ${relative}`);
  }
}

let capture = { screenshot: null, stats: null, consoleErrors: [], visualBaseline: null };
if (existsSync(glbPath) && existsSync(servedGlb)) {
  const backup = `${servedGlb}.gate0.bak`;
  copyFileSync(servedGlb, backup);
  copyFileSync(glbPath, servedGlb);
  const preview = await startPreview({ root, port: 4194 });
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // three.js SSAOPass fills its kernel and noise texture with Math.random(); seed it for a stable baseline.
    await page.addInitScript(() => {
      let state = 0x9e3779b9;
      Math.random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      };
    });
    const consoleErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    await page.goto(`${preview.url}/?backend=webgl2&drift=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
      null,
      { timeout: 90_000 },
    );
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0,
      null,
      { timeout: 90_000 },
    );
    await page.waitForTimeout(2500);
    // Time-varying grain would make a frozen baseline noisy; keep every other post field unchanged.
    const frameBefore = await page.evaluate(() => {
      const exp = window.__gloamingExperience;
      const settings = exp?.getPostSettings();
      if (!settings) return null;
      if (exp?.setPostSettings({ ...settings, grain: 0 }) !== true) return null;
      return exp?.renderer?.info?.render?.frame ?? 0;
    });
    check(frameBefore !== null, "failed to apply deterministic screenshot settings");
    if (frameBefore !== null) {
      await page.waitForFunction(
        (start) => (window.__gloamingExperience?.renderer?.info?.render?.frame ?? 0) >= start + 2,
        frameBefore,
        { timeout: 30_000 },
      );
    }
    const stats = await page.evaluate(() => {
      const text = (id) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "";
      const host = document.querySelector("[data-testid='scene-canvas']");
      return {
        drawCalls: Number(text("stat-draw-calls")),
        triangles: Number(text("stat-triangles").replaceAll(",", "")),
        fps: Number(text("stat-fps")),
        textureBytes: Number(host?.getAttribute("data-texture-bytes") ?? 0),
        backend: host?.getAttribute("data-backend") ?? null,
      };
    });
    const canvas = page.locator("[data-testid='scene-canvas'] canvas");
    const box = await canvas.boundingBox();
    const screenshot = resolve(outDir, "kyoto-v2.png");
    let visualBaseline = null;
    if (box) {
      const buffer = await page.screenshot({ clip: box, animations: "disabled", timeout: 120_000 });
      writeFileSync(screenshot, buffer);
      if (updateBaseline) {
        mkdirSync(resolve(baselinePath, ".."), { recursive: true });
        writeFileSync(baselinePath, buffer);
        visualBaseline = { path: "tests/visual-baselines/m11-gate0/kyoto-v2.png", updated: true };
      } else if (!existsSync(baselinePath)) {
        visualBaseline = { path: "tests/visual-baselines/m11-gate0/kyoto-v2.png", missing: true };
        check(false, `visual baseline '${baselinePath}' is missing (run with --update)`);
      } else {
        const diff = compareScreenshots(decodePng(readFileSync(baselinePath)), decodePng(buffer));
        const pass = diff.meanPercent <= thresholdPercent;
        visualBaseline = {
          path: "tests/visual-baselines/m11-gate0/kyoto-v2.png",
          diffPercent: diff.meanPercent,
          thresholdPercent,
          pass,
        };
        check(pass, `visual baseline diff ${diff.meanPercent}% exceeds ${thresholdPercent}%`);
      }
    }
    capture = { screenshot: box ? screenshot : null, stats, consoleErrors, visualBaseline };
    await page.close();
  } finally {
    await browser.close();
    preview.stop();
    copyFileSync(backup, servedGlb);
    unlinkSync(backup);
  }
  check(capture.stats !== null && capture.stats.drawCalls > 0, "browser render produced no draw calls");
  check(capture.stats !== null && capture.stats.triangles > 0, "browser render produced no triangles");
  check(capture.consoleErrors.length === 0, `browser console errors: ${capture.consoleErrors.join(" | ")}`);
} else {
  failures.push(`GLB not found at ${glbPath}; run the CLI build first`);
}

const summary = {
  sample: "samples/KyotoLaneV2/kyoto-v2.scene.json",
  schemaVersion: scene.schemaVersion,
  meshCount,
  texturedMeshCount,
  textureCoveragePercent: meshCount === 0 ? 0 : Math.round((texturedMeshCount / meshCount) * 1000) / 10,
  uniqueTextureAssets: usedAssets.size,
  environment: {
    toneMapping: scene.environment.toneMapping,
    hdri: scene.environment.hdri,
    post: Object.keys(scene.environment.post ?? {}),
  },
  capture,
  failures,
};
writeFileSync(resolve(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
if (failures.length > 0) process.exit(1);
