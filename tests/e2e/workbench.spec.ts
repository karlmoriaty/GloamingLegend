// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "@playwright/test";

async function blurActiveElement(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function renameTable(page: Page, name: string): Promise<void> {
  await page.getByTestId("outliner-node-table").click();
  const input = page.getByTestId("details-name");
  await expect(input).toBeVisible();
  await input.fill(name);
  await blurActiveElement(page);
  await expect(page.getByTestId("outliner-node-table")).toContainText(name);
}

test.describe("workbench interaction checklist (demo host)", () => {
  test("connects to the demo host, renames with undo/redo and saves", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    await expect(page.getByTestId("status-backend")).toContainText("DEMO");
    await expect(page.getByTestId("save-state")).toHaveText("已保存");

    await renameTable(page, "e2e-table");
    await expect(page.getByTestId("save-state")).toHaveText("未保存");
    await expect(page.getByTestId("tool-undo")).toBeEnabled();

    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("outliner-node-table")).toContainText("table");
    await expect(page.getByTestId("outliner-node-table")).not.toContainText("e2e-table");

    await page.keyboard.press("Control+y");
    await expect(page.getByTestId("outliner-node-table")).toContainText("e2e-table");

    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("save-state")).toHaveText("已保存");
    await page.getByTestId("tab-output").click();
    await expect(page.getByTestId("output-log")).toContainText("场景已保存");
  });

  test("drives the gizmo, focus, palette, PIE and viewport maximize shortcuts", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");

    await page.keyboard.press("q");
    await expect(page.getByTestId("tool-mode-select")).toHaveClass(/is-active/);
    await page.keyboard.press("w");
    await expect(page.getByTestId("tool-mode-translate")).toHaveClass(/is-active/);
    await page.keyboard.press("e");
    await expect(page.getByTestId("tool-mode-rotate")).toHaveClass(/is-active/);
    await page.keyboard.press("r");
    await expect(page.getByTestId("tool-mode-scale")).toHaveClass(/is-active/);

    await page.getByTestId("outliner-node-table").click();
    await page.keyboard.press("f");
    await page.getByTestId("tab-output").click();
    await expect(page.getByTestId("output-log")).toContainText("聚焦：table");

    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("command-palette")).toBeVisible();
    await page.getByTestId("palette-input").fill("Content Drawer");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("command-palette")).toHaveCount(0);
    await expect(page.getByTestId("content-drawer")).toBeVisible();

    await page.keyboard.press("Control+Space");
    await expect(page.getByTestId("workbench")).toHaveClass(/is-viewport-max/);
    await page.keyboard.press("Control+Space");
    await expect(page.getByTestId("workbench")).not.toHaveClass(/is-viewport-max/);

    await page.keyboard.press("Alt+p");
    await expect(page.getByTestId("viewport-play-state")).toHaveText("运行中");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("viewport-play-state")).toHaveCount(0);

    await page.keyboard.press("Control+d");
    await expect(page.getByTestId("outliner-node-table-copy-1")).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(page.getByTestId("outliner-node-table-copy-1")).toHaveCount(0);
    await expect(page.getByTestId("outliner-node-table")).toBeVisible();
  });

  test("edits timeline keyframes and trims a clip range", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    await page.getByTestId("tab-timeline").click();
    await expect(page.getByTestId("timeline-clip-lamp-pulse")).toContainText("Lamp pulse");

    await page.getByTestId("timeline-key-lamp-pulse-0-1").click();
    await expect(page.getByTestId("keyframe-editor")).toBeVisible();
    await page.getByTestId("keyframe-time").fill("3");
    await page.getByTestId("keyframe-apply").click();
    await expect(page.getByTestId("keyframe-editor")).toHaveCount(0);
    await expect(page.getByTestId("timeline-key-lamp-pulse-0-1")).toHaveAttribute("title", /^3s/);

    await page.getByTestId("clip-range-lamp-pulse").click();
    await page.getByTestId("clip-range-start").fill("1");
    await page.getByTestId("clip-range-end").fill("4");
    await page.getByTestId("clip-range-apply").click();
    await expect(page.getByTestId("clip-range-editor")).toHaveCount(0);
    await expect(page.getByTestId("timeline-clip-lamp-pulse")).toContainText("3.00s · 1 轨 · 2 关键帧");
  });

  test("creates and restores a snapshot and lists command audit", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    await renameTable(page, "snap-table");

    await page.getByTestId("tab-snapshots").click();
    await expect(page.getByTestId("snapshot-empty")).toBeVisible();
    await page.getByTestId("snapshot-create").click();
    const snapshotRow = page.locator('[data-testid^="snapshot-row-"]').first();
    await expect(snapshotRow).toContainText("Manual");

    await renameTable(page, "snap-table-2");
    await page.getByTestId("tab-audit").click();
    const audit = page.getByTestId("audit-view");
    await expect(audit).toContainText("renameNode");
    await expect(audit).toContainText("#2");

    await page.getByTestId("tab-snapshots").click();
    await page.locator('[data-testid^="snapshot-restore-"]').first().click();
    await expect(page.getByTestId("outliner-node-table")).toContainText("snap-table");
    await expect(page.getByTestId("outliner-node-table")).not.toContainText("snap-table-2");
    await expect(page.locator('[data-testid^="snapshot-row-"]')).toHaveCount(2);
  });

  test("selects a director aspect frame in the viewport tab bar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    const portrait = page.getByTestId("workbench-aspect-9:16");
    await expect(page.getByTestId("workbench-aspect-auto")).toHaveAttribute("aria-pressed", "true");
    await portrait.click();
    await expect(portrait).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("workbench-aspect-auto")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("workbench-aspect-auto").click();
    await expect(page.getByTestId("workbench-aspect-auto")).toHaveAttribute("aria-pressed", "true");
  });

  test("runs menu commands from the menu bar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    await page.getByTestId("menu-help").click();
    await page.getByTestId("menu-item-shortcuts").click();
    await expect(page.getByTestId("output-log")).toContainText("快捷键速查");
    await page.getByTestId("menu-view").click();
    await page.getByTestId("menu-item-tab-snapshots").click();
    await expect(page.getByTestId("snapshot-view")).toBeVisible();
    await expect(page.getByTestId("snapshot-empty")).toBeVisible();
  });

  test("edits explicit collision shapes from Details", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");
    await page.getByTestId("outliner-node-table").click();
    await page.getByTestId("physics-body-enabled").check();
    await expect(page.getByTestId("physics-body-shape")).toBeVisible();

    await page.getByTestId("physics-body-shape").selectOption("convex");
    await page.getByTestId("physics-body-shape-points").fill("1,0,0, -1,0,0, 0,1,0, 0,-1,0, 0,0,1, 0,0,-1");
    await page.getByTestId("physics-body-shape-apply").click();
    await expect(page.getByTestId("physics-body-shape-error")).toHaveCount(0);
    await expect(page.getByTestId("physics-body-shape-points")).toHaveValue(
      "1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1",
    );

    await page.getByTestId("physics-body-shape").selectOption("box");
    await page.getByTestId("physics-body-shape-params").fill("bad");
    await page.getByTestId("physics-body-shape-apply").click();
    await expect(page.getByTestId("physics-body-shape-error")).toContainText("数字");

    await page.getByTestId("physics-body-shape-params").fill("0.5, 1, 1.5");
    await page.getByTestId("physics-body-shape-apply").click();
    await expect(page.getByTestId("physics-body-shape-error")).toHaveCount(0);
    await expect(page.getByTestId("physics-body-shape-params")).toHaveValue("0.5, 1, 1.5");

    await page.getByTestId("physics-body-shape").selectOption("");
    await page.getByTestId("physics-body-shape-apply").click();
    await expect(page.getByTestId("physics-body-shape-error")).toHaveCount(0);
    await expect(page.getByTestId("physics-body-shape")).toHaveValue("");
  });

  test("edits physics joints with the graphical form", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("status-host")).toContainText("演示宿主");

    await expect(page.getByTestId("world-physics-joint-add-distance")).toHaveCount(0);
    await page.getByTestId("world-physics-enabled").check();
    await expect(page.getByTestId("world-physics-joints-empty")).toBeVisible();

    await page.getByTestId("world-physics-joint-add-sixdof").click();
    await expect(page.getByTestId("world-physics-joints-dirty")).toBeVisible();
    await expect(page.getByTestId("world-physics-joint-0-axis-0")).toHaveCount(0);
    await page.getByTestId("world-physics-joint-0-id").fill("arm");
    await page.getByTestId("world-physics-joint-0-bodyA").selectOption("floor");
    await page.getByTestId("world-physics-joint-0-bodyB").selectOption("table");
    await page.getByTestId("world-physics-joint-0-pointB-0").fill("0.2");
    await page.getByTestId("world-physics-joint-0-spring").check();
    await page.getByTestId("world-physics-joint-0-spring-frequency").fill("abc");
    await page.getByTestId("world-physics-joints-apply").click();
    await expect(page.getByTestId("world-physics-joints-error")).toContainText("非法数字");

    await page.getByTestId("world-physics-joint-0-spring-frequency").fill("2");
    await page.getByTestId("world-physics-joint-0-spring-damping").fill("0.1");
    await expect(page.getByTestId("world-physics-joint-0-linear-limits-0-min")).toBeDisabled();
    await page.getByTestId("world-physics-joint-0-linear-limits-0-mode").selectOption("limited");
    await page.getByTestId("world-physics-joint-0-linear-limits-0-min").fill("-1");
    await page.getByTestId("world-physics-joint-0-linear-limits-0-max").fill("1");
    await page.getByTestId("world-physics-joints-apply").click();
    await expect(page.getByTestId("world-physics-joints-error")).toHaveCount(0);
    await expect(page.getByTestId("world-physics-joints-dirty")).toHaveCount(0);

    await page.getByTestId("world-physics-joint-0-id").fill("arm-edited");
    await expect(page.getByTestId("world-physics-joints-dirty")).toBeVisible();
    await page.getByTestId("world-physics-joints-reset").click();
    await expect(page.getByTestId("world-physics-joint-0-id")).toHaveValue("arm");
    await expect(page.getByTestId("world-physics-joints-dirty")).toHaveCount(0);

    await page.getByTestId("world-physics-joint-add-distance").click();
    await page.getByTestId("world-physics-joint-0-delete").click();
    await expect(page.getByTestId("world-physics-joint-0-id")).toHaveValue("joint-2");
  });
});
