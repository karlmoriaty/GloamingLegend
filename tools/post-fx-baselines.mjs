// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Captures and verifies per-preset Cinematic FX screenshot baselines on WebGL2 and real SwiftShader WebGPU.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { compareScreenshots, decodePng, downsamplePng, encodePng } from "./lib/png-compare.mjs";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(import.meta.dirname, "..");
const argValue = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const previewPort = Number(argValue("--port", "4173"));
const backendArg = argValue("--backend", "both");
const thresholdPercent = Number(argValue("--threshold", "1"));
const delayMs = Number(argValue("--delay", "1100"));
const reportArg = argValue("--report", "artifacts/m15/post-fx-baselines.json");
const update = process.argv.includes("--update");
if (
  !Number.isInteger(previewPort) ||
  previewPort <= 0 ||
  !["both", "webgl2", "webgpu"].includes(backendArg) ||
  !Number.isFinite(thresholdPercent) ||
  thresholdPercent < 0 ||
  !Number.isFinite(delayMs) ||
  delayMs < 0
) {
  console.error(
    "Post FX baselines failed: --port must be a positive integer, --backend must be both|webgl2|webgpu, " +
      "--threshold/--delay must be non-negative numbers.",
  );
  process.exit(1);
}
const backends = backendArg === "both" ? ["webgl2", "webgpu"] : [backendArg];
const presets = [
  "filmic",
  "warm",
  "cool",
  "teal-orange",
  "noir",
  "volumetric",
  "atmosphere",
  "anamorphic",
  "fisheye",
  "halation",
  "widescreen",
  "bleach-bypass",
  "motion-blur",
  "sky",
];
const reportPath = resolve(root, reportArg);
const baselineWidth = 320;
const baselineHeight = 180;

function meanLuma(png) {
  let sum = 0;
  const count = png.width * png.height;
  for (let index = 0; index < count; index += 1) {
    const offset = index * png.channels;
    sum += (png.data[offset] + png.data[offset + 1] + png.data[offset + 2]) / 3;
  }
  return Number((sum / count).toFixed(2));
}

async function waitForFxStatus(page, expected, timeout = 45_000) {
  await page.waitForFunction(
    (text) => document.querySelector("[data-testid='fx-status']")?.textContent === text,
    expected,
    { timeout },
  );
}

