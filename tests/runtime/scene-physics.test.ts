// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  readPhysicsBody,
  readScenePhysicsSettings,
  type ScenePhysicsSettings,
} from "../../packages/runtime/src/index";

function sceneWithLegend(legend: Record<string, unknown>): THREE.Object3D {
  const group = new THREE.Group();
  group.userData = { gloamingLegend: legend };
  return group;
}

function joint(overrides: Record<string, unknown>) {
  return {
    id: "joint-1",
    kind: "distance",
    bodyA: "a",
    bodyB: "b",
    pointA: [0, 0, 0],
    pointB: [0, 1, 0],
    min: 0.5,
    max: 2,
    ...overrides,
  };
}

function axisLimits(mode: "fixed" | "free" | "limited") {
  return [0, 1, 2].map(() => (mode === "limited" ? { mode, min: -0.5, max: 0.5 } : { mode }));
}

describe("scene physics extras runtime reader", () => {
  it("returns null when physics extras are absent", () => {
    expect(readScenePhysicsSettings(new THREE.Group())).toBeNull();
    expect(readScenePhysicsSettings(sceneWithLegend({ physics: "nope" }))).toBeNull();
  });

  it("reads scene gravity, fixed delta, collision matrix, solver and joints", () => {
    const matrix = new Array<number>(32).fill(0xffffffff);
    const settings = readScenePhysicsSettings(
      sceneWithLegend({
        physics: {
          gravity: [0, -3.71, 0],
          fixedDeltaSeconds: 0.02,
          collisionMatrix: matrix,
          solver: {
            velocitySteps: 14,
            positionSteps: 4,
            baumgarte: 0.3,
            speculativeContactDistance: 0.03,
            penetrationSlop: 0.04,
            minVelocityForRestitution: 1.5,
            timeBeforeSleep: 0.8,
            pointVelocitySleepThreshold: 0.05,
          },
          joints: [
            joint({ id: "rope", kind: "distance", springFrequency: 4, springDamping: 0.8 }),
            joint({
              id: "door",
              kind: "hinge",
              axis: [0, 1, 0],
              min: -0.5,
              max: 0.5,
              springFrequency: undefined,
              springDamping: undefined,
            }),
            joint({
              id: "hinge-six",
              kind: "sixdof",
              bodyB: "c",
              min: undefined,
              max: undefined,
              axisX: [1, 0, 0],
              axisY: [0, 1, 0],
              axisX2: [0, 0, 1],
              axisY2: [0, 1, 0],
              linearLimits: axisLimits("limited"),
              angularLimits: axisLimits("free"),
              springFrequency: 3,
              springDamping: 0.5,
            }),
          ],
        },
      }),
    );
    expect(settings).toEqual<ScenePhysicsSettings>({
      gravity: [0, -3.71, 0],
      fixedDeltaSeconds: 0.02,
      collisionMatrix: matrix,
      solver: {
        velocitySteps: 14,
        positionSteps: 4,
        baumgarte: 0.3,
        speculativeContactDistance: 0.03,
        penetrationSlop: 0.04,
        minVelocityForRestitution: 1.5,
        timeBeforeSleep: 0.8,
        pointVelocitySleepThreshold: 0.05,
      },
      joints: [
        {
          id: "rope",
          kind: "distance",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 1, 0],
          min: 0.5,
          max: 2,
          springFrequency: 4,
          springDamping: 0.8,
        },
        {
          id: "door",
          kind: "hinge",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 1, 0],
          axis: [0, 1, 0],
          min: -0.5,
          max: 0.5,
        },
        {
          id: "hinge-six",
          kind: "sixdof",
          bodyA: "a",
          bodyB: "c",
          pointA: [0, 0, 0],
          pointB: [0, 1, 0],
          axisX: [1, 0, 0],
          axisY: [0, 1, 0],
          axisX2: [0, 0, 1],
          axisY2: [0, 1, 0],
          linearLimits: axisLimits("limited"),
          angularLimits: axisLimits("free"),
          springFrequency: 3,
          springDamping: 0.5,
        },
      ],
    });
  });

  it("finds physics extras on nested glTF scene roots", () => {
    const outer = new THREE.Scene();
    const gltfScene = sceneWithLegend({
      physics: { gravity: [0, -1, 0], fixedDeltaSeconds: 1 / 30, joints: [] },
    });
    outer.add(gltfScene);
    expect(readScenePhysicsSettings(outer)).toEqual({
      gravity: [0, -1, 0],
      fixedDeltaSeconds: 1 / 30,
      joints: [],
    });
  });

  it("falls back to defaults and drops malformed optional data", () => {
    const settings = readScenePhysicsSettings(
      sceneWithLegend({
        physics: {
          gravity: [0, "bad", 0],
          fixedDeltaSeconds: 0.5,
          collisionMatrix: new Array<number>(31).fill(0),
          solver: { velocitySteps: 0, positionSteps: 99, baumgarte: 0.4, penetrationSlop: Number.NaN },
          joints: [
            null,
            { id: "", kind: "distance", bodyA: "a", bodyB: "b", pointA: [0, 0, 0], pointB: [0, 0, 0] },
            joint({ id: "bad-kind", kind: "spring" }),
            joint({ id: "bad-point", pointA: [0, 1] }),
            joint({ id: "bad-six", kind: "sixdof" }),
            joint({ id: "good", kind: "point", min: undefined, max: undefined }),
          ],
        },
      }),
    );
    expect(settings).toEqual({
      gravity: [0, -9.81, 0],
      fixedDeltaSeconds: 1 / 60,
      solver: {
        velocitySteps: 10,
        positionSteps: 2,
        baumgarte: 0.4,
        speculativeContactDistance: 0.02,
        penetrationSlop: 0.02,
        minVelocityForRestitution: 1,
        timeBeforeSleep: 0.5,
        pointVelocitySleepThreshold: 0.03,
      },
      joints: [
        {
          id: "good",
          kind: "point",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 1, 0],
        },
      ],
    });
  });

  it("rejects asymmetric or out-of-range collision matrices", () => {
    const asymmetric = new Array<number>(32).fill(0xffffffff);
    asymmetric[0] = 0xfffffffd;
    expect(
      readScenePhysicsSettings(sceneWithLegend({ physics: { collisionMatrix: asymmetric } })),
    ).toEqual({ gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60, joints: [] });
    const outOfRange = new Array<number>(32).fill(0xffffffff);
    outOfRange[3] = 0x100000000;
    expect(
      readScenePhysicsSettings(sceneWithLegend({ physics: { collisionMatrix: outOfRange } }))?.collisionMatrix,
    ).toBeUndefined();
  });
});

