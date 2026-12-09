import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const server = spawn(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["--prefix", "apps/interior-viewer", "run", "preview", "--", "--host", "127.0.0.1", "--port", "4173"],
  { cwd: root, stdio: "ignore", shell: process.platform === "win32" },
);

function measureScript() {
  const text = (id) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "0";
  const canvasHost = document.querySelector("[data-testid='scene-canvas']");
  return {
    drawCalls: Number(text("stat-draw-calls")),
    triangles: Number(text("stat-triangles").replaceAll(",", "")),
    fps: Number(text("stat-fps")),
    frameTimeMs: Number(text("stat-frame").replace(" ms", "")),
    firstFrameMs: Number(canvasHost?.getAttribute("data-first-frame-ms") ?? 0),
    textureBytes: Number(canvasHost?.getAttribute("data-texture-bytes") ?? 0),
  };
}

/** Minimal PNG decoder for Chromium screenshots (8-bit, non-interlaced, color type 0/2/4/6). */
function decodePng(buffer) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error("interlaced PNG is not supported");
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + length;
  }
  if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (!channels) throw new Error(`unsupported PNG color type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`);
      cur[x] = v & 0xff;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { width, height, channels, data: out };
}

function compareScreenshots(a, b) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) {
    throw new Error(`screenshot shape mismatch: ${a.width}x${a.height}x${a.channels} vs ${b.width}x${b.height}x${b.channels}`);
  }
  const { width, height, channels, data } = a;
  let sum = 0;
  let over = 0;
  const count = width * height;
  for (let i = 0; i < count; i++) {
    const o = i * channels;
    const dr = Math.abs(data[o] - b.data[o]);
    const dg = Math.abs(data[o + 1] - b.data[o + 1]);
    const db = Math.abs(data[o + 2] - b.data[o + 2]);
    const d = (dr + dg + db) / 3;
    sum += d;
    if (d > 5.1) over += 1;
  }
  return {
    meanPercent: Number(((sum / count / 255) * 100).toFixed(3)),
    over2PercentRatio: Number((over / count).toFixed(4)),
  };
}

async function runScenario(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
    null,
    { timeout: 45_000 },
  );
  await page.waitForFunction(
    () => Number(document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-first-frame-ms")) > 0,
    null,
    { timeout: 45_000 },
  );
  await page.waitForFunction(
    () => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0,
    null,
    { timeout: 45_000 },
  );
  await delay(1000);

  const measurements = await page.evaluate(measureScript);
  const backend = await page.getByTestId("scene-canvas").getAttribute("data-backend");
  const fallbackReason = await page.getByTestId("scene-canvas").getAttribute("data-fallback-reason");
  const screenshotBuffer = await page.locator("[data-testid='scene-canvas'] canvas").screenshot();
  const screenshot = decodePng(screenshotBuffer);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.close();
  return { measurements, backend, fallbackReason, consoleErrors, screenshot, screenshotBuffer };
}

function assertRenderable(label, scenario) {
  const { measurements, consoleErrors } = scenario;
  if (measurements.drawCalls <= 0 || measurements.triangles <= 0 || measurements.firstFrameMs <= 0) {
    throw new Error(`${label}: invalid runtime measurements ${JSON.stringify(measurements)}`);
  }
  if (consoleErrors.length > 0) throw new Error(`${label}: console errors ${consoleErrors.join(" | ")}`);
}

