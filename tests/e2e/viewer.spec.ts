import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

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

  await page.getByTestId("camera-select").selectOption("camera-plan");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");

  await page.getByTestId("quality-high").click();
  await expect(page.getByTestId("quality-high")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("camera-select").selectOption("camera-main");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='stat-fps']")?.textContent) > 0);

  mkdirSync("artifacts/m1-d", { recursive: true });
  await page.screenshot({ path: "artifacts/m1-d/viewer.png", fullPage: true });
  const stats = {
    drawCalls,
    fps: Number(await page.getByTestId("stat-fps").textContent()),
    frameTimeMs: Number((await page.getByTestId("stat-frame").textContent())?.replace(" ms", "")),
    consoleErrors,
  };
  writeFileSync("artifacts/m1-d/runtime-stats.json", `${JSON.stringify(stats, null, 2)}\n`);
  expect(stats.consoleErrors).toEqual([]);
});