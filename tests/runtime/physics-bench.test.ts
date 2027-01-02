import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const tool = resolve(root, "tools/physics-bench.mjs");

describe("physics-bench", () => {
  it("writes deterministic-shape throughput metrics for the Christmas and stress worlds", () => {
    const directory = mkdtempSync(join(tmpdir(), "gloaming-physics-bench-"));
    try {
      const output = join(directory, "bench.json");
      const stdout = execFileSync(
        process.execPath,
        [tool, "--steps", "12", "--warmup", "2", "--repeats", "1", "--bodies", "24", "--budget-ms", "1000", "--output", output],
        { cwd: root, encoding: "utf8", stdio: "pipe" },
      );
      const report = JSON.parse(stdout);
      expect(report).toMatchObject({
        schemaVersion: 1,
        engine: "jolt-wasm",
        pass: true,
        config: { steps: 12, warmup: 2, repeats: 1, budgetMs: 1000 },
      });
      expect(report.engineVersion).toBeGreaterThan(0);
      expect(report.scenarios.map((scenario: { id: string; bodyCount: number }) => [scenario.id, scenario.bodyCount])).toEqual([
        ["christmas-28", 28],
        ["stress-24", 25],
      ]);
      for (const scenario of report.scenarios) {
        expect(scenario.runs).toHaveLength(1);
        expect(scenario.summary.msPerStepMedian).toBeGreaterThan(0);
        expect(scenario.summary.msPerStepBest).toBeGreaterThan(0);
        expect(scenario.summary.stepsPerSecondMedian).toBeGreaterThan(0);
        expect(scenario.summary.pass).toBe(true);
        expect(scenario.runs[0].contactEvents).toBeGreaterThanOrEqual(0);
      }
      expect(existsSync(output)).toBe(true);
      expect(JSON.parse(readFileSync(output, "utf8")).pass).toBe(true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects invalid option values with a non-zero exit code", () => {
    const result = spawnSync(process.execPath, [tool, "--steps", "0"], { cwd: root, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Physics bench failed");
  });
});
