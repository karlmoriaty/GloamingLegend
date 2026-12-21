// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  frameSelection,
  normalizeGizmoMode,
  normalizeGizmoSnap,
  normalizeGizmoSpace,
  resolveGizmoSnap,
} from "../../packages/runtime/src/index";

describe("normalizeGizmoMode", () => {
  it("keeps every supported mode", () => {
    expect(normalizeGizmoMode("select")).toBe("select");
    expect(normalizeGizmoMode("translate")).toBe("translate");
    expect(normalizeGizmoMode("rotate")).toBe("rotate");
    expect(normalizeGizmoMode("scale")).toBe("scale");
  });

  it("falls back to select for unknown values", () => {
    expect(normalizeGizmoMode("move")).toBe("select");
    expect(normalizeGizmoMode(null)).toBe("select");
    expect(normalizeGizmoMode(undefined)).toBe("select");
    expect(normalizeGizmoMode(3)).toBe("select");
  });
});

describe("normalizeGizmoSpace", () => {
  it("accepts local and defaults to world", () => {
    expect(normalizeGizmoSpace("local")).toBe("local");
    expect(normalizeGizmoSpace("world")).toBe("world");
    expect(normalizeGizmoSpace("screen")).toBe("world");
    expect(normalizeGizmoSpace(undefined)).toBe("world");
  });
});

describe("normalizeGizmoSnap", () => {
  it("keeps positive finite steps and rejects everything else", () => {
    expect(normalizeGizmoSnap(0.25)).toBe(0.25);
    expect(normalizeGizmoSnap(1)).toBe(1);
    expect(normalizeGizmoSnap(0)).toBeNull();
    expect(normalizeGizmoSnap(-0.5)).toBeNull();
    expect(normalizeGizmoSnap(Number.NaN)).toBeNull();
    expect(normalizeGizmoSnap(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeGizmoSnap("0.25")).toBeNull();
    expect(normalizeGizmoSnap(null)).toBeNull();
  });
});

describe("resolveGizmoSnap", () => {
  it("applies the same step to translation, rotation and scale", () => {
    expect(resolveGizmoSnap(0.5)).toEqual({ translation: 0.5, rotation: 0.5, scale: 0.5 });
    expect(resolveGizmoSnap(null)).toEqual({ translation: null, rotation: null, scale: null });
    expect(resolveGizmoSnap(-2)).toEqual({ translation: null, rotation: null, scale: null });
  });
});

function distanceExpected(radius: number, fovDegrees: number): number {
  const effectiveRadius = Math.max(radius, 0.1);
  return (effectiveRadius / Math.sin(THREE.MathUtils.degToRad(fovDegrees) / 2)) * 1.15;
}

describe("frameSelection", () => {
  it("pulls a perspective camera back along its view direction to fit the box", () => {
    const camera = new THREE.PerspectiveCamera(90, 16 / 9, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(2, 3, 4), new THREE.Vector3(4, 5, 6));

    const view = frameSelection(camera, box);

    const radius = Math.sqrt(3);
    const expectedDistance = distanceExpected(radius, 90);
    expect(view.target).toEqual([3, 4, 5]);
    expect(view.position[0]).toBeCloseTo(3, 6);
    expect(view.position[1]).toBeCloseTo(4, 6);
    expect(view.position[2]).toBeCloseTo(5 + expectedDistance, 6);
    expect(view.position[2] - view.target[2]).toBeGreaterThan(radius);
  });

  it("clamps the minimum radius for degenerate boxes", () => {
    const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(5, 0, 0), new THREE.Vector3(5, 0, 0));

    const view = frameSelection(camera, box);

    const expectedDistance = distanceExpected(0, 90);
    expect(view.target).toEqual([5, 0, 0]);
    expect(view.position[0]).toBeCloseTo(5, 6);
    expect(view.position[2]).toBeCloseTo(expectedDistance, 6);
  });

  it("follows a rotated camera direction", () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 0, 0);
    camera.lookAt(1, 0, 0);
    camera.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));

    const view = frameSelection(camera, box);

    const expectedDistance = distanceExpected(Math.sqrt(3) / 2, 60);
    expect(view.target).toEqual([0, 0, 0]);
    expect(view.position[0]).toBeCloseTo(-expectedDistance, 6);
    expect(view.position[1]).toBeCloseTo(0, 6);
    expect(view.position[2]).toBeCloseTo(0, 6);
  });

  it("uses a fixed three-radius offset for orthographic cameras", () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(0, 0, 6);
    camera.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 2, 0));

    const view = frameSelection(camera, box);

    const radius = Math.sqrt(2);
    expect(view.target).toEqual([0, 1, 0]);
    expect(view.position[0]).toBeCloseTo(0, 6);
    expect(view.position[1]).toBeCloseTo(1, 6);
    expect(view.position[2]).toBeCloseTo(radius * 3, 6);
  });
});
