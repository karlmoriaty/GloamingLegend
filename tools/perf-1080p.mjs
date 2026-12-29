// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Measures sustained 1080p frame rate of the interactive Christmas demo on the host GPU (hardware ANGLE/D3D11).
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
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
if (!Number.isInteger(previewPort) || previewPort <= 0 || !Number.isFinite(durationMs) || durationMs < 500 || !Number.isFinite(warmupMs) || warmupMs < 0) {
  console.error("Perf 1080p failed: --port must be a positive integer and --duration/--warmup must be non-negative milliseconds.");
  process.exit(1);
}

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

  await page.goto(`${preview.url}/?demo=christmas`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__gloamingXmas?.status === "running", null, { timeout: 60_000 });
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

  const details = await page.evaluate(() => {
    const canvas = document.querySelector("[data-testid='scene-canvas']");
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    const debug = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : gl ? String(gl.getParameter(gl.RENDERER)) : "unavailable";
    const text = (id) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "";
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = window.innerWidth / Math.max(1, window.innerHeight);
    return {
      viewport: { width, height, devicePixelRatio: window.devicePixelRatio },
      canvasAspect: Math.round(ratio * 1000) / 1000,
      backend: canvas?.getAttribute("data-backend") ?? null,
      renderer,
      runtimeStats: {
        fps: Number(text("stat-fps")),
        frameTimeMs: Number(text("stat-frame").replace(" ms", "")),
        drawCalls: Number(text("stat-draw-calls")),
        triangles: Number(text("stat-triangles").replaceAll(",", "")),
      },
    };
  });

  const software = /swiftshader|llvmpipe|basic render/i.test(details.renderer);
  const report = {
    generatedBy: "tools/perf-1080p.mjs",
    capturedAt: new Date().toISOString(),
    target: { url: `${preview.url}/?demo=christmas`, width: 1920, height: 1080, durationMs, warmupMs },
    hardwareAccelerated: !software,
    ...details,
    sample,
    consoleErrors,
    pass60Fps: !software && sample.fps >= 60 && consoleErrors.length === 0,
  };
  mkdirSync(resolve(root, "artifacts/m15"), { recursive: true });
  writeFileSync(resolve(root, "artifacts/m15/perf-1080p.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `Perf 1080p ${report.pass60Fps ? "passed" : "below target"}: ${sample.fps} fps ` +
      `(p50 ${sample.p50Ms}ms, p95 ${sample.p95Ms}ms, ${sample.frames} frames) ` +
      `on ${details.renderer} via ${details.backend ?? "unknown"} at ${details.viewport.width}x${details.viewport.height}` +
      `${software ? " [software renderer]" : ""}.`,
  );
  if (!report.pass60Fps) exitCode = 1;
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
