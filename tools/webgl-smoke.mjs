import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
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

  const measurements = await page.evaluate(measureScript);
  const backend = await page.getByTestId("scene-canvas").getAttribute("data-backend");
  const fallbackReason = await page.getByTestId("scene-canvas").getAttribute("data-fallback-reason");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.close();
  return { measurements, backend, fallbackReason, consoleErrors };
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
  //    fall back to WebGL2 with an observable reason. Both are valid outcomes and
  //    the resolved backend is recorded so CI never claims a path it did not run.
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
  };
  writeFileSync(resolve(root, "artifacts/m2-c/webgl-backend-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const { drawCalls, triangles } = forcedWebgl2.measurements;
  console.log(
    `WebGL smoke passed: forced webgl2 ${drawCalls} draw calls / ${triangles} triangles; ` +
      `auto resolved to '${autoSelected.backend}'` +
      (autoSelected.fallbackReason ? ` (fallback: '${autoSelected.fallbackReason}')` : "") +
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