describe("node physicsBody extras runtime reader", () => {
  it("returns null when physicsBody extras are absent", () => {
    expect(readPhysicsBody(new THREE.Group())).toBeNull();
    expect(readPhysicsBody(sceneWithLegend({ physicsBody: null }))).toBeNull();
  });

  it("reads exported motion, material and collision fields with defaults", () => {
    expect(readPhysicsBody(sceneWithLegend({ physicsBody: { motion: "dynamic" } }))).toEqual({
      motion: "dynamic",
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });
    expect(
      readPhysicsBody(
        sceneWithLegend({
          physicsBody: {
            motion: "kinematic",
            friction: 0.3,
            restitution: 0.8,
            linearDamping: 0.25,
            angularDamping: 0.5,
            collisionLayer: 7,
            trigger: true,
          },
        }),
      ),
    ).toEqual({
      motion: "kinematic",
      friction: 0.3,
      restitution: 0.8,
      linearDamping: 0.25,
      angularDamping: 0.5,
      collisionLayer: 7,
      trigger: true,
    });
  });

  it("reads exported collider shape and params when valid", () => {
    const box = readPhysicsBody(
      sceneWithLegend({ physicsBody: { motion: "dynamic", shape: "box", params: [1, 0.5, 0.25] } }),
    );
    expect(box).toMatchObject({ shape: "box", params: [1, 0.5, 0.25] });
    const sphere = readPhysicsBody(
      sceneWithLegend({ physicsBody: { motion: "dynamic", shape: "sphere", params: [0.25] } }),
    );
    expect(sphere).toMatchObject({ shape: "sphere", params: [0.25] });
    const plane = readPhysicsBody(
      sceneWithLegend({ physicsBody: { motion: "static", shape: "plane", params: [] } }),
    );
    expect(plane).toMatchObject({ shape: "plane", params: [] });
  });

  it("drops malformed collider shape metadata", () => {
    for (const physicsBody of [
      { motion: "dynamic", shape: "capsule", params: [0.2, 0.5] },
      { motion: "dynamic", shape: "box", params: [1, 0.5] },
      { motion: "dynamic", shape: "sphere", params: [0] },
      { motion: "dynamic", shape: "box", params: [1, Number.NaN, 1] },
      { motion: "static", shape: "plane", params: [1] },
      { motion: "dynamic", shape: "box" },
    ]) {
      const body = readPhysicsBody(sceneWithLegend({ physicsBody }));
      expect(body).not.toBeNull();
      expect(body?.shape).toBeUndefined();
      expect(body?.params).toBeUndefined();
    }
  });

  it("falls back to defaults for invalid physicsBody values", () => {
    expect(
      readPhysicsBody(
        sceneWithLegend({
          physicsBody: {
            motion: "flying",
            friction: -1,
            restitution: 1.5,
            linearDamping: 101,
            angularDamping: -0.1,
            collisionLayer: 32,
            trigger: "yes",
          },
        }),
      ),
    ).toEqual({
      motion: "static",
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });
  });
});
