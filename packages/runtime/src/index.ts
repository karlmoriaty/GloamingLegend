// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type QualityTier = "high" | "medium" | "low";
export type RenderBackend = "webgpu" | "webgl2";
export type BackendPreference = "auto" | RenderBackend;

export interface ExperienceRenderer {
  readonly domElement: HTMLCanvasElement;
  readonly info: {
    readonly render: { calls: number; triangles: number };
    readonly memory: { geometries: number; textures: number };
  };
  readonly shadowMap?: { enabled: boolean; type?: THREE.ShadowMapType };
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  outputColorSpace: string;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setAnimationLoop(callback: (() => void) | null): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

export interface RuntimeErrorCode {
  code: "GLR1001" | "GLR1002" | "GLR1003" | "GLR1004" | "GLR1005" | "GLR1006" | "GLR3001" | "GLR3002";
}

export class RuntimeError extends Error {
  readonly code: RuntimeErrorCode["code"];

  constructor(code: RuntimeErrorCode["code"], message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "RuntimeError";
    this.code = code;
  }
}

export interface RuntimeStats {
  quality: QualityTier;
  backend: RenderBackend;
  fps: number;
  frameTimeMs: number;
  firstFrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  textureBytes: number;
}

export interface CreateExperienceOptions {
  container: HTMLElement;
  sceneUrl: string;
  quality?: QualityTier;
  backend?: BackendPreference;
  cameraNodeId?: string;
  controls?: boolean;
  onReady?: (experience: Experience) => void;
  onNodePick?: (nodeId: string) => void;
  onError?: (error: RuntimeError) => void;
}

export interface Experience {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly renderer: ExperienceRenderer;
  readonly stats: RuntimeStats;
  readonly cameraNodeId: string;
  readonly backend: RenderBackend;
  readonly fallbackReason: string | undefined;
  setSelection(nodeIds: readonly string[]): void;
  setQuality(quality: QualityTier): void;
  dispose(): void;
}

interface EnvironmentSettings {
  backgroundColor: [number, number, number];
  ambientColor: [number, number, number];
  ambientIntensity: number;
  toneMapping?: THREE.ToneMapping;
  exposure?: number;
  preset?: string;
}

const DEFAULT_ENVIRONMENT: EnvironmentSettings = {
  backgroundColor: [0.02, 0.022, 0.025],
  ambientColor: [1, 1, 1],
  ambientIntensity: 0.2,
};

export interface ResolvedQualitySettings {
  maxDpr: number;
  antialias: boolean;
  shadows: boolean;
}

export function qualitySettings(quality: QualityTier): ResolvedQualitySettings {
  switch (quality) {
    case "high":
      return { maxDpr: 2, antialias: true, shadows: true };
    case "medium":
      return { maxDpr: 1.5, antialias: true, shadows: false };
    case "low":
      return { maxDpr: 1, antialias: false, shadows: false };
    default:
      throw new RuntimeError("GLR1005", `Unknown quality tier '${String(quality)}'.`);
  }
}

export interface RendererSelection {
  renderer: ExperienceRenderer;
  backend: RenderBackend;
  fallbackReason: string | undefined;
}

export interface BackendFactories {
  hasWebGPU(): boolean;
  createWebGPU(settings: ResolvedQualitySettings): Promise<ExperienceRenderer>;
  createWebGL2(settings: ResolvedQualitySettings): ExperienceRenderer;
}

export function normalizeBackendPreference(value: unknown): BackendPreference {
  return value === "webgl2" || value === "webgpu" ? value : "auto";
}

/**
 * Pure backend selection/fallback policy. Instantiation is delegated to injected
 * factories so the selection matrix is unit-testable without a DOM or GPU.
 */
export async function selectRenderer(
  factories: BackendFactories,
  settings: ResolvedQualitySettings,
  preference: unknown,
): Promise<RendererSelection> {
  const normalized = normalizeBackendPreference(preference);
  if (normalized === "webgl2") {
    return { renderer: factories.createWebGL2(settings), backend: "webgl2", fallbackReason: undefined };
  }

  if (!factories.hasWebGPU()) {
    if (normalized === "webgpu") {
      throw new RuntimeError("GLR3001", "WebGPU is not available in this browser.");
    }
    return {
      renderer: factories.createWebGL2(settings),
      backend: "webgl2",
      fallbackReason: "WebGPU is not available in this browser.",
    };
  }

  try {
    const renderer = await factories.createWebGPU(settings);
    return { renderer, backend: "webgpu", fallbackReason: undefined };
  } catch (error) {
    if (normalized === "webgpu") {
      throw new RuntimeError("GLR3002", "WebGPU initialization failed.", error);
    }
    return {
      renderer: factories.createWebGL2(settings),
      backend: "webgl2",
      fallbackReason: "WebGPU initialization failed.",
    };
  }
}

export function createDefaultBackendFactories(): BackendFactories {
  return {
    hasWebGPU: () =>
      typeof navigator !== "undefined" && (navigator as Navigator & { gpu?: unknown }).gpu !== undefined,
    createWebGPU: async (settings) => {
      const module = await import("three/webgpu");
      const renderer = new module.WebGPURenderer({ antialias: settings.antialias, alpha: false });
      await renderer.init();
      return renderer as unknown as ExperienceRenderer;
    },
    createWebGL2: (settings) => {
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: settings.antialias,
          powerPreference: "high-performance",
        });
      } catch (error) {
        throw new RuntimeError("GLR1001", "WebGL2 renderer could not be created.", error);
      }
      if (!renderer.capabilities.isWebGL2) {
        renderer.dispose();
        throw new RuntimeError("GLR1001", "WebGL2 is required by this runtime.");
      }
      return renderer;
    },
  };
}

