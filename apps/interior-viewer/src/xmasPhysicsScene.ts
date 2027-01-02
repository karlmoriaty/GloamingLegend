// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
/**
 * Pure DOM-free physics metadata for the Merry Christmas diorama: 12 gift boxes, 14 candy spheres, the static floor
 * plane and the static trigger bowl. Shared by the live demo session and scene physics assembly tests.
 */
import { Group, Object3D } from "three";

export const XMAS_GIFT_COUNT = 12;
export const XMAS_CANDY_COUNT = 14;
export const XMAS_FIXED_DELTA = 1 / 60;
export const XMAS_GRAVITY_Y = -9.81;
export const XMAS_BOWL_CENTER = { x: 1.55, z: 0.25 };
export const XMAS_PHYSICS_ROOT_NAME = "gloaming-xmas-physics";

export type XmasPhysicsShape = "plane" | "box" | "sphere";
export type XmasPhysicsMotion = "static" | "dynamic";

export interface XmasVec3 {
  x: number;
  y: number;
  z: number;
}

export interface XmasQuat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface XmasPhysicsBodyDescriptor {
  id: string;
  shape: XmasPhysicsShape;
  motion: XmasPhysicsMotion;
  params: number[];
  position: XmasVec3;
  rotation: XmasQuat;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  collisionLayer: number;
  trigger: boolean;
}

const IDENTITY_ROTATION: XmasQuat = { x: 0, y: 0, z: 0, w: 1 };

export function buildChristmasPhysicsDescriptors(): XmasPhysicsBodyDescriptor[] {
  const bodies: XmasPhysicsBodyDescriptor[] = [
    {
      id: "xmas-floor",
      shape: "plane",
      motion: "static",
      params: [],
      position: { x: 0, y: 0.02, z: 0 },
      rotation: { ...IDENTITY_ROTATION },
      friction: 0.62,
      restitution: 0.18,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    },
  ];
  for (let index = 0; index < XMAS_GIFT_COUNT; index += 1) {
    const hx = Number((0.12 + (index % 5) * 0.012).toFixed(3));
    const hy = Number((0.09 + (index % 4) * 0.013).toFixed(3));
    const hz = Number((0.12 + ((index * 3) % 5) * 0.014).toFixed(3));
    const column = index % 4;
    const row = Math.floor(index / 4);
    const angle = index * 0.55;
    bodies.push({
      id: `xmas-gift-${index}`,
      shape: "box",
      motion: "dynamic",
      params: [hx, hy, hz],
      position: {
        x: Number((-0.45 + column * 0.42 + (row % 2) * 0.08).toFixed(3)),
        y: Number((0.55 + row * 0.42 + column * 0.16).toFixed(3)),
        z: Number((-0.2 + row * 0.36 + column * 0.05).toFixed(3)),
      },
      rotation: { x: 0, y: Number(Math.sin(angle / 2).toFixed(4)), z: 0, w: Number(Math.cos(angle / 2).toFixed(4)) },
      friction: 0.5,
      restitution: 0.24,
      linearDamping: 0.06,
      angularDamping: 0.12,
      collisionLayer: 0,
      trigger: false,
    });
  }
  for (let index = 0; index < XMAS_CANDY_COUNT; index += 1) {
    const radius = Number((0.065 + (index % 3) * 0.011).toFixed(3));
    const angle = index * 1.7;
    bodies.push({
      id: `xmas-candy-${index}`,
      shape: "sphere",
      motion: "dynamic",
      params: [radius],
      position: {
        x: Number((XMAS_BOWL_CENTER.x + Math.cos(angle) * 0.34).toFixed(3)),
        y: Number((1.55 + index * 0.17).toFixed(3)),
        z: Number((XMAS_BOWL_CENTER.z + Math.sin(angle) * 0.3).toFixed(3)),
      },
      rotation: { ...IDENTITY_ROTATION },
      friction: 0.4,
      restitution: 0.38,
      linearDamping: 0.05,
      angularDamping: 0.1,
      collisionLayer: 0,
      trigger: false,
    });
  }
  bodies.push({
    id: "xmas-bowl-trigger",
    shape: "box",
    motion: "static",
    params: [0.56, 0.25, 0.56],
    position: { x: XMAS_BOWL_CENTER.x, y: 0.3, z: XMAS_BOWL_CENTER.z },
    rotation: { ...IDENTITY_ROTATION },
    friction: 0.5,
    restitution: 0,
    linearDamping: 0.05,
    angularDamping: 0.05,
    collisionLayer: 0,
    trigger: true,
  });
  return bodies;
}

/** Maps descriptors to the WASM replay/session body shape, dropping the node id. */
export function toChristmasWasmBodies(
  descriptors: XmasPhysicsBodyDescriptor[],
): Array<Omit<XmasPhysicsBodyDescriptor, "id">> {
  return descriptors.map(({ id: _id, ...body }) => body);
}

/** Builds a metadata-only scene graph consumable by `buildScenePhysicsWorld`. */
export function buildChristmasPhysicsScene(
  descriptors: XmasPhysicsBodyDescriptor[] = buildChristmasPhysicsDescriptors(),
): Group {
  const root = new Group();
  root.name = XMAS_PHYSICS_ROOT_NAME;
  root.userData = {
    gloamingLegend: {
      physics: {
        gravity: [0, XMAS_GRAVITY_Y, 0],
        fixedDeltaSeconds: XMAS_FIXED_DELTA,
        solver: { velocitySteps: 12 },
        joints: [],
      },
    },
  };
  for (const descriptor of descriptors) {
    const node = new Object3D();
    node.name = descriptor.id;
    node.position.set(descriptor.position.x, descriptor.position.y, descriptor.position.z);
    node.quaternion.set(descriptor.rotation.x, descriptor.rotation.y, descriptor.rotation.z, descriptor.rotation.w);
    node.userData = {
      gloamingLegend: {
        id: descriptor.id,
        physicsBody: {
          motion: descriptor.motion,
          friction: descriptor.friction,
          restitution: descriptor.restitution,
          linearDamping: descriptor.linearDamping,
          angularDamping: descriptor.angularDamping,
          collisionLayer: descriptor.collisionLayer,
          trigger: descriptor.trigger,
          shape: descriptor.shape,
          params: [...descriptor.params],
        },
      },
    };
    root.add(node);
  }
  return root;
}
