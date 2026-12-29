// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  resolveWalkPosition,
  type WalkBounds,
  type WalkCollider,
} from "../../packages/runtime/src/walk-collision";

const bounds: WalkBounds = { minX: -4.2, maxX: 4.2, minZ: -4.2, maxZ: 4.2 };

describe("walk collision resolution", () => {
  it("leaves free positions untouched and reports no blocking", () => {
    const result = resolveWalkPosition(0, 2, 0.3, [], bounds);
    expect(result).toEqual({ x: 0, z: 2, blocked: false, collider: null });
  });

  it("clamps positions to the wall bounds and reports the wall", () => {
    const result = resolveWalkPosition(6.5, -9, 0.3, [], bounds);
    expect(result).toEqual({ x: 4.2, z: -4.2, blocked: true, collider: "wall" });
  });

  it("pushes a circle collider overlap back to the combined radius", () => {
    const colliders: WalkCollider[] = [{ kind: "circle", id: "tree-hearth", x: -1.55, z: -0.45, radius: 1.28 }];
    const result = resolveWalkPosition(-1.55, 0.5, 0.3, colliders, bounds);
    expect(result.blocked).toBe(true);
    expect(result.collider).toBe("tree-hearth");
    expect(result.x).toBeCloseTo(-1.55, 6);
    expect(result.z).toBeCloseTo(-0.45 + 1.58, 6);
  });

  it("pushes a box collider overlap out along the nearest face", () => {
    const colliders: WalkCollider[] = [{
      kind: "box",
      id: "desk",
      x: 2.65,
      z: 1.15,
      halfWidth: 0.7,
      halfDepth: 0.42,
      yaw: 0.35,
    }];
    const cos = Math.cos(0.35);
    const sin = Math.sin(0.35);
    const pushed = resolveWalkPosition(2.65 + cos * 0.75, 1.15 - sin * 0.75, 0.3, colliders, bounds);
    expect(pushed.blocked).toBe(true);
    expect(pushed.collider).toBe("desk");
    const dx = pushed.x - 2.65;
    const dz = pushed.z - 1.15;
    const localX = cos * dx - sin * dz;
    const localZ = sin * dx + cos * dz;
    expect(localX).toBeCloseTo(1.0, 6);
    expect(localZ).toBeCloseTo(0, 6);
  });

  it("pushes a point inside a rotated box out through its nearest face", () => {
    const colliders: WalkCollider[] = [{
      kind: "box",
      id: "vinyl",
      x: -3.05,
      z: 1.85,
      halfWidth: 0.62,
      halfDepth: 0.46,
      yaw: Math.PI / 2,
    }];
    const result = resolveWalkPosition(-3.05, 1.85 + 0.4, 0.3, colliders, bounds);
    expect(result.blocked).toBe(true);
    expect(result.collider).toBe("vinyl");
    expect(result.x).toBeCloseTo(-3.05, 6);
    expect(result.z).toBeCloseTo(1.85 + 0.62 + 0.3, 6);
  });

  it("slides past a collider when the other axis is free", () => {
    const colliders: WalkCollider[] = [{ kind: "circle", id: "bowl", x: 1.55, z: 0.25, radius: 0.46 }];
    const result = resolveWalkPosition(1.55, 0.95, 0.3, colliders, bounds);
    expect(result.blocked).toBe(true);
    expect(result.collider).toBe("bowl");
    expect(result.x).toBeCloseTo(1.55, 6);
    expect(result.z).toBeCloseTo(0.25 + 0.76, 6);
  });

  it("rejects non-finite input and negative radius", () => {
    expect(() => resolveWalkPosition(Number.NaN, 0, 0.3, [], bounds)).toThrow(/finite/);
    expect(() => resolveWalkPosition(0, 0, -0.1, [], bounds)).toThrow(/radius/);
  });
});