export function readEnvironment(source: THREE.Object3D): EnvironmentSettings {
  const raw = (source.userData as Record<string, unknown>).gloamingLegend;
  const environment = isRecord(raw) && isRecord(raw.environment) ? raw.environment : {};
  const result: EnvironmentSettings = {
    backgroundColor: readColor(environment.backgroundColor, DEFAULT_ENVIRONMENT.backgroundColor),
    ambientColor: readColor(environment.ambientColor, DEFAULT_ENVIRONMENT.ambientColor),
    ambientIntensity: readNumber(environment.ambientIntensity, DEFAULT_ENVIRONMENT.ambientIntensity),
  };
  if (typeof environment.toneMapping === "string") {
    result.toneMapping = readToneMapping(environment.toneMapping);
  }
  if (typeof environment.exposure === "number") {
    result.exposure = environment.exposure;
  }
  if (typeof environment.preset === "string") {
    result.preset = environment.preset;
  }
  return result;
}

function readToneMapping(value: unknown): THREE.ToneMapping {
  switch (value) {
    case "aces":
      return THREE.ACESFilmicToneMapping;
    case "reinhard":
      return THREE.ReinhardToneMapping;
    default:
      return THREE.LinearToneMapping;
  }
}

export function chooseCamera(root: THREE.Object3D, requestedId?: string): THREE.Camera {
  const cameras: Array<{ id: string; camera: THREE.Camera }> = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Camera)) return;
    const id = readGloamingId(object) ?? object.name;
    cameras.push({ id, camera: object });
  });
  const selected = requestedId
    ? cameras.find((entry) => entry.id === requestedId)
    : cameras.find((entry) => entry.id === "camera-main") ?? cameras[0];
  if (!selected) {
    throw new RuntimeError(
      "GLR1004",
      requestedId ? `Camera '${requestedId}' was not found in the GLB.` : "The GLB has no camera.",
    );
  }
  return selected.camera;
}

