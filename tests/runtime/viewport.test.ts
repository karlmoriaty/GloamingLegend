// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  DEFAULT_SECTION,
  ViewportError,
  createViewportController,
  measureDistance,
  normalizeBookmark,
  normalizeSection,
  sectionPlane,
} from "../../packages/runtime/src/index";

function fakeCanvas(): HTMLCanvasElement {
  return {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  } as unknown as HTMLCanvasElement;
}

describe("measureDistance", () => {
  it("returns the euclidean distance and per-axis deltas", () => {
    const result = measureDistance([0, 0, 0], [1, 2, 2]);
    expect(result.distance).toBeCloseTo(3, 10);
    expect(result.dx).toBe(1);
    expect(result.dy).toBe(2);
    expect(result.dz).toBe(2);
  });

  it("measures a known 1m edge within 1%", () => {
    const result = measureDistance(new THREE.Vector3(2, 0, 2), new THREE.Vector3(3, 0, 2));
    expect(result.distance).toBeCloseTo(1, 10);
    expect(Math.abs(result.distance - 1) / 1).toBeLessThan(0.01);
  });

  it("accepts Vector3 inputs without mutating them", () => {
    const from = new THREE.Vector3(1, 0, 0);
    const to = new THREE.Vector3(1, 0, 2);
    measureDistance(from, to);
    expect(from.toArray()).toEqual([1, 0, 0]);
    expect(to.toArray()).toEqual([1, 0, 2]);
  });
});

describe("normalizeBookmark", () => {
  it("accepts slots 1..9 and optional fov", () => {
    const bookmark = normalizeBookmark({
      slot: 3,
      position: [1, 2, 3],
      target: [0, 1, 0],
      fov: 50,
    });
    expect(bookmark).toEqual({ slot: 3, position: [1, 2, 3], target: [0, 1, 0], fov: 50 });
  });

  it("allows the expected slot to override a missing slot field", () => {
    const bookmark = normalizeBookmark({ position: [0, 0, 0], target: [0, 0, 1] }, 2);
    expect(bookmark.slot).toBe(2);
  });

  it.each([
    [{ slot: 0, position: [0, 0, 0], target: [0, 0, 1] }, "GLV1001"],
    [{ slot: 10, position: [0, 0, 0], target: [0, 0, 1] }, "GLV1001"],
    [{ slot: 1, position: [0, 0], target: [0, 0, 1] }, "GLV1001"],
    [{ slot: 1, position: [0, 0, Number.NaN], target: [0, 0, 1] }, "GLV1001"],
    [{ slot: 1, position: [0, 0, 0], target: [0, 0, 1], fov: 0 }, "GLV1001"],
    [{ slot: 1, position: [0, 0, 0], target: [0, 0, 1], fov: 180 }, "GLV1001"],
    ["not-an-object", "GLV1001"],
  ])("rejects %j with %s", (value, code) => {
    expect(() => normalizeBookmark(value)).toThrowError(
      expect.objectContaining({ code }),
    );
  });
});

describe("normalizeSection", () => {
  it("returns defaults for missing or invalid payloads", () => {
    expect(normalizeSection(undefined)).toEqual(DEFAULT_SECTION);
    expect(normalizeSection({ axis: "q", offset: Number.NaN })).toEqual(DEFAULT_SECTION);
  });

  it("clamps offset to [-10, 10] and keeps known axes", () => {
    expect(normalizeSection({ enabled: true, axis: "y", offset: 99, flip: true })).toEqual({
      enabled: true,
      axis: "y",
      offset: 10,
      flip: true,
    });
    expect(normalizeSection({ offset: -99 }).offset).toBe(-10);
  });
});

describe("sectionPlane", () => {
  it("builds axis-aligned planes at the requested offset", () => {
    const x = sectionPlane({ enabled: true, axis: "x", offset: 1, flip: false });
    expect(x.normal.toArray()).toEqual([1, 0, 0]);
    expect(x.constant).toBe(-1);
    const z = sectionPlane({ enabled: true, axis: "z", offset: -2, flip: false });
    expect(z.normal.toArray()).toEqual([0, 0, 1]);
    expect(z.constant).toBe(2);
  });

  it("flips the removed half-space", () => {
    const plane = sectionPlane({ enabled: true, axis: "y", offset: 1, flip: true });
    expect(plane.normal.toArray()).toEqual([0, -1, 0]);
    expect(plane.constant).toBe(1);
  });
});

describe("createViewportController", () => {
  function createController() {
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    scene.add(mesh);
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(4, 2, 6);
    camera.lookAt(0, 1, 0);
    const renderer = { localClippingEnabled: false };
    const controller = createViewportController({
      scene,
      camera,
      renderer,
      controls: null,
      canvas: fakeCanvas(),
    });
    return { scene, material, camera, renderer, controller };
  }

  it("captures and reapplies camera bookmarks under 300ms", () => {
    const { camera, controller } = createController();
    const bookmark = controller.captureBookmark(1);
    expect(bookmark.position).toEqual([4, 2, 6]);
    expect(bookmark.fov).toBe(45);
    camera.position.set(0, 0, 0);
    const started = performance.now();
    controller.applyBookmark(bookmark);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(300);
    expect(camera.position.toArray()).toEqual([4, 2, 6]);
  });

  it("applies and clears a section plane on scene materials", () => {
    const { material, renderer, controller } = createController();
    controller.setSection({ enabled: true, axis: "x", offset: 0.5, flip: false });
    expect(renderer.localClippingEnabled).toBe(true);
    expect(material.clippingPlanes).toHaveLength(1);
    expect(material.clippingPlanes?.[0]?.constant).toBe(-0.5);
    controller.setSection({ enabled: false, axis: "x", offset: 0, flip: false });
    expect(material.clippingPlanes).toBeNull();
    expect(renderer.localClippingEnabled).toBe(false);
  });

  it("dispose restores clipping state", () => {
    const { material, controller } = createController();
    controller.setSection({ enabled: true, axis: "z", offset: 1, flip: true });
    controller.dispose();
    expect(material.clippingPlanes).toBeNull();
  });

  it("rejects invalid bookmark slots and section payloads", () => {
    const { controller } = createController();
    expect(() => controller.captureBookmark(0)).toThrowError(
      expect.objectContaining({ code: "GLV1001" }),
    );
    expect(() => controller.applyBookmark({ slot: 1, position: [0, 0, 0] })).toThrowError(ViewportError);
    expect(() => controller.applyBookmark({ slot: 1, position: [0, 0], target: [0, 0, 0] }))
      .toThrowError(expect.objectContaining({ code: "GLV1001" }));
  });
});