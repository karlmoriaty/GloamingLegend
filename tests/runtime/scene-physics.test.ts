// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  buildScenePhysicsWorld,
  createScenePhysicsPlayback,
  readPhysicsBody,
  readScenePhysicsSettings,
  type ScenePhysicsSettings,
} from "../../packages/runtime/src/index";
import { createPhysicsSession } from "../../packages/runtime/src/physics-wasm";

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

describe("scene physics world assembly", () => {
  function physicsObject(
    id: string,
    physicsBody: Record<string, unknown>,
    position?: [number, number, number],
  ): THREE.Group {
    const object = new THREE.Group();
    object.name = id;
    if (position) object.position.set(position[0], position[1], position[2]);
    object.userData = { gloamingLegend: { id, physicsBody } };
    return object;
  }

  it("assembles bodies with world transforms and scene physics settings", () => {
    const matrix = new Array<number>(32).fill(0xffffffff);
    const solver = {
      velocitySteps: 14,
      positionSteps: 4,
      baumgarte: 0.3,
      speculativeContactDistance: 0.03,
      penetrationSlop: 0.04,
      minVelocityForRestitution: 1.5,
      timeBeforeSleep: 0.8,
      pointVelocitySleepThreshold: 0.05,
    };
    const root = new THREE.Group();
    root.userData = {
      gloamingLegend: {
        physics: { gravity: [0, -3.71, 0], fixedDeltaSeconds: 0.02, collisionMatrix: matrix, solver, joints: [] },
      },
    };
    const parent = new THREE.Group();
    parent.name = "parent";
    parent.position.set(1, 2, 3);
    const box = physicsObject(
      "box",
      {
        motion: "dynamic",
        friction: 0.3,
        restitution: 0.2,
        linearDamping: 0.1,
        angularDamping: 0.2,
        collisionLayer: 5,
        shape: "box",
        params: [1, 0.5, 0.25],
      },
      [0, 0.5, 0],
    );
    const skipped = new THREE.Group();
    skipped.name = "skipped";
    skipped.userData = { gloamingLegend: { id: "skipped", physicsBody: { motion: "kinematic" } } };
    parent.add(box);
    root.add(parent, skipped, physicsObject("ground", { motion: "static", shape: "plane", params: [] }));

    const world = buildScenePhysicsWorld(root);
    expect(world.fixedDeltaSeconds).toBe(0.02);
    expect(world.gravity).toEqual({ x: 0, y: -3.71, z: 0 });
    expect(world.collisionMatrix).toEqual(matrix);
    expect(world.solver).toEqual(solver);
    expect(world.commands).toEqual([]);
    expect(world.bodyIndexByNodeId).toEqual({ box: 0, ground: 1 });
    expect(world.bodies).toEqual([
      {
        nodeId: "box",
        shape: "box",
        motion: "dynamic",
        params: [1, 0.5, 0.25],
        position: { x: 1, y: 2.5, z: 3 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        friction: 0.3,
        restitution: 0.2,
        linearDamping: 0.1,
        angularDamping: 0.2,
        collisionLayer: 5,
        trigger: false,
      },
      {
        nodeId: "ground",
        shape: "plane",
        motion: "static",
        params: [],
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        friction: 0.5,
        restitution: 0,
        linearDamping: 0.05,
        angularDamping: 0.05,
        collisionLayer: 0,
        trigger: false,
      },
    ]);
  });

  it("maps scene joints to initial constraint commands", () => {
    const limits = (mode: "fixed" | "free" | "limited") =>
      [0, 1, 2].map(() => (mode === "limited" ? { mode, min: -0.5, max: 0.5 } : { mode }));
    const root = new THREE.Group();
    root.userData = {
      gloamingLegend: {
        physics: {
          joints: [
            {
              id: "rope",
              kind: "distance",
              bodyA: "a",
              bodyB: "b",
              pointA: [1, 2, 3],
              pointB: [4, 5, 6],
              min: 0.5,
              max: 2,
              springFrequency: 4,
              springDamping: 0.8,
            },
            { id: "pivot", kind: "point", bodyA: "b", bodyB: "c", pointA: [0, 0, 1], pointB: [0, 1, 0] },
            {
              id: "door",
              kind: "hinge",
              bodyA: "a",
              bodyB: "c",
              pointA: [0, 0, 0],
              pointB: [0, 1, 0],
              axis: [0, 1, 0],
              min: -0.5,
              max: 0.5,
            },
            { id: "rail", kind: "slider", bodyA: "a", bodyB: "b", pointA: [0, 0, 0], pointB: [0, 0, 0], axis: [1, 0, 0] },
            {
              id: "arm",
              kind: "sixdof",
              bodyA: "b",
              bodyB: "c",
              pointA: [0, 0, 0],
              pointB: [0, 0, 0],
              axisX: [1, 0, 0],
              axisY: [0, 1, 0],
              axisX2: [0, 0, 1],
              axisY2: [0, 1, 0],
              linearLimits: limits("limited"),
              angularLimits: limits("free"),
              springFrequency: 3,
              springDamping: 0.5,
            },
          ],
        },
      },
    };
    for (const id of ["a", "b", "c"]) {
      root.add(physicsObject(id, { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }));
    }

    const world = buildScenePhysicsWorld(root);
    expect(world.bodyIndexByNodeId).toEqual({ a: 0, b: 1, c: 2 });
    expect(world.commands).toEqual([
      {
        step: 0,
        kind: "addDistanceConstraint",
        body: 0,
        bodyB: 1,
        value: { x: 1, y: 2, z: 3 },
        pointB: { x: 4, y: 5, z: 6 },
        minDistance: 0.5,
        maxDistance: 2,
        springFrequency: 4,
        springDamping: 0.8,
      },
      {
        step: 0,
        kind: "addPointConstraint",
        body: 1,
        bodyB: 2,
        value: { x: 0, y: 0, z: 1 },
        pointB: { x: 0, y: 1, z: 0 },
      },
      {
        step: 0,
        kind: "addHingeConstraint",
        body: 0,
        bodyB: 2,
        value: { x: 0, y: 0, z: 0 },
        pointB: { x: 0, y: 1, z: 0 },
        axis: { x: 0, y: 1, z: 0 },
        limitMin: -0.5,
        limitMax: 0.5,
      },
      {
        step: 0,
        kind: "addSliderConstraint",
        body: 0,
        bodyB: 1,
        value: { x: 0, y: 0, z: 0 },
        pointB: { x: 0, y: 0, z: 0 },
        axis: { x: 1, y: 0, z: 0 },
      },
      {
        step: 0,
        kind: "addSixDofConstraint",
        body: 1,
        bodyB: 2,
        value: { x: 0, y: 0, z: 0 },
        pointB: { x: 0, y: 0, z: 0 },
        axisX: { x: 1, y: 0, z: 0 },
        axisY: { x: 0, y: 1, z: 0 },
        axisX2: { x: 0, y: 0, z: 1 },
        axisY2: { x: 0, y: 1, z: 0 },
        linearLimits: limits("limited"),
        angularLimits: limits("free"),
        springFrequency: 3,
        springDamping: 0.5,
      },
    ]);
  });

  it("uses schema defaults when scene physics extras are absent", () => {
    const root = new THREE.Group();
    root.add(physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.5] }));
    const world = buildScenePhysicsWorld(root);
    expect(world.fixedDeltaSeconds).toBe(1 / 60);
    expect(world.gravity).toEqual({ x: 0, y: -9.81, z: 0 });
    expect(world.collisionMatrix).toBeUndefined();
    expect(world.solver).toBeUndefined();
    expect(world.commands).toEqual([]);
    expect(world.bodies).toHaveLength(1);
    expect(world.bodies[0]).toMatchObject({ nodeId: "ball", shape: "sphere", params: [0.5] });
    expect(buildScenePhysicsWorld(new THREE.Group()).bodies).toEqual([]);
  });

  it("rejects invalid physics bodies and joint references", () => {
    const root = new THREE.Group();
    root.add(physicsObject("floor", { motion: "dynamic", shape: "plane", params: [] }));
    expect(() => buildScenePhysicsWorld(root)).toThrow(/must be static and non-trigger/);

    const triggerRoot = new THREE.Group();
    triggerRoot.add(physicsObject("floor", { motion: "static", trigger: true, shape: "plane", params: [] }));
    expect(() => buildScenePhysicsWorld(triggerRoot)).toThrow(/must be static and non-trigger/);

    const missingBody = new THREE.Group();
    missingBody.userData = {
      gloamingLegend: {
        physics: {
          joints: [{ id: "j", kind: "point", bodyA: "a", bodyB: "missing", pointA: [0, 0, 0], pointB: [0, 0, 0] }],
        },
      },
    };
    missingBody.add(physicsObject("a", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }));
    expect(() => buildScenePhysicsWorld(missingBody)).toThrow(/without a physics body/);

    const jointCases: Array<[Record<string, unknown>, RegExp]> = [
      [{ id: "d", kind: "distance", bodyA: "a", bodyB: "b", pointA: [0, 0, 0], pointB: [0, 0, 0] }, /requires min and max/],
      [
        {
          id: "d",
          kind: "distance",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 0, 0],
          min: 0,
          max: 1,
          springFrequency: 2,
        },
        /spring requires both/,
      ],
      [{ id: "h", kind: "hinge", bodyA: "a", bodyB: "b", pointA: [0, 0, 0], pointB: [0, 0, 0] }, /requires an axis/],
      [
        { id: "h", kind: "hinge", bodyA: "a", bodyB: "b", pointA: [0, 0, 0], pointB: [0, 0, 0], axis: [0, 0, 0] },
        /axis must be non-zero/,
      ],
      [
        {
          id: "s",
          kind: "slider",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 0, 0],
          axis: [1, 0, 0],
          min: -1,
        },
        /min and max must be provided together/,
      ],
      [
        {
          id: "p",
          kind: "point",
          bodyA: "a",
          bodyB: "b",
          pointA: [0, 0, 0],
          pointB: [0, 0, 0],
          springFrequency: 2,
          springDamping: 0.5,
        },
        /does not accept spring parameters/,
      ],
    ];
    for (const [joint, pattern] of jointCases) {
      const jointRoot = new THREE.Group();
      jointRoot.userData = { gloamingLegend: { physics: { joints: [joint] } } };
      const a = physicsObject("a", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] });
      const b = physicsObject("b", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] });
      jointRoot.add(a, b);
      expect(() => buildScenePhysicsWorld(jointRoot)).toThrow(pattern);
    }
  });

  it("assembles static convex hull and trimesh bodies from _col_* collision proxies", () => {
    const root = new THREE.Group();
    const convex = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.5));
    convex.name = "crate_col_convex";
    convex.position.set(3, 0.5, -1);
    const trimesh = new THREE.Group();
    trimesh.name = "chunk_0";
    trimesh.userData = { collision_type: "trimesh", collision_source: "chunk_0" };
    trimesh.position.set(5, 0, 0);
    const chunkMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2));
    chunkMesh.position.set(1, 0.5, 0);
    trimesh.add(chunkMesh);
    root.add(convex, trimesh);

    const world = buildScenePhysicsWorld(root);
    expect(world.bodyIndexByNodeId).toEqual({ crate_col_convex: 0, chunk_0: 1 });
    expect(world.bodies).toHaveLength(2);
    const hull = world.bodies[0]!;
    expect(hull).toMatchObject({
      nodeId: "crate_col_convex",
      shape: "convex",
      motion: "static",
      params: [],
      position: { x: 3, y: 0.5, z: -1 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });
    expect(hull.points).toHaveLength(24);
    expect(hull.vertices).toBeUndefined();
    expect(hull.indices).toBeUndefined();
    const axisRange = (points: number[], axis: number) => {
      const values = points.filter((_, index) => index % 3 === axis);
      return [Math.min(...values), Math.max(...values)];
    };
    expect(axisRange(hull.points!, 0)).toEqual([-1, 1]);
    expect(axisRange(hull.points!, 1)).toEqual([-0.5, 0.5]);
    expect(axisRange(hull.points!, 2)).toEqual([-0.25, 0.25]);

    const mesh = world.bodies[1]!;
    expect(mesh).toMatchObject({
      nodeId: "chunk_0",
      shape: "trimesh",
      motion: "static",
      params: [],
      position: { x: 5, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });
    expect(mesh.points).toBeUndefined();
    expect(mesh.vertices).toHaveLength(72);
    expect(mesh.indices).toHaveLength(36);
    expect(axisRange(mesh.vertices!, 0)).toEqual([0, 2]);
    expect(axisRange(mesh.vertices!, 1)).toEqual([0, 1]);
    expect(axisRange(mesh.vertices!, 2)).toEqual([-1, 1]);
    expect(mesh.indices!.every((index) => index >= 0 && index < 24)).toBe(true);
  });

  it("lets explicit physicsBody metadata override a _col_* proxy name", () => {
    const root = new THREE.Group();
    const sofa = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4));
    sofa.name = "sofa_col_convex";
    sofa.position.set(1, 2, 0);
    sofa.userData = {
      gloamingLegend: {
        id: "sofa",
        physicsBody: { motion: "dynamic", friction: 0.2, shape: "box", params: [0.5, 0.25, 0.5] },
      },
    };
    root.add(sofa);

    const world = buildScenePhysicsWorld(root);
    expect(world.bodies).toHaveLength(1);
    expect(world.bodies[0]).toMatchObject({
      nodeId: "sofa",
      shape: "box",
      motion: "dynamic",
      params: [0.5, 0.25, 0.5],
      friction: 0.2,
      position: { x: 1, y: 2, z: 0 },
    });
  });

  it("skips degenerate or geometry-less collision proxies", () => {
    const root = new THREE.Group();
    const empty = new THREE.Group();
    empty.name = "empty_col_convex";
    const flat = new THREE.Mesh(new THREE.PlaneGeometry(4, 4));
    flat.name = "flat_col_trimesh";
    root.add(empty, flat);
    expect(buildScenePhysicsWorld(root).bodies).toEqual([]);
  });

  it("assembles a definition accepted by createPhysicsSession", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60, joints: [] } } };
    root.add(
      physicsObject("ground", { motion: "static", shape: "plane", params: [] }),
      physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 2, 0]),
    );
    const world = buildScenePhysicsWorld(root);
    const session = await createPhysicsSession(world);
    try {
      for (const command of world.commands) session.applyCommand(command);
      let y = 2;
      for (let step = 0; step < 20; step += 1) {
        y = session.step().bodies[1]!.position.y;
      }
      expect(y).toBeLessThan(1.8);
      expect(y).toBeGreaterThan(0.5);
    } finally {
      session.dispose();
    }
  });

  it("drives a WASM session with a _col_* proxy floor", async () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 10));
    floor.name = "floor_col_trimesh";
    floor.position.set(0, -0.1, 0);
    root.add(floor, physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.5] }, [0, 2, 0]));
    const world = buildScenePhysicsWorld(root);
    expect(world.bodies).toHaveLength(2);
    expect(world.bodies[0]).toMatchObject({ nodeId: "floor_col_trimesh", shape: "trimesh", motion: "static", params: [] });
    expect(world.bodies[0]!.vertices).toHaveLength(72);
    expect(world.bodies[0]!.indices).toHaveLength(36);
    const session = await createPhysicsSession(world);
    try {
      let y = 2;
      for (let step = 0; step < 120; step += 1) {
        y = session.step().bodies[1]!.position.y;
      }
      expect(y).toBeGreaterThan(0.4);
      expect(y).toBeLessThan(0.65);
    } finally {
      session.dispose();
    }
  });

  it("assembles explicit convex hull and trimesh physicsBodies for a live session", async () => {
    const root = new THREE.Group();
    const ground = physicsObject("ground", {
      motion: "static",
      shape: "trimesh",
      params: [],
      vertices: [-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5],
      indices: [0, 1, 2, 0, 2, 3],
    });
    const hull = physicsObject(
      "hull",
      {
        motion: "dynamic",
        shape: "convex",
        params: [],
        points: [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5],
      },
      [0, 2, 0],
    );
    root.add(ground, hull);

    const world = buildScenePhysicsWorld(root);
    expect(world.bodyIndexByNodeId).toEqual({ ground: 0, hull: 1 });
    expect(world.bodies[0]).toMatchObject({ shape: "trimesh", motion: "static", params: [] });
    expect(world.bodies[0]!.vertices).toHaveLength(12);
    expect(world.bodies[0]!.indices).toEqual([0, 1, 2, 0, 2, 3]);
    expect(world.bodies[1]).toMatchObject({ shape: "convex", motion: "dynamic", params: [] });
    expect(world.bodies[1]!.points).toHaveLength(18);
    const session = await createPhysicsSession(world);
    try {
      let y = 2;
      for (let step = 0; step < 120; step += 1) {
        y = session.step().bodies[1]!.position.y;
      }
      expect(y).toBeGreaterThan(0.25);
      expect(y).toBeLessThan(0.35);
    } finally {
      session.dispose();
    }

    const dynamicMeshRoot = new THREE.Group();
    dynamicMeshRoot.add(
      physicsObject("floor", {
        motion: "dynamic",
        shape: "trimesh",
        params: [],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 2],
      }),
    );
    expect(() => buildScenePhysicsWorld(dynamicMeshRoot)).toThrow(/Trimesh physics body 'floor' must be static/);
  });

  it("returns null scene physics playback when no bodies are assembled", async () => {
    expect(await createScenePhysicsPlayback(new THREE.Group())).toBeNull();
  });

  it("drives dynamic scene nodes through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 2, 0]);
    root.add(ground, box);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    expect(playback!.bodyCount).toBe(2);
    expect(playback!.fixedDeltaSeconds).toBeCloseTo(1 / 60);
    expect(playback!.stepIndex).toBe(0);
    expect(box.position.y).toBe(2);
    expect(playback!.advance(0)).toBe(0);
    expect(playback!.advance(-1)).toBe(0);
    expect(playback!.advance(1 / 60)).toBe(1);
    for (let index = 0; index < 60; index += 1) playback!.advance(1 / 30);
    expect(playback!.stepIndex).toBe(121);
    expect(box.position.y).toBeGreaterThan(0.4);
    expect(box.position.y).toBeLessThan(0.9);
    expect(ground.position.y).toBe(0);
    playback!.dispose();
    playback!.dispose();
    expect(playback!.advance(0.1)).toBe(0);
  });

  it("drains trigger events with scene node ids from scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 } } };
    const sensor = physicsObject(
      "sensor",
      { motion: "static", shape: "box", params: [1, 0.25, 1], trigger: true },
      [0, 1, 0],
    );
    const ball = physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.25] }, [0, 2.5, 0]);
    root.add(sensor, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      for (let index = 0; index < 90; index += 1) playback!.advance(1 / 60);
      const events = playback!.drainEvents();
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((event) => event.kind === "trigger")).toBe(true);
      expect(events.some((event) => event.type === "enter" && event.bodyA === "sensor" && event.bodyB === "ball")).toBe(
        true,
      );
      expect(events.some((event) => event.type === "stay" && event.bodyA === "sensor" && event.bodyB === "ball")).toBe(
        true,
      );
      expect(events.some((event) => event.type === "exit" && event.bodyA === "sensor" && event.bodyB === "ball")).toBe(
        true,
      );
      expect(playback!.drainEvents()).toEqual([]);
    } finally {
      playback!.dispose();
    }
    expect(playback!.drainEvents()).toEqual([]);
  });

  it("drains contact events with scene node ids and manifold data", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const ball = physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.5] }, [0, 2, 0]);
    root.add(ground, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      for (let index = 0; index < 120; index += 1) playback!.advance(1 / 60);
      const events = playback!.drainEvents();
      const contacts = events.filter((event) => event.kind === "contact");
      expect(contacts.length).toBeGreaterThan(0);
      expect(events.every((event) => event.kind === "contact")).toBe(true);
      const enter = contacts.find((event) => event.type === "enter");
      expect(enter).toBeDefined();
      expect(enter).toMatchObject({ bodyA: "ground", bodyB: "ball" });
      if (enter?.kind === "contact") {
        expect(enter.normal.y).toBeCloseTo(1, 2);
        expect(enter.point.y).toBeGreaterThan(-0.2);
        expect(enter.point.y).toBeLessThan(0.2);
        expect(Number.isFinite(enter.penetration)).toBe(true);
      }
      const solved = contacts.find((event) => event.type === "solved");
      expect(solved).toBeDefined();
      if (solved?.kind === "contact") {
        expect(solved.linearImpulse.y).toBeGreaterThan(0);
      }
      expect(playback!.drainEvents()).toEqual([]);
    } finally {
      playback!.dispose();
    }
  });

  it("bounds queued scene physics playback events by dropping oldest entries", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 } } };
    const sensor = physicsObject(
      "sensor",
      { motion: "static", shape: "box", params: [6, 200, 2], trigger: true },
      [0, 0, 0],
    );
    root.add(sensor);
    for (let index = 0; index < 12; index += 1) {
      root.add(
        physicsObject(
          `ball-${index}`,
          { motion: "dynamic", shape: "sphere", params: [0.25] },
          [-5.5 + index, 100, 0],
        ),
      );
    }

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      for (let index = 0; index < 250; index += 1) playback!.advance(1 / 60);
      expect(playback!.stepIndex).toBe(250);
      const events = playback!.drainEvents();
      expect(events).toHaveLength(2048);
      expect(events.every((event) => event.kind === "trigger" && event.type === "stay")).toBe(true);
      expect(events[0]!.step).toBeGreaterThan(0);
      expect(events[events.length - 1]!.step).toBe(249);
      expect(playback!.drainEvents()).toEqual([]);
    } finally {
      playback!.dispose();
    }
  });

  it("casts scene rays through scene physics playback and maps hits to node ids", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject(
      "box",
      { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5], collisionLayer: 2 },
      [0, 4, 0],
    );
    const ball = physicsObject(
      "ball",
      { motion: "dynamic", shape: "sphere", params: [0.5], collisionLayer: 1 },
      [3, 4, 0],
    );
    root.add(ground, box, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      const hit = playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20);
      expect(hit).not.toBeNull();
      expect(hit!.nodeId).toBe("box");
      expect(hit!.distance).toBeCloseTo(0.5, 2);
      expect(hit!.point.x).toBeCloseTo(0, 5);
      expect(hit!.point.y).toBeCloseTo(4.5, 2);
      expect(hit!.point.z).toBeCloseTo(0, 5);
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -2, z: 0 })!.nodeId).toBe("box");
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 1)).toBeNull();
      expect(playback!.castRay({ x: 3, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 1)!.nodeId).toBe("ball");
      expect(playback!.castRay({ x: 3, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 2)).toBeNull();
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 1 << 2)!.nodeId).toBe("box");
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 0)).toBeNull();
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 }, 20)).toBeNull();
      expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 0.25)).toBeNull();
      expect(() => playback!.castRay({ x: Number.NaN, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20)).toThrow(/finite origin/);
    } finally {
      playback!.dispose();
    }
    expect(playback!.castRay({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 20)).toBeNull();
  });

  it("applies impulses and velocities to dynamic scene nodes through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 2, 0]);
    root.add(ground, box);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.setVelocity("missing", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.setVelocity("ground", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.applyImpulse("missing", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.applyImpulse("ground", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.setVelocity("box", { x: 3, y: 0, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      const afterVelocity = box.position.x;
      expect(afterVelocity).toBeGreaterThan(0.2);
      expect(afterVelocity).toBeLessThan(0.4);
      expect(box.position.y).toBeCloseTo(2, 5);
      expect(playback!.applyImpulse("box", { x: 6000, y: 0, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(box.position.x).toBeGreaterThan(afterVelocity + 0.5);
      expect(() => playback!.setVelocity("box", { x: Number.NaN, y: 0, z: 0 })).toThrow(/finite/);
    } finally {
      playback!.dispose();
    }
    expect(playback!.setVelocity("box", { x: 1, y: 0, z: 0 })).toBe(false);
    expect(playback!.applyImpulse("box", { x: 1, y: 0, z: 0 })).toBe(false);
  });

  it("applies angular velocities and torques to dynamic scene nodes through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 2, 0]);
    root.add(ground, box);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.setAngularVelocity("missing", { x: 0, y: 1, z: 0 })).toBe(false);
      expect(playback!.setAngularVelocity("ground", { x: 0, y: 1, z: 0 })).toBe(false);
      expect(playback!.applyTorque("missing", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.applyTorque("ground", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.setAngularVelocity("box", { x: 0, y: 4, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(Math.abs(box.quaternion.y)).toBeGreaterThan(0.05);
      expect(playback!.setAngularVelocity("box", { x: 0, y: 0, z: 0 })).toBe(true);
      const beforeTorque = box.quaternion.clone();
      expect(playback!.applyTorque("box", { x: 20000, y: 0, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(Math.abs(box.quaternion.x - beforeTorque.x)).toBeGreaterThan(0.02);
      expect(() => playback!.setAngularVelocity("box", { x: Number.NaN, y: 0, z: 0 })).toThrow(/finite/);
      expect(() => playback!.applyTorque("box", { x: 0, y: Number.POSITIVE_INFINITY, z: 0 })).toThrow(/finite/);
    } finally {
      playback!.dispose();
    }
    expect(playback!.setAngularVelocity("box", { x: 0, y: 1, z: 0 })).toBe(false);
    expect(playback!.applyTorque("box", { x: 1, y: 0, z: 0 })).toBe(false);
  });

  it("sets world gravity through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 2, 0]);
    root.add(ground, box);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.setGravity({ x: 0, y: 0, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(box.position.y).toBeCloseTo(2, 5);
      expect(playback!.setGravity({ x: 0, y: 9.81, z: 0 })).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(box.position.y).toBeGreaterThan(2.02);
      expect(() => playback!.setGravity({ x: 0, y: Number.NaN, z: 0 })).toThrow(/finite/);
    } finally {
      playback!.dispose();
    }
    expect(playback!.setGravity({ x: 0, y: -9.81, z: 0 })).toBe(false);
  });

  it("moves kinematic nodes and removes bodies through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const platform = physicsObject(
      "platform",
      { motion: "kinematic", shape: "box", params: [1, 0.25, 1] },
      [0, 1, 0],
    );
    const ball = physicsObject(
      "ball",
      { motion: "dynamic", shape: "sphere", params: [0.5] },
      [0, 4, 0],
    );
    root.add(ground, platform, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.moveKinematic("missing", { x: 1, y: 1, z: 0 })).toBe(false);
      expect(playback!.moveKinematic("ground", { x: 1, y: 1, z: 0 })).toBe(false);
      expect(playback!.moveKinematic("ball", { x: 1, y: 1, z: 0 })).toBe(false);
      expect(playback!.removeBody("missing")).toBe(false);
      expect(
        playback!.moveKinematic("platform", { x: 2, y: 1, z: 0 }, { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }),
      ).toBe(true);
      expect(playback!.advance(0.1)).toBe(6);
      expect(platform.position.x).toBeGreaterThan(1.5);
      expect(platform.position.y).toBeCloseTo(1, 2);
      expect(Math.abs(platform.quaternion.y)).toBeGreaterThan(0.5);
      expect(() =>
        playback!.moveKinematic("platform", { x: Number.NaN, y: 1, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }),
      ).toThrow(/finite/);
      expect(() =>
        playback!.moveKinematic("platform", { x: 2, y: 1, z: 0 }, { x: 0, y: 0, z: 0, w: Number.NaN }),
      ).toThrow(/finite/);

      expect(playback!.removeBody("ball")).toBe(true);
      expect(playback!.removeBody("ball")).toBe(false);
      expect(playback!.setVelocity("ball", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.applyImpulse("ball", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.setAngularVelocity("ball", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.applyTorque("ball", { x: 1, y: 0, z: 0 })).toBe(false);
      expect(playback!.moveKinematic("ball", { x: 1, y: 1, z: 0 })).toBe(false);
      const frozen = ball.position.clone();
      expect(playback!.advance(0.1)).toBe(6);
      expect(ball.position.x).toBe(frozen.x);
      expect(ball.position.y).toBe(frozen.y);
      expect(ball.position.z).toBe(frozen.z);

      expect(playback!.castRay({ x: 10, y: 5, z: 10 }, { x: 0, y: -1, z: 0 }, 20)!.nodeId).toBe("ground");
      expect(playback!.removeBody("ground")).toBe(true);
      expect(playback!.castRay({ x: 10, y: 5, z: 10 }, { x: 0, y: -1, z: 0 }, 20)).toBeNull();
    } finally {
      playback!.dispose();
    }
    expect(playback!.moveKinematic("platform", { x: 1, y: 1, z: 0 })).toBe(false);
    expect(playback!.removeBody("platform")).toBe(false);
  });

  it("adds and removes distance and point constraints through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 3, 0]);
    const ball = physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.5] }, [4, 6, 0]);
    root.add(ground, box, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      expect(playback!.addPointConstraint("missing", "box", { x: 0, y: 5, z: 0 }, { x: 0, y: 3, z: 0 })).toBeNull();
      expect(playback!.addPointConstraint("ground", "missing", { x: 0, y: 5, z: 0 }, { x: 0, y: 3, z: 0 })).toBeNull();
      expect(playback!.addPointConstraint("ground", "ground", { x: 0, y: 5, z: 0 }, { x: 0, y: 3, z: 0 })).toBeNull();
      expect(
        playback!.addDistanceConstraint("box", "box", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.5, 1),
      ).toBeNull();
      expect(() =>
        playback!.addDistanceConstraint("ground", "box", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 2, 1),
      ).toThrow(/minDistance/);
      expect(() =>
        playback!.addPointConstraint("ground", "box", { x: Number.NaN, y: 5, z: 0 }, { x: 0, y: 3, z: 0 }),
      ).toThrow(/finite/);

      const pointId = playback!.addPointConstraint(
        "ground",
        "box",
        { x: 0, y: 5, z: 0 },
        { x: 0, y: 3, z: 0 },
      );
      expect(pointId).not.toBeNull();
      expect(pointId!).toBeGreaterThan(0);
      expect(playback!.advance(0.1)).toBe(6);
      expect(box.position.y).toBeGreaterThan(3.2);
      expect(playback!.removeConstraint(pointId!)).toBe(true);
      expect(playback!.removeConstraint(pointId!)).toBe(false);

      const distanceId = playback!.addDistanceConstraint(
        "ground",
        "ball",
        { x: 4, y: 2, z: 0 },
        { x: 4, y: 6, z: 0 },
        0.5,
        1.5,
        { frequency: 4, damping: 0.5 },
      );
      expect(distanceId).not.toBeNull();
      expect(distanceId!).toBeGreaterThan(0);
      expect(distanceId).not.toBe(pointId);
      expect(playback!.advance(0.1)).toBe(6);
      expect(playback!.advance(0.1)).toBe(6);
      expect(ball.position.y).toBeLessThan(5.8);
      expect(playback!.removeConstraint(distanceId!)).toBe(true);
      expect(playback!.removeConstraint(distanceId!)).toBe(false);
      expect(() => playback!.removeConstraint(0)).toThrow(/positive integer/);
    } finally {
      playback!.dispose();
    }
    expect(playback!.addPointConstraint("ground", "box", { x: 0, y: 5, z: 0 }, { x: 0, y: 3, z: 0 })).toBeNull();
    expect(
      playback!.addDistanceConstraint("ground", "ball", { x: 4, y: 2, z: 0 }, { x: 4, y: 6, z: 0 }, 0.5, 1.5),
    ).toBeNull();
    expect(playback!.removeConstraint(1)).toBe(false);
  });

  it("adds and removes hinge, slider and six-DOF constraints through scene physics playback", async () => {
    const root = new THREE.Group();
    root.userData = { gloamingLegend: { physics: { gravity: [0, 0, 0], fixedDeltaSeconds: 1 / 60 } } };
    const ground = physicsObject("ground", { motion: "static", shape: "plane", params: [] });
    const box = physicsObject("box", { motion: "dynamic", shape: "box", params: [0.5, 0.5, 0.5] }, [0, 3, 0]);
    const ball = physicsObject("ball", { motion: "dynamic", shape: "sphere", params: [0.5] }, [4, 6, 0]);
    root.add(ground, box, ball);

    const playback = await createScenePhysicsPlayback(root);
    expect(playback).not.toBeNull();
    try {
      const anchor = { x: 4, y: 6, z: 0 };
      expect(playback!.addHingeConstraint("missing", "ball", anchor, anchor, { x: 0, y: 0, z: 1 })).toBeNull();
      expect(playback!.addHingeConstraint("ball", "ball", anchor, anchor, { x: 0, y: 0, z: 1 })).toBeNull();
      expect(playback!.addSliderConstraint("ground", "missing", anchor, anchor, { x: 1, y: 0, z: 0 })).toBeNull();
      expect(() =>
        playback!.addHingeConstraint("ground", "ball", anchor, anchor, { x: 0, y: 0, z: 1 }, { min: 1, max: -1 }),
      ).toThrow(/ordered/);
      expect(() =>
        playback!.addHingeConstraint("ground", "ball", anchor, anchor, { x: 0, y: 0, z: 1 }, { min: 0.5, max: 1 }),
      ).toThrow(/limits require/);
      expect(() =>
        playback!.addSliderConstraint("ground", "ball", anchor, anchor, { x: 1, y: 0, z: 0 }, { min: 1, max: 2 }),
      ).toThrow(/limits require/);

      const hingeId = playback!.addHingeConstraint(
        "ground",
        "ball",
        anchor,
        anchor,
        { x: 0, y: 0, z: 1 },
        { min: -Math.PI / 4, max: Math.PI / 4 },
      );
      expect(hingeId).not.toBeNull();
      expect(hingeId!).toBeGreaterThan(0);
      playback!.setAngularVelocity("ball", { x: 0, y: 0, z: 4 });
      expect(playback!.advance(0.2)).toBe(6);
      expect(Math.hypot(ball.position.x - 4, ball.position.y - 6, ball.position.z)).toBeLessThan(0.25);
      expect(Math.abs(ball.quaternion.z)).toBeGreaterThan(0.05);
      expect(playback!.removeConstraint(hingeId!)).toBe(true);

      const sliderId = playback!.addSliderConstraint(
        "ground",
        "ball",
        anchor,
        anchor,
        { x: 1, y: 0, z: 0 },
        { min: -1, max: 1 },
      );
      expect(sliderId).not.toBeNull();
      expect(sliderId!).toBeGreaterThan(0);
      expect(sliderId).not.toBe(hingeId);
      playback!.setVelocity("ball", { x: 3, y: 2, z: 0 });
      expect(playback!.advance(0.1)).toBe(6);
      expect(Math.abs(ball.position.y - 6)).toBeLessThan(0.05);
      expect(Math.abs(ball.position.z)).toBeLessThan(0.05);
      expect(ball.position.x - 4).toBeGreaterThan(0.05);
      expect(ball.position.x - 4).toBeLessThanOrEqual(1.05);
      expect(playback!.removeConstraint(sliderId!)).toBe(true);

      const boxAnchor = { x: 0, y: 3, z: 0 };
      const limits = [
        { mode: "limited" as const, min: -0.5, max: 0.5 },
        { mode: "fixed" as const },
        { mode: "fixed" as const },
      ];
      expect(() =>
        playback!.addSixDofConstraint("ground", "box", boxAnchor, boxAnchor, {
          axisX: { x: 1, y: 0, z: 0 },
          axisY: { x: 2, y: 0, z: 0 },
          linearLimits: limits,
          angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
        }),
      ).toThrow(/frame axes/);
      expect(() =>
        playback!.addSixDofConstraint("ground", "box", boxAnchor, boxAnchor, {
          linearLimits: [{ mode: "fixed" }],
          angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
        }),
      ).toThrow(/three-element/);
      const sixDofId = playback!.addSixDofConstraint("ground", "box", boxAnchor, boxAnchor, {
        linearLimits: limits,
        angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
        spring: { frequency: 3, damping: 0.5 },
      });
      expect(sixDofId).not.toBeNull();
      expect(sixDofId!).toBeGreaterThan(0);
      expect(sixDofId).not.toBe(sliderId);
      playback!.setVelocity("box", { x: 2, y: 1.5, z: 0 });
      expect(playback!.advance(0.1)).toBe(6);
      expect(Math.abs(box.position.y - 3)).toBeLessThan(0.05);
      expect(Math.abs(box.position.z)).toBeLessThan(0.05);
      expect(Math.abs(box.position.x)).toBeLessThanOrEqual(0.6);
      expect(playback!.removeConstraint(sixDofId!)).toBe(true);
      expect(playback!.removeConstraint(sixDofId!)).toBe(false);
    } finally {
      playback!.dispose();
    }
    expect(
      playback!.addHingeConstraint("ground", "ball", { x: 4, y: 6, z: 0 }, { x: 4, y: 6, z: 0 }, { x: 0, y: 0, z: 1 }),
    ).toBeNull();
    expect(
      playback!.addSliderConstraint("ground", "ball", { x: 4, y: 6, z: 0 }, { x: 4, y: 6, z: 0 }, { x: 1, y: 0, z: 0 }),
    ).toBeNull();
    expect(
      playback!.addSixDofConstraint("ground", "box", { x: 0, y: 3, z: 0 }, { x: 0, y: 3, z: 0 }, {
        linearLimits: [{ mode: "free" }, { mode: "free" }, { mode: "free" }],
        angularLimits: [{ mode: "free" }, { mode: "free" }, { mode: "free" }],
      }),
    ).toBeNull();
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
    const convexPoints = [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5];
    const convex = readPhysicsBody(
      sceneWithLegend({ physicsBody: { motion: "dynamic", shape: "convex", params: [], points: convexPoints } }),
    );
    expect(convex).toMatchObject({ shape: "convex", params: [], points: convexPoints });
    const trimesh = readPhysicsBody(
      sceneWithLegend({
        physicsBody: {
          motion: "static",
          shape: "trimesh",
          params: [],
          vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
          indices: [0, 1, 2],
        },
      }),
    );
    expect(trimesh).toMatchObject({
      shape: "trimesh",
      params: [],
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      indices: [0, 1, 2],
    });
  });

  it("drops malformed collider shape metadata", () => {
    for (const physicsBody of [
      { motion: "dynamic", shape: "capsule", params: [0.2, 0.5] },
      { motion: "dynamic", shape: "box", params: [1, 0.5] },
      { motion: "dynamic", shape: "sphere", params: [0] },
      { motion: "dynamic", shape: "box", params: [1, Number.NaN, 1] },
      { motion: "static", shape: "plane", params: [1] },
      { motion: "dynamic", shape: "box" },
      { motion: "dynamic", shape: "convex", params: [], points: [0, 0, 0, 1, 0, 0, 0, 1, 0] },
      { motion: "dynamic", shape: "convex", params: [1], points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
      { motion: "dynamic", shape: "convex", params: [], points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, Number.NaN] },
      {
        motion: "static",
        shape: "trimesh",
        params: [],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 3],
      },
      {
        motion: "static",
        shape: "trimesh",
        params: [],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 1],
      },
      { motion: "static", shape: "trimesh", params: [], vertices: [0, 0, 0, 1, 0, 0], indices: [0, 1, 2] },
      {
        motion: "static",
        shape: "trimesh",
        params: [1],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 2],
      },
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