export async function createExperience(options: CreateExperienceOptions): Promise<Experience> {
  const firstFrameStarted = performance.now();
  if (!options.container) throw new RuntimeError("GLR1003", "A container element is required.");
  const quality = options.quality ?? "high";
  const settings = qualitySettings(quality);
  const dpr = () => Math.min(window.devicePixelRatio || 1, qualitySettings(quality).maxDpr);
  const backendResult = await selectRenderer(createDefaultBackendFactories(), settings, options.backend ?? "auto");
  const renderer = backendResult.renderer;

  const scene = new THREE.Scene();
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = settings.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.setPixelRatio(dpr());
  renderer.setSize(options.container.clientWidth || 1, options.container.clientHeight || 1, false);
  const canvas = renderer.domElement;

  canvas.dataset.gloamingRuntime = "ready";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  options.container.appendChild(canvas);

  let disposed = false;
  let controls: OrbitControls | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let camera: THREE.Camera;

  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(options.sceneUrl);
    const environment = readEnvironment(gltf.scene);
    renderer.toneMapping = environment.toneMapping ?? THREE.LinearToneMapping;
    renderer.toneMappingExposure = environment.exposure ?? 1;
    if ((environment.preset ?? "custom") !== "custom" && renderer instanceof THREE.WebGLRenderer) {
      const generator = new THREE.PMREMGenerator(renderer);
      scene.environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
      generator.dispose();
    }
    scene.background = new THREE.Color().setRGB(...environment.backgroundColor, THREE.LinearSRGBColorSpace);
    scene.add(gltf.scene);
    if (environment.ambientIntensity > 0) {
      const ambient = new THREE.AmbientLight(
        new THREE.Color().setRGB(...environment.ambientColor, THREE.LinearSRGBColorSpace),
        environment.ambientIntensity,
      );
      scene.add(ambient);
    }
    gltf.scene.updateMatrixWorld(true);
    const selectableNodes = new Map<string, THREE.Object3D>();
    gltf.scene.traverse((object) => {
      const id = readGloamingId(object);
      if (id) selectableNodes.set(id, object);
    });
    camera = prepareCamera(gltf.scene, options.cameraNodeId);
    scene.add(camera);
    applyShadows(scene, settings.shadows);
    const textureBytes = estimateTextureBytes(scene);
    let firstFrameMs = 0;

    if (options.controls) {
      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.target.set(0, 1.1, 0);
      controls.update();
    }

    const selectionHelpers: THREE.BoxHelper[] = [];
    const clearSelection = () => {
      for (const helper of selectionHelpers) {
        helper.removeFromParent();
        helper.geometry.dispose();
        helper.material.dispose();
      }
      selectionHelpers.length = 0;
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown = false;
    let pointerStartX = 0;
    let pointerStartY = 0;
    const onPointerDown = (event: PointerEvent) => {
      pointerDown = true;
      pointerStartX = event.clientX;
      pointerStartY = event.clientY;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      const dx = event.clientX - pointerStartX;
      const dy = event.clientY - pointerStartY;
      if (dx * dx + dy * dy > 16) return;
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -(((event.clientY - rect.top) / rect.height) * 2 - 1),
      );
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(scene.children, true);
      for (const hit of hits) {
        if (!(hit.object instanceof THREE.Mesh)) continue;
        let current: THREE.Object3D | null = hit.object;
        while (current) {
          const id = readGloamingId(current);
          if (id && selectableNodes.has(id)) {
            options.onNodePick?.(id);
            return;
          }
          current = current.parent;
        }
      }
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);

    const contextLost = (event: Event) => {
      event.preventDefault();
      const runtimeError = new RuntimeError("GLR1006", "WebGL context was lost.");
      options.onError?.(runtimeError);
    };
    canvas.addEventListener("webglcontextlost", contextLost);

    const resize = () => {
      const width = Math.max(1, options.container.clientWidth);
      const height = Math.max(1, options.container.clientHeight);
      renderer.setPixelRatio(dpr());
      renderer.setSize(width, height, false);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(options.container);

    let lastTime = 0;
    const frameTimes: number[] = [];
    let currentQuality = quality;
    const renderLoop = () => {
      if (disposed) return;
      const now = performance.now();
      if (lastTime > 0) {
        frameTimes.push(now - lastTime);
        if (frameTimes.length > 120) frameTimes.shift();
      }
      lastTime = now;
      controls?.update();
      renderer.render(scene, camera);
    };
    renderer.setAnimationLoop(renderLoop);

    const experience: Experience = {
      scene,
      get camera() {
        return camera;
      },
      renderer,
      get backend() {
        return backendResult.backend;
      },
      get fallbackReason() {
        return backendResult.fallbackReason;
      },
      get cameraNodeId() {
        return readGloamingId(camera) ?? camera.name;
      },
      get stats() {
        const total = frameTimes.reduce((sum, value) => sum + value, 0);
        const frameTimeMs = frameTimes.length > 0 ? total / frameTimes.length : 0;
        return {
          quality: currentQuality,
          backend: backendResult.backend,
          fps: frameTimeMs > 0 ? Math.round((1000 / frameTimeMs) * 10) / 10 : 0,
          frameTimeMs: Math.round(frameTimeMs * 100) / 100,
          firstFrameMs: Math.round(firstFrameMs * 100) / 100,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          textureBytes,
        };
      },
      setSelection(nodeIds) {
        if (disposed) return;
        clearSelection();
        for (const id of nodeIds) {
          const object = selectableNodes.get(id);
          if (!object) continue;
          const helper = new THREE.BoxHelper(object, 0xe8a34a);
          helper.material.depthTest = false;
          helper.material.transparent = true;
          helper.renderOrder = 999;
          scene.add(helper);
          selectionHelpers.push(helper);
        }
      },
      setQuality(next: QualityTier) {
        if (disposed) return;
        qualitySettings(next);
        currentQuality = next;
        const nextSettings = qualitySettings(next);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, nextSettings.maxDpr));
        if (renderer.shadowMap) renderer.shadowMap.enabled = nextSettings.shadows;
        applyShadows(scene, nextSettings.shadows);
        resize();
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        renderer.setAnimationLoop(null);
        resizeObserver?.disconnect();
        resizeObserver = null;
        controls?.dispose();
        controls = null;
        clearSelection();
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("webglcontextlost", contextLost);
        disposeScene(scene);
        renderer.dispose();
        canvas.remove();
      },
    };

    renderer.render(scene, camera);
    firstFrameMs = performance.now() - firstFrameStarted;
    options.onReady?.(experience);
    return experience;
  } catch (error) {
    disposed = true;
    resizeObserver?.disconnect();
    controls?.dispose();
    canvas.remove();
    renderer.dispose();
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError("GLR1002", `Scene '${options.sceneUrl}' could not be loaded.`, error);
  }
}

