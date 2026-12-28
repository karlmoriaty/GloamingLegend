// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  attachSplatLayer,
  parseSplatAssetQuery,
  parseSplatQuery,
  resolveSplatOptions,
  type SplatLayerOptions,
} from "../../apps/interior-viewer/src/splatLayer";

class FakeSparkRenderer {
  static created: FakeSparkRenderer[] = [];
  disposed = false;
  constructor(readonly options: { renderer: unknown }) {
    FakeSparkRenderer.created.push(this);
  }
  dispose(): void {
    this.disposed = true;
  }
}

class FakeSplatMesh {
  static created: FakeSplatMesh[] = [];
  static rejectInitialize: Error | null = null;
  position = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
  scale = { value: 1, setScalar(value: number) { this.value = value; } };
  rotation = { y: 0 };
  initialized: Promise<unknown>;
  disposed = false;
  numSplats = 48;
  constructor(readonly options: { url: string }) {
    FakeSplatMesh.created.push(this);
    this.initialized = FakeSplatMesh.rejectInitialize === null ? Promise.resolve(this) : Promise.reject(FakeSplatMesh.rejectInitialize);
  }
  dispose(): void {
    this.disposed = true;
  }
}

function fakeExperience() {
  const objects: unknown[] = [];
  return {
    objects,
    experience: {
      backend: "webgl2",
      renderer: { id: "fake-renderer" },
      scene: {
        add: (object: unknown) => objects.push(object),
        remove: (object: unknown) => {
          const index = objects.indexOf(object);
          if (index >= 0) objects.splice(index, 1);
        },
      },
    } as unknown as Parameters<typeof attachSplatLayer>[0],
  };
}

const sparkLoader = async () => ({ SparkRenderer: FakeSparkRenderer, SplatMesh: FakeSplatMesh });

