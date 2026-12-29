// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
export interface CircleWalkCollider {
  kind: "circle";
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface BoxWalkCollider {
  kind: "box";
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  yaw?: number;
}

export type WalkCollider = CircleWalkCollider | BoxWalkCollider;

export interface WalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WalkResolution {
  x: number;
  z: number;
  blocked: boolean;
  collider: string | null;
}

const EPSILON = 1e-9;

/** Resolves a player's horizontal position against wall bounds and 2D circle/box colliders. */
export function resolveWalkPosition(
  x: number,
  z: number,
  radius: number,
  colliders: readonly WalkCollider[],
  bounds: WalkBounds,
): WalkResolution {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius < 0) {
    throw new Error("Walk position and radius must be finite and radius must be >= 0.");
  }
  let resolvedX = x;
  let resolvedZ = z;
  let blocked = false;
  let colliderId: string | null = null;
  const markBlocked = (id: string) => {
    blocked = true;
    if (colliderId === null || colliderId === "wall") colliderId = id;
  };
  const clampToBounds = () => {
    if (resolvedX < bounds.minX) {
      resolvedX = bounds.minX;
      markBlocked("wall");
    } else if (resolvedX > bounds.maxX) {
      resolvedX = bounds.maxX;
      markBlocked("wall");
    }
    if (resolvedZ < bounds.minZ) {
      resolvedZ = bounds.minZ;
      markBlocked("wall");
    } else if (resolvedZ > bounds.maxZ) {
      resolvedZ = bounds.maxZ;
      markBlocked("wall");
    }
  };

  for (let iteration = 0; iteration < 3; iteration += 1) {
    clampToBounds();
    let moved = false;
    for (const collider of colliders) {
      if (collider.kind === "circle") {
        const dx = resolvedX - collider.x;
        const dz = resolvedZ - collider.z;
        const limit = radius + collider.radius;
        const distance = Math.hypot(dx, dz);
        if (distance < limit - EPSILON) {
          const nx = distance > EPSILON ? dx / distance : 1;
          const nz = distance > EPSILON ? dz / distance : 0;
          resolvedX = collider.x + nx * limit;
          resolvedZ = collider.z + nz * limit;
          markBlocked(collider.id);
          moved = true;
        }
        continue;
      }
      const yaw = collider.yaw ?? 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const dx = resolvedX - collider.x;
      const dz = resolvedZ - collider.z;
      let localX = cos * dx - sin * dz;
      let localZ = sin * dx + cos * dz;
      const nearestX = Math.max(-collider.halfWidth, Math.min(collider.halfWidth, localX));
      const nearestZ = Math.max(-collider.halfDepth, Math.min(collider.halfDepth, localZ));
      const offsetX = localX - nearestX;
      const offsetZ = localZ - nearestZ;
      const distanceSq = offsetX * offsetX + offsetZ * offsetZ;
      if (distanceSq >= radius * radius - EPSILON) continue;
      if (distanceSq > 1e-12) {
        const distance = Math.sqrt(distanceSq);
        localX = nearestX + (offsetX / distance) * radius;
        localZ = nearestZ + (offsetZ / distance) * radius;
      } else {
        const pushLeft = localX + collider.halfWidth;
        const pushRight = collider.halfWidth - localX;
        const pushBack = localZ + collider.halfDepth;
        const pushFront = collider.halfDepth - localZ;
        const nearestFace = Math.min(pushLeft, pushRight, pushBack, pushFront);
        if (nearestFace === pushLeft) localX = -collider.halfWidth - radius;
        else if (nearestFace === pushRight) localX = collider.halfWidth + radius;
        else if (nearestFace === pushBack) localZ = -collider.halfDepth - radius;
        else localZ = collider.halfDepth + radius;
      }
      resolvedX = collider.x + cos * localX + sin * localZ;
      resolvedZ = collider.z - sin * localX + cos * localZ;
      markBlocked(collider.id);
      moved = true;
    }
    if (!moved) break;
  }
  clampToBounds();
  return { x: resolvedX, z: resolvedZ, blocked, collider: colliderId };
}