function prepareCamera(root: THREE.Object3D, requestedId?: string): THREE.Camera {
  const source = chooseCamera(root, requestedId);
  const worldPosition = new THREE.Vector3();
  const worldQuaternion = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();
  source.matrixWorld.decompose(worldPosition, worldQuaternion, worldScale);
  source.removeFromParent();
  source.position.copy(worldPosition);
  source.quaternion.copy(worldQuaternion);
  source.scale.copy(worldScale);
  source.updateMatrixWorld(true);
  return source;
}

function applyShadows(root: THREE.Object3D, enabled: boolean): void {
  root.traverse((object) => {
    if (object instanceof THREE.Light) {
      object.castShadow = enabled && (object instanceof THREE.DirectionalLight || object instanceof THREE.SpotLight);
      if (object.shadow && object.castShadow) object.shadow.mapSize.set(1024, 1024);
    } else if (object instanceof THREE.Mesh) {
      object.castShadow = enabled;
      object.receiveShadow = enabled;
    }
  });
}

function disposeScene(scene: THREE.Scene): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.geometry) geometries.add(object.geometry);
    const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of meshMaterials) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  textures.forEach((texture) => texture.dispose());
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  scene.clear();
}

function estimateTextureBytes(scene: THREE.Scene): number {
  const textures = new Set<THREE.Texture>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of meshMaterials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  let total = 0;
  for (const texture of textures) {
    const image = texture.image as { width?: number; height?: number } | null;
    if (image && Number.isFinite(image.width) && Number.isFinite(image.height)) {
      total += (image.width ?? 0) * (image.height ?? 0) * 4 * 1.34;
    }
  }
  return Math.round(total);
}

function readGloamingId(object: THREE.Object3D): string | undefined {
  const raw = (object.userData as Record<string, unknown>).gloamingLegend;
  return isRecord(raw) && typeof raw.id === "string" ? raw.id : undefined;
}

function readColor(value: unknown, fallback: [number, number, number]): [number, number, number] {
  return Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === "number")
    ? [value[0] as number, value[1] as number, value[2] as number]
    : fallback;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export * from "three";