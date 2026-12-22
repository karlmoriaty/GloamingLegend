import { test, expect } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

test("renders the deterministic interior GLB through WebGL2", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("runtime-error")).toHaveCount(0);

  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(300);
  expect(box?.height ?? 0).toBeGreaterThan(300);
  expect(await canvas.locator("canvas").count()).toBe(1);

  await page.waitForFunction(() => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0);
  const drawCalls = Number(await page.getByTestId("stat-draw-calls").textContent());
  expect(drawCalls).toBeGreaterThan(0);
  const triangles = Number((await page.getByTestId("stat-triangles").textContent())?.replaceAll(",", ""));
  expect(triangles).toBeGreaterThan(0);

  const qualityLow = page.getByTestId("quality-low");
  await qualityLow.click();
  await expect(qualityLow).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("quality-high").click();
  await expect(page.getByTestId("quality-high")).toHaveAttribute("aria-pressed", "true");
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='stat-fps']")?.textContent) > 0);
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-first-frame-ms")) > 0);
  const measurements = await page.evaluate(() => {
    const text = (id: string) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "0";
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

  mkdirSync("artifacts/m1-e", { recursive: true });
  const stats = { ...measurements, consoleErrors };
  writeFileSync("artifacts/m1-e/runtime-stats.json", `${JSON.stringify(stats, null, 2)}\n`);
  expect(stats.consoleErrors).toEqual([]);
  expect(stats.firstFrameMs).toBeGreaterThan(0);
  expect(stats.triangles).toBeGreaterThan(0);

  // Director controls: 9:16 frames the canvas host as portrait and Auto restores the full viewport.
  await page.getByTestId("aspect-9:16").click();
  await expect(page.getByTestId("aspect-9:16")).toHaveAttribute("aria-pressed", "true");
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && Math.abs(rect.width / rect.height - 9 / 16) < 0.05;
  });
  const portrait = await canvas.boundingBox();
  expect(Math.abs((portrait?.width ?? 0) / (portrait?.height ?? 1) - 9 / 16)).toBeLessThan(0.05);
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "9:16");
  await expect(page.getByTestId("clip-empty")).toBeVisible();
  await page.getByTestId("aspect-auto").click();
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && rect.width / rect.height > 1;
  });
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "auto");

  // Director capture: downloads a real PNG of the current frame.
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("capture-frame").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gloaming-\d+\.png$/);
  const capturePath = await download.path();
  expect(capturePath).toBeTruthy();
  const png = readFileSync(capturePath as string);
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  expect(png.length).toBeGreaterThan(1000);
  await expect(page.getByTestId("capture-note")).toContainText("SAVED");

  // Director frame sequence: six PNG frames plus sequence.json packaged as a real ZIP download.
  const sequencePromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const sequenceDownload = await sequencePromise;
  expect(sequenceDownload.suggestedFilename()).toMatch(/^gloaming-\d+\.zip$/);
  const sequencePath = await sequenceDownload.path();
  expect(sequencePath).toBeTruthy();
  const zipBytes = readFileSync(sequencePath as string);
  expect(zipBytes.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(zipBytes.subarray(zipBytes.length - 22, zipBytes.length - 18).toString("hex")).toBe("504b0506");
  const zipText = zipBytes.toString("latin1");
  for (const name of ["frames/frame_000.png", "frames/frame_005.png", "sequence.json"]) {
    expect(zipText).toContain(name);
  }
  expect(zipBytes.length).toBeGreaterThan(10000);
  mkdirSync("artifacts/m12", { recursive: true });
  copyFileSync(sequencePath as string, "artifacts/m12/sequence-check.zip");
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 6 FRAMES");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});