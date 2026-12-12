import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const source = resolve(root, "apps/interior-viewer/public/scenes/interior/interior.glb");
const tool = resolve(root, "tools/asset-optimize.mjs");

describe("asset-optimize", () => {
  it.skipIf(!existsSync(source))("writes a meshopt variant within 70% with a parseable report", () => {
    const directory = mkdtempSync(join(tmpdir(), "gloaming-asset-optimize-"));
    try {
      const output = join(directory, "variants", "web.glb");
      const reportPath = join(directory, "report.json");
      execFileSync(process.execPath, [tool, "--input", source, "--output", output, "--profile", "web", "--report", reportPath], {
        cwd: root,
        stdio: "pipe",
      });

      const report = JSON.parse(readFileSync(reportPath, "utf8"));
      expect(report.profile).toBe("web");
      expect(report.ktx2).toBe(false);
      expect(report.beforeBytes).toBeGreaterThan(0);
      expect(report.ratio).toBeCloseTo(report.afterBytes / report.beforeBytes, 3);
      expect(report.ratio).toBeLessThanOrEqual(0.7);

      const glb = readFileSync(output);
      expect(glb.includes(Buffer.from("EXT_meshopt_compression", "utf8"))).toBe(true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});