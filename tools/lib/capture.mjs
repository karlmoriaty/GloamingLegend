// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { copyFileSync, unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const READY_TIMEOUT_MS = 60_000;
const SETTLE_MS = 1500;

/**
 * Swap the viewer's scene GLB for a fixture, wait until the WebGL2 scene reports
 * a ready canvas, a first frame and draw calls, then capture the canvas region.
 * The original scene file is always restored, even when navigation fails.
 */
export async function captureScene(browser, url, scenePath, glbPath, options = {}) {
  const backup = `${scenePath}${options.backupSuffix ?? ".capture.bak"}`;
  copyFileSync(scenePath, backup);
  copyFileSync(glbPath, scenePath);
  const page = await browser.newPage({ viewport: options.viewport ?? { width: 1280, height: 720 } });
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
        { timeout: READY_TIMEOUT_MS },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${message}; console: ${consoleErrors.join(" | ") || "(none)"}`);
    }
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-first-frame-ms")) > 0,
      null,
      { timeout: READY_TIMEOUT_MS },
    );
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0,
      null,
      { timeout: READY_TIMEOUT_MS },
    );
    await delay(SETTLE_MS);
    // Read the canvas rect through CDP evaluate instead of locator.boundingBox(): the locator path waits on
    // requestAnimationFrame-based stability checks, which can starve behind SwiftShader rendering on loaded CI runners
    // and time out even though the canvas is already visible and laid out.
    const box = await page.evaluate(() => {
      const canvas = document.querySelector("[data-testid='scene-canvas'] canvas");
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
    if (!box) throw new Error("scene canvas has no bounding box");
    return await page.screenshot({ clip: box, animations: "disabled", timeout: 120_000 });
  } finally {
    await page.close();
    copyFileSync(backup, scenePath);
    unlinkSync(backup);
  }
}