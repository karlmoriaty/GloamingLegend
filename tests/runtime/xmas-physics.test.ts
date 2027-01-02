// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  XMAS_CANDY_COUNT,
  XMAS_FIXED_DELTA,
  XMAS_GIFT_COUNT,
  XMAS_GRAVITY_Y,
  buildChristmasPhysicsDescriptors,
  buildChristmasPhysicsScene,
  toChristmasWasmBodies,
} from "../../apps/interior-viewer/src/xmasPhysicsScene";
import { buildScenePhysicsWorld, createScenePhysicsPlayback, readScenePhysicsSettings } from "../../packages/runtime/src/index";
import { createPhysicsSession } from "../../packages/runtime/src/physics-wasm";

describe("Merry Christmas physics scene descriptors", () => {
  it("describes floor, gifts, candies and trigger bowl in deterministic order", () => {
    const bodies = buildChristmasPhysicsDescriptors();
    expect(bodies).toHaveLength(1 + XMAS_GIFT_COUNT + XMAS_CANDY_COUNT + 1);
    expect(new Set(bodies.map((body) => body.id)).size).toBe(bodies.length);
    expect(bodies[0]).toEqual({
      id: "xmas-floor",
      shape: "plane",
      motion: "static",
      params: [],
      position: { x: 0, y: 0.02, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      friction: 0.62,
      restitution: 0.18,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });
    const gift = bodies.find((body) => body.id === "xmas-gift-0");
    expect(gift).toMatchObject({
      shape: "box",
      motion: "dynamic",
      params: [0.12, 0.09, 0.12],
      position: { x: -0.45, y: 0.55, z: -0.2 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      friction: 0.5,
      restitution: 0.24,
      linearDamping: 0.06,
      angularDamping: 0.12,
      trigger: false,
    });
    const candy = bodies.find((body) => body.id === "xmas-candy-0");
    expect(candy).toMatchObject({
      shape: "sphere",
      motion: "dynamic",
      params: [0.065],
      position: { x: 1.89, y: 1.55, z: 0.25 },
      friction: 0.4,
      restitution: 0.38,
      linearDamping: 0.05,
      angularDamping: 0.1,
      trigger: false,
    });
    expect(bodies.at(-1)).toMatchObject({
      id: "xmas-bowl-trigger",
      shape: "box",
      motion: "static",
      params: [0.56, 0.25, 0.56],
      position: { x: 1.55, y: 0.3, z: 0.25 },
      trigger: true,
    });
  });

  it("assembles into a runtime scene physics world matching metadata", () => {
    const descriptors = buildChristmasPhysicsDescriptors();
    const root = buildChristmasPhysicsScene(descriptors);
    expect(readScenePhysicsSettings(root)).toEqual({
      gravity: [0, XMAS_GRAVITY_Y, 0],
      fixedDeltaSeconds: XMAS_FIXED_DELTA,
      solver: {
        velocitySteps: 12,
        positionSteps: 2,
        baumgarte: 0.2,
        speculativeContactDistance: 0.02,
        penetrationSlop: 0.02,
        minVelocityForRestitution: 1,
        timeBeforeSleep: 0.5,
        pointVelocitySleepThreshold: 0.03,
      },
      joints: [],
    });
    const world = buildScenePhysicsWorld(root);
    expect(world.gravity).toEqual({ x: 0, y: XMAS_GRAVITY_Y, z: 0 });
    expect(world.fixedDeltaSeconds).toBe(XMAS_FIXED_DELTA);
    expect(world.solver?.velocitySteps).toBe(12);
    expect(world.bodies).toHaveLength(descriptors.length);
    expect(Object.keys(world.bodyIndexByNodeId)).toHaveLength(descriptors.length);
    expect(world.bodies.filter((body) => body.shape === "plane" && body.motion === "static")).toHaveLength(1);
    expect(world.bodies.filter((body) => body.shape === "box" && body.motion === "dynamic")).toHaveLength(XMAS_GIFT_COUNT);
    expect(world.bodies.filter((body) => body.shape === "sphere" && body.motion === "dynamic")).toHaveLength(XMAS_CANDY_COUNT);
    expect(world.bodies.filter((body) => body.trigger)).toHaveLength(1);

    for (const descriptor of descriptors) {
      const index = world.bodyIndexByNodeId[descriptor.id];
      expect(index).toBeTypeOf("number");
      const assembled = world.bodies[index!]!;
      expect(assembled.nodeId).toBe(descriptor.id);
      expect(assembled.shape).toBe(descriptor.shape);
      expect(assembled.motion).toBe(descriptor.motion);
      expect(assembled.params).toEqual(descriptor.params);
      expect(assembled.position).toEqual(descriptor.position);
      const rotationDot =
        assembled.rotation.x * descriptor.rotation.x +
        assembled.rotation.y * descriptor.rotation.y +
        assembled.rotation.z * descriptor.rotation.z +
        assembled.rotation.w * descriptor.rotation.w;
      const rotationSign = rotationDot < 0 ? -1 : 1;
      expect(assembled.rotation.x).toBeCloseTo(rotationSign * descriptor.rotation.x, 4);
      expect(assembled.rotation.y).toBeCloseTo(rotationSign * descriptor.rotation.y, 4);
      expect(assembled.rotation.z).toBeCloseTo(rotationSign * descriptor.rotation.z, 4);
      expect(assembled.rotation.w).toBeCloseTo(rotationSign * descriptor.rotation.w, 4);
      expect(assembled.friction).toBe(descriptor.friction);
      expect(assembled.restitution).toBe(descriptor.restitution);
      expect(assembled.linearDamping).toBe(descriptor.linearDamping);
      expect(assembled.angularDamping).toBe(descriptor.angularDamping);
      expect(assembled.collisionLayer).toBe(descriptor.collisionLayer);
      expect(assembled.trigger).toBe(descriptor.trigger);
    }
  });

  it("drives a deterministic WASM live session from the same descriptors", async () => {
    const bodies = toChristmasWasmBodies(buildChristmasPhysicsDescriptors());
    const options = {
      fixedDeltaSeconds: XMAS_FIXED_DELTA,
      gravity: { x: 0, y: XMAS_GRAVITY_Y, z: 0 },
      solver: { velocitySteps: 12 },
      bodies,
    };
    const first = await createPhysicsSession(options);
    const second = await createPhysicsSession(options);
    try {
      expect(first.bodyCount).toBe(1 + XMAS_GIFT_COUNT + XMAS_CANDY_COUNT + 1);
      for (let step = 0; step < 3; step += 1) {
        first.step();
        second.step();
      }
      expect(first.bodies()).toEqual(second.bodies());
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("drives the Christmas metadata scene through runtime scene physics playback", async () => {
    const root = buildChristmasPhysicsScene();
    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.bodyCount).toBe(1 + XMAS_GIFT_COUNT + XMAS_CANDY_COUNT + 1);
      const gift = root.getObjectByName("xmas-gift-0")!;
      const floor = root.getObjectByName("xmas-floor")!;
      const startY = gift.position.y;
      expect(playback!.advance(0.1)).toBeGreaterThan(0);
      expect(playback!.stepIndex).toBeGreaterThan(0);
      expect(gift.position.y).toBeLessThan(startY);
      expect(floor.position.y).toBeCloseTo(0.02);
      expect(playback!.setGravity({ x: 0, y: 0, z: 0 })).toBe(true);
    } finally {
      playback?.dispose();
    }
  });
});
