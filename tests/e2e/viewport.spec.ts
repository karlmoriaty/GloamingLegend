// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// @ts-ignore -- plain ESM helper shared with the visual regression tools
import { compareScreenshots, decodePng } from "../../tools/lib/png-compare.mjs";
import { test, expect } from "@playwright/test";

const ready = (page: import("@playwright/test").Page) =>
  expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");

test.describe("viewport tools", () => {
  test.describe.configure({ timeout: 300_000 });
  test("toolbar is opt-in; bookmarks and the desktop bridge work", async ({ page }) => {
    await page.goto("/?backend=webgl2");
    await ready(page);
    await expect(page.getByTestId("viewport-tools")).toHaveCount(0);

    await page.goto("/?tools=1&backend=webgl2");
    await ready(page);
    await expect(page.getByTestId("viewport-tools")).toBeVisible();
    for (const slot of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      await expect(page.getByTestId(`bookmark-${slot}`)).toBeVisible();
    }

    await page.getByTestId("bookmark-4").click();
    await expect(page.getByTestId("bookmark-4")).toHaveClass(/is-saved/);
    const savedPosition = await page.evaluate(() => {
      const experience = (window as unknown as { __gloamingExperience: any }).__gloamingExperience;
      return experience.camera.position.toArray() as number[];
    });
    await page.evaluate(() => {
      const experience = (window as unknown as { __gloamingExperience: any }).__gloamingExperience;
      experience.camera.position.set(9, 9, 9);
      experience.camera.lookAt(0, 1, 0);
    });
    await page.getByTestId("bookmark-4").click();
    const restoredPosition = await page.evaluate(() => {
      const experience = (window as unknown as { __gloamingExperience: any }).__gloamingExperience;
      return experience.camera.position.toArray() as number[];
    });
    expect(restoredPosition[0]).toBeCloseTo(savedPosition[0]!, 3);
    expect(restoredPosition[1]).toBeCloseTo(savedPosition[1]!, 3);
    expect(restoredPosition[2]).toBeCloseTo(savedPosition[2]!, 3);

    const elapsed = await page.evaluate(async () => {
      const experience = (window as unknown as { __gloamingExperience: any }).__gloamingExperience;
      const bookmark = { slot: 4, position: [1, 2, 3], target: [0, 1, 0], fov: 45 };
      const started = performance.now();
      experience.viewport.applyBookmark(bookmark);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return performance.now() - started;
    });
    // Two rAF frames under SwiftShader can legitimately exceed 300ms on a loaded CI runner; keep a generous sanity bound against hangs.
    expect(elapsed).toBeLessThan(1500);

    const exists = await page.evaluate(() => {
      const bridge = (window as unknown as { __gloamingViewport?: Record<string, unknown> }).__gloamingViewport;
      return Boolean(bridge && typeof bridge.saveBookmark === "function" && typeof bridge.toggleSection === "function");
    });
    expect(exists).toBe(true);
    await page.evaluate(() => {
      (window as unknown as { __gloamingViewport: { saveBookmark(): void } }).__gloamingViewport.saveBookmark();
    });
    await expect(page.getByTestId("bookmark-1")).toHaveClass(/is-saved/);
  });

  test("measurement mode accepts two picks and reports a metric distance", async ({ page }) => {
    await page.goto("/?tools=1&backend=webgl2");
    await ready(page);
    await page.getByTestId("measure-toggle").click();
    await expect(page.getByTestId("measure-toggle")).toHaveAttribute("aria-pressed", "true");

    const box = await page.getByTestId("scene-canvas").boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.55);
    await page.mouse.click(box!.x + box!.width * 0.62, box!.y + box!.height * 0.55);
    await expect(page.getByTestId("measure-result")).toHaveText(/^\d+\.\d{3} m$/, { timeout: 15_000 });
    await expect(page.getByTestId("measure-toggle")).toHaveAttribute("aria-pressed", "false");
  });

  test("section plane changes rendering and restores it", async ({ page }) => {
    await page.goto("/?tools=1&backend=webgl2");
    await ready(page);
    const readState = () => page.evaluate(() => {
      const experience = (window as unknown as { __gloamingExperience: any }).__gloamingExperience;
      let planes = 0;
      experience.scene.traverse((object: any) => {
        if (!object.isMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) planes += material.clippingPlanes?.length ?? 0;
      });
      return { enabled: Boolean(experience.renderer.localClippingEnabled), planes };
    });

    expect((await readState()).enabled).toBe(false);
    await page.getByTestId("section-toggle").click();
    await page.getByTestId("section-axis-x").click();
    await page.waitForTimeout(300);
    const enabledState = await readState();
    expect(enabledState.enabled).toBe(true);
    expect(enabledState.planes).toBeGreaterThan(0);
    await page.getByTestId("section-toggle").click();
    await page.waitForTimeout(300);
    const restoredState = await readState();
    expect(restoredState.enabled).toBe(false);
    expect(restoredState.planes).toBe(0);

    if (!process.env.CI) {
      // Pixel comparison stays local: the CI software renderer needs minutes per screenshot.
      const box = await page.getByTestId("scene-canvas").boundingBox();
      expect(box).not.toBeNull();
      const clip = { x: box!.x, y: box!.y, width: box!.width, height: box!.height };
      const before = await page.screenshot({ clip, animations: "disabled", timeout: 60_000 });
      await page.getByTestId("section-toggle").click();
      await page.waitForTimeout(600);
      const sectioned = await page.screenshot({ clip, animations: "disabled", timeout: 60_000 });
      expect(compareScreenshots(decodePng(before), decodePng(sectioned)).meanPercent).toBeGreaterThan(0.1);
      await page.getByTestId("section-toggle").click();
      await page.waitForTimeout(600);
      const restored = await page.screenshot({ clip, animations: "disabled", timeout: 60_000 });
      expect(compareScreenshots(decodePng(before), decodePng(restored)).meanPercent).toBeLessThanOrEqual(2);
    }
  });
});