let browser;
let exitCode = 0;
try {
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    try {
      const response = await fetch("http://127.0.0.1:4173");
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // preview is still starting
    }
    await delay(100);
  }
  if (!ready) throw new Error("Vite preview did not start within 15 seconds.");

  browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  // 1. Forced WebGL2 regression path.
  const forcedWebgl2 = await runScenario(browser, "http://127.0.0.1:4173/?backend=webgl2");
  assertRenderable("forced webgl2", forcedWebgl2);
  if (forcedWebgl2.backend !== "webgl2") {
    throw new Error(`forced webgl2: expected backend=webgl2, got '${forcedWebgl2.backend}'`);
  }
  if (forcedWebgl2.fallbackReason) {
    throw new Error(`forced webgl2: expected no fallback reason, got '${forcedWebgl2.fallbackReason}'`);
  }

  // 2. Auto selection: resolve to WebGPU when the browser exposes it, otherwise
  //    fall back to WebGL2 with an observable reason.
  const autoSelected = await runScenario(browser, "http://127.0.0.1:4173/");
  assertRenderable("auto", autoSelected);
  if (autoSelected.backend !== "webgpu" && autoSelected.backend !== "webgl2") {
    throw new Error(`auto: expected a resolved backend, got '${autoSelected.backend}'`);
  }
  if (autoSelected.backend === "webgl2" && !autoSelected.fallbackReason) {
    throw new Error("auto: WebGL2 fallback must report a fallback reason");
  }
  if (autoSelected.backend === "webgpu" && autoSelected.fallbackReason) {
    throw new Error(`auto: WebGPU path must not report a fallback reason, got '${autoSelected.fallbackReason}'`);
  }

  mkdirSync(resolve(root, "artifacts/m1-e"), { recursive: true });
  const runtimeStats = { ...forcedWebgl2.measurements, consoleErrors: forcedWebgl2.consoleErrors };
  writeFileSync(
    resolve(root, "artifacts/m1-e/runtime-stats.json"),
    `${JSON.stringify(runtimeStats, null, 2)}\n`,
  );

  mkdirSync(resolve(root, "artifacts/m2-c"), { recursive: true });
  writeFileSync(resolve(root, "artifacts/m2-c/screenshot-forced-webgl2.png"), forcedWebgl2.screenshotBuffer);
  writeFileSync(resolve(root, "artifacts/m2-c/screenshot-auto.png"), autoSelected.screenshotBuffer);

  let screenshotDiff = null;
  if (autoSelected.backend === "webgpu") {
    const diff = compareScreenshots(forcedWebgl2.screenshot, autoSelected.screenshot);
    if (diff.meanPercent > 2) {
      throw new Error(`W07 screenshot diff ${diff.meanPercent}% exceeds 2% (WebGL2 vs WebGPU).`);
    }
    screenshotDiff = { ...diff, thresholdPercent: 2, pass: true };
  }

  const report = {
    generatedBy: "tools/webgl-smoke.mjs",
    forcedWebgl2: {
      backend: forcedWebgl2.backend,
      fallbackReason: forcedWebgl2.fallbackReason,
      measurements: forcedWebgl2.measurements,
    },
    autoSelected: {
      backend: autoSelected.backend,
      fallbackReason: autoSelected.fallbackReason,
      measurements: autoSelected.measurements,
    },
    screenshotDiff:
      screenshotDiff ??
      { skipped: true, reason: "WebGPU backend was not exercised in this environment; no cross-backend diff claimed." },
  };
  writeFileSync(resolve(root, "artifacts/m2-c/webgl-backend-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const { drawCalls, triangles } = forcedWebgl2.measurements;
  console.log(
    `WebGL smoke passed: forced webgl2 ${drawCalls} draw calls / ${triangles} triangles; ` +
      `auto resolved to '${autoSelected.backend}'` +
      (screenshotDiff ? `; W07 screenshot diff ${screenshotDiff.meanPercent}% <= 2%` : "; screenshot diff skipped (no WebGPU)") +
      ".",
  );
} catch (error) {
  console.error(`WebGL smoke failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  exitCode = 1;
} finally {
  if (browser) {
    try {
      await Promise.race([browser.close(), delay(3000)]);
    } catch {
      // The CI job will clean up a wedged software-rendered browser.
    }
  }
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(server.pid)], { stdio: "ignore" });
    } else {
      server.kill("SIGKILL");
    }
  } catch {
    // Preview may already have exited.
  }
}
process.exit(exitCode);