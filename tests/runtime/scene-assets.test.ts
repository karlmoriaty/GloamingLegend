// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { readSceneAssets } from "../../packages/runtime/src/index";

function objectWithLegacyAssets(assets: unknown): THREE.Object3D {
  const group = new THREE.Group();
  group.userData = { gloamingLegend: { assets } };
  return group;
}

describe("scene asset registry runtime reader", () => {
  it("reads validated splat entries with optional metadata", () => {
    const group = new THREE.Group();
    group.userData = {
      gloamingLegend: {
        assets: [
          { id: "splat-lobby", kind: "splat", uri: "scenes/lobby.ply", format: "ply", gaussianCount: 48, shDegree: 0, runtimeBytes: 2688 },
          { id: "splat-room-a", kind: "splat", uri: "https://example.com/room.spz", format: "spz" },
        ],
      },
    };
    expect(readSceneAssets(group)).toEqual([
      { id: "splat-lobby", kind: "splat", uri: "scenes/lobby.ply", format: "ply", gaussianCount: 48, shDegree: 0, runtimeBytes: 2688 },
      { id: "splat-room-a", kind: "splat", uri: "https://example.com/room.spz", format: "spz" },
    ]);
  });

  it("finds registry extras on nested glTF scene roots", () => {
    const outerScene = new THREE.Scene();
    const gltfScene = new THREE.Group();
    gltfScene.userData = {
      gloamingLegend: {
        assets: [{ id: "nested-splat", kind: "splat", uri: "scenes/nested.ply", format: "ply", gaussianCount: 12 }],
      },
    };
    outerScene.add(gltfScene);
    expect(readSceneAssets(outerScene)).toEqual([
      { id: "nested-splat", kind: "splat", uri: "scenes/nested.ply", format: "ply", gaussianCount: 12 },
    ]);
  });

  it("returns an empty registry for missing or malformed extras", () => {
    expect(readSceneAssets(new THREE.Group())).toEqual([]);
    const group = new THREE.Group();
    group.userData = { gloamingLegend: { assets: "not-an-array" } };
    expect(readSceneAssets(group)).toEqual([]);
    expect(readSceneAssets(objectWithLegacyAssets(null))).toEqual([]);
    expect(readSceneAssets(objectWithLegacyAssets([null, 42, "splat", [], { id: 7 }]))).toEqual([]);
  });

  it("drops invalid, duplicate and unknown entries while keeping valid ones", () => {
    const group = objectWithLegacyAssets([
      { id: "valid", kind: "splat", uri: "scenes/valid.ply", format: "ply", gaussianCount: 10 },
      { id: "valid", kind: "splat", uri: "scenes/duplicate.ply", format: "ply" },
      { id: "Bad_ID", kind: "splat", uri: "scenes/bad-id.ply", format: "ply" },
      { id: "-leading", kind: "splat", uri: "scenes/leading.ply", format: "ply" },
      { id: "trailing-", kind: "splat", uri: "scenes/trailing.ply", format: "ply" },
      { id: "double--dash", kind: "splat", uri: "scenes/double.ply", format: "ply" },
      { id: "unknown-kind", kind: "mesh", uri: "scenes/kind.ply", format: "ply" },
      { id: "unknown-format", kind: "splat", uri: "scenes/format.obj", format: "obj" },
      { id: "empty-uri", kind: "splat", uri: "   ", format: "ply" },
      { id: "long-uri", kind: "splat", uri: "a/".padEnd(513, "b"), format: "ply" },
      { id: "bad-options", kind: "splat", uri: "scenes/options.spz", format: "spz", gaussianCount: -1, shDegree: 4, runtimeBytes: Number.NaN },
      { id: "a".repeat(65), kind: "splat", uri: "scenes/long-id.ply", format: "ply" },
    ]);
    expect(readSceneAssets(group)).toEqual([
      { id: "valid", kind: "splat", uri: "scenes/valid.ply", format: "ply", gaussianCount: 10 },
      { id: "bad-options", kind: "splat", uri: "scenes/options.spz", format: "spz" },
    ]);
  });

  it("accepts fractional runtimeBytes and ignores non-integer numeric metadata", () => {
    const group = objectWithLegacyAssets([
      { id: "bytes", kind: "splat", uri: "scenes/bytes.spz", format: "spz", runtimeBytes: 12.5, gaussianCount: 1.5, shDegree: 2.2 },
    ]);
    expect(readSceneAssets(group)).toEqual([
      { id: "bytes", kind: "splat", uri: "scenes/bytes.spz", format: "spz", runtimeBytes: 12.5 },
    ]);
  });
});
