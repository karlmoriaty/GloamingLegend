// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { chromium } from "@playwright/test";
import { copyFileSync, existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { compareScreenshots, decodePng } from "./lib/png-compare.mjs";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(import.meta.dirname, "..");
const options = {
  original: "artifacts/m6/interior.original.glb",
  optimized: "artifacts/m6/interior.opt.glb",
  scene: "apps/interior-viewer/dist/scenes/interior/interior.glb",
  output: "artifacts/m6",
  threshold: 2,
  port: 4173,
};
for (let index = 2; index < process.argv.length; index += 1) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  switch (key) {
    case "--original":
      options.original = value;
      index += 1;
      break;
    case "--optimized":
      options.optimized = value;
      index += 1;
      break;
    case "--scene":
      options.scene = value;
      index += 1;
      break;
    case "--output":
      options.output = value;
      index += 1;
      break;
    case "--threshold":
      options.threshold = Number(value);
      index += 1;
      break;
    case "--port":
      options.port = Number(value);
      index += 1;
      break;
    default:
      throw new Error(`Unknown option '${key}'`);
  }
}

const originalPath = resolve(root, options.original);
const optimizedPath = resolve(root, options.optimized);
const scenePath = resolve(root, options.scene);
const outputDirectory = resolve(root, options.output);
for (const path of [originalPath, optimizedPath, scenePath]) {
  if (!existsSync(path)) throw new Error(`Missing input file: ${path}`);
}

function meanLuma(image) {
  const { width, height, channels, data } = image;
  let sum = 0;
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * channels;
    sum += (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
  }
  return sum / (width * height);
}

async function capture(browser, url, glbPath) {
  const backup = `${scenePath}.visual-check.bak`;
  copyFileSync(scenePath, backup);
  copyFileSync(glbPath, scenePath);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  try {
    await page.goto(`${url}/?backend=webgl2&drift=1`, { waitUntil: "domcontentloaded" });
    try {
      await page.waitForFunction(
        () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
        null,
        { timeout: 60_000 },
      );
    } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : error}; console: ${consoleErrors.join(" | ") || "(none)"}`);
    }
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-first-frame-ms")) > 0,
      null,
      { timeout: 60_000 },
    );
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0,
      null,
      { timeout: 60_000 },
    );
    await delay(1500);
    const canvas = page.locator("[data-testid='scene-canvas'] canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("scene canvas has no bounding box");
    return await page.screenshot({ clip: box, animations: "disabled" });
  } finally {
    await page.close();
    copyFileSync(backup, scenePath);
    unlinkSync(backup);
  }
}

let browser;
let preview;
let exitCode = 0;
try {
  preview = await startPreview({ root, port: options.port });
  browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  const originalBuffer = await capture(browser, preview.url, originalPath);
  const optimizedBuffer = await capture(browser, preview.url, optimizedPath);
  const originalImage = decodePng(originalBuffer);
  const optimizedImage = decodePng(optimizedBuffer);
  const originalLuma = meanLuma(originalImage);
  const optimizedLuma = meanLuma(optimizedImage);
  if (originalLuma < 1) throw new Error("original screenshot appears blank or black");
  if (optimizedLuma < 1) throw new Error("optimized screenshot appears blank or black (decoder failure?)");

  const diff = compareScreenshots(originalImage, optimizedImage);
  const originalBytes = statSync(originalPath).size;
  const optimizedBytes = statSync(optimizedPath).size;
  const pass = diff.meanPercent <= options.threshold;

  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(resolve(outputDirectory, "visual-original.png"), originalBuffer);
  writeFileSync(resolve(outputDirectory, "visual-optimized.png"), optimizedBuffer);
  const report = {
    generatedBy: "tools/asset-visual-check.mjs",
    scene: options.scene,
    original: { path: options.original, bytes: originalBytes, meanLuma: Number(originalLuma.toFixed(3)) },
    optimized: { path: options.optimized, bytes: optimizedBytes, meanLuma: Number(optimizedLuma.toFixed(3)) },
    sizeRatio: Number((optimizedBytes / originalBytes).toFixed(4)),
    screenshotDiff: diff,
    thresholdPercent: options.threshold,
    pass,
  };
  writeFileSync(resolve(outputDirectory, "asset-visual-diff.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `Asset visual check ${pass ? "passed" : "failed"}: screenshot diff ${diff.meanPercent}% ` +
      `(threshold ${options.threshold}%), bytes ${originalBytes} -> ${optimizedBytes}.`,
  );
  if (!pass) exitCode = 1;
} catch (error) {
  console.error(`Asset visual check failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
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