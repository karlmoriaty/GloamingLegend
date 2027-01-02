import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { compareScreenshots, decodePng } from "./lib/png-compare.mjs";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(import.meta.dirname, "..");
const portFlag = process.argv.indexOf("--port");
const previewPort = portFlag > 0 ? Number(process.argv[portFlag + 1]) : 4173;
if (!Number.isInteger(previewPort) || previewPort <= 0) {
  console.error("WebGPU post smoke failed: --port requires a positive integer.");
  process.exit(1);
}
let preview;
try {
  preview = await startPreview({ root, port: previewPort });
} catch (error) {
  console.error("WebGPU post smoke failed: " + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
}

const baselinePresets = [
  { id: "filmic", minMean: 0.8, minOver2: 0.01 },
  { id: "noir", minMean: 0.8, minOver2: 0.01 },
  { id: "volumetric", minMean: 0.8, minOver2: 0.01 },
  { id: "atmosphere", minMean: 2, minOver2: 0.1 },
  { id: "sky", minMean: 2, minOver2: 0.1 },
  { id: "anamorphic", minMean: 0.8, minOver2: 0.008 },
  { id: "fisheye", minMean: 0.8, minOver2: 0.008 },
  { id: "halation", minMean: 0.8, minOver2: 0.008 },
  { id: "widescreen", minMean: 2, minOver2: 0.1 },
  { id: "bleach-bypass", minMean: 0.8, minOver2: 0.008 },
];

function meanLuma(png) {
  let sum = 0;
  const count = png.width * png.height;
  for (let i = 0; i < count; i++) {
    const o = i * png.channels;
    sum += (png.data[o] + png.data[o + 1] + png.data[o + 2]) / 3;
  }
  return Number((sum / count).toFixed(2));
}

function assertNotBlank(label, png) {
  const luma = meanLuma(png);
  if (luma <= 5 || luma >= 250) {
    throw new Error(`${label}: rendered frame looks blank (mean luma ${luma})`);
  }
  return luma;
}

function assertPresetDiff(label, baseline, candidate, minMean, minOver2) {
  const diff = compareScreenshots(baseline, candidate);
  if (diff.meanPercent < minMean || diff.over2PercentRatio < minOver2) {
    throw new Error(
      `${label}: screenshot diff too small (mean ${diff.meanPercent}% < ${minMean}% or over2 ${diff.over2PercentRatio} < ${minOver2})`,
    );
  }
  return diff;
}

async function waitForFxStatus(page, expected, timeout = 45_000) {
  await page.waitForFunction(
    (text) => document.querySelector("[data-testid='fx-status']")?.textContent === text,
    expected,
    { timeout },
  );
}

function readPostScript() {
  const host = window.__gloamingExperience;
  return host?.getPostSettings() ?? null;
}

let browser;
let exitCode = 0;
try {
  // Chromium's SwiftShader WebGPU backend needs --enable-unsafe-webgpu in addition to ANGLE SwiftShader.
  browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--enable-unsafe-webgpu",
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [];
  const consoleWarnings = [];
  const allConsole = [];
  page.on("console", (message) => {
    const text = message.text();
    allConsole.push(text);
    if (message.type() === "error") consoleErrors.push(text);
    else if (message.type() === "warning" && !/GL Driver Message/.test(text)) consoleWarnings.push(text);
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  const assertClean = (label) => {
    if (consoleErrors.length > 0) throw new Error(`${label}: console errors ${consoleErrors.join(" | ")}`);
    if (consoleWarnings.length > 0) throw new Error(`${label}: console warnings ${consoleWarnings.join(" | ")}`);
    const fallbackMessage = allConsole.find((text) => /WebGPU is not available|running under WebGL2 backend/i.test(text));
    if (fallbackMessage) throw new Error(`${label}: WebGPU fell back to WebGL2: ${fallbackMessage}`);
  };

  await page.goto(`${preview.url}/?backend=webgpu`, { waitUntil: "domcontentloaded" });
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
  await delay(1500);
  assertClean("startup");

  const backendInfo = await page.evaluate(() => {
    const exp = window.__gloamingExperience;
    return {
      backend: exp?.backend ?? null,
      fallbackReason: exp?.fallbackReason ?? "",
      rendererWebGPUBackend: exp?.renderer?.backend?.isWebGPUBackend === true,
      dataBackend: document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-backend") ?? "",
      dataFallbackReason: document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-fallback-reason") ?? "",
      postBackendLabel: document.querySelector("[data-testid='fx-post-backend']")?.textContent ?? "",
      fxStatus: document.querySelector("[data-testid='fx-status']")?.textContent ?? "",
      postSettings: exp?.getPostSettings() ?? null,
    };
  });
  if (backendInfo.backend !== "webgpu" || backendInfo.dataBackend !== "webgpu") {
    throw new Error(`WebGPU post smoke requires a real WebGPU backend, got ${JSON.stringify(backendInfo)}`);
  }
  if (backendInfo.fallbackReason || backendInfo.dataFallbackReason) {
    throw new Error(`WebGPU backend reported a fallback reason: ${JSON.stringify(backendInfo)}`);
  }
  if (!backendInfo.rendererWebGPUBackend) {
    throw new Error(`WebGPURenderer silently fell back to another backend: ${JSON.stringify(backendInfo)}`);
  }
  if (backendInfo.postBackendLabel !== "POST · WEBGPU") {
    throw new Error(`expected 'POST · WEBGPU' label, got '${backendInfo.postBackendLabel}'`);
  }
  if (backendInfo.fxStatus !== "FX OFF" || backendInfo.postSettings !== null) {
    throw new Error(`expected default FX OFF with null settings: ${JSON.stringify(backendInfo)}`);
  }

  const canvas = page.locator("[data-testid='scene-canvas'] canvas");
  const baselineBuffer = await canvas.screenshot({ timeout: 120_000 });
  const baseline = decodePng(baselineBuffer);
  const baselineLuma = assertNotBlank("baseline", baseline);
  const presetReports = [];

  for (const preset of baselinePresets) {
    const expectedStatus = `FX ${preset.id.toUpperCase()}`;
    await page.getByTestId("fx-preset").selectOption(preset.id);
    await waitForFxStatus(page, expectedStatus);
    await delay(1400);
    const buffer = await canvas.screenshot({ timeout: 120_000 });
    const image = decodePng(buffer);
    const luma = assertNotBlank(preset.id, image);
    const diff = assertPresetDiff(preset.id, baseline, image, preset.minMean, preset.minOver2);
    assertClean(preset.id);
    presetReports.push({ id: preset.id, status: expectedStatus, diff, luma });
  }

  // Motion blur: static frame stays sharp, active camera move smears and blurs.
  await page.getByTestId("fx-preset").selectOption("motion-blur");
  await waitForFxStatus(page, "FX MOTION-BLUR");
  await delay(1400);
  const motionStatic = decodePng(await canvas.screenshot({ timeout: 120_000 }));
  assertNotBlank("motion-blur static", motionStatic);
  const motionStaticDiff = assertPresetDiff("motion-blur static", baseline, motionStatic, 0.8, 0.008);
  await page.getByTestId("timeline-toggle").click();
  await page.waitForFunction(
    () => (document.querySelector("[data-testid='timeline-toggle']")?.textContent ?? "").includes("PAUSE MOVE"),
    null,
    { timeout: 15_000 },
  );
  await delay(900);
  const motionMoving = decodePng(await canvas.screenshot({ timeout: 120_000 }));
  assertNotBlank("motion-blur moving", motionMoving);
  const motionMovingDiff = compareScreenshots(motionStatic, motionMoving);
  if (motionMovingDiff.meanPercent < 0.5 || motionMovingDiff.over2PercentRatio < 0.005) {
    throw new Error(`motion-blur moving: timeline did not blur the frame ${JSON.stringify(motionMovingDiff)}`);
  }
  assertClean("motion-blur");
  await page.getByTestId("timeline-toggle").click();
  await page.waitForFunction(
    () => (document.querySelector("[data-testid='timeline-toggle']")?.textContent ?? "").includes("PLAY MOVE"),
    null,
    { timeout: 15_000 },
  );
  await page.getByTestId("timeline-stop").click();
  await page.waitForFunction(
    () => (document.querySelector("[data-testid='timeline-time']")?.textContent ?? "").trim() === "0.00s",
    null,
    { timeout: 15_000 },
  );

  // Custom 2^3 channel-swap LUT exercises the TSL LUT atlas path with user data.
  const customCube = [
    'TITLE "Channel Swap"',
    "LUT_3D_SIZE 2",
    "DOMAIN_MIN 0 0 0",
    "DOMAIN_MAX 1 1 1",
    "0 0 0", "0 0 1", "0 1 0", "0 1 1", "1 0 0", "1 0 1", "1 1 0", "1 1 1",
  ].join("\n") + "\n";
  await page.getByTestId("fx-lut-file").setInputFiles({
    name: "channel-swap.cube",
    mimeType: "text/plain",
    buffer: Buffer.from(customCube),
  });
  await waitForFxStatus(page, "FX CUSTOM LUT");
  await page.waitForFunction(
    () => document.querySelector("[data-testid='fx-lut-note']")?.textContent === "LUT LOADED · 2³",
    null,
    { timeout: 15_000 },
  );
  await delay(1400);
  const customLutImage = decodePng(await canvas.screenshot({ timeout: 120_000 }));
  const customLutLuma = assertNotBlank("custom LUT", customLutImage);
  const customLutDiff = assertPresetDiff("custom LUT", baseline, customLutImage, 0.8, 0.008);
  assertClean("custom LUT");

  // Direct AO + DOF: validates DepthOfFieldNode graph wiring and single-sample GTAO depth reconstruction.
  const aoDofResult = await page.evaluate(() =>
    window.__gloamingExperience?.setPostSettings({
      bloom: { threshold: 0.82, strength: 0.36, radius: 0.5 },
      ao: { enabled: true, radius: 0.25, intensity: 1 },
      dof: { enabled: true, focusDistance: 0.05, aperture: 0.0002, focalLength: 60 },
      smaa: true,
      vignette: 0.2,
      grain: 0.02,
    }),
  );
  if (aoDofResult !== true) throw new Error(`setPostSettings(ao+dof) returned ${String(aoDofResult)}`);
  await delay(1600);
  const aoDofImage = decodePng(await canvas.screenshot({ timeout: 120_000 }));
  const aoDofLuma = assertNotBlank("ao+dof", aoDofImage);
  const aoDofDiff = assertPresetDiff("ao+dof", baseline, aoDofImage, 0.2, 0.005);
  assertClean("ao+dof");

  await page.getByTestId("fx-preset").selectOption("off");
  await waitForFxStatus(page, "FX OFF");
  const postAfterOff = await page.evaluate(readPostScript);
  if (postAfterOff !== null) throw new Error(`expected null post settings after FX OFF, got ${JSON.stringify(postAfterOff)}`);
  assertClean("fx off");

  const report = {
    generatedBy: "tools/webgpu-post-smoke.mjs",
    backend: backendInfo,
    baselineLuma,
    presets: presetReports,
    motionBlur: {
      staticDiff: motionStaticDiff,
      movingDiff: motionMovingDiff,
    },
    customLut: { diff: customLutDiff, luma: customLutLuma },
    aoDof: { diff: aoDofDiff, luma: aoDofLuma },
    finalFxStatus: "FX OFF",
    console: { errors: consoleErrors, warnings: consoleWarnings },
  };
  mkdirSync(resolve(root, "artifacts/m2-c"), { recursive: true });
  writeFileSync(resolve(root, "artifacts/m2-c/webgpu-post-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const summary = presetReports.map((entry) => `${entry.id} ${entry.diff.meanPercent}%`).join(", ");
  console.log(`WebGPU post smoke passed: backend=${backendInfo.backend} renderer=WebGPUBackend; ${summary}; ao+dof ${aoDofDiff.meanPercent}%.`);
} catch (error) {
  console.error(`WebGPU post smoke failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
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
