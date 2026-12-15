// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { compareScreenshots, decodePng } from "./lib/png-compare.mjs";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(import.meta.dirname, "..");
const options = {
  inputs: "artifacts/m9-a/inputs",
  baselines: "tests/visual-baselines/m9-a",
  report: "artifacts/m9-a/visual-regression.json",
  scene: "apps/interior-viewer/dist/scenes/interior/interior.glb",
  update: false,
  caseName: null,
  threshold: 2,
  port: 4173,
};
for (let index = 2; index < process.argv.length; index += 1) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  switch (key) {
    case "--inputs": options.inputs = value; index += 1; break;
    case "--baselines": options.baselines = value; index += 1; break;
    case "--report": options.report = value; index += 1; break;
    case "--scene": options.scene = value; index += 1; break;
    case "--threshold": options.threshold = Number(value); index += 1; break;
    case "--port": options.port = Number(value); index += 1; break;
    case "--case": options.caseName = value; index += 1; break;
    case "--update": options.update = true; break;
    default: throw new Error(`Unknown option '${key}'`);
  }
}

const inputsDirectory = resolve(root, options.inputs);
const baselinesDirectory = resolve(root, options.baselines);
const scenePath = resolve(root, options.scene);
const reportPath = resolve(root, options.report);
const cases = [
  { name: "interior-default", file: "interior.glb" },
  { name: "interior-studio", file: "interior-studio.glb" },
  { name: "interior-sunset", file: "interior-sunset.glb" },
  { name: "interior-night", file: "interior-night.glb" },
  { name: "gallery", file: "gallery.glb" },
  { name: "product", file: "product.glb" },
  { name: "street", file: "street.glb" },
].filter((item) => options.caseName === null || item.name === options.caseName);
if (cases.length === 0) throw new Error(`Unknown case '${options.caseName}'.`);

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
  const backup = `${scenePath}.visual-regression.bak`;
  copyFileSync(scenePath, backup);
  copyFileSync(glbPath, scenePath);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await page.goto(`${url}/?backend=webgl2&drift=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
      null,
      { timeout: 60_000 },
    );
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
  mkdirSync(baselinesDirectory, { recursive: true });
  mkdirSync(resolve(root, "artifacts/m9-a"), { recursive: true });
  preview = await startPreview({ root, port: options.port });
  browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const results = [];
  for (const item of cases) {
    const input = join(inputsDirectory, item.file);
    const baselinePath = join(baselinesDirectory, `${item.name}.png`);
    if (!existsSync(input)) throw new Error(`Missing input '${input}'.`);
    const screenshot = await capture(browser, preview.url, input);
    const image = decodePng(screenshot);
    const luma = meanLuma(image);
    if (luma <= 1) throw new Error(`${item.name}: screenshot appears blank or black.`);
    if (options.update) {
      writeFileSync(baselinePath, screenshot);
      results.push({ case: item.name, status: "updated", meanLuma: Number(luma.toFixed(3)) });
      console.log(`UPDATED ${item.name}: luma ${luma.toFixed(3)}`);
      continue;
    }
    if (!existsSync(baselinePath)) throw new Error(`${item.name}: baseline '${baselinePath}' is missing.`);
    const baseline = decodePng(readFileSync(baselinePath));
    const diff = compareScreenshots(baseline, image);
    const pass = diff.meanPercent <= options.threshold;
    if (!pass) exitCode = 1;
    results.push({
      case: item.name,
      status: pass ? "pass" : "fail",
      diffPercent: diff.meanPercent,
      meanLuma: Number(luma.toFixed(3)),
    });
    console.log(`${pass ? "PASS" : "FAIL"} ${item.name}: diff ${diff.meanPercent}% (threshold ${options.threshold}%)`);
  }
  writeFileSync(reportPath, `${JSON.stringify({
    generatedBy: "tools/visual-regression.mjs",
    update: options.update,
    thresholdPercent: options.threshold,
    pass: exitCode === 0,
    results,
  }, null, 2)}\n`);
} catch (error) {
  exitCode = 1;
  console.error(`Visual regression failed: ${error instanceof Error ? error.message : error}`);
} finally {
  if (browser) {
    try {
      await Promise.race([browser.close(), delay(3000)]);
    } catch {
      // CI will clean up a wedged browser.
    }
  }
  preview?.stop();
}
process.exit(exitCode);