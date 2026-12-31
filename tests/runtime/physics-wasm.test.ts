// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  createPhysicsSession,
  runReplayWasm,
  type WasmContactEvent,
  type WasmPhysicsSession,
  type WasmReplayBody,
  type WasmReplayCommand,
  type WasmReplayDefinition,
  type WasmTriggerEvent,
} from "../../packages/runtime/src/physics-wasm";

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
    expect(result.contactEvents.length).toBeGreaterThan(0);
    expect(result.contactEvents).toContainEqual(expect.objectContaining({ step: expect.any(Number), type: "enter", bodyA: 0, bodyB: 1 }));
    expect(result.contactEvents).toContainEqual(expect.objectContaining({ step: expect.any(Number), type: "stay", bodyA: 0, bodyB: 1 }));
    expect(result.contactEvents.some((event) => event.type === "solved" && event.linearImpulse.y > 1)).toBe(true);
    for (const event of result.contactEvents) {
      expect(event.step).toBeGreaterThanOrEqual(0);
      expect(event.step).toBeLessThan(120);
      expect(Number.isFinite(event.penetration)).toBe(true);
      expect(Number.isFinite(event.point.y)).toBe(true);
      expect(Number.isFinite(event.normal.y)).toBe(true);
    }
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
    expect(result.triggerEvents).toContainEqual({ step: expect.any(Number), type: "stay", bodyA: 0, bodyB: 1 });
    expect(result.triggerEvents).toContainEqual({ step: expect.any(Number), type: "exit", bodyA: 0, bodyB: 1 });
    const enter = result.triggerEvents.find((event) => event.type === "enter");
    const stay = result.triggerEvents.find((event) => event.type === "stay");
    const exit = result.triggerEvents.find((event) => event.type === "exit");
    expect(enter?.step ?? -1).toBeGreaterThanOrEqual(0);
    expect(stay?.step ?? -1).toBeGreaterThan(enter?.step ?? 0);
    expect(exit?.step ?? 0).toBeGreaterThan(stay?.step ?? 0);
    expect(result.contactEvents).toEqual([]);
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

  it("supports convex hull and static trimesh collision shapes deterministically", async () => {
    const groundMesh = {
      shape: "trimesh" as const,
      motion: "static" as const,
      params: [],
      vertices: [-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5],
      indices: [0, 1, 2, 0, 2, 3],
      position: { x: 0, y: 0, z: 0 },
    };
    const octahedron = {
      shape: "convex" as const,
      motion: "dynamic" as const,
      params: [],
      points: [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5],
      position: { x: 0, y: 2, z: 0 },
    };
    const result = await runReplayWasm({
      version: 1,
      steps: 120,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [groundMesh, octahedron],
    });
    expect(result.deterministic).toBe(true);
    const hull = result.bodies[1]!;
    expect(hull.position.y).toBeGreaterThan(0.25);
    expect(hull.position.y).toBeLessThan(0.35);
    expect(result.contactEvents.some((event) => event.bodyA === 0 && event.bodyB === 1 && event.type === "enter")).toBe(true);

    await expect(runReplayWasm({
      version: 1,
      steps: 1,
      bodies: [{ ...octahedron, shape: "trimesh", motion: "dynamic" }],
    })).rejects.toThrow(/trimesh must be static/);
    await expect(runReplayWasm({
      version: 1,
      steps: 1,
      bodies: [{ ...octahedron, points: [0, 0, 0, 1, 0, 0, 0, 1, 0] }],
    })).rejects.toThrow(/between 4 and 256 points/);
    await expect(runReplayWasm({
      version: 1,
      steps: 1,
      bodies: [{ ...groundMesh, indices: [0, 1, 4] }],
    })).rejects.toThrow(/mesh index out of range/);
  });
});

