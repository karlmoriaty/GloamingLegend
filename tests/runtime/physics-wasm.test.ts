// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { runReplayWasm, type WasmReplayCommand, type WasmReplayDefinition } from "../../packages/runtime/src/physics-wasm";

describe("Jolt WASM replay runtime", () => {
  it("drops a sphere onto a ground plane deterministically", async () => {
    const replay: WasmReplayDefinition = {
      version: 1,
      steps: 120,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 2, z: 0 } },
      ],
    };
    const result = await runReplayWasm(replay);
    expect(result.engine).toBe("jolt-wasm");
    expect(result.deterministic).toBe(true);
    expect(result.version).toBe(1);
    expect(result.steps).toBe(120);
    expect(result.bodies).toHaveLength(2);
    const sphere = result.bodies[1]!;
    expect(sphere.removed).toBe(false);
    expect(sphere.position.y).toBeGreaterThan(0.42);
    expect(sphere.position.y).toBeLessThan(0.65);
    expect(sphere.linearVelocity.y).toBeLessThan(1);
    expect(result.triggerEvents).toEqual([]);
  });

  it("reports trigger enter and exit events for a sensor box", async () => {
    const replay: WasmReplayDefinition = {
      version: 1,
      steps: 90,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [1, 1, 1], position: { x: 0, y: 3, z: 0 }, trigger: true },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 6, z: 0 } },
      ],
    };
    const result = await runReplayWasm(replay);
    expect(result.deterministic).toBe(true);
    expect(result.triggerEvents).toContainEqual({ step: expect.any(Number), type: "enter", bodyA: 0, bodyB: 1 });
    expect(result.triggerEvents).toContainEqual({ step: expect.any(Number), type: "exit", bodyA: 0, bodyB: 1 });
    const enter = result.triggerEvents.find((event) => event.type === "enter");
    const exit = result.triggerEvents.find((event) => event.type === "exit");
    expect(enter?.step ?? -1).toBeGreaterThanOrEqual(0);
    expect(exit?.step ?? 0).toBeGreaterThan(enter?.step ?? 0);
    // Sensors do not stop the sphere.
    expect(result.bodies[1]!.position.y).toBeLessThan(0);
  });

  it("honours collision layer matrices and linear commands", async () => {
    const matrix = new Array<number>(32).fill(0xffffffff);
    matrix[0] = 0xfffffffd;
    matrix[1] = 0xfffffffe;
    const replay: WasmReplayDefinition = {
      version: 1,
      steps: 60,
      gravity: { x: 0, y: -9.81, z: 0 },
      collisionMatrix: matrix,
      solver: { velocitySteps: 12, positionSteps: 3 },
      bodies: [
        { shape: "box", motion: "static", params: [5, 0.5, 5], position: { x: 0, y: -0.5, z: 0 }, collisionLayer: 0 },
        { shape: "box", motion: "dynamic", params: [0.5, 0.5, 0.5], position: { x: 0, y: 2, z: 0 }, collisionLayer: 1, linearDamping: 0.1 },
        { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 1, z: 5 }, collisionLayer: 0 },
      ],
      commands: [
        { step: 0, kind: "setVelocity", body: 1, value: { x: 3, y: 0, z: 0 } },
        { step: 1, kind: "setAngularVelocity", body: 1, value: { x: 0, y: 2, z: 0 } },
      ],
    };
    const result = await runReplayWasm(replay);
    expect(result.deterministic).toBe(true);
    const falling = result.bodies[1]!;
    expect(falling.position.y).toBeLessThan(-2);
    expect(falling.position.x).toBeGreaterThan(1);
    expect(falling.rotation.y).not.toBe(0);
  });

  it("supports distance constraints with soft limit springs", async () => {
    const replay: WasmReplayDefinition = {
      version: 1,
      steps: 120,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 5, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
      ],
      commands: [
        { step: 0, kind: "addDistanceConstraint", body: 0, bodyB: 1, value: { x: 0, y: 3, z: 0 }, pointB: { x: 0, y: 3, z: 0 }, minDistance: 0.5, maxDistance: 1.5, springFrequency: 3, springDamping: 0.7 },
      ],
    };
    const result = await runReplayWasm(replay);
    expect(result.deterministic).toBe(true);
    const bob = result.bodies[1]!;
    expect(bob.position.y).toBeGreaterThan(0.5);
    expect(bob.position.y).toBeLessThan(3.6);
  });

  it("supports point, hinge and slider constraints with limits", async () => {
    const base = { value: { x: 0, y: 3, z: 0 }, pointB: { x: 0, y: 3, z: 0 } };
    const cases: Array<{ label: string; command: WasmReplayCommand }> = [
      { label: "point", command: { step: 0, kind: "addPointConstraint", body: 0, bodyB: 1, ...base } },
      { label: "hinge", command: { step: 0, kind: "addHingeConstraint", body: 0, bodyB: 1, ...base, axis: { x: 0, y: 0, z: 1 }, limitMin: -0.5, limitMax: 0.5 } },
      { label: "slider", command: { step: 0, kind: "addSliderConstraint", body: 0, bodyB: 1, ...base, axis: { x: 1, y: 0, z: 0 }, limitMin: -0.5, limitMax: 0.5 } },
    ];
    for (const item of cases) {
      const replay: WasmReplayDefinition = {
        version: 1,
        steps: 60,
        gravity: { x: 0, y: -9.81, z: 0 },
        bodies: [
          { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 4, z: 0 } },
          { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
        ],
        commands: [item.command],
      };
      const result = await runReplayWasm(replay);
      expect(result.deterministic, item.label).toBe(true);
      const bob = result.bodies[1]!;
      expect(bob.position.y, item.label).toBeGreaterThan(2.4);
      expect(bob.position.y, item.label).toBeLessThan(3.6);
    }
  });

  it("supports six DOF constraints with per-body frames and translation springs", async () => {
    const replay: WasmReplayDefinition = {
      version: 1,
      steps: 90,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 3, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 2.5, z: 0 } },
      ],
      commands: [
        {
          step: 0,
          kind: "addSixDofConstraint",
          body: 0,
          bodyB: 1,
          value: { x: 0, y: 3, z: 0 },
          pointB: { x: 0, y: 3, z: 0 },
          axisX: { x: 1, y: 0, z: 0 },
          axisY: { x: 0, y: 1, z: 0 },
          axisX2: { x: 0, y: 1, z: 0 },
          axisY2: { x: 0, y: 0, z: 1 },
          linearLimits: [{ mode: "free" }, { mode: "limited", min: -0.2, max: 0.2 }, { mode: "fixed" }],
          angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
          springFrequency: 4,
          springDamping: 0.8,
        },
      ],
    };
    const result = await runReplayWasm(replay);
    expect(result.deterministic).toBe(true);
    expect(result.bodies[1]!.position.y).toBeGreaterThan(1.5);
    expect(result.bodies[1]!.position.y).toBeLessThan(3.2);
  });

  it("rejects unsupported commands and invalid constraint limits", async () => {
    const baseBodies = [
      { shape: "box" as const, motion: "static" as const, params: [1, 1, 1], position: { x: 0, y: 0, z: 0 } },
      { shape: "box" as const, motion: "dynamic" as const, params: [0.5, 0.5, 0.5], position: { x: 0, y: 2, z: 0 } },
    ];
    await expect(runReplayWasm({ version: 1, steps: 2, bodies: baseBodies, commands: [{ step: 0, kind: "teleport", body: 1 }] })).rejects.toThrow(/Unsupported WASM replay command/);
    await expect(
      runReplayWasm({
        version: 1,
        steps: 2,
        bodies: baseBodies,
        commands: [{ step: 0, kind: "addHingeConstraint", body: 0, bodyB: 1, value: { x: 0, y: 0, z: 0 }, pointB: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 }, limitMin: 0.5, limitMax: 1 }],
      }),
    ).rejects.toThrow(/addHingeConstraint limits/);
    await expect(
      runReplayWasm({
        version: 1,
        steps: 2,
        bodies: baseBodies,
        commands: [{ step: 0, kind: "addPointConstraint", body: 0, bodyB: 1, value: { x: 0, y: 0, z: 0 }, pointB: { x: 0, y: 0, z: 0 }, springFrequency: 3, springDamping: 0.5 }],
      }),
    ).rejects.toThrow(/does not support springFrequency/);
  });
});
