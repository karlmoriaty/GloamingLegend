// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { createCharacterController } from "../../packages/runtime/src/character-controller";
import {
  createPhysicsSession,
  type WasmPhysicsSession,
  type WasmReplayBody,
} from "../../packages/runtime/src/physics-wasm";

const FLOOR: WasmReplayBody = {
  shape: "plane",
  motion: "static",
  params: [],
  position: { x: 0, y: 0, z: 0 },
};

const WALL: WasmReplayBody = {
  shape: "box",
  motion: "static",
  params: [0.25, 1.5, 2],
  position: { x: 2.5, y: 1.5, z: 0 },
};

async function withSession<T>(bodies: WasmReplayBody[], run: (session: WasmPhysicsSession) => T): Promise<T> {
  const session = await createPhysicsSession({ bodies });
  try {
    return run(session);
  } finally {
    session.dispose();
  }
}

describe("WASM physics character controller", () => {
  it("settles on the floor and stops at a wall", async () => {
    await withSession([FLOOR, WALL], (session) => {
      const controller = createCharacterController({
        session,
        position: { x: 0, y: 1.2, z: 0 },
        radius: 0.3,
        height: 1.8,
      });
      const settled = controller.update(1);
      expect(settled.grounded).toBe(true);
      expect(settled.position.y).toBeCloseTo(0.91, 5);
      expect(settled.velocity.y).toBe(0);

      const walked = controller.update(1, { velocity: { x: 6, z: 0 } });
      expect(walked.grounded).toBe(true);
      expect(walked.position.x).toBeGreaterThan(1.85);
      expect(walked.position.x).toBeLessThanOrEqual(1.95);
      expect(walked.position.z).toBe(0);
      expect(walked.velocity.x).toBe(0);
    });
  });

  it("jumps and lands back on the floor", async () => {
    await withSession([FLOOR], (session) => {
      const controller = createCharacterController({
        session,
        position: { x: 0, y: 1.2, z: 0 },
      });
      controller.update(1);
      const launched = controller.update(1 / 60, { jump: true });
      expect(launched.grounded).toBe(false);
      expect(launched.velocity.y).toBeGreaterThan(0);
      expect(launched.position.y).toBeGreaterThan(0.91);

      let maxY = launched.position.y;
      for (let frame = 0; frame < 120; frame += 1) {
        const state = controller.update(1 / 60);
        maxY = Math.max(maxY, state.position.y);
      }
      expect(maxY).toBeGreaterThan(1.8);
      const landed = controller.state;
      expect(landed.grounded).toBe(true);
      expect(landed.position.y).toBeCloseTo(0.91, 5);
      expect(landed.velocity.y).toBe(0);
    });
  });

  it("slides along a wall while keeping movement on the free axis", async () => {
    await withSession([FLOOR, WALL], (session) => {
      const controller = createCharacterController({
        session,
        position: { x: 0, y: 1.2, z: 0 },
        radius: 0.3,
        height: 1.8,
      });
      controller.update(1);
      const moved = controller.update(1, { velocity: { x: 6, z: 1 } });
      expect(moved.position.x).toBeLessThanOrEqual(1.95);
      expect(moved.position.x).toBeGreaterThan(1.85);
      expect(moved.position.z).toBeGreaterThan(0.9);
      expect(moved.grounded).toBe(true);
    });
  });

  it("clamps upward motion at a ceiling before falling", async () => {
    const ceiling: WasmReplayBody = {
      shape: "box",
      motion: "static",
      params: [2, 0.1, 2],
      position: { x: 0, y: 3, z: 0 },
    };
    await withSession([FLOOR, ceiling], (session) => {
      const controller = createCharacterController({
        session,
        position: { x: 0, y: 1.2, z: 0 },
        jumpSpeed: 10,
      });
      controller.update(1);
      const launched = controller.update(1 / 60, { jump: true });
      expect(launched.grounded).toBe(false);

      let maxY = launched.position.y;
      let stoppedAtCeiling = false;
      for (let frame = 0; frame < 30; frame += 1) {
        const state = controller.update(1 / 60);
        maxY = Math.max(maxY, state.position.y);
        if (state.position.y >= 1.98 && state.velocity.y === 0) stoppedAtCeiling = true;
      }
      expect(stoppedAtCeiling).toBe(true);
      expect(maxY).toBeLessThanOrEqual(1.995);
      expect(maxY).toBeGreaterThan(1.9);

      for (let frame = 0; frame < 150; frame += 1) controller.update(1 / 60);
      expect(controller.state.grounded).toBe(true);
      expect(controller.state.position.y).toBeCloseTo(0.91, 5);
    });
  });

  it("falls without ground under the query layer mask and supports teleport", async () => {
    await withSession([FLOOR], (session) => {
      const controller = createCharacterController({
        session,
        position: { x: 0, y: 3, z: 0 },
        layerMask: 0xfffffffe,
      });
      const first = controller.update(1 / 60);
      expect(first.grounded).toBe(false);
      expect(first.position.y).toBeLessThan(3);
      const second = controller.update(1 / 60);
      expect(second.position.y).toBeLessThan(first.position.y);

      controller.teleport({ x: 1, y: 5, z: 2 });
      expect(controller.state).toEqual({
        position: { x: 1, y: 5, z: 2 },
        velocity: { x: 0, y: 0, z: 0 },
        grounded: false,
      });
    });
  });

  it("rejects invalid configuration and inputs", async () => {
    await withSession([FLOOR], (session) => {
      expect(() => createCharacterController({ session, position: { x: 0, y: 1, z: 0 }, radius: 0 })).toThrow(/radius/i);
      expect(() =>
        createCharacterController({ session, position: { x: 0, y: 1, z: 0 }, radius: 0.5, height: 0.9 }),
      ).toThrow(/twice the radius/i);
      expect(() => createCharacterController({ session, position: { x: Number.NaN, y: 1, z: 0 } })).toThrow(/finite/i);
      expect(() =>
        createCharacterController({ session, position: { x: 0, y: 1, z: 0 }, layerMask: -1 }),
      ).toThrow(/layerMask/i);

      const controller = createCharacterController({ session, position: { x: 0, y: 1, z: 0 } });
      expect(() => controller.update(0)).toThrow(/deltaSeconds/i);
      expect(() => controller.update(Number.NaN)).toThrow(/deltaSeconds/i);
      expect(() => controller.update(1 / 60, { velocity: { x: Number.NaN, z: 0 } })).toThrow(/velocity/i);
      expect(() => controller.teleport({ x: 0, y: Number.POSITIVE_INFINITY, z: 0 })).toThrow(/finite/i);
    });
  });
});