describe("viewer splat layer (M12-E)", () => {
  it("parses splat query options relative to the document base", () => {
    const options = parseSplatQuery("?splat=scenes/interior/sample-splat.ply&splatX=1&splatY=2.5&splatZ=-3&splatScale=2&splatRotY=0.5", "https://example.test/viewer/");
    expect(options).toEqual<SplatLayerOptions>({
      url: "https://example.test/viewer/scenes/interior/sample-splat.ply",
      position: [1, 2.5, -3],
      scale: 2,
      rotationY: 0.5,
    });
  });

  it("returns null without a splat parameter and falls back on invalid numbers", () => {
    expect(parseSplatQuery("?tools=1", "https://example.test/")).toBeNull();
    expect(parseSplatQuery("?splat=%20", "https://example.test/")).toBeNull();
    const options = parseSplatQuery("?splat=a.spz&splatScale=-2&splatX=abc&splatRotY=Infinity", "https://example.test/");
    expect(options).toEqual<SplatLayerOptions>({
      url: "https://example.test/a.spz",
      position: [0, 0, 0],
      scale: 1,
      rotationY: 0,
    });
  });

  it("lazily loads Spark, attaches renderer + SplatMesh with transform and disposes once", async () => {
    FakeSparkRenderer.created = [];
    FakeSplatMesh.created = [];
    FakeSplatMesh.rejectInitialize = null;
    const { objects, experience } = fakeExperience();
    const options: SplatLayerOptions = { url: "https://example.test/sample-splat.ply", position: [1, 2, 3], scale: 0.5, rotationY: 1.25 };

    const handle = await attachSplatLayer(experience, options, sparkLoader);
    expect(handle.splatCount).toBe(48);
    expect(handle.url).toBe(options.url);
    expect(FakeSparkRenderer.created).toHaveLength(1);
    expect(FakeSplatMesh.created).toHaveLength(1);
    const mesh = FakeSplatMesh.created[0]!;
    expect(mesh.options.url).toBe(options.url);
    expect(mesh.position).toMatchObject({ x: 1, y: 2, z: 3 });
    expect(mesh.scale.value).toBe(0.5);
    expect(mesh.rotation.y).toBe(1.25);
    expect(objects).toHaveLength(2);

    handle.dispose();
    handle.dispose();
    expect(mesh.disposed).toBe(true);
    expect(FakeSparkRenderer.created[0]!.disposed).toBe(true);
    expect(objects).toHaveLength(0);
  });

  it("rejects non-WebGL2 backends before loading Spark", async () => {
    const { objects, experience } = fakeExperience();
    (experience as unknown as { backend: string }).backend = "webgpu";
    let loaderCalled = false;
    await expect(
      attachSplatLayer(
        experience,
        { url: "https://example.test/sample.spz", position: [0, 0, 0], scale: 1, rotationY: 0 },
        async () => {
          loaderCalled = true;
          return { SparkRenderer: FakeSparkRenderer, SplatMesh: FakeSplatMesh };
        },
      ),
    ).rejects.toThrow(/WebGL2 backend/);
    expect(loaderCalled).toBe(false);
    expect(objects).toHaveLength(0);
  });

  it("detaches and disposes when SplatMesh initialization fails", async () => {
    FakeSparkRenderer.created = [];
    FakeSplatMesh.created = [];
    FakeSplatMesh.rejectInitialize = new Error("bad splat file");
    const { objects, experience } = fakeExperience();
    await expect(
      attachSplatLayer(experience, { url: "https://example.test/broken.spz", position: [0, 0, 0], scale: 1, rotationY: 0 }, sparkLoader),
    ).rejects.toThrow("bad splat file");
    expect(objects).toHaveLength(0);
    expect(FakeSplatMesh.created[0]!.disposed).toBe(true);
    expect(FakeSparkRenderer.created[0]!.disposed).toBe(true);
    FakeSplatMesh.rejectInitialize = null;
  });

  it("resolves ?splatAsset ids against the scene asset registry", () => {
    const assets = [
      { id: "sample-lobby", kind: "splat" as const, uri: "scenes/interior/sample-splat.ply", format: "ply" as const, gaussianCount: 48 },
      { id: "remote", kind: "splat" as const, uri: "https://cdn.example.test/room.spz", format: "spz" as const },
    ];
    expect(parseSplatAssetQuery("?splatAsset=%20sample-lobby%20")).toBe("sample-lobby");
    expect(parseSplatAssetQuery("?splat=x.ply&splatAsset=sample-lobby")).toBe("sample-lobby");
    expect(parseSplatAssetQuery("?splat=x.ply")).toBeNull();
    expect(parseSplatAssetQuery("?splatAsset=%20")).toBeNull();
    expect(resolveSplatOptions("?splatAsset=sample-lobby&splatScale=0.75&splatX=1&splatRotY=0.5", "https://example.test/viewer/", assets)).toEqual({
      status: "ready",
      source: "registry",
      assetId: "sample-lobby",
      options: {
        url: "https://example.test/viewer/scenes/interior/sample-splat.ply",
        position: [1, 0, 0],
        scale: 0.75,
        rotationY: 0.5,
      },
    });
    expect(resolveSplatOptions("?splatAsset=remote", "https://example.test/viewer/", assets)).toEqual({
      status: "ready",
      source: "registry",
      assetId: "remote",
      options: { url: "https://cdn.example.test/room.spz", position: [0, 0, 0], scale: 1, rotationY: 0 },
    });
  });

  it("prefers explicit ?splat urls and reports missing registry ids", () => {
    const assets = [{ id: "sample-lobby", kind: "splat" as const, uri: "scenes/sample.ply", format: "ply" as const }];
    expect(resolveSplatOptions("?splat=explicit.ply&splatAsset=sample-lobby", "https://example.test/", assets)).toEqual({
      status: "ready",
      source: "query",
      options: { url: "https://example.test/explicit.ply", position: [0, 0, 0], scale: 1, rotationY: 0 },
    });
    expect(resolveSplatOptions("?splatAsset=missing", "https://example.test/", assets)).toEqual({
      status: "missing",
      assetId: "missing",
      message: "Splat asset 'missing' was not found in the scene asset registry.",
    });
    expect(resolveSplatOptions("?tools=1", "https://example.test/", assets)).toEqual({ status: "none" });
  });
});
