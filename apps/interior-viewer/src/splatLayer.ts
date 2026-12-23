// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { Experience } from "@gloaminglegend/runtime";

export interface SplatLayerOptions {
  url: string;
  position: [number, number, number];
  scale: number;
  rotationY: number;
}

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

/**
 * Parses viewer query parameters for the optional 3DGS splat layer:
 * ?splat=<url>&splatX=0&splatY=0&splatZ=0&splatScale=1&splatRotY=0 (radians).
 * Returns null when no splat is requested. Non-finite numbers fall back to defaults; scale must be > 0.
 */
export function parseSplatQuery(search: string, baseUri: string): SplatLayerOptions | null {
  const params = new URLSearchParams(search);
  const raw = params.get("splat")?.trim();
  if (!raw) return null;
  const url = new URL(raw, baseUri).href;
  const readNumber = (name: string, fallback: number): number => {
    const text = params.get(name);
    if (text === null || text.trim() === "") return fallback;
    const value = Number(text);
    return Number.isFinite(value) ? value : fallback;
  };
  const scaleValue = readNumber("splatScale", 1);
  return {
    url,
    position: [readNumber("splatX", 0), readNumber("splatY", 0), readNumber("splatZ", 0)],
    scale: scaleValue > 0 ? scaleValue : 1,
    rotationY: readNumber("splatRotY", 0),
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