describe("Jolt WASM live physics session", () => {
  it("steps a persistent world, reports incremental bodies and cleans up on dispose", async () => {
    const session = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 2, z: 0 } },
      ],
    });
    expect(session.version).toBe(1);
    expect(session.bodyCount).toBe(2);
    expect(session.deltaSeconds).toBeCloseTo(1 / 60, 8);
    expect(session.stepIndex).toBe(0);
    const initial = session.bodies();
    expect(initial[1]!.position.y).toBeCloseTo(2, 5);
    let last = session.step();
    for (let index = 1; index < 120; index += 1) last = session.step();
    expect(session.stepIndex).toBe(120);
    expect(last.step).toBe(119);
    expect(last.bodies[1]!.position.y).toBeGreaterThan(0.42);
    expect(last.bodies[1]!.position.y).toBeLessThan(0.65);
    expect(last.bodies[1]!.linearVelocity.y).toBeLessThan(1);
    expect(initial[1]!.position.y).toBeCloseTo(2, 5);
    session.dispose();
    expect(session.bodies()).toEqual([]);
    expect(() => session.step()).toThrow(/disposed/);
  });

  it("drains trigger events with completed step indices while stepping live", async () => {
    const session: WasmPhysicsSession = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [1, 1, 1], position: { x: 0, y: 3, z: 0 }, trigger: true },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 6, z: 0 } },
      ],
    });
    const events: WasmTriggerEvent[] = [];
    for (let index = 0; index < 90; index += 1) {
      const result = session.step();
      expect(result.step).toBe(index);
      events.push(...result.triggerEvents);
    }
    expect(events.some((event) => event.type === "enter" && event.bodyA === 0 && event.bodyB === 1)).toBe(true);
    expect(events.some((event) => event.type === "stay" && event.bodyA === 0 && event.bodyB === 1)).toBe(true);
    expect(events.some((event) => event.type === "exit" && event.bodyA === 0 && event.bodyB === 1)).toBe(true);
    for (const event of events) {
      expect(event.step).toBeGreaterThanOrEqual(0);
      expect(event.step).toBeLessThan(90);
    }
    session.dispose();
  });

  it("reports live contact points, normals and solved impulses for collisions", async () => {
    const session = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 2, z: 0 } },
      ],
    });
    const events: WasmContactEvent[] = [];
    for (let index = 0; index < 120; index += 1) {
      const result = session.step();
      for (const event of result.contactEvents) expect(event.step).toBe(index);
      events.push(...result.contactEvents);
    }
    const enter = events.find((event) => event.type === "enter" && event.bodyA === 0 && event.bodyB === 1);
    expect(enter).toBeDefined();
    expect(enter!.normal.x).toBeCloseTo(0, 2);
    expect(enter!.normal.y).toBeCloseTo(1, 2);
    expect(enter!.normal.z).toBeCloseTo(0, 2);
    expect(enter!.point.x).toBeCloseTo(0, 1);
    expect(enter!.point.z).toBeCloseTo(0, 1);
    expect(enter!.point.y).toBeGreaterThan(-0.2);
    expect(enter!.point.y).toBeLessThan(0.2);
    expect(Number.isFinite(enter!.penetration)).toBe(true);
    expect(events.some((event) => event.type === "stay" && event.bodyA === 0 && event.bodyB === 1)).toBe(true);
    const solved = events.filter((event) => event.type === "solved" && event.bodyA === 0 && event.bodyB === 1);
    expect(solved.length).toBeGreaterThan(0);
    const peak = solved.reduce((best, event) => (event.linearImpulse.y > best.linearImpulse.y ? event : best), solved[0]!);
    expect(peak.normal.y).toBeCloseTo(1, 2);
    expect(peak.linearImpulse.y).toBeGreaterThan(1);
    expect(peak.point.y).toBeGreaterThan(-0.2);
    expect(peak.point.y).toBeLessThan(0.2);
    session.dispose();

    const sensorSession = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [1, 1, 1], position: { x: 0, y: 3, z: 0 }, trigger: true },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 6, z: 0 } },
      ],
    });
    let triggerEventCount = 0;
    for (let index = 0; index < 90; index += 1) {
      const result = sensorSession.step();
      expect(result.contactEvents).toEqual([]);
      triggerEventCount += result.triggerEvents.length;
    }
    expect(triggerEventCount).toBeGreaterThan(0);
    sensorSession.dispose();
  });

  it("applies live commands, validates world definitions and rejects unsupported live constraints", async () => {
    const session = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 5, z: 0 } },
      ],
    });
    session.applyCommand({ step: 0, kind: "applyImpulse", body: 1, value: { x: 0, y: 4000, z: 0 } });
    for (let index = 0; index < 12; index += 1) session.step();
    expect(session.bodies()[1]!.position.y).toBeGreaterThan(5.5);
    session.applyCommand({ step: 0, kind: "setGravity", value: { x: 0, y: 0, z: 0 } });
    session.applyCommand({ step: 0, kind: "setVelocity", body: 1, value: { x: 0, y: 0, z: 0 } });
    const floatingY = session.bodies()[1]!.position.y;
    for (let index = 0; index < 10; index += 1) session.step();
    expect(session.bodies()[1]!.position.y).toBeCloseTo(floatingY, 1);
    session.applyCommand({ step: 0, kind: "applyTorque", body: 1, value: { x: 0, y: 0, z: 2 } });
    session.step();
    expect(Math.hypot(
      session.bodies()[1]!.linearVelocity.x,
      session.bodies()[1]!.linearVelocity.y,
      session.bodies()[1]!.linearVelocity.z,
    )).toBeLessThan(1);
    expect(() => session.applyCommand({ step: 0, kind: "teleport", body: 1 })).toThrow(/Unsupported live WASM command/);
    session.applyCommand({ step: 0, kind: "removeBody", body: 1 });
    expect(session.step().bodies[1]!.removed).toBe(true);
    expect(() => session.applyCommand({ step: 0, kind: "setVelocity", body: 1, value: { x: 0, y: 0, z: 0 } })).toThrow(/removed body/);
    session.dispose();
    await expect(createPhysicsSession({ bodies: [] })).rejects.toThrow(/non-empty 'bodies'/);
    await expect(createPhysicsSession({
      fixedDeltaSeconds: 0.5,
      bodies: [{ shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 1, z: 0 } }],
    })).rejects.toThrow(/fixedDeltaSeconds/);
    const asymmetric = new Array<number>(32).fill(0xffffffff);
    asymmetric[0] = 0;
    await expect(createPhysicsSession({
      collisionMatrix: asymmetric,
      bodies: [{ shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 1, z: 0 } }],
    })).rejects.toThrow(/symmetric/);
  });

  it("applies live constraint commands with springs and limits", async () => {
    const base = { value: { x: 0, y: 3, z: 0 }, pointB: { x: 0, y: 3, z: 0 } };
    const cases: Array<{
      label: string;
      bodies: WasmReplayBody[];
      command: WasmReplayCommand;
      steps: number;
      minY: number;
      maxY: number;
    }> = [
      {
        label: "distance spring",
        bodies: [
          { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 5, z: 0 } },
          { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
        ],
        command: { step: 0, kind: "addDistanceConstraint", body: 0, bodyB: 1, ...base, minDistance: 0.5, maxDistance: 1.5, springFrequency: 3, springDamping: 0.7 },
        steps: 120,
        minY: 0.5,
        maxY: 3.6,
      },
      {
        label: "point",
        bodies: [
          { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 4, z: 0 } },
          { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
        ],
        command: { step: 0, kind: "addPointConstraint", body: 0, bodyB: 1, ...base },
        steps: 60,
        minY: 2.4,
        maxY: 3.6,
      },
      {
        label: "hinge",
        bodies: [
          { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 4, z: 0 } },
          { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
        ],
        command: { step: 0, kind: "addHingeConstraint", body: 0, bodyB: 1, ...base, axis: { x: 0, y: 0, z: 1 }, limitMin: -0.5, limitMax: 0.5 },
        steps: 60,
        minY: 2.4,
        maxY: 3.6,
      },
      {
        label: "six DOF",
        bodies: [
          { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 3, z: 0 } },
          { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 2.5, z: 0 } },
        ],
        command: {
          step: 0,
          kind: "addSixDofConstraint",
          body: 0,
          bodyB: 1,
          ...base,
          axisX: { x: 1, y: 0, z: 0 },
          axisY: { x: 0, y: 1, z: 0 },
          axisX2: { x: 0, y: 1, z: 0 },
          axisY2: { x: 0, y: 0, z: 1 },
          linearLimits: [{ mode: "free" }, { mode: "limited", min: -0.2, max: 0.2 }, { mode: "fixed" }],
          angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
          springFrequency: 4,
          springDamping: 0.8,
        },
        steps: 90,
        minY: 1.5,
        maxY: 3.2,
      },
    ];
    for (const item of cases) {
      const session = await createPhysicsSession({ gravity: { x: 0, y: -9.81, z: 0 }, bodies: item.bodies });
      expect(session.applyCommand(item.command), item.label).toBe(1);
      expect(session.constraintCount, item.label).toBe(1);
      for (let index = 0; index < item.steps; index += 1) session.step();
      const bob = session.bodies()[1]!;
      expect(bob.position.y, item.label).toBeGreaterThan(item.minY);
      expect(bob.position.y, item.label).toBeLessThan(item.maxY);
      expect(session.constraintCount, item.label).toBe(1);
      expect(session.removeConstraint(1), item.label).toBe(true);
      expect(session.constraintCount, item.label).toBe(0);
      expect(session.removeConstraint(1), item.label).toBe(false);
      session.dispose();
    }

    const session = await createPhysicsSession({
      bodies: [
        { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 4, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
      ],
    });
    expect(session.constraintCount).toBe(0);
    expect(() => session.removeConstraint(0)).toThrow(/positive integer/);
    expect(() => session.removeConstraint(1.5)).toThrow(/positive integer/);
    expect(() => session.applyCommand({ step: 0, kind: "addPointConstraint", body: 0, bodyB: 5, ...base })).toThrow(/invalid bodyB/);
    expect(() => session.applyCommand({ step: 0, kind: "addHingeConstraint", body: 0, bodyB: 1, ...base, axis: { x: 0, y: 0, z: 1 }, limitMin: 0.5, limitMax: 1 })).toThrow(/limits/);
    session.applyCommand({ step: 0, kind: "removeBody", body: 1 });
    expect(() => session.applyCommand({ step: 0, kind: "addDistanceConstraint", body: 0, bodyB: 1, ...base, minDistance: 0.5, maxDistance: 1 })).toThrow(/targets removed body/);
    session.dispose();
    expect(session.constraintCount).toBe(0);
    expect(() => session.removeConstraint(1)).toThrow(/disposed/);
  });

  it("creates constraints between bodies whose locks map to the same mutex slot", async () => {
    const anchor = { x: 0, y: 3, z: 0 };
    const session = await createPhysicsSession({
      gravity: { x: 0, y: 0, z: 0 },
      bodies: [
        { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 5, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 3, z: 0 } },
        { shape: "sphere", motion: "dynamic", params: [0.5], position: { x: 0, y: 3, z: 0 } },
      ],
    });
    expect(session.applyCommand({ step: 0, kind: "addPointConstraint", body: 0, bodyB: 2, value: anchor, pointB: anchor })).toBe(1);
    expect(session.applyCommand({ step: 0, kind: "addDistanceConstraint", body: 0, bodyB: 2, value: anchor, pointB: anchor, minDistance: 0.5, maxDistance: 1.5 })).toBe(2);
    expect(session.constraintCount).toBe(2);
    expect(session.removeConstraint(1)).toBe(true);
    expect(session.removeConstraint(2)).toBe(true);
    expect(session.constraintCount).toBe(0);
    session.dispose();
  });

  it("stacked point, hinge and slider constraints on one body pair stay deterministic", async () => {
    const pivot = { x: 0, y: 3, z: 0 };
    const bodies: WasmReplayBody[] = [
      { shape: "box", motion: "static", params: [0.5, 0.5, 0.5], position: { x: 0, y: 3, z: 0 } },
      { shape: "sphere", motion: "dynamic", params: [0.25], position: { x: 0, y: 2.5, z: 0 } },
    ];
    const commands: WasmReplayCommand[] = [
      { step: 0, kind: "addPointConstraint", body: 0, bodyB: 1, value: pivot, pointB: pivot },
      { step: 0, kind: "addHingeConstraint", body: 0, bodyB: 1, value: pivot, pointB: pivot, axis: { x: 0, y: 0, z: 1 }, limitMin: -0.5, limitMax: 0.5 },
      { step: 0, kind: "addSliderConstraint", body: 0, bodyB: 1, value: pivot, pointB: pivot, axis: { x: 1, y: 0, z: 0 }, limitMin: 0, limitMax: 0.5 },
    ];
    const replay = await runReplayWasm({
      version: 1,
      fixedDeltaSeconds: 1 / 60,
      steps: 60,
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies,
      commands,
    });
    expect(replay.deterministic).toBe(true);
    const bob = replay.bodies[1]!;
    expect(bob.position.y).toBeGreaterThan(2.3);
    expect(bob.position.y).toBeLessThan(2.6);
    expect(Math.abs(bob.position.x)).toBeLessThan(0.05);

    const session = await createPhysicsSession({ gravity: { x: 0, y: -9.81, z: 0 }, bodies });
    const ids = commands.map((command) => session.applyCommand(command));
    expect(ids).toEqual([1, 2, 3]);
    expect(session.constraintCount).toBe(3);
    for (let index = 0; index < 60; index += 1) session.step();
    expect(session.bodies()[1]!.position.y).toBeCloseTo(bob.position.y, 5);
    expect(session.removeConstraint(2)).toBe(true);
    expect(session.constraintCount).toBe(2);
    expect(session.removeConstraint(1)).toBe(true);
    expect(session.removeConstraint(3)).toBe(true);
    expect(session.constraintCount).toBe(0);
    session.dispose();
  });

  it("casts layer-filtered rays against live session bodies", async () => {
    const session = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 }, collisionLayer: 0 },
        { shape: "box", motion: "static", params: [1, 1, 1], position: { x: 0, y: 3, z: 0 }, collisionLayer: 1 },
        { shape: "sphere", motion: "static", params: [0.5], position: { x: 3, y: 2, z: 0 }, collisionLayer: 2 },
      ],
    });
    const boxHit = session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20);
    expect(boxHit).not.toBeNull();
    expect(boxHit!.body).toBe(1);
    expect(boxHit!.distance).toBeCloseTo(1, 2);
    expect(boxHit!.point.x).toBeCloseTo(0, 5);
    expect(boxHit!.point.y).toBeCloseTo(4, 2);
    expect(boxHit!.point.z).toBeCloseTo(0, 5);
    const scaledHit = session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -2, z: 0 }, 20);
    expect(scaledHit!.body).toBe(1);
    expect(scaledHit!.distance).toBeCloseTo(1, 2);
    expect(scaledHit!.point.y).toBeCloseTo(4, 2);

    expect(session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 2)).toBeNull();
    const sphereHit = session.castRay({ x: 3, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 2);
    expect(sphereHit).not.toBeNull();
    expect(sphereHit!.body).toBe(2);
    expect(sphereHit!.distance).toBeCloseTo(2.5, 2);
    expect(session.castRay({ x: 3, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 1)).toBeNull();
    expect(session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 0)).toBeNull();
    expect(session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 }, 20)).toBeNull();
    expect(session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 0.5)).toBeNull();

    session.applyCommand({ step: 0, kind: "removeBody", body: 1 });
    const groundHit = session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20);
    expect(groundHit).not.toBeNull();
    expect(groundHit!.body).toBe(0);
    expect(groundHit!.distance).toBeCloseTo(5, 2);
    expect(groundHit!.point.y).toBeCloseTo(0, 2);

    expect(() => session.castRay({ x: Number.NaN, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20)).toThrow(/finite origin/);
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: Number.POSITIVE_INFINITY, z: 0 }, 20)).toThrow(/finite direction/);
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 0 }, 20)).toThrow(/non-zero/);
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 0)).toThrow(/maxDistance/);
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, -1)).toThrow(/layerMask/);
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1.5)).toThrow(/layerMask/);
    session.dispose();
    expect(() => session.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20)).toThrow(/disposed/);
  });

  it("steps convex hull and trimesh bodies in a live session", async () => {
    const session = await createPhysicsSession({
      gravity: { x: 0, y: -9.81, z: 0 },
      bodies: [
        {
          shape: "trimesh",
          motion: "static",
          params: [],
          vertices: [-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5],
          indices: [0, 1, 2, 0, 2, 3],
          position: { x: 0, y: 0, z: 0 },
        },
        {
          shape: "convex",
          motion: "dynamic",
          params: [],
          points: [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5],
          position: { x: 0, y: 2, z: 0 },
        },
      ],
    });
    for (let index = 0; index < 120; index += 1) session.step();
    const hull = session.bodies()[1]!;
    expect(hull.position.y).toBeGreaterThan(0.25);
    expect(hull.position.y).toBeLessThan(0.35);
    session.dispose();
  });
});
