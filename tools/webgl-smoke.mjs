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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("http://127.0.0.1:4173", { waitUntil: "domcontentloaded" });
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

  const measurements = await page.evaluate(() => {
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
  });
  if (measurements.drawCalls <= 0 || measurements.triangles <= 0 || measurements.firstFrameMs <= 0) {
    throw new Error(`Invalid runtime measurements: ${JSON.stringify(measurements)}`);
  }
  if (consoleErrors.length > 0) throw new Error(`Console errors: ${consoleErrors.join(" | ")}`);
  mkdirSync(resolve(root, "artifacts/m1-e"), { recursive: true });
  writeFileSync(resolve(root, "artifacts/m1-e/runtime-stats.json"),
    `${JSON.stringify({ ...measurements, consoleErrors }, null, 2)}\n`);
  console.log(`WebGL smoke passed: ${measurements.drawCalls} draw calls, ${measurements.triangles} triangles.`);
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