let preview;
let browser;
let exitCode = 0;
try {
  preview = await startPreview({ root, port: previewPort });
  browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--enable-unsafe-webgpu",
    ],
  });

  const results = [];
  for (const backend of backends) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const consoleErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await page.goto(`${preview.url}/?backend=${backend}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
      null,
      { timeout: 120_000 },
    );
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0,
      null,
      { timeout: 60_000 },
    );
    await page.waitForFunction(
      () => document.querySelector("[data-testid='fx-preset']")?.disabled === false,
      null,
      { timeout: 30_000 },
    );
    await delay(1000);

    const backendInfo = await page.evaluate(() => {
      const canvas = document.querySelector("[data-testid='scene-canvas']");
      const exp = window.__gloamingExperience;
      return {
        dataBackend: canvas?.getAttribute("data-backend") ?? "",
        fallbackReason: canvas?.getAttribute("data-fallback-reason") ?? "",
        expBackend: exp?.backend ?? null,
        expFallbackReason: exp?.fallbackReason ?? "",
        webgpuBackendActive: exp?.renderer?.backend?.isWebGPUBackend === true,
        postBackendLabel: document.querySelector("[data-testid='fx-post-backend']")?.textContent ?? "",
      };
    });
    if (backendInfo.dataBackend !== backend || backendInfo.expBackend !== backend) {
      throw new Error(`${backend}: resolved backend mismatch ${JSON.stringify(backendInfo)}`);
    }
    if (backendInfo.fallbackReason || backendInfo.expFallbackReason) {
      throw new Error(`${backend}: unexpected fallback reason ${JSON.stringify(backendInfo)}`);
    }
    if (backend === "webgpu" && !backendInfo.webgpuBackendActive) {
      throw new Error(`webgpu: renderer did not use WebGPUBackend ${JSON.stringify(backendInfo)}`);
    }
    if (backendInfo.postBackendLabel !== `POST · ${backend.toUpperCase()}`) {
      throw new Error(`${backend}: unexpected post backend label '${backendInfo.postBackendLabel}'`);
    }

    const canvas = page.locator("[data-testid='scene-canvas'] canvas");
    const baselineDirectory = resolve(root, "tests/visual-baselines/m15-post", backend);
    if (update) mkdirSync(baselineDirectory, { recursive: true });

    for (const preset of presets) {
      await page.getByTestId("fx-preset").selectOption(preset);
      await waitForFxStatus(page, `FX ${preset.toUpperCase()}`);
      const normalizedSettings = await page.evaluate(() => {
        const exp = window.__gloamingExperience;
        const settings = exp?.getPostSettings();
        if (!settings) return false;
        // Time-varying grain and cloud drift would make frozen screenshots noisy;
        // keep every other preset field unchanged for deterministic visual baselines.
        const deterministic = { ...settings, grain: 0 };
        if (settings.sky) deterministic.sky = { ...settings.sky, speed: 0 };
        return exp?.setPostSettings(deterministic) === true;
      });
      if (!normalizedSettings) {
        throw new Error(`${backend}/${preset}: failed to apply deterministic capture settings`);
      }
      await delay(delayMs);
      const buffer = await canvas.screenshot({ timeout: 120_000 });
      const image = decodePng(buffer);
      const luma = meanLuma(image);
      if (luma <= 5 || luma >= 250) {
        throw new Error(`${backend}/${preset}: rendered frame looks blank (mean luma ${luma})`);
      }
      const baselinePath = resolve(baselineDirectory, `${preset}.png`);
      // Box-filter high-frequency grain/animated clouds so a frozen baseline remains stable.
      const normalized = downsamplePng(image, baselineWidth, baselineHeight);
      if (update) {
        writeFileSync(baselinePath, encodePng(baselineWidth, baselineHeight, 3, normalized.data));
        results.push({ backend, preset, status: "updated", meanLuma: luma });
        console.log(`UPDATED ${backend}/${preset}: luma ${luma}`);
        continue;
      }
      if (!existsSync(baselinePath)) {
        throw new Error(`${backend}/${preset}: baseline '${baselinePath}' is missing (run with --update).`);
      }
      const baseline = decodePng(readFileSync(baselinePath));
      const diff = compareScreenshots(baseline, normalized);
      const pass = diff.meanPercent <= thresholdPercent;
      if (!pass) exitCode = 1;
      results.push({
        backend,
        preset,
        status: pass ? "pass" : "fail",
        diffPercent: diff.meanPercent,
        thresholdPercent,
        meanLuma: luma,
      });
      console.log(
        `${pass ? "PASS" : "FAIL"} ${backend}/${preset}: diff ${diff.meanPercent}% (threshold ${thresholdPercent}%)`,
      );
    }
    if (consoleErrors.length > 0) {
      throw new Error(`${backend}: console errors ${consoleErrors.join(" | ")}`);
    }
    await page.close();
  }

  mkdirSync(resolve(reportPath, ".."), { recursive: true });
  writeFileSync(
    reportPath,
    `${JSON.stringify(
      {
        generatedBy: "tools/post-fx-baselines.mjs",
        capturedAt: new Date().toISOString(),
        update,
        thresholdPercent,
        normalization: {
          width: baselineWidth,
          height: baselineHeight,
          filter: "box",
          deterministicCapture: "grain=0, sky.speed=0",
        },
        pass: exitCode === 0,
        results,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Post FX baselines ${exitCode === 0 ? "passed" : "failed"}: ${results.length} screenshots (${backends.join("+")}).`);
} catch (error) {
  console.error(`Post FX baselines failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  exitCode = 1;
} finally {
  if (browser) {
    try {
      await Promise.race([browser.close(), delay(3000)]);
    } catch {
      // The CI job will clean up a wedged software-rendered browser.
    }
  }
  preview?.stop();
}
process.exit(exitCode);
