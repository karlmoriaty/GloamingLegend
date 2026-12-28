// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { Experience, SceneAssetRegistryEntry } from "@gloaminglegend/runtime";

export interface SplatLayerOptions {
  url: string;
  position: [number, number, number];
  scale: number;
  rotationY: number;
}

export interface SplatTransform {
  position: [number, number, number];
  scale: number;
  rotationY: number;
}

export type SplatRequestResolution =
  | { status: "none" }
  | { status: "ready"; options: SplatLayerOptions; source: "query" | "registry"; assetId?: string }
  | { status: "missing"; assetId: string; message: string };

export interface SplatLayerHandle {
  readonly url: string;
  readonly splatCount: number;
  dispose(): void;
}

interface SparkRendererLike {
  dispose(): void;
}

interface SparkSplatMeshLike {
  position: { set(x: number, y: number, z: number): void };
  scale: { setScalar(value: number): void };
  rotation: { y: number };
  initialized: Promise<unknown>;
  numSplats: number;
  dispose(): void;
}

interface SparkModuleLike {
  SparkRenderer: new (options: { renderer: never }) => SparkRendererLike;
  SplatMesh: new (options: { url: string }) => SparkSplatMeshLike;
}

export type SparkLoader = () => Promise<unknown>;

const defaultLoader: SparkLoader = () => import("@sparkjsdev/spark");

/** Reads the shared splat placement query parameters (splatX/Y/Z, splatScale, splatRotY). */
export function readSplatTransform(search: string): SplatTransform {
  const params = new URLSearchParams(search);
  const readNumber = (name: string, fallback: number): number => {
    const text = params.get(name);
    if (text === null || text.trim() === "") return fallback;
    const value = Number(text);
    return Number.isFinite(value) ? value : fallback;
  };
  const scaleValue = readNumber("splatScale", 1);
  return {
    position: [readNumber("splatX", 0), readNumber("splatY", 0), readNumber("splatZ", 0)],
    scale: scaleValue > 0 ? scaleValue : 1,
    rotationY: readNumber("splatRotY", 0),
  };
}

/**
 * Parses viewer query parameters for the optional 3DGS splat layer:
 * ?splat=<url>&splatX=0&splatY=0&splatZ=0&splatScale=1&splatRotY=0 (radians).
 * Returns null when no explicit splat URL is requested. Non-finite numbers fall back to defaults; scale must be > 0.
 */
export function parseSplatQuery(search: string, baseUri: string): SplatLayerOptions | null {
  const raw = new URLSearchParams(search).get("splat")?.trim();
  if (!raw) return null;
  return { url: new URL(raw, baseUri).href, ...readSplatTransform(search) };
}

/** Reads ?splatAsset=<registry-id> for loading a splat declared in the scene assets registry. */
export function parseSplatAssetQuery(search: string): string | null {
  const raw = new URLSearchParams(search).get("splatAsset")?.trim();
  return raw ? raw : null;
}

/**
 * Resolves a splat request: explicit ?splat=<url> wins; otherwise ?splatAsset=<id> is looked up
 * in the scene asset registry (uri resolved relative to the document base). Returns none/missing/ready.
 */
export function resolveSplatOptions(
  search: string,
  baseUri: string,
  assets: readonly SceneAssetRegistryEntry[],
): SplatRequestResolution {
  const explicit = parseSplatQuery(search, baseUri);
  if (explicit) return { status: "ready", options: explicit, source: "query" };
  const assetId = parseSplatAssetQuery(search);
  if (assetId === null) return { status: "none" };
  const asset = assets.find((item) => item.id === assetId && item.kind === "splat");
  if (!asset) {
    return {
      status: "missing",
      assetId,
      message: `Splat asset '${assetId}' was not found in the scene asset registry.`,
    };
  }
  return {
    status: "ready",
    options: { url: new URL(asset.uri, baseUri).href, ...readSplatTransform(search) },
    source: "registry",
    assetId,
  };
}

/**
 * Lazily loads @sparkjsdev/spark and attaches a SplatMesh (+ SparkRenderer) to an existing runtime scene.
 * The module is loaded on demand so pages without a ?splat parameter never download the ~2.9 MB Spark chunk.
 */
export async function attachSplatLayer(
  experience: Pick<Experience, "scene" | "renderer" | "backend">,
  options: SplatLayerOptions,
  loadSpark: SparkLoader = defaultLoader,
): Promise<SplatLayerHandle> {
  if (experience.backend !== "webgl2") {
    throw new Error("3DGS splat layer requires the WebGL2 backend (open the viewer with ?backend=webgl2).");
  }
  const spark = (await loadSpark()) as SparkModuleLike;
  const sparkRenderer = new spark.SparkRenderer({ renderer: experience.renderer as never });
  const mesh = new spark.SplatMesh({ url: options.url });
  mesh.position.set(options.position[0], options.position[1], options.position[2]);
  mesh.scale.setScalar(options.scale);
  mesh.rotation.y = options.rotationY;
  experience.scene.add(sparkRenderer as never);
  experience.scene.add(mesh as never);
  const detach = (): void => {
    experience.scene.remove(mesh as never);
    experience.scene.remove(sparkRenderer as never);
    try {
      mesh.dispose();
    } finally {
      sparkRenderer.dispose();
    }
  };
  try {
    await mesh.initialized;
  } catch (error) {
    detach();
    throw error;
  }
  let disposed = false;
  return {
    url: options.url,
    splatCount: Number.isFinite(mesh.numSplats) ? mesh.numSplats : 0,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      detach();
    },
  };
}
