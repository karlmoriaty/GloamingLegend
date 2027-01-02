// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Measures sustained 1080p frame rate of the interactive Christmas demo on the host GPU (hardware ANGLE/D3D11),
// optionally with a render backend override and a selected Cinematic FX preset.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(import.meta.dirname, "..");
const argValue = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const previewPort = Number(argValue("--port", "4173"));
const durationMs = Number(argValue("--duration", "5000"));
const warmupMs = Number(argValue("--warmup", "3000"));
const backendArg = argValue("--backend", "auto");
const fxArg = argValue("--fx", "off");
const reportArg = argValue("--report", null);
if (
  !Number.isInteger(previewPort) ||
  previewPort <= 0 ||
  !Number.isFinite(durationMs) ||
  durationMs < 500 ||
  !Number.isFinite(warmupMs) ||
  warmupMs < 0 ||
  !["auto", "webgpu", "webgl2"].includes(backendArg) ||
  !/^[a-z0-9-]+$/.test(fxArg)
) {
  console.error(
    "Perf 1080p failed: --port must be a positive integer, --duration/--warmup must be non-negative milliseconds, " +
      "--backend must be auto|webgpu|webgl2, and --fx must be a Cinematic FX preset id (or off).",
  );
  process.exit(1);
}
const reportRelative =
  reportArg ??
  (backendArg === "auto" && fxArg === "off"
    ? "artifacts/m15/perf-1080p.json"
    : `artifacts/m15/perf-1080p-${backendArg}-${fxArg}.json`);
const reportPath = resolve(root, reportRelative);

let preview;
let browser;
let exitCode = 0;
try {
  preview = await startPreview({ root, port: previewPort });
  browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  const targetUrl = `${preview.url}/?demo=christmas${backendArg === "auto" ? "" : `&backend=${backendArg}`}`;
  await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__gloamingXmas?.status === "running", null, { timeout: 60_000 });
  await page.waitForFunction(
    () => document.querySelector("[data-testid='fx-preset']")?.disabled === false,
    null,
    { timeout: 30_000 },
  );
  const availableFx = await page.evaluate(() =>
    [...document.querySelectorAll("[data-testid='fx-preset'] option")]
      .map((option) => option.value)
      .filter((value) => value !== "off" && value !== "custom"),
  );
  if (fxArg !== "off" && !availableFx.includes(fxArg)) {
    throw new Error(`Unknown --fx '${fxArg}'. Available presets: ${availableFx.join(", ")}`);
  }

  const expectedStatus = fxArg === "off" ? "FX OFF" : `FX ${fxArg.toUpperCase()}`;
  await page.getByTestId("fx-preset").selectOption(fxArg);
  await page.waitForFunction(
    (text) => document.querySelector("[data-testid='fx-status']")?.textContent === text,
    expectedStatus,
    { timeout: 30_000 },
  );

  const baseDetails = await page.evaluate(() => {
    const canvas = document.querySelector("[data-testid='scene-canvas']");
    const exp = window.__gloamingExperience;
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    const debug = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : gl ? String(gl.getParameter(gl.RENDERER)) : "unavailable";
    const ratio = window.innerWidth / Math.max(1, window.innerHeight);
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
      canvasAspect: Math.round(ratio * 1000) / 1000,
      backend: canvas?.getAttribute("data-backend") ?? null,
      fallbackReason: canvas?.getAttribute("data-fallback-reason") ?? "",
      webgpuBackendActive: exp?.renderer?.backend?.isWebGPUBackend === true,
      postBackendLabel: document.querySelector("[data-testid='fx-post-backend']")?.textContent ?? "",
      fxStatus: document.querySelector("[data-testid='fx-status']")?.textContent ?? "",
      postSettingsActive: Boolean(exp?.getPostSettings()),
      renderer,
    };
  });
  if (backendArg !== "auto" && baseDetails.backend !== backendArg) {
    throw new Error(`Requested backend '${backendArg}' but viewer resolved '${baseDetails.backend}'.`);
  }
  if (backendArg === "webgpu" && !baseDetails.webgpuBackendActive) {
    throw new Error(`Requested WebGPU but renderer fell back: ${JSON.stringify(baseDetails)}`);
  }
  if (baseDetails.fxStatus !== expectedStatus) {
    throw new Error(`Expected FX status '${expectedStatus}', got '${baseDetails.fxStatus}'.`);
  }
  if (baseDetails.postSettingsActive !== (fxArg !== "off")) {
    throw new Error(`Unexpected post settings state for fx=${fxArg}: ${JSON.stringify(baseDetails)}`);
  }
  const software = /swiftshader|llvmpipe|basic render/i.test(baseDetails.renderer);
  await delay(warmupMs);

  const sample = await page.evaluate((sampleMs) => new Promise((resolveSample) => {
    const intervals = [];
    const start = performance.now();
    let last = start;
    const frame = (now) => {
      intervals.push(now - last);
      last = now;
      if (now - start >= sampleMs) {
        const sorted = [...intervals].sort((a, b) => a - b);
        const total = intervals.reduce((sum, value) => sum + value, 0);
        const percentile = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
        const elapsed = now - start;
        resolveSample({
          frames: intervals.length,
          elapsedMs: Math.round(elapsed * 10) / 10,
          fps: Math.round((intervals.length / (elapsed / 1000)) * 10) / 10,
          avgFrameMs: Math.round((total / intervals.length) * 100) / 100,
          p50Ms: Math.round(percentile(0.5) * 100) / 100,
          p95Ms: Math.round(percentile(0.95) * 100) / 100,
          p99Ms: Math.round(percentile(0.99) * 100) / 100,
          maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 100) / 100,
        });
      } else {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }), durationMs);

  const runtimeStats = await page.evaluate(() => {
    const text = (id) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "";
    return {
      fps: Number(text("stat-fps")),
      frameTimeMs: Number(text("stat-frame").replace(" ms", "")),
      drawCalls: Number(text("stat-draw-calls")),
      triangles: Number(text("stat-triangles").replaceAll(",", "")),
    };
  });

  const pass60Fps = !software && sample.fps >= 60 && consoleErrors.length === 0;
  const report = {
    generatedBy: "tools/perf-1080p.mjs",
    capturedAt: new Date().toISOString(),
    target: { url: targetUrl, width: 1920, height: 1080, durationMs, warmupMs, backend: backendArg, fx: fxArg },
    hardwareAccelerated: !software,
    ...baseDetails,
    runtimeStats,
    sample,
    consoleErrors,
    pass60Fps,
  };
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `Perf 1080p ${pass60Fps ? "passed" : "below target"}: ${sample.fps} fps ` +
      `(p50 ${sample.p50Ms}ms, p95 ${sample.p95Ms}ms, ${sample.frames} frames) ` +
      `on ${baseDetails.renderer} via ${baseDetails.backend ?? "unknown"} at ` +
      `${baseDetails.viewport.width}x${baseDetails.viewport.height} fx=${fxArg}` +
      `${software ? " [software renderer]" : ""}.`,
  );
  if (!pass60Fps) exitCode = 1;
} catch (error) {
  console.error(`Perf 1080p failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  exitCode = 1;
} finally {
  if (browser) {
    try {
      await Promise.race([browser.close(), delay(3000)]);
    } catch {
      // The CI job will clean up a wedged browser.
    }
  }
  preview?.stop();
}
process.exit(exitCode);
