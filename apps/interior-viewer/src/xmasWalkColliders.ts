// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { WalkBounds, WalkCollider } from "@gloaminglegend/runtime";

export const XMAS_PLAYER_RADIUS = 0.3;

export const XMAS_WALK_BOUNDS: WalkBounds = {
  minX: -4.2,
  maxX: 4.2,
  minZ: -4.2,
  maxZ: 4.2,
};

export const XMAS_WALK_COLLIDERS: WalkCollider[] = [
  { kind: "circle", id: "tree-hearth", x: -1.55, z: -0.45, radius: 1.28 },
  { kind: "circle", id: "bowl", x: 1.55, z: 0.25, radius: 0.46 },
  { kind: "box", id: "bed", x: 3.55, z: -1.95, halfWidth: 1.0, halfDepth: 1.2, yaw: -0.25 },
  { kind: "box", id: "desk", x: 2.65, z: 1.15, halfWidth: 0.68, halfDepth: 0.4, yaw: 0.35 },
  { kind: "box", id: "vinyl", x: -3.05, z: 1.85, halfWidth: 0.6, halfDepth: 0.44, yaw: 0.65 },
];
