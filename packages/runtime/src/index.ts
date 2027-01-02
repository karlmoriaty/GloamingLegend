// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import {
  createViewportController,
  type MeasureResult,
  type ViewportController,
} from "./viewport.js";
import {
  frameSelection,
  normalizeGizmoMode,
  normalizeGizmoSnap,
  normalizeGizmoSpace,
  resolveGizmoSnap,
  type GizmoMode,
  type GizmoSpace,
  type TransformCommit,
} from "./gizmo.js";
import { applyLookAngles, applyLookDelta, anglesFromCamera, type LookAngles } from "./play.js";
import { validateCameraPose, type CameraPose } from "./camera-timeline.js";
import type { WasmBodyState } from "./physics-wasm.js";

const PCSS_SHADOW_CHUNK = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;

			if ( shadowRadius > 0.001 ) {

				// Gloaming PCSS: golden-angle blocker search then penumbra-scaled PCF.
				float blockerDepthSum = 0.0;
				float blockerCount = 0.0;
				for ( int i = 0; i < 12; i ++ ) {
					float fi = float( i );
					float angle = fi * 2.39996323;
					float radius = sqrt( ( fi + 0.5 ) / 12.0 ) * shadowRadius;
					vec2 offset = vec2( cos( angle ), sin( angle ) ) * radius * texelSize;
					float depth = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + offset ) );
					#ifdef USE_REVERSED_DEPTH_BUFFER
						bool isBlocker = depth > shadowCoord.z;
					#else
						bool isBlocker = depth < shadowCoord.z;
					#endif
					if ( isBlocker ) {
						blockerDepthSum += depth;
						blockerCount += 1.0;
					}
				}

				if ( blockerCount < 0.5 ) {

					shadow = 1.0;

				} else {

					float avgBlockerDepth = blockerDepthSum / blockerCount;
					float penumbra = clamp( abs( shadowCoord.z - avgBlockerDepth ) / max( avgBlockerDepth, 0.0001 ), 0.0, 1.0 );
					float filterRadius = clamp( shadowRadius * ( 0.2 + penumbra ), 1.0, shadowRadius );
					float filtered = 0.0;
					for ( int i = 0; i < 16; i ++ ) {
						float fi = float( i );
						float angle = fi * 2.39996323;
						float radius = sqrt( ( fi + 0.5 ) / 16.0 ) * filterRadius;
						vec2 offset = vec2( cos( angle ), sin( angle ) ) * radius * texelSize;
						filtered += texture2DCompare( shadowMap, shadowCoord.xy + offset, shadowCoord.z );
					}
					shadow = filtered / 16.0;

				}

			} else {

				float dx = texelSize.x;
				float dy = texelSize.y;

				vec2 uv = shadowCoord.xy;
				vec2 f = fract( uv * shadowMapSize + 0.5 );
				uv -= f * texelSize;

				shadow = (
					texture2DCompare( shadowMap, uv, shadowCoord.z ) +
					texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
					texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
					texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
					mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
						 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
						 f.x ) +
					mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
						 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
						 f.x ) +
					mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
						 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
						 f.y ) +
					mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
						 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
						 f.y ) +
					mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
							  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
							  f.x ),
						 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
							  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
							  f.x ),
						 f.y )
				) * ( 1.0 / 9.0 );

			}`;

if (!THREE.ShaderChunk.shadowmap_pars_fragment.includes("Gloaming PCSS")) {
  const legacy = THREE.ShaderChunk.shadowmap_pars_fragment;
  const patched = legacy.replace(
    /#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)[\s\S]*?\) \* \( 1\.0 \/ 9\.0 \);/,
    PCSS_SHADOW_CHUNK,
  );
  if (patched === legacy) {
    throw new Error("Unable to install Gloaming PCSS shadow chunk for three.js shadowmap_pars_fragment.");
  }
  THREE.ShaderChunk.shadowmap_pars_fragment = patched;
}

export type QualityTier = "high" | "medium" | "low";
export type RenderBackend = "webgpu" | "webgl2";
export type BackendPreference = "auto" | RenderBackend;

export interface ExperienceRenderer {
  readonly domElement: HTMLCanvasElement;
  readonly info: {
    readonly render: { calls: number; triangles: number };
    readonly memory: { geometries: number; textures: number };
  };
  readonly shadowMap?: { enabled: boolean; type?: THREE.ShadowMapType; needsUpdate?: boolean };
  localClippingEnabled?: boolean;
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
  animationTime: number;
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
  onMeasure?: (result: MeasureResult) => void;
  gizmo?: boolean;
  onTransformCommit?: (commit: TransformCommit) => void;
  /** Resolves texture/HDRI asset IDs (scene v2 material slots) to loadable URLs. */
  resolveAssetUrl?: AssetUrlResolver;
  /** Starts scene physics playback from GLB physics metadata before `onReady`; ignored when the scene has no bodies. */
  physics?: boolean;
}

export type AssetUrlResolver = (assetId: string) => string | undefined;

export interface ExperiencePhysics {
  readonly active: boolean;
  readonly bodyCount: number;
  readonly stepIndex: number;
  start(): Promise<boolean>;
  stop(): void;
  /** Returns and clears trigger/contact events emitted since the previous drain; body ids are scene node ids. */
  drainEvents(): ScenePhysicsEvent[];
  /** Casts a ray against the live scene physics world; returns the first hit mapped to its scene node id. */
  castRay(
    origin: ScenePhysicsVec3,
    direction: ScenePhysicsVec3,
    maxDistance?: number,
    layerMask?: number,
  ): ScenePhysicsRayHit | null;
  /** Applies an impulse to a dynamic physics node; returns false when inactive, unknown, or not dynamic. */
  applyImpulse(nodeId: string, impulse: ScenePhysicsVec3): boolean;
  /** Sets linear velocity on a dynamic physics node; returns false when inactive, unknown, or not dynamic. */
  setVelocity(nodeId: string, velocity: ScenePhysicsVec3): boolean;
  /** Sets angular velocity on a dynamic physics node; returns false when inactive, unknown, or not dynamic. */
  setAngularVelocity(nodeId: string, angularVelocity: ScenePhysicsVec3): boolean;
  /** Applies torque to a dynamic physics node; returns false when inactive, unknown, or not dynamic. */
  applyTorque(nodeId: string, torque: ScenePhysicsVec3): boolean;
  /** Sets world gravity; returns false when inactive or disposed. */
  setGravity(gravity: ScenePhysicsVec3): boolean;
  /** Moves a kinematic physics node to a world transform; returns false when inactive, unknown, removed, or not kinematic. */
  moveKinematic(nodeId: string, position: ScenePhysicsVec3, rotation?: ScenePhysicsQuat): boolean;
  /** Removes an assembled physics body from the live world; returns false when inactive, unknown, or already removed. */
  removeBody(nodeId: string): boolean;
  /** Adds a distance constraint between two live scene nodes; returns the constraint id, or null when inactive/unknown/same/removed. */
  addDistanceConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    minDistance: number,
    maxDistance: number,
    spring?: { frequency: number; damping: number },
  ): number | null;
  /** Adds a point constraint between two live scene nodes; returns the constraint id, or null when inactive/unknown/same/removed. */
  addPointConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
  ): number | null;
  /** Adds a hinge constraint around a shared world axis, optionally limited; returns id or null when inactive/unknown/same/removed. */
  addHingeConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    axis: ScenePhysicsVec3,
    limits?: ScenePhysicsJointLimits,
  ): number | null;
  /** Adds a slider constraint along a shared world axis, optionally limited; returns id or null when inactive/unknown/same/removed. */
  addSliderConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    axis: ScenePhysicsVec3,
    limits?: ScenePhysicsJointLimits,
  ): number | null;
  /** Adds a configurable six-DOF constraint; returns id or null when inactive/unknown/same/removed. */
  addSixDofConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    options: ScenePhysicsSixDofConstraintOptions,
  ): number | null;
  /** Removes a live constraint by id; returns false when inactive or unknown, throws on invalid ids. */
  removeConstraint(constraintId: number): boolean;
}

export interface CaptureFrameOptions {
  /** Output image width in pixels (16..4096); must be paired with height. */
  width?: number;
  /** Output image height in pixels (16..4096); must be paired with width. */
  height?: number;
}

export interface Experience {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly renderer: ExperienceRenderer;
  readonly stats: RuntimeStats;
  readonly animation: AnimationController;
  readonly viewport: ViewportController;
  readonly physics: ExperiencePhysics;
  readonly cameraNodeId: string;
  readonly backend: RenderBackend;
  readonly fallbackReason: string | undefined;
  readonly gizmoMode: GizmoMode;
  readonly gizmoSpace: GizmoSpace;
  readonly gizmoSnap: number | null;
  readonly playing: boolean;
  readonly paused: boolean;
  setSelection(nodeIds: readonly string[]): void;
  setQuality(quality: QualityTier): void;
  applyLighting(update: LightingUpdate): void;
  /** Replaces the runtime post-processing chain (WebGL2 and WebGPU backends); null disables post. Returns false when unsupported. */
  setPostSettings(post: PostSettings | null): boolean;
  /** Active runtime post-processing settings (environment extras or the latest setPostSettings call), or null. */
  getPostSettings(): PostSettings | null;
  /** Current renderer tone-mapping exposure. */
  getExposure(): number;
  /** Sets renderer tone-mapping exposure (0 < exposure <= 10); returns false when disposed or invalid. */
  setExposure(exposure: number): boolean;
  setGizmoMode(mode: unknown): GizmoMode;
  setGizmoSpace(space: unknown): GizmoSpace;
  setGizmoSnap(snap: number | null): number | null;
  setTransformListener(listener: ((commit: TransformCommit) => void) | null): void;
  setPlayMode(playing: boolean): void;
  setPaused(paused: boolean): void;
  setNodeVisibility(nodeId: string, visible: boolean): boolean;
  isNodeVisible(nodeId: string): boolean;
  focusSelection(): boolean;
  /** Current camera pose (position, orbit/forward target and perspective fov when available). */
  getCameraPose(): CameraPose;
  /** Applies a validated camera pose immediately; returns false when disposed or the pose is invalid. */
  setCameraPose(pose: CameraPose): boolean;
  /** Renders the current frame synchronously and returns it as a PNG data URL (null when unavailable or the requested size is invalid). */
  captureFrame(options?: CaptureFrameOptions): string | null;
  dispose(): void;
}

export interface BloomSettings {
  threshold: number;
  strength: number;
  radius: number;
}

export interface AmbientOcclusionSettings {
  enabled: boolean;
  radius: number;
  intensity: number;
}

export interface DepthOfFieldSettings {
  enabled: boolean;
  focusDistance: number;
  aperture: number;
  focalLength: number;
}

export type ColorGradePreset = "neutral" | "warm" | "cool" | "teal-orange" | "noir" | "vivid";

export interface ColorGradeSettings {
  preset: ColorGradePreset;
  /** Mix from identity (0) to the preset (1); clamped to 0..2. */
  intensity: number;
}

export type ColorLutPreset = "bleach-bypass" | "golden-hour" | "moonlight" | "cross-process";
export const COLOR_LUT_PRESET_IDS: ColorLutPreset[] = ["bleach-bypass", "golden-hour", "moonlight", "cross-process"];
export const COLOR_LUT_SIZE = 17;

export interface CustomLutData {
  /** Cube edge size (2..65). */
  size: number;
  title: string;
  /** RGB triples in .cube row order (red varies fastest, then green, then blue), values in 0..1. */
  values: number[];
}

export interface LutSettings {
  preset?: ColorLutPreset;
  custom?: CustomLutData;
  /** Mix from the original color (0) to the LUT result (1); clamped to 0..2. */
  intensity: number;
}

type LutVector = [number, number, number];
const lutLuma = (c: LutVector) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const clampLutVector = (c: LutVector): LutVector => [
  clampNumber(c[0], 0, 1),
  clampNumber(c[1], 0, 1),
  clampNumber(c[2], 0, 1),
];

/** Project-original clean-room color transforms baked into 17^3 LUT textures. */
const COLOR_LUT_TRANSFORMS: Record<ColorLutPreset, (c: LutVector) => LutVector> = {
  "bleach-bypass": (c) => {
    const l = lutLuma(c);
    const desat: LutVector = [c[0] + (l - c[0]) * 0.45, c[1] + (l - c[1]) * 0.45, c[2] + (l - c[2]) * 0.45];
    return clampLutVector([
      (desat[0] - 0.5) * 1.28 + 0.52 + 0.02 * l + 0.008,
      (desat[1] - 0.5) * 1.28 + 0.52 + 0.022 * l + 0.01,
      (desat[2] - 0.5) * 1.28 + 0.52 + 0.03 * l + 0.014,
    ]);
  },
  "golden-hour": (c) => {
    const lit: LutVector = [Math.pow(clampNumber(c[0], 0, 1), 0.94), Math.pow(clampNumber(c[1], 0, 1), 0.94), Math.pow(clampNumber(c[2], 0, 1), 0.94)];
    return clampLutVector([lit[0] * 1.1 + 0.025, lit[1] * 1.02 + 0.012, lit[2] * 0.82]);
  },
  moonlight: (c) => {
    let out: LutVector = [c[0] * 0.8 + 0.012, c[1] * 0.94 + 0.018, c[2] * 1.12 + 0.04];
    const l = lutLuma(out);
    out = [out[0] + (l - out[0]) * 0.12, out[1] + (l - out[1]) * 0.12, out[2] + (l - out[2]) * 0.12];
    return clampLutVector([(out[0] - 0.5) * 1.08 + 0.52, (out[1] - 0.5) * 1.08 + 0.52, (out[2] - 0.5) * 1.08 + 0.52]);
  },
  "cross-process": (c) => {
    const sCurve = (v: number) => {
      const x = clampNumber(v, 0, 1);
      return x * x * (3 - 2 * x);
    };
    const mapped: LutVector = [sCurve(c[0]), sCurve(c[1]), sCurve(c[2])];
    const l = lutLuma(mapped);
    const sat: LutVector = [l + (mapped[0] - l) * 1.12, l + (mapped[1] - l) * 1.12, l + (mapped[2] - l) * 1.12];
    const shadows = 1 - l;
    return clampLutVector([
      sat[0] + 0.04 * shadows - 0.01 * l,
      sat[1] + 0.06 * shadows + 0.01 * l,
      sat[2] + 0.12 * shadows - 0.06 * l,
    ]);
  },
};

const COLOR_LUT_PRESET_SET = new Set<string>(COLOR_LUT_PRESET_IDS);

/**
 * Builds a deterministic 17^3 color lookup table stored as a 2D atlas: width = size (R),
 * height = size * size (B slice, then G). Each voxel is RGBA8.
 */
export function buildColorLutData(preset: ColorLutPreset): { size: number; data: Uint8Array } {
  const size = COLOR_LUT_SIZE;
  const transform = COLOR_LUT_TRANSFORMS[preset];
  const data = new Uint8Array(size * size * size * 4);
  const scale = size - 1;
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        const mapped = transform([r / scale, g / scale, b / scale]);
        const index = ((b * size + g) * size + r) * 4;
        data[index] = Math.round(mapped[0] * 255);
        data[index + 1] = Math.round(mapped[1] * 255);
        data[index + 2] = Math.round(mapped[2] * 255);
        data[index + 3] = 255;
      }
    }
  }
  return { size, data };
}

/** Converts .cube RGB rows (R fastest) into the RGBA8 2D atlas layout consumed by LutShader. */
function buildColorLutAtlasFromValues(size: number, values: ArrayLike<number>): Uint8Array {
  const count = size * size * size;
  const data = new Uint8Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    data[index * 4] = Math.round(clampNumber(values[index * 3] ?? 0, 0, 1) * 255);
    data[index * 4 + 1] = Math.round(clampNumber(values[index * 3 + 1] ?? 0, 0, 1) * 255);
    data[index * 4 + 2] = Math.round(clampNumber(values[index * 3 + 2] ?? 0, 0, 1) * 255);
    data[index * 4 + 3] = 255;
  }
  return data;
}

export interface ParsedCubeLut {
  size: number;
  title: string;
  /** RGB triples in .cube row order (red varies fastest, then green, then blue). */
  values: number[];
}

const CUBE_LUT_MIN_SIZE = 2;
const CUBE_LUT_MAX_SIZE = 65;

function parseCubeTriple(line: string, keyword: string): [number, number, number] {
  const parts = line.split(/\s+/);
  const values = parts.slice(1).map(Number);
  if (parts.length !== 4 || !values.every(Number.isFinite)) throw new Error(`Invalid ${keyword} line.`);
  return [values[0]!, values[1]!, values[2]!];
}

/**
 * Parses an Adobe CUBE 3D LUT text (LUT_3D_SIZE 2..65, DOMAIN_MIN/MAX 0..1, TITLE, '#' comments).
 * Rows are stored in standard .cube order (red fastest). Throws with a descriptive message on invalid input.
 */
export function parseCubeLut(text: string): ParsedCubeLut {
  if (typeof text !== "string") throw new Error("CUBE LUT text must be a string.");
  let size = 0;
  let title = "";
  let domainMin: [number, number, number] | null = null;
  let domainMax: [number, number, number] | null = null;
  let dataRows = 0;
  const values: number[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const upper = line.toUpperCase();
    if (upper === "TITLE" || upper.startsWith("TITLE ") || upper.startsWith("TITLE\t")) {
      const rest = line.slice(5).trim();
      if (!rest) throw new Error("Invalid TITLE line.");
      let parsedTitle = rest;
      const quote = rest[0];
      if (quote === '"' || quote === "'") {
        const closing = rest.indexOf(quote, 1);
        if (closing < 0 || rest.slice(closing + 1).trim().length > 0) throw new Error("Invalid TITLE line.");
        parsedTitle = rest.slice(1, closing);
      }
      title = parsedTitle.trim();
      continue;
    }
    if (upper.startsWith("LUT_3D_SIZE")) {
      const parts = line.split(/\s+/);
      const parsedSize = Number(parts[1]);
      if (parts.length !== 2 || !Number.isInteger(parsedSize) || parsedSize < CUBE_LUT_MIN_SIZE || parsedSize > CUBE_LUT_MAX_SIZE) {
        throw new Error(`Invalid LUT_3D_SIZE (expected integer ${CUBE_LUT_MIN_SIZE}..${CUBE_LUT_MAX_SIZE}).`);
      }
      if (size !== 0) throw new Error("Duplicate LUT_3D_SIZE.");
      size = parsedSize;
      continue;
    }
    if (upper.startsWith("LUT_1D_SIZE")) throw new Error("1D LUTs are not supported; use LUT_3D_SIZE.");
    if (upper.startsWith("LUT_3D_INPUT_RANGE")) throw new Error("LUT_3D_INPUT_RANGE is not supported; use DOMAIN_MIN/DOMAIN_MAX 0..1.");
    if (upper.startsWith("DOMAIN_MIN")) {
      if (domainMin) throw new Error("Duplicate DOMAIN_MIN.");
      domainMin = parseCubeTriple(line, "DOMAIN_MIN");
      continue;
    }
    if (upper.startsWith("DOMAIN_MAX")) {
      if (domainMax) throw new Error("Duplicate DOMAIN_MAX.");
      domainMax = parseCubeTriple(line, "DOMAIN_MAX");
      continue;
    }
    if (/^[A-Za-z_]/.test(line)) throw new Error(`Unsupported CUBE keyword: ${line.split(/\s+/)[0]}`);
    const parts = line.split(/\s+/).map(Number);
    if (parts.length !== 3 || !parts.every(Number.isFinite)) throw new Error("Invalid CUBE data row.");
    if (size === 0) throw new Error("LUT_3D_SIZE must appear before data rows.");
    dataRows += 1;
    values.push(parts[0]!, parts[1]!, parts[2]!);
  }
  if (size === 0) throw new Error("Missing LUT_3D_SIZE.");
  if (dataRows === 0) throw new Error("Missing LUT data rows.");
  const expectedRows = size * size * size;
  if (dataRows !== expectedRows) throw new Error(`Expected ${expectedRows} LUT rows for size ${size}, got ${dataRows}.`);
  if (domainMin && (Math.abs(domainMin[0]) > 1e-6 || Math.abs(domainMin[1]) > 1e-6 || Math.abs(domainMin[2]) > 1e-6)) {
    throw new Error("Only DOMAIN_MIN 0 0 0 is supported.");
  }
  if (domainMax && (Math.abs(domainMax[0] - 1) > 1e-6 || Math.abs(domainMax[1] - 1) > 1e-6 || Math.abs(domainMax[2] - 1) > 1e-6)) {
    throw new Error("Only DOMAIN_MAX 1 1 1 is supported.");
  }
  return { size, title, values };
}

/** Serializes RGB rows (R fastest) into an Adobe CUBE 3D LUT text with 6-decimal precision. */
export function serializeCubeLut(lut: { size: number; title?: string; values: ArrayLike<number> }): string {
  const { size, values } = lut;
  if (!Number.isInteger(size) || size < CUBE_LUT_MIN_SIZE || size > CUBE_LUT_MAX_SIZE) {
    throw new Error(`Invalid LUT size (expected integer ${CUBE_LUT_MIN_SIZE}..${CUBE_LUT_MAX_SIZE}).`);
  }
  const expectedValues = size * size * size * 3;
  if (values.length !== expectedValues) throw new Error(`Expected ${expectedValues} LUT values for size ${size}, got ${values.length}.`);
  for (let index = 0; index < expectedValues; index += 1) {
    if (!Number.isFinite(values[index])) throw new Error("LUT values must be finite numbers.");
  }
  const safeTitle = (lut.title ?? "GloamingLegend LUT").replace(/["\r\n]/g, " ").trim() || "GloamingLegend LUT";
  const lines: string[] = [
    "# Generated by GloamingLegend clean-room CUBE LUT exporter",
    `TITLE "${safeTitle}"`,
    `LUT_3D_SIZE ${size}`,
    "DOMAIN_MIN 0 0 0",
    "DOMAIN_MAX 1 1 1",
  ];
  for (let row = 0; row < size * size * size; row += 1) {
    const offset = row * 3;
    lines.push(
      `${clampNumber(values[offset]!, 0, 1).toFixed(6)} ${clampNumber(values[offset + 1]!, 0, 1).toFixed(6)} ${clampNumber(values[offset + 2]!, 0, 1).toFixed(6)}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Serializes one of the built-in procedural LUT presets as a .cube document. */
export function buildColorLutCube(preset: ColorLutPreset): string {
  const { size, data } = buildColorLutData(preset);
  const count = size * size * size;
  const values = new Array<number>(count * 3);
  for (let index = 0; index < count; index += 1) {
    values[index * 3] = data[index * 4]! / 255;
    values[index * 3 + 1] = data[index * 4 + 1]! / 255;
    values[index * 3 + 2] = data[index * 4 + 2]! / 255;
  }
  return serializeCubeLut({ size, title: `${preset} (GloamingLegend procedural LUT)`, values });
}

export interface VolumetricLightSettings {
  enabled: boolean;
  /** Additive screen-space scattering strength (0..3). */
  intensity: number;
  /** Per-sample decay toward the light screen position (0.5..0.99). */
  decay: number;
  /** Bright-pass threshold for scattering source pixels (0..2). */
  threshold: number;
  /** Raymarch sample count (integer 4..48). */
  samples: number;
  /** Screen-space light position in UV (default [0.5, 0.55]). */
  center: [number, number];
}

export interface VolumetricFogSettings {
  enabled: boolean;
  /** Extinction density (0..1). */
  density: number;
  /** Scattering color in linear RGB (0..4 per channel). */
  color: [number, number, number];
  /** Exponential height falloff (0..2). */
  heightFalloff: number;
  /** World-space height where falloff starts (-100..100). */
  baseHeight: number;
  /** Maximum raymarch distance in world units (1..100). */
  maxDistance: number;
  /** Raymarch sample count (integer 4..48). */
  steps: number;
  /** Directional in-scattering light direction. */
  sunDirection: [number, number, number];
  /** Directional in-scattering tint (0..4 per channel). */
  sunColor: [number, number, number];
}

export interface AnamorphicSettings {
  enabled: boolean;
  /** Additive horizontal streak strength (0..2.5). */
  strength: number;
  /** HDR luminance threshold for streak sources (0.4..6). */
  threshold: number;
  /** Streak tint in linear RGB (0..1 per channel). */
  tint: [number, number, number];
  /** Horizontal kernel reach in UV units (0.05..0.8). */
  stretch: number;
}

export interface HalationSettings {
  enabled: boolean;
  /** Additive warm highlight bleed strength (0..2.5). */
  strength: number;
  /** HDR luminance threshold for halation sources (0.4..6). */
  threshold: number;
  /** Kernel radius in UV units, vertical reference (0.005..0.1). */
  radius: number;
  /** Halation tint in linear RGB (0..1 per channel). */
  tint: [number, number, number];
}

export interface LensDistortionSettings {
  enabled: boolean;
  /** Radial distortion: positive magnifies the center (fisheye/barrel look), negative pincushions (-0.8..0.8). */
  distortion: number;
  /** Radial RGB split at the frame edges (0..0.05). */
  chromatic: number;
  /** Optical center in UV (default [0.5, 0.5]). */
  center: [number, number];
}

export interface WidescreenMatteSettings {
  enabled: boolean;
  /** Target content aspect ratio shown inside the frame (1.0..3.0, e.g. 2.39 scope, 1.85 flat). */
  aspect: number;
  /** Soft edge feather in UV units (0..0.1). */
  feather: number;
  /** Black bar overlay opacity (0..1). */
  opacity: number;
}

export interface CameraMotionBlurSettings {
  enabled: boolean;
  /** Shutter gain multiplier (0..2). */
  strength: number;
  /** Temporal sample count (integer 2..24). */
  samples: number;
  /** Maximum screen-space motion vector component in UV units (0.002..0.08). */
  maxBlur: number;
  /** Optional depth-aware parallax weight (0..1): scales per-pixel blur relative to the center-depth focus plane. */
  depthParallax?: number;
}

export interface SkySettings {
  enabled: boolean;
  /** Overall sky and cloud radiance multiplier (0..2). */
  intensity: number;
  /** Cloud coverage threshold (0..1). */
  coverage: number;
  /** Cloud optical density (0..1). */
  density: number;
  /** Cloud drift speed (0..2). */
  speed: number;
  /** Cloud slab raymarch sample count (integer 4..24). */
  steps: number;
  /** Normalized direction toward the sun. */
  sunDirection: [number, number, number];
  /** Sky color at zenith in linear RGB (0..2 per channel). */
  zenithColor: [number, number, number];
  /** Sky color at horizon in linear RGB (0..2 per channel). */
  horizonColor: [number, number, number];
  /** Sun glow color in linear RGB (0..2 per channel). */
  sunColor: [number, number, number];
  /** Cloud scattering color in linear RGB (0..2 per channel). */
  cloudColor: [number, number, number];
}

export interface PostSettings {
  bloom?: BloomSettings;
  ao?: AmbientOcclusionSettings;
  dof?: DepthOfFieldSettings;
  grade?: ColorGradeSettings;
  lut?: LutSettings;
  volumetric?: VolumetricLightSettings;
  fog?: VolumetricFogSettings;
  halation?: HalationSettings;
  anamorphic?: AnamorphicSettings;
  lens?: LensDistortionSettings;
  matte?: WidescreenMatteSettings;
  motionBlur?: CameraMotionBlurSettings;
  sky?: SkySettings;
  smaa: boolean;
  vignette: number;
  grain: number;
}

export interface ColorGradeParams {
  contrast: number;
  saturation: number;
  temperature: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
}

/** Clean-room color grading presets (no external shader code); intensity lerps from identity at runtime. */
export const GRADE_PRESET_PARAMS: Record<ColorGradePreset, ColorGradeParams> = {
  neutral: { contrast: 1, saturation: 1, temperature: 0, shadowTint: [0, 0, 0], highlightTint: [0, 0, 0] },
  warm: { contrast: 1.06, saturation: 1.12, temperature: 0.18, shadowTint: [0.012, 0.004, -0.006], highlightTint: [0.03, 0.016, -0.01] },
  cool: { contrast: 1.05, saturation: 0.95, temperature: -0.18, shadowTint: [-0.006, 0.006, 0.016], highlightTint: [-0.008, 0.012, 0.03] },
  "teal-orange": { contrast: 1.1, saturation: 1.16, temperature: 0.06, shadowTint: [-0.025, 0.022, 0.034], highlightTint: [0.045, 0.012, -0.028] },
  noir: { contrast: 1.22, saturation: 0.08, temperature: 0, shadowTint: [0, 0, 0], highlightTint: [0, 0, 0] },
  vivid: { contrast: 1.1, saturation: 1.32, temperature: 0.03, shadowTint: [0, 0, 0], highlightTint: [0.01, 0.005, 0] },
};

export type CinematicFxPreset = "filmic" | "warm" | "cool" | "teal-orange" | "noir" | "volumetric" | "atmosphere" | "anamorphic" | "fisheye" | "halation" | "widescreen" | "bleach-bypass" | "motion-blur" | "sky";
export const CINEMATIC_FX_PRESET_IDS: CinematicFxPreset[] = ["filmic", "warm", "cool", "teal-orange", "noir", "volumetric", "atmosphere", "anamorphic", "fisheye", "halation", "widescreen", "bleach-bypass", "motion-blur", "sky"];

/** Viewer-ready clean-room post presets combining bloom, grading, vignette/grain and optional scattering. */
export const CINEMATIC_FX_PRESETS: Record<CinematicFxPreset, PostSettings> = {
  filmic: {
    smaa: true,
    vignette: 0.28,
    grain: 0.035,
    bloom: { threshold: 0.82, strength: 0.36, radius: 0.5 },
    grade: { preset: "warm", intensity: 0.75 },
  },
  warm: {
    smaa: true,
    vignette: 0.22,
    grain: 0.03,
    bloom: { threshold: 0.85, strength: 0.3, radius: 0.45 },
    grade: { preset: "warm", intensity: 1 },
  },
  cool: {
    smaa: true,
    vignette: 0.22,
    grain: 0.025,
    bloom: { threshold: 0.85, strength: 0.25, radius: 0.45 },
    grade: { preset: "cool", intensity: 1 },
  },
  "teal-orange": {
    smaa: true,
    vignette: 0.3,
    grain: 0.03,
    bloom: { threshold: 0.84, strength: 0.32, radius: 0.5 },
    grade: { preset: "teal-orange", intensity: 1 },
  },
  noir: {
    smaa: true,
    vignette: 0.45,
    grain: 0.075,
    bloom: { threshold: 0.9, strength: 0.2, radius: 0.4 },
    grade: { preset: "noir", intensity: 1 },
  },
  volumetric: {
    smaa: true,
    vignette: 0.28,
    grain: 0.035,
    bloom: { threshold: 0.82, strength: 0.36, radius: 0.5 },
    grade: { preset: "warm", intensity: 0.75 },
    volumetric: { enabled: true, intensity: 0.55, decay: 0.94, threshold: 0.55, samples: 24, center: [0.5, 0.55] },
  },
  atmosphere: {
    smaa: true,
    vignette: 0.26,
    grain: 0.03,
    bloom: { threshold: 0.84, strength: 0.32, radius: 0.48 },
    grade: { preset: "warm", intensity: 0.7 },
    fog: {
      enabled: true,
      density: 0.09,
      color: [0.62, 0.68, 0.8],
      heightFalloff: 0.18,
      baseHeight: 0,
      maxDistance: 14,
      steps: 16,
      sunDirection: [0.3, 0.8, 0.4],
      sunColor: [1.0, 0.72, 0.42],
    },
  },
  anamorphic: {
    smaa: true,
    vignette: 0.24,
    grain: 0.03,
    bloom: { threshold: 0.82, strength: 0.34, radius: 0.46 },
    grade: { preset: "cool", intensity: 0.55 },
    anamorphic: { enabled: true, strength: 0.9, threshold: 0.95, tint: [0.35, 0.55, 1], stretch: 0.4 },
  },
  fisheye: {
    smaa: true,
    vignette: 0.34,
    grain: 0.035,
    bloom: { threshold: 0.82, strength: 0.38, radius: 0.5 },
    grade: { preset: "warm", intensity: 0.7 },
    lens: { enabled: true, distortion: 0.55, chromatic: 0.012, center: [0.5, 0.5] },
  },
  halation: {
    smaa: true,
    vignette: 0.3,
    grain: 0.05,
    bloom: { threshold: 0.8, strength: 0.32, radius: 0.45 },
    grade: { preset: "teal-orange", intensity: 0.6 },
    halation: { enabled: true, strength: 0.85, threshold: 0.9, radius: 0.035, tint: [1.0, 0.36, 0.16] },
  },
  widescreen: {
    smaa: true,
    vignette: 0.26,
    grain: 0.03,
    bloom: { threshold: 0.82, strength: 0.36, radius: 0.5 },
    grade: { preset: "warm", intensity: 0.75 },
    matte: { enabled: true, aspect: 2.39, feather: 0.004, opacity: 1 },
  },
  "bleach-bypass": {
    smaa: true,
    vignette: 0.32,
    grain: 0.045,
    bloom: { threshold: 0.82, strength: 0.28, radius: 0.46 },
    grade: { preset: "warm", intensity: 0.35 },
    lut: { preset: "bleach-bypass", intensity: 1 },
  },
  "motion-blur": {
    smaa: true,
    vignette: 0.26,
    grain: 0.03,
    bloom: { threshold: 0.82, strength: 0.34, radius: 0.48 },
    grade: { preset: "warm", intensity: 0.7 },
    motionBlur: { enabled: true, strength: 1.25, samples: 12, maxBlur: 0.035, depthParallax: 0.65 },
  },
  sky: {
    smaa: true,
    vignette: 0.24,
    grain: 0.025,
    bloom: { threshold: 0.85, strength: 0.3, radius: 0.45 },
    grade: { preset: "warm", intensity: 0.6 },
    sky: {
      enabled: true,
      intensity: 1.05,
      coverage: 0.52,
      density: 0.6,
      speed: 0.14,
      steps: 12,
      sunDirection: [0.3, 0.78, 0.42],
      zenithColor: [0.14, 0.3, 0.65],
      horizonColor: [0.86, 0.6, 0.42],
      sunColor: [1, 0.78, 0.5],
      cloudColor: [1, 0.97, 0.92],
    },
  },
};

export interface EnvironmentSettings {
  backgroundColor: [number, number, number];
  ambientColor: [number, number, number];
  ambientIntensity: number;
  toneMapping?: THREE.ToneMapping;
  exposure?: number;
  preset?: string;
  hdri?: string;
  environmentIntensity?: number;
  rotationY?: number;
  post?: PostSettings;
}

const DEFAULT_ENVIRONMENT: EnvironmentSettings = {
  backgroundColor: [0.02, 0.022, 0.025],
  ambientColor: [1, 1, 1],
  ambientIntensity: 0.2,
};

export type TextureSlot = "baseColor" | "normal" | "metallicRoughness" | "occlusion" | "emissive";

export interface TextureSlotRef {
  assetId: string;
  uvSet: number;
}

export interface MaterialExtensions {
  emissiveStrength?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  textures?: Partial<Record<TextureSlot, TextureSlotRef>>;
}

const TEXTURE_SLOTS: TextureSlot[] = ["baseColor", "normal", "metallicRoughness", "occlusion", "emissive"];

function readRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function readOptionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

const GRADE_PRESETS = new Set<string>(Object.keys(GRADE_PRESET_PARAMS));

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readCenter(value: unknown, fallback: [number, number]): [number, number] {
  if (!Array.isArray(value) || value.length !== 2 || !value.every((item) => typeof item === "number" && Number.isFinite(item))) {
    return fallback;
  }
  return [clampNumber(value[0] as number, 0, 1), clampNumber(value[1] as number, 0, 1)];
}

function readTriplet(value: unknown, fallback: [number, number, number], min: number, max: number): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3 || !value.every((item) => typeof item === "number" && Number.isFinite(item))) {
    return fallback;
  }
  return [
    clampNumber(value[0] as number, min, max),
    clampNumber(value[1] as number, min, max),
    clampNumber(value[2] as number, min, max),
  ];
}

export function readPostSettings(value: unknown): PostSettings | undefined {
  if (!isRecord(value)) return undefined;
  const rawBloom = readRecord(value.bloom);
  const rawAo = readRecord(value.ao);
  const rawDof = readRecord(value.dof);
  const post: PostSettings = {
    smaa: readBoolean(value.smaa, true),
    vignette: readNumber(value.vignette, 0),
    grain: readNumber(value.grain, 0),
  };
  if (isRecord(value.bloom)) {
    post.bloom = {
      threshold: readNumber(rawBloom.threshold, 0.8),
      strength: readNumber(rawBloom.strength, 0.35),
      radius: readNumber(rawBloom.radius, 0.4),
    };
  }
  if (isRecord(value.ao)) {
    post.ao = {
      enabled: readBoolean(rawAo.enabled, true),
      radius: readNumber(rawAo.radius, 0.25),
      intensity: readNumber(rawAo.intensity, 1),
    };
  }
  if (isRecord(value.dof)) {
    post.dof = {
      enabled: readBoolean(rawDof.enabled, false),
      focusDistance: readNumber(rawDof.focusDistance, 0.02),
      aperture: readNumber(rawDof.aperture, 0.0001),
      focalLength: readNumber(rawDof.focalLength, 50),
    };
  }
  if (isRecord(value.grade)) {
    const rawGrade = readRecord(value.grade);
    const preset = typeof rawGrade.preset === "string" && GRADE_PRESETS.has(rawGrade.preset)
      ? (rawGrade.preset as ColorGradePreset)
      : "warm";
    const intensity = clampNumber(readNumber(rawGrade.intensity, 1), 0, 2);
    if (intensity > 0) post.grade = { preset, intensity };
  }
  if (isRecord(value.lut)) {
    const rawLut = readRecord(value.lut);
    const intensity = clampNumber(readNumber(rawLut.intensity, 1), 0, 2);
    let custom: CustomLutData | undefined;
    if (isRecord(rawLut.custom)) {
      const rawCustom = readRecord(rawLut.custom);
      const customSize = rawCustom.size;
      const rawValues = rawCustom.values;
      if (
        typeof customSize === "number"
        && Number.isInteger(customSize)
        && customSize >= CUBE_LUT_MIN_SIZE
        && customSize <= CUBE_LUT_MAX_SIZE
        && Array.isArray(rawValues)
        && rawValues.length === customSize * customSize * customSize * 3
        && rawValues.every((item) => typeof item === "number" && Number.isFinite(item))
      ) {
        custom = {
          size: customSize,
          title: typeof rawCustom.title === "string" ? rawCustom.title.slice(0, 80) : "custom",
          values: (rawValues as number[]).map((item) => clampNumber(item, 0, 1)),
        };
      }
    }
    if (intensity > 0) {
      if (custom) {
        post.lut = { custom, intensity };
      } else {
        const preset = typeof rawLut.preset === "string" && COLOR_LUT_PRESET_SET.has(rawLut.preset)
          ? (rawLut.preset as ColorLutPreset)
          : "bleach-bypass";
        post.lut = { preset, intensity };
      }
    }
  }
  if (isRecord(value.volumetric)) {
    const rawVolumetric = readRecord(value.volumetric);
    const enabled = readBoolean(rawVolumetric.enabled, true);
    const intensity = clampNumber(readNumber(rawVolumetric.intensity, 0.5), 0, 3);
    if (enabled && intensity > 0) {
      post.volumetric = {
        enabled: true,
        intensity,
        decay: clampNumber(readNumber(rawVolumetric.decay, 0.93), 0.5, 0.99),
        threshold: clampNumber(readNumber(rawVolumetric.threshold, 0.6), 0, 2),
        samples: Math.round(clampNumber(readNumber(rawVolumetric.samples, 24), 4, 48)),
        center: readCenter(rawVolumetric.center, [0.5, 0.55]),
      };
    }
  }
  if (isRecord(value.fog)) {
    const rawFog = readRecord(value.fog);
    const enabled = readBoolean(rawFog.enabled, true);
    const density = clampNumber(readNumber(rawFog.density, 0.06), 0, 1);
    if (enabled && density > 0) {
      const rawDirection = readTriplet(rawFog.sunDirection, [0.3, 0.8, 0.4], -1, 1);
      const directionLength = Math.hypot(...rawDirection);
      const sunDirection: [number, number, number] = directionLength > 1e-4
        ? [rawDirection[0] / directionLength, rawDirection[1] / directionLength, rawDirection[2] / directionLength]
        : [0.3, 0.8, 0.4];
      if (directionLength <= 1e-4) {
        const fallbackLength = Math.hypot(0.3, 0.8, 0.4);
        sunDirection[0] /= fallbackLength;
        sunDirection[1] /= fallbackLength;
        sunDirection[2] /= fallbackLength;
      }
      post.fog = {
        enabled: true,
        density,
        color: readTriplet(rawFog.color, [0.62, 0.68, 0.8], 0, 4),
        heightFalloff: clampNumber(readNumber(rawFog.heightFalloff, 0.2), 0, 2),
        baseHeight: clampNumber(readNumber(rawFog.baseHeight, 0), -100, 100),
        maxDistance: clampNumber(readNumber(rawFog.maxDistance, 14), 1, 100),
        steps: Math.round(clampNumber(readNumber(rawFog.steps, 16), 4, 48)),
        sunDirection,
        sunColor: readTriplet(rawFog.sunColor, [1, 0.75, 0.5], 0, 4),
      };
    }
  }
  if (isRecord(value.sky)) {
    const rawSky = readRecord(value.sky);
    const enabled = readBoolean(rawSky.enabled, true);
    const intensity = clampNumber(readNumber(rawSky.intensity, 1), 0, 2);
    if (enabled && intensity > 0) {
      const rawDirection = readTriplet(rawSky.sunDirection, [0.3, 0.8, 0.4], -1, 1);
      const directionLength = Math.hypot(...rawDirection);
      const fallbackDirectionLength = Math.hypot(0.3, 0.8, 0.4);
      const sunDirection: [number, number, number] =
        directionLength > 1e-4
          ? [rawDirection[0] / directionLength, rawDirection[1] / directionLength, rawDirection[2] / directionLength]
          : [0.3 / fallbackDirectionLength, 0.8 / fallbackDirectionLength, 0.4 / fallbackDirectionLength];
      post.sky = {
        enabled: true,
        intensity,
        coverage: clampNumber(readNumber(rawSky.coverage, 0.48), 0, 1),
        density: clampNumber(readNumber(rawSky.density, 0.55), 0, 1),
        speed: clampNumber(readNumber(rawSky.speed, 0.15), 0, 2),
        steps: Math.round(clampNumber(readNumber(rawSky.steps, 10), 4, 24)),
        sunDirection,
        zenithColor: readTriplet(rawSky.zenithColor, [0.14, 0.3, 0.65], 0, 2),
        horizonColor: readTriplet(rawSky.horizonColor, [0.86, 0.6, 0.42], 0, 2),
        sunColor: readTriplet(rawSky.sunColor, [1, 0.78, 0.5], 0, 2),
        cloudColor: readTriplet(rawSky.cloudColor, [1, 0.97, 0.92], 0, 2),
      };
    }
  }
  if (isRecord(value.anamorphic)) {
    const rawAnamorphic = readRecord(value.anamorphic);
    const enabled = readBoolean(rawAnamorphic.enabled, true);
    const strength = clampNumber(readNumber(rawAnamorphic.strength, 0.7), 0, 2.5);
    if (enabled && strength > 0) {
      post.anamorphic = {
        enabled: true,
        strength,
        threshold: clampNumber(readNumber(rawAnamorphic.threshold, 1.0), 0.4, 6),
        tint: readTriplet(rawAnamorphic.tint, [0.35, 0.55, 1], 0, 1),
        stretch: clampNumber(readNumber(rawAnamorphic.stretch, 0.35), 0.05, 0.8),
      };
    }
  }
  if (isRecord(value.halation)) {
    const rawHalation = readRecord(value.halation);
    const enabled = readBoolean(rawHalation.enabled, true);
    const strength = clampNumber(readNumber(rawHalation.strength, 0.6), 0, 2.5);
    if (enabled && strength > 0) {
      post.halation = {
        enabled: true,
        strength,
        threshold: clampNumber(readNumber(rawHalation.threshold, 1.0), 0.4, 6),
        radius: clampNumber(readNumber(rawHalation.radius, 0.03), 0.005, 0.1),
        tint: readTriplet(rawHalation.tint, [1.0, 0.36, 0.16], 0, 1),
      };
    }
  }
  if (isRecord(value.lens)) {
    const rawLens = readRecord(value.lens);
    const enabled = readBoolean(rawLens.enabled, true);
    const distortion = clampNumber(readNumber(rawLens.distortion, 0.25), -0.8, 0.8);
    const chromatic = clampNumber(readNumber(rawLens.chromatic, 0.006), 0, 0.05);
    if (enabled && (Math.abs(distortion) > 1e-4 || chromatic > 1e-5)) {
      post.lens = {
        enabled: true,
        distortion,
        chromatic,
        center: readCenter(rawLens.center, [0.5, 0.5]),
      };
    }
  }
  if (isRecord(value.matte)) {
    const rawMatte = readRecord(value.matte);
    const enabled = readBoolean(rawMatte.enabled, true);
    const opacity = clampNumber(readNumber(rawMatte.opacity, 1), 0, 1);
    if (enabled && opacity > 0) {
      post.matte = {
        enabled: true,
        aspect: clampNumber(readNumber(rawMatte.aspect, 2.39), 1.0, 3.0),
        feather: clampNumber(readNumber(rawMatte.feather, 0.004), 0, 0.1),
        opacity,
      };
    }
  }
  if (isRecord(value.motionBlur)) {
    const rawMotionBlur = readRecord(value.motionBlur);
    const enabled = readBoolean(rawMotionBlur.enabled, true);
    const strength = clampNumber(readNumber(rawMotionBlur.strength, 1), 0, 2);
    const depthParallax = clampNumber(readNumber(rawMotionBlur.depthParallax, 0), 0, 1);
    if (enabled && strength > 0) {
      post.motionBlur = {
        enabled: true,
        strength,
        samples: Math.round(clampNumber(readNumber(rawMotionBlur.samples, 10), 2, 24)),
        maxBlur: clampNumber(readNumber(rawMotionBlur.maxBlur, 0.03), 0.002, 0.08),
        ...(depthParallax > 0 ? { depthParallax } : {}),
      };
    }
  }
  return post;
}

/** Resolves a viewer/runtime FX preset id to a fresh post settings object (or null for unknown/off ids). */
export function postSettingsForFxPreset(id: string): PostSettings | null {
  const preset = (CINEMATIC_FX_PRESETS as Record<string, PostSettings>)[id];
  return preset ? readPostSettings(preset) ?? null : null;
}

/**
 * IBL policy: any preset, v2 post chain, HDRI asset or filmic tone mapping enables image based light.
 * A legacy custom + linear scene without post keeps the pre-v2 unlit environment so old baselines stay stable.
 */
export function shouldUseImageBasedLighting(environment: {
  hdri?: string;
  preset?: string;
  post?: PostSettings;
  toneMapping?: unknown;
}): boolean {
  if (environment.hdri) return true;
  if ((environment.preset ?? "custom") !== "custom") return true;
  if (environment.post) return true;
  return (
    environment.toneMapping === THREE.ACESFilmicToneMapping ||
    environment.toneMapping === THREE.AgXToneMapping ||
    environment.toneMapping === "aces" ||
    environment.toneMapping === "agx"
  );
}

export function readMaterialExtensions(material: THREE.Material): MaterialExtensions {
  const userData = readRecord(material.userData);
  const legend = readRecord(userData.gloamingLegend);
  const result: MaterialExtensions = {};
  const emissiveStrength = readOptionalNumber(legend.emissiveStrength);
  if (emissiveStrength !== undefined) result.emissiveStrength = emissiveStrength;
  const clearcoat = readOptionalNumber(legend.clearcoat);
  if (clearcoat !== undefined) result.clearcoat = clearcoat;
  const clearcoatRoughness = readOptionalNumber(legend.clearcoatRoughness);
  if (clearcoatRoughness !== undefined) result.clearcoatRoughness = clearcoatRoughness;
  if (isRecord(legend.textures)) {
    const textures: Partial<Record<TextureSlot, TextureSlotRef>> = {};
    for (const slot of TEXTURE_SLOTS) {
      const raw = legend.textures[slot];
      if (!isRecord(raw) || typeof raw.assetId !== "string" || raw.assetId.length === 0) continue;
      const uvSet = readOptionalNumber(raw.uvSet);
      textures[slot] = { assetId: raw.assetId, uvSet: uvSet !== undefined && Number.isInteger(uvSet) && uvSet >= 0 ? uvSet : 0 };
    }
    if (Object.keys(textures).length > 0) result.textures = textures;
  }
  return result;
}

export interface ResolvedPostSettings {
  enabled: boolean;
  bloom?: BloomSettings;
  ao?: AmbientOcclusionSettings;
  dof?: DepthOfFieldSettings;
  grade?: ColorGradeSettings;
  lut?: LutSettings;
  volumetric?: VolumetricLightSettings;
  fog?: VolumetricFogSettings;
  halation?: HalationSettings;
  anamorphic?: AnamorphicSettings;
  lens?: LensDistortionSettings;
  matte?: WidescreenMatteSettings;
  motionBlur?: CameraMotionBlurSettings;
  sky?: SkySettings;
  smaa: boolean;
  vignette: number;
  grain: number;
}

export interface CameraMotionSample {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  fov: number;
  aspect: number;
}

export interface CameraMotionVector {
  /** Uniform screen-space UV displacement across the frame. */
  velocity: [number, number];
  /** Radial zoom displacement scaled by distance from screen center. */
  zoom: number;
  /** Screen-space roll in radians around screen center. */
  rotation: number;
}

const MOTION_ANGLE_GAIN = 6;
const MOTION_TRANSLATION_GAIN = 0.22;
const MOTION_ZOOM_GAIN = 0.6;
const motionVector = new THREE.Vector3();
const motionQuaternion = new THREE.Quaternion();
const motionEuler = new THREE.Euler(0, 0, 0, "YXZ");

/**
 * Estimates camera-induced screen-space motion between two frames (UV shift, radial zoom, screen roll).
 * Pure function: symmetric shutter sampling makes sign conventions irrelevant; every component is bounded by maxBlur.
 */
export function computeCameraMotionVector(previous: CameraMotionSample, current: CameraMotionSample, maxBlur: number): CameraMotionVector {
  const limit = clampNumber(maxBlur, 0.002, 0.08);
  const fov = clampNumber(current.fov, 1, 170);
  const aspect = Math.max(0.1, current.aspect);
  const focalUv = 0.5 / Math.tan((fov * Math.PI) / 360);
  const currentQuat = new THREE.Quaternion(current.quaternion[0], current.quaternion[1], current.quaternion[2], current.quaternion[3]);
  const previousQuat = new THREE.Quaternion(previous.quaternion[0], previous.quaternion[1], previous.quaternion[2], previous.quaternion[3]);
  motionQuaternion.copy(currentQuat).invert().multiply(previousQuat);
  motionEuler.setFromQuaternion(motionQuaternion, "YXZ");
  motionVector.set(
    current.position[0] - previous.position[0],
    current.position[1] - previous.position[1],
    current.position[2] - previous.position[2],
  );
  motionVector.applyQuaternion(motionQuaternion.copy(currentQuat).invert());
  let vx = -motionEuler.y * (focalUv / aspect) * MOTION_ANGLE_GAIN - motionVector.x * (focalUv / aspect) * MOTION_TRANSLATION_GAIN;
  let vy = motionEuler.x * focalUv * MOTION_ANGLE_GAIN - motionVector.y * focalUv * MOTION_TRANSLATION_GAIN;
  let rotation = motionEuler.z * MOTION_ANGLE_GAIN;
  let zoom = -motionVector.z * MOTION_ZOOM_GAIN;
  const peak = Math.max(Math.abs(vx), Math.abs(vy), Math.abs(zoom), Math.abs(rotation));
  if (peak > limit && peak > 1e-9) {
    const scale = limit / peak;
    vx *= scale;
    vy *= scale;
    rotation *= scale;
    zoom *= scale;
  }
  return { velocity: [vx || 0, vy || 0], zoom: zoom || 0, rotation: rotation || 0 };
}

/**
 * Resolves which post-processing passes run for a scene environment and quality tier.
 * Low quality disables the chain; medium keeps bloom/SMAA/vignette/grain and drops AO/DOF.
 */
export function resolvePostSettings(environment: Pick<EnvironmentSettings, "post">, quality: QualityTier): ResolvedPostSettings {
  const post = environment.post;
  if (!post || quality === "low") {
    return { enabled: false, smaa: false, vignette: 0, grain: 0 };
  }
  const resolved: ResolvedPostSettings = {
    enabled: true,
    smaa: post.smaa,
    vignette: post.vignette,
    grain: post.grain,
  };
  if (post.bloom) resolved.bloom = { ...post.bloom };
  if (post.grade && post.grade.intensity > 0) resolved.grade = { ...post.grade };
  if (post.lut && post.lut.intensity > 0) {
    if (post.lut.custom) {
      resolved.lut = {
        custom: { size: post.lut.custom.size, title: post.lut.custom.title, values: [...post.lut.custom.values] },
        intensity: post.lut.intensity,
      };
    } else {
      resolved.lut = { preset: post.lut.preset ?? "bleach-bypass", intensity: post.lut.intensity };
    }
  }
  if (post.volumetric?.enabled && post.volumetric.intensity > 0) {
    resolved.volumetric = { ...post.volumetric, center: [post.volumetric.center[0], post.volumetric.center[1]] };
  }
  if (post.fog?.enabled && post.fog.density > 0) {
    resolved.fog = {
      ...post.fog,
      color: [...post.fog.color] as [number, number, number],
      sunDirection: [...post.fog.sunDirection] as [number, number, number],
      sunColor: [...post.fog.sunColor] as [number, number, number],
    };
  }
  if (post.halation?.enabled && post.halation.strength > 0) {
    resolved.halation = {
      ...post.halation,
      tint: [...post.halation.tint] as [number, number, number],
    };
  }
  if (post.anamorphic?.enabled && post.anamorphic.strength > 0) {
    resolved.anamorphic = {
      ...post.anamorphic,
      tint: [...post.anamorphic.tint] as [number, number, number],
    };
  }
  if (post.lens?.enabled && (Math.abs(post.lens.distortion) > 1e-4 || post.lens.chromatic > 1e-5)) {
    resolved.lens = {
      ...post.lens,
      center: [post.lens.center[0], post.lens.center[1]],
    };
  }
  if (post.matte?.enabled && post.matte.opacity > 0) {
    resolved.matte = { ...post.matte };
  }
  if (post.motionBlur?.enabled && post.motionBlur.strength > 0) {
    resolved.motionBlur = { ...post.motionBlur };
  }
  if (post.sky?.enabled && post.sky.intensity > 0) {
    resolved.sky = {
      ...post.sky,
      sunDirection: [...post.sky.sunDirection] as [number, number, number],
      zenithColor: [...post.sky.zenithColor] as [number, number, number],
      horizonColor: [...post.sky.horizonColor] as [number, number, number],
      sunColor: [...post.sky.sunColor] as [number, number, number],
      cloudColor: [...post.sky.cloudColor] as [number, number, number],
    };
  }
  if (quality !== "medium") {
    if (post.ao?.enabled) resolved.ao = { ...post.ao };
    if (post.dof?.enabled) resolved.dof = { ...post.dof };
  }
  return resolved;
}

export interface ResolvedQualitySettings {
  maxDpr: number;
  antialias: boolean;
  shadows: boolean;
  /** Shadow map edge length in pixels used by shadow-casting directional/spot lights. */
  shadowMapSize: number;
  /** Shadow filtering mode applied to the renderer when shadows are enabled. */
  shadowType: THREE.ShadowMapType;
  /** PCSS blocker-search/penumbra radius in shadow-map texels (0 disables PCSS in the PCFSoft branch). */
  shadowRadius: number;
}

export function qualitySettings(quality: QualityTier): ResolvedQualitySettings {
  switch (quality) {
    case "high":
      return { maxDpr: 2, antialias: true, shadows: true, shadowMapSize: 2048, shadowType: THREE.PCFSoftShadowMap, shadowRadius: 6 };
    case "medium":
      return { maxDpr: 1.5, antialias: true, shadows: true, shadowMapSize: 1024, shadowType: THREE.PCFShadowMap, shadowRadius: 1 };
    case "low":
      return { maxDpr: 1, antialias: false, shadows: false, shadowMapSize: 512, shadowType: THREE.BasicShadowMap, shadowRadius: 0 };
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

export function isWebGPUBackendActive(renderer: unknown): boolean {
  return (renderer as { backend?: { isWebGPUBackend?: unknown } } | null | undefined)?.backend?.isWebGPUBackend === true;
}

export function createDefaultBackendFactories(): BackendFactories {
  return {
    hasWebGPU: () =>
      typeof navigator !== "undefined" && (navigator as Navigator & { gpu?: unknown }).gpu !== undefined,
    createWebGPU: async (settings) => {
      const module = await import("three/webgpu");
      const renderer = new module.WebGPURenderer({ antialias: settings.antialias, alpha: false });
      await renderer.init();
      if (!isWebGPUBackendActive(renderer)) {
        renderer.dispose();
        throw new Error("WebGPU backend did not initialize; three.js fell back to WebGL2.");
      }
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
  if (typeof environment.hdri === "string" && environment.hdri.length > 0) {
    result.hdri = environment.hdri;
  }
  if (typeof environment.environmentIntensity === "number" && Number.isFinite(environment.environmentIntensity)) {
    result.environmentIntensity = environment.environmentIntensity;
  }
  if (typeof environment.rotationY === "number" && Number.isFinite(environment.rotationY)) {
    result.rotationY = environment.rotationY;
  }
  const post = readPostSettings(environment.post);
  if (post) result.post = post;
  return result;
}

export type SceneAssetKind = "splat";
export type SceneAssetFormat = "ply" | "spz";

/** Validated scene asset registry entry exported from GLB `gloamingLegend.assets` extras. */
export interface SceneAssetRegistryEntry {
  id: string;
  kind: SceneAssetKind;
  uri: string;
  format: SceneAssetFormat;
  gaussianCount?: number;
  shDegree?: number;
  runtimeBytes?: number;
}

function isValidSceneAssetId(value: string): boolean {
  if (value.length === 0 || value.length > 64) return false;
  const first = value[0]!;
  if (first < "a" || first > "z") return false;
  if (value.endsWith("-") || value.includes("--")) return false;
  for (const character of value) {
    const valid = (character >= "a" && character <= "z") || (character >= "0" && character <= "9") || character === "-";
    if (!valid) return false;
  }
  return true;
}

/**
 * Reads the scene asset registry (3DGS splat libraries) from `gloamingLegend.assets` extras.
 * Invalid or duplicate entries are ignored defensively; never throws.
 */
export function readSceneAssets(source: THREE.Object3D): SceneAssetRegistryEntry[] {
  // The GLB scene-root extras normally live on the loaded glTF scene node (self or a descendant of Experience.scene).
  let rawAssets: unknown[] = [];
  source.traverse((object) => {
    if (rawAssets.length > 0) return;
    const raw = (object.userData as Record<string, unknown>).gloamingLegend;
    if (isRecord(raw) && Array.isArray(raw.assets) && raw.assets.length > 0) rawAssets = raw.assets;
  });
  const result: SceneAssetRegistryEntry[] = [];
  const seen = new Set<string>();
  for (const item of rawAssets) {
    if (!isRecord(item)) continue;
    const { id, kind, uri, format } = item;
    if (typeof id !== "string" || !isValidSceneAssetId(id) || seen.has(id)) continue;
    if (kind !== "splat" || (format !== "ply" && format !== "spz")) continue;
    if (typeof uri !== "string" || uri.trim().length === 0 || uri.length > 512) continue;
    const entry: SceneAssetRegistryEntry = { id, kind, uri, format };
    if (typeof item.gaussianCount === "number" && Number.isInteger(item.gaussianCount) && item.gaussianCount >= 0) {
      entry.gaussianCount = item.gaussianCount;
    }
    if (typeof item.shDegree === "number" && Number.isInteger(item.shDegree) && item.shDegree >= 0 && item.shDegree <= 3) {
      entry.shDegree = item.shDegree;
    }
    if (typeof item.runtimeBytes === "number" && Number.isFinite(item.runtimeBytes) && item.runtimeBytes >= 0) {
      entry.runtimeBytes = item.runtimeBytes;
    }
    seen.add(id);
    result.push(entry);
  }
  return result;
}

export type ScenePhysicsMotion = "static" | "dynamic" | "kinematic";

/** Per-node `physicsBody` extras exported into GLB `gloamingLegend.physicsBody`. */
export interface ScenePhysicsBodySettings {
  motion: ScenePhysicsMotion;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  collisionLayer: number;
  trigger: boolean;
  shape?: ScenePhysicsShape;
  params?: number[];
  /** Flat xyz triples for `convex` hull shapes (4..256 points). */
  points?: number[];
  /** Flat xyz triples for static `trimesh` shapes. */
  vertices?: number[];
  /** Triangle index triples into `vertices` for static `trimesh` shapes. */
  indices?: number[];
}

export type ScenePhysicsShape = "box" | "sphere" | "plane" | "convex" | "trimesh";

export type ScenePhysicsJointKind = "distance" | "point" | "hinge" | "slider" | "sixdof";
export type ScenePhysicsAxisMode = "fixed" | "free" | "limited";

export interface ScenePhysicsAxisLimit {
  mode: ScenePhysicsAxisMode;
  min?: number;
  max?: number;
}

export interface ScenePhysicsJointLimits {
  min: number;
  max: number;
}

export interface ScenePhysicsSixDofConstraintOptions {
  axisX?: ScenePhysicsVec3;
  axisY?: ScenePhysicsVec3;
  axisX2?: ScenePhysicsVec3;
  axisY2?: ScenePhysicsVec3;
  linearLimits: ScenePhysicsAxisLimit[];
  angularLimits: ScenePhysicsAxisLimit[];
  spring?: { frequency: number; damping: number };
}

/** Scene joint metadata mirrored from canonical JSON in GLB scene extras. */
export interface ScenePhysicsJointSettings {
  id: string;
  kind: ScenePhysicsJointKind;
  bodyA: string;
  bodyB: string;
  pointA: [number, number, number];
  pointB: [number, number, number];
  axis?: [number, number, number];
  min?: number;
  max?: number;
  springFrequency?: number;
  springDamping?: number;
  axisX?: [number, number, number];
  axisY?: [number, number, number];
  axisX2?: [number, number, number];
  axisY2?: [number, number, number];
  linearLimits?: ScenePhysicsAxisLimit[];
  angularLimits?: ScenePhysicsAxisLimit[];
}

export interface ScenePhysicsSolverSettings {
  velocitySteps: number;
  positionSteps: number;
  baumgarte: number;
  speculativeContactDistance: number;
  penetrationSlop: number;
  minVelocityForRestitution: number;
  timeBeforeSleep: number;
  pointVelocitySleepThreshold: number;
}

/** Scene-level `physics` extras exported into GLB `gloamingLegend.physics`. */
export interface ScenePhysicsSettings {
  gravity: [number, number, number];
  fixedDeltaSeconds: number;
  collisionMatrix?: number[];
  solver?: ScenePhysicsSolverSettings;
  joints: ScenePhysicsJointSettings[];
}

const DEFAULT_PHYSICS_GRAVITY: [number, number, number] = [0, -9.81, 0];
const DEFAULT_PHYSICS_FIXED_DELTA = 1 / 60;
const DEFAULT_PHYSICS_SOLVER: ScenePhysicsSolverSettings = {
  velocitySteps: 10,
  positionSteps: 2,
  baumgarte: 0.2,
  speculativeContactDistance: 0.02,
  penetrationSlop: 0.02,
  minVelocityForRestitution: 1,
  timeBeforeSleep: 0.5,
  pointVelocitySleepThreshold: 0.03,
};

function readFiniteTuple3(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined;
  if (!value.every((item) => typeof item === "number" && Number.isFinite(item))) return undefined;
  return [value[0] as number, value[1] as number, value[2] as number];
}

function readPhysicsAxisLimit(value: unknown): ScenePhysicsAxisLimit | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode !== "fixed" && value.mode !== "free" && value.mode !== "limited") return undefined;
  const limit: ScenePhysicsAxisLimit = { mode: value.mode };
  if (typeof value.min === "number" && Number.isFinite(value.min)) limit.min = value.min;
  if (typeof value.max === "number" && Number.isFinite(value.max)) limit.max = value.max;
  return limit;
}

function readPhysicsAxisLimits(value: unknown): ScenePhysicsAxisLimit[] | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined;
  const limits: ScenePhysicsAxisLimit[] = [];
  for (const item of value) {
    const limit = readPhysicsAxisLimit(item);
    if (!limit) return undefined;
    limits.push(limit);
  }
  return limits;
}

function readPhysicsJoint(value: unknown): ScenePhysicsJointSettings | undefined {
  if (!isRecord(value)) return undefined;
  const { id, kind, bodyA, bodyB } = value;
  if (typeof id !== "string" || id.length === 0) return undefined;
  if (kind !== "distance" && kind !== "point" && kind !== "hinge" && kind !== "slider" && kind !== "sixdof") return undefined;
  if (typeof bodyA !== "string" || bodyA.length === 0 || typeof bodyB !== "string" || bodyB.length === 0) return undefined;
  const pointA = readFiniteTuple3(value.pointA);
  const pointB = readFiniteTuple3(value.pointB);
  if (!pointA || !pointB) return undefined;
  const joint: ScenePhysicsJointSettings = { id, kind, bodyA, bodyB, pointA, pointB };
  const axis = readFiniteTuple3(value.axis);
  if (axis) joint.axis = axis;
  if (typeof value.min === "number" && Number.isFinite(value.min)) joint.min = value.min;
  if (typeof value.max === "number" && Number.isFinite(value.max)) joint.max = value.max;
  if (typeof value.springFrequency === "number" && Number.isFinite(value.springFrequency)) joint.springFrequency = value.springFrequency;
  if (typeof value.springDamping === "number" && Number.isFinite(value.springDamping)) joint.springDamping = value.springDamping;
  if (kind === "sixdof") {
    const axisX = readFiniteTuple3(value.axisX);
    const axisY = readFiniteTuple3(value.axisY);
    const axisX2 = readFiniteTuple3(value.axisX2);
    const axisY2 = readFiniteTuple3(value.axisY2);
    const linearLimits = readPhysicsAxisLimits(value.linearLimits);
    const angularLimits = readPhysicsAxisLimits(value.angularLimits);
    if (!axisX || !axisY || !axisX2 || !axisY2 || !linearLimits || !angularLimits) return undefined;
    joint.axisX = axisX;
    joint.axisY = axisY;
    joint.axisX2 = axisX2;
    joint.axisY2 = axisY2;
    joint.linearLimits = linearLimits;
    joint.angularLimits = angularLimits;
  }
  return joint;
}

function readPhysicsCollisionMatrix(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length !== 32) return undefined;
  const matrix: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 0xffffffff) return undefined;
    matrix.push(item);
  }
  for (let layerA = 0; layerA < 32; layerA += 1) {
    for (let layerB = 0; layerB < 32; layerB += 1) {
      const bitAB = (matrix[layerA]! >>> layerB) & 1;
      const bitBA = (matrix[layerB]! >>> layerA) & 1;
      if (bitAB !== bitBA) return undefined;
    }
  }
  return matrix;
}

function readPhysicsSolver(value: unknown): ScenePhysicsSolverSettings | undefined {
  if (!isRecord(value)) return undefined;
  const solver = { ...DEFAULT_PHYSICS_SOLVER };
  const readInteger = (key: keyof ScenePhysicsSolverSettings, min: number, max: number) => {
    const raw = value[key];
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= min && raw <= max) solver[key] = raw;
  };
  const readReal = (key: keyof ScenePhysicsSolverSettings, min: number, max: number) => {
    const raw = value[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= min && raw <= max) solver[key] = raw;
  };
  readInteger("velocitySteps", 1, 64);
  readInteger("positionSteps", 0, 32);
  readReal("baumgarte", 0, 1);
  readReal("speculativeContactDistance", 0, 1);
  readReal("penetrationSlop", 0, 1);
  readReal("minVelocityForRestitution", 0, 100);
  readReal("timeBeforeSleep", 0, 60);
  readReal("pointVelocitySleepThreshold", 0, 10);
  return solver;
}

/**
 * Reads scene-level `physics` metadata from GLB extras (`gloamingLegend.physics`), searching nested scene roots.
 * Returns null when absent; malformed optional fields fall back to schema defaults or are omitted.
 */
export function readScenePhysicsSettings(source: THREE.Object3D): ScenePhysicsSettings | null {
  let rawPhysics: Record<string, unknown> | null = null;
  source.traverse((object) => {
    if (rawPhysics) return;
    const raw = (object.userData as Record<string, unknown>).gloamingLegend;
    if (isRecord(raw) && isRecord(raw.physics)) rawPhysics = raw.physics;
  });
  if (!rawPhysics) return null;
  const physics = rawPhysics as Record<string, unknown>;
  const gravity = readFiniteTuple3(physics.gravity) ?? [...DEFAULT_PHYSICS_GRAVITY] as [number, number, number];
  const fixedRaw = physics.fixedDeltaSeconds;
  const fixedDeltaSeconds =
    typeof fixedRaw === "number" && Number.isFinite(fixedRaw) && fixedRaw >= 0.001 && fixedRaw <= 0.25
      ? fixedRaw
      : DEFAULT_PHYSICS_FIXED_DELTA;
  const result: ScenePhysicsSettings = { gravity, fixedDeltaSeconds, joints: [] };
  const collisionMatrix = readPhysicsCollisionMatrix(physics.collisionMatrix);
  if (collisionMatrix) result.collisionMatrix = collisionMatrix;
  const solver = readPhysicsSolver(physics.solver);
  if (solver) result.solver = solver;
  if (Array.isArray(physics.joints)) {
    for (const item of physics.joints) {
      const joint = readPhysicsJoint(item);
      if (joint) result.joints.push(joint);
    }
  }
  return result;
}

/** Reads a node's `physicsBody` extras (`gloamingLegend.physicsBody`); returns null when absent. */
export function readPhysicsBody(object: THREE.Object3D): ScenePhysicsBodySettings | null {
  const raw = (object.userData as Record<string, unknown>).gloamingLegend;
  if (!isRecord(raw) || !isRecord(raw.physicsBody)) return null;
  const body = raw.physicsBody;
  const motion: ScenePhysicsMotion =
    body.motion === "dynamic" || body.motion === "kinematic" ? body.motion : "static";
  const friction =
    typeof body.friction === "number" && Number.isFinite(body.friction) && body.friction >= 0 ? body.friction : 0.5;
  const restitution =
    typeof body.restitution === "number" && Number.isFinite(body.restitution) && body.restitution >= 0 && body.restitution <= 1
      ? body.restitution
      : 0;
  const linearDamping =
    typeof body.linearDamping === "number" && Number.isFinite(body.linearDamping) && body.linearDamping >= 0 && body.linearDamping <= 100
      ? body.linearDamping
      : 0.05;
  const angularDamping =
    typeof body.angularDamping === "number" && Number.isFinite(body.angularDamping) && body.angularDamping >= 0 && body.angularDamping <= 100
      ? body.angularDamping
      : 0.05;
  const collisionLayer =
    typeof body.collisionLayer === "number" && Number.isInteger(body.collisionLayer) && body.collisionLayer >= 0 && body.collisionLayer <= 31
      ? body.collisionLayer
      : 0;
  const result: ScenePhysicsBodySettings = {
    motion,
    friction,
    restitution,
    linearDamping,
    angularDamping,
    collisionLayer,
    trigger: body.trigger === true,
  };
  const shape = body.shape;
  if (shape === "box" || shape === "sphere" || shape === "plane") {
    const expected = shape === "box" ? 3 : shape === "sphere" ? 1 : 0;
    const params = Array.isArray(body.params) ? body.params : null;
    if (
      params !== null &&
      params.length === expected &&
      params.every((value) => typeof value === "number" && Number.isFinite(value) && value > 0)
    ) {
      result.shape = shape;
      result.params = [...params];
    }
  } else if (shape === "convex") {
    const points = readConvexHullPoints(body.points);
    const params = Array.isArray(body.params) ? body.params : null;
    if (points && params !== null && params.length === 0) {
      result.shape = shape;
      result.params = [];
      result.points = points;
    }
  } else if (shape === "trimesh") {
    const vertices = readFlatVec3(body.vertices);
    const params = Array.isArray(body.params) ? body.params : null;
    const indices = vertices ? readMeshIndices(body.indices, vertices.length / 3) : undefined;
    if (vertices && vertices.length / 3 >= 3 && indices && params !== null && params.length === 0) {
      result.shape = shape;
      result.params = [];
      result.vertices = vertices;
      result.indices = indices;
    }
  }
  return result;
}

const MAX_SCENE_CONVEX_HULL_POINTS = 256;

function readFlatVec3(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (!value.every((item): item is number => typeof item === "number" && Number.isFinite(item))) return undefined;
  if (value.length % 3 !== 0) return undefined;
  return [...value];
}

function readConvexHullPoints(value: unknown): number[] | undefined {
  const points = readFlatVec3(value);
  if (!points) return undefined;
  const count = points.length / 3;
  return count >= 4 && count <= MAX_SCENE_CONVEX_HULL_POINTS ? points : undefined;
}

function readMeshIndices(value: unknown, vertexCount: number): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (!value.every((item): item is number => typeof item === "number" && Number.isInteger(item))) return undefined;
  if (value.length < 3 || value.length % 3 !== 0) return undefined;
  for (let triangle = 0; triangle < value.length; triangle += 3) {
    const a = value[triangle]!;
    const b = value[triangle + 1]!;
    const c = value[triangle + 2]!;
    if (a < 0 || a >= vertexCount || b < 0 || b >= vertexCount || c < 0 || c >= vertexCount) return undefined;
    if (a === b || b === c || a === c) return undefined;
  }
  return [...value];
}

export interface ScenePhysicsVec3 {
  x: number;
  y: number;
  z: number;
}

export interface ScenePhysicsQuat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ScenePhysicsTriggerEvent {
  kind: "trigger";
  step: number;
  type: "enter" | "stay" | "exit";
  bodyA: string;
  bodyB: string;
}

export interface ScenePhysicsContactEvent {
  kind: "contact";
  step: number;
  type: "enter" | "stay" | "exit" | "solved";
  bodyA: string;
  bodyB: string;
  point: ScenePhysicsVec3;
  normal: ScenePhysicsVec3;
  penetration: number;
  linearImpulse: ScenePhysicsVec3;
}

export type ScenePhysicsEvent = ScenePhysicsTriggerEvent | ScenePhysicsContactEvent;

export interface ScenePhysicsAssemblyBody {
  nodeId: string;
  shape: ScenePhysicsShape;
  motion: ScenePhysicsMotion;
  params: number[];
  points?: number[];
  vertices?: number[];
  indices?: number[];
  position: ScenePhysicsVec3;
  rotation: ScenePhysicsQuat;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  collisionLayer: number;
  trigger: boolean;
}

export type ScenePhysicsJointCommandKind =
  | "addDistanceConstraint"
  | "addPointConstraint"
  | "addHingeConstraint"
  | "addSliderConstraint"
  | "addSixDofConstraint";

export interface ScenePhysicsJointCommand {
  step: number;
  kind: ScenePhysicsJointCommandKind;
  body: number;
  bodyB: number;
  value: ScenePhysicsVec3;
  pointB: ScenePhysicsVec3;
  axis?: ScenePhysicsVec3;
  limitMin?: number;
  limitMax?: number;
  minDistance?: number;
  maxDistance?: number;
  springFrequency?: number;
  springDamping?: number;
  axisX?: ScenePhysicsVec3;
  axisY?: ScenePhysicsVec3;
  axisX2?: ScenePhysicsVec3;
  axisY2?: ScenePhysicsVec3;
  linearLimits?: ScenePhysicsAxisLimit[];
  angularLimits?: ScenePhysicsAxisLimit[];
}

/** Scene physics metadata assembled into a Jolt WASM world definition plus initial joint commands. */
export interface ScenePhysicsWorldDefinition {
  fixedDeltaSeconds: number;
  gravity: ScenePhysicsVec3;
  collisionMatrix?: number[];
  solver?: ScenePhysicsSolverSettings;
  bodies: ScenePhysicsAssemblyBody[];
  commands: ScenePhysicsJointCommand[];
  bodyIndexByNodeId: Record<string, number>;
}

function toScenePhysicsVec3(tuple: readonly number[]): ScenePhysicsVec3 {
  return { x: tuple[0]!, y: tuple[1]!, z: tuple[2]! };
}

function readSceneNodeId(object: THREE.Object3D): string | null {
  const raw = (object.userData as Record<string, unknown>).gloamingLegend;
  if (isRecord(raw) && typeof raw.id === "string" && raw.id.length > 0) return raw.id;
  return object.name.length > 0 ? object.name : null;
}

function appendJointSpring(command: ScenePhysicsJointCommand, joint: ScenePhysicsJointSettings): void {
  const frequency = joint.springFrequency;
  const damping = joint.springDamping;
  if ((frequency === undefined) !== (damping === undefined)) {
    throw new Error(`Physics joint '${joint.id}' spring requires both springFrequency and springDamping.`);
  }
  if (frequency !== undefined && damping !== undefined) {
    command.springFrequency = frequency;
    command.springDamping = damping;
  }
}

function rejectJointSpring(joint: ScenePhysicsJointSettings): void {
  if (joint.springFrequency !== undefined || joint.springDamping !== undefined) {
    throw new Error(`Physics joint '${joint.id}' of kind '${joint.kind}' does not accept spring parameters.`);
  }
}

function readCollisionProxyKind(object: THREE.Object3D): "convex" | "trimesh" | null {
  const raw = object.userData as Record<string, unknown>;
  const direct = raw.collision_type;
  if (direct === "convex" || direct === "trimesh") return direct;
  const legend = raw.gloamingLegend;
  if (isRecord(legend) && isRecord(legend.collision)) {
    const type = legend.collision.type;
    if (type === "convex" || type === "trimesh") return type;
  }
  if (object.name.endsWith("_col_convex")) return "convex";
  if (object.name.endsWith("_col_trimesh")) return "trimesh";
  return null;
}

function limitConvexHullPoints(points: number[], maxPoints: number): number[] {
  const pointCount = points.length / 3;
  if (pointCount <= maxPoints) return points;
  let centerX = 0;
  let centerY = 0;
  let centerZ = 0;
  for (let index = 0; index < pointCount; index += 1) {
    centerX += points[index * 3]!;
    centerY += points[index * 3 + 1]!;
    centerZ += points[index * 3 + 2]!;
  }
  centerX /= pointCount;
  centerY /= pointCount;
  centerZ /= pointCount;
  let next = 0;
  let farthest = -1;
  for (let index = 0; index < pointCount; index += 1) {
    const dx = points[index * 3]! - centerX;
    const dy = points[index * 3 + 1]! - centerY;
    const dz = points[index * 3 + 2]! - centerZ;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance > farthest) {
      farthest = distance;
      next = index;
    }
  }
  const chosen = new Uint8Array(pointCount);
  const minDistance = new Float64Array(pointCount).fill(Number.POSITIVE_INFINITY);
  const selected: number[] = [];
  for (let picked = 0; picked < maxPoints; picked += 1) {
    chosen[next] = 1;
    const x = points[next * 3]!;
    const y = points[next * 3 + 1]!;
    const z = points[next * 3 + 2]!;
    selected.push(x, y, z);
    let farIndex = -1;
    let farDistance = -1;
    for (let index = 0; index < pointCount; index += 1) {
      if (chosen[index]) continue;
      const dx = points[index * 3]! - x;
      const dy = points[index * 3 + 1]! - y;
      const dz = points[index * 3 + 2]! - z;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < minDistance[index]!) minDistance[index] = distance;
      if (minDistance[index]! > farDistance) {
        farDistance = minDistance[index]!;
        farIndex = index;
      }
    }
    if (farIndex < 0) break;
    next = farIndex;
  }
  return selected;
}

interface CollisionProxyGeometry {
  position: ScenePhysicsVec3;
  rotation: ScenePhysicsQuat;
  points?: number[];
  vertices?: number[];
  indices?: number[];
}

function extractCollisionProxyGeometry(
  object: THREE.Object3D,
  kind: "convex" | "trimesh",
): CollisionProxyGeometry | null {
  object.updateWorldMatrix(true, true);
  const worldBounds = new THREE.Box3().makeEmpty();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  object.matrixWorld.decompose(position, quaternion, new THREE.Vector3());
  const bodyInverse = new THREE.Matrix4()
    .compose(position, quaternion, new THREE.Vector3(1, 1, 1))
    .invert();
  const corner = new THREE.Vector3();
  const point = new THREE.Vector3();
  const points: number[] = [];
  const vertices: number[] = [];
  const indices: number[] = [];
  const seenPoints = new Set<string>();
  let meshFound = false;
  object.traverse((child) => {
    const candidate = child as THREE.Object3D & { isMesh?: boolean; geometry?: THREE.BufferGeometry };
    if (candidate.isMesh !== true || !candidate.geometry) return;
    const geometry = candidate.geometry;
    const attribute = geometry.getAttribute?.("position");
    if (!attribute || attribute.itemSize < 3 || attribute.count < 3) return;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (box && !box.isEmpty()) {
      for (let index = 0; index < 8; index += 1) {
        corner
          .set(
            index & 1 ? box.max.x : box.min.x,
            index & 2 ? box.max.y : box.min.y,
            index & 4 ? box.max.z : box.min.z,
          )
          .applyMatrix4(candidate.matrixWorld);
        worldBounds.expandByPoint(corner);
      }
    }
    meshFound = true;
    const readVertex = (index: number): void => {
      point.fromBufferAttribute(attribute, index).applyMatrix4(candidate.matrixWorld).applyMatrix4(bodyInverse);
    };
    if (kind === "trimesh") {
      const base = vertices.length / 3;
      for (let index = 0; index < attribute.count; index += 1) {
        readVertex(index);
        vertices.push(point.x, point.y, point.z);
      }
      const indexAttribute = geometry.getIndex?.();
      if (indexAttribute) {
        const source = indexAttribute.array;
        for (let offset = 0; offset + 2 < source.length; offset += 3) {
          const a = source[offset]!;
          const b = source[offset + 1]!;
          const c = source[offset + 2]!;
          if (a === b || b === c || a === c) continue;
          if (a < 0 || a >= attribute.count || b < 0 || b >= attribute.count || c < 0 || c >= attribute.count) continue;
          indices.push(base + a, base + b, base + c);
        }
      } else {
        for (let index = 0; index + 2 < attribute.count; index += 3) {
          indices.push(base + index, base + index + 1, base + index + 2);
        }
      }
    } else {
      for (let index = 0; index < attribute.count; index += 1) {
        readVertex(index);
        const key = `${point.x},${point.y},${point.z}`;
        if (seenPoints.has(key)) continue;
        seenPoints.add(key);
        points.push(point.x, point.y, point.z);
      }
    }
  });
  if (!meshFound || worldBounds.isEmpty()) return null;
  const size = worldBounds.getSize(new THREE.Vector3());
  if (!(size.x > 1e-6 && size.y > 1e-6 && size.z > 1e-6)) return null;
  const result: CollisionProxyGeometry = {
    position: { x: position.x, y: position.y, z: position.z },
    rotation: { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
  };
  if (kind === "trimesh") {
    if (vertices.length / 3 < 3 || indices.length < 3) return null;
    result.vertices = vertices;
    result.indices = indices;
    return result;
  }
  if (points.length / 3 < 4) return null;
  result.points = limitConvexHullPoints(points, MAX_SCENE_CONVEX_HULL_POINTS);
  return result;
}

/**
 * Builds a physics world definition from GLB scene/node extras (`physics` and `physicsBody`).
 * Node world transforms become body transforms; box/sphere/plane/convex/trimesh collider shapes come from exported
 * `shape`/`params`/`points`/`vertices`/`indices`. Collision proxy nodes named `*_col_convex` / `*_col_trimesh`
 * (or carrying `collision_type` / `gloamingLegend.collision.type`) without an explicit physicsBody become static
 * convex hull or trimesh bodies extracted from their mesh geometry.
 * Throws for invalid physics metadata; returns an empty body list when no node has a usable collider.
 */
export function buildScenePhysicsWorld(source: THREE.Object3D): ScenePhysicsWorldDefinition {
  const settings = readScenePhysicsSettings(source);
  const world: ScenePhysicsWorldDefinition = {
    fixedDeltaSeconds: settings?.fixedDeltaSeconds ?? DEFAULT_PHYSICS_FIXED_DELTA,
    gravity: toScenePhysicsVec3(settings?.gravity ?? DEFAULT_PHYSICS_GRAVITY),
    bodies: [],
    commands: [],
    bodyIndexByNodeId: {},
  };
  if (settings?.collisionMatrix) world.collisionMatrix = settings.collisionMatrix;
  if (settings?.solver) world.solver = settings.solver;

  source.updateMatrixWorld(true);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  source.traverse((object) => {
    const body = readPhysicsBody(object);
    if (body && body.shape && body.params) {
      const nodeId = readSceneNodeId(object);
      if (!nodeId) throw new Error("Physics body node is missing gloamingLegend.id.");
      if (Object.prototype.hasOwnProperty.call(world.bodyIndexByNodeId, nodeId)) {
        throw new Error(`Duplicate physics body node id '${nodeId}'.`);
      }
      if (body.shape === "plane" && (body.motion !== "static" || body.trigger)) {
        throw new Error(`Plane physics body '${nodeId}' must be static and non-trigger.`);
      }
      if (body.shape === "trimesh" && body.motion !== "static") {
        throw new Error(`Trimesh physics body '${nodeId}' must be static.`);
      }
      object.matrixWorld.decompose(position, quaternion, scale);
      const index = world.bodies.length;
      world.bodyIndexByNodeId[nodeId] = index;
      const assembled: ScenePhysicsAssemblyBody = {
        nodeId,
        shape: body.shape,
        motion: body.motion,
        params: [...body.params],
        position: { x: position.x, y: position.y, z: position.z },
        rotation: { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
        friction: body.friction,
        restitution: body.restitution,
        linearDamping: body.linearDamping,
        angularDamping: body.angularDamping,
        collisionLayer: body.collisionLayer,
        trigger: body.trigger,
      };
      if (body.points) assembled.points = [...body.points];
      if (body.vertices) assembled.vertices = [...body.vertices];
      if (body.indices) assembled.indices = [...body.indices];
      world.bodies.push(assembled);
      return;
    }
    const proxyKind = readCollisionProxyKind(object);
    if (proxyKind === null) return;
    const nodeId = readSceneNodeId(object);
    if (!nodeId) throw new Error("Collision proxy node is missing a name or gloamingLegend.id.");
    if (Object.prototype.hasOwnProperty.call(world.bodyIndexByNodeId, nodeId)) {
      throw new Error(`Duplicate physics body node id '${nodeId}'.`);
    }
    const proxy = extractCollisionProxyGeometry(object, proxyKind);
    if (!proxy) return;
    const index = world.bodies.length;
    world.bodyIndexByNodeId[nodeId] = index;
    const assembled: ScenePhysicsAssemblyBody = {
      nodeId,
      shape: proxyKind,
      motion: "static",
      params: [],
      position: proxy.position,
      rotation: proxy.rotation,
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    };
    if (proxy.points) assembled.points = proxy.points;
    if (proxy.vertices) assembled.vertices = proxy.vertices;
    if (proxy.indices) assembled.indices = proxy.indices;
    world.bodies.push(assembled);
  });

  if (settings) {
    for (const joint of settings.joints) {
      const bodyA = world.bodyIndexByNodeId[joint.bodyA];
      const bodyB = world.bodyIndexByNodeId[joint.bodyB];
      if (bodyA === undefined || bodyB === undefined) {
        throw new Error(`Physics joint '${joint.id}' references a node without a physics body.`);
      }
      const base = {
        step: 0,
        body: bodyA,
        bodyB,
        value: toScenePhysicsVec3(joint.pointA),
        pointB: toScenePhysicsVec3(joint.pointB),
      };
      switch (joint.kind) {
        case "distance": {
          if (joint.min === undefined || joint.max === undefined) {
            throw new Error(`Distance joint '${joint.id}' requires min and max.`);
          }
          const command: ScenePhysicsJointCommand = {
            ...base,
            kind: "addDistanceConstraint",
            minDistance: joint.min,
            maxDistance: joint.max,
          };
          appendJointSpring(command, joint);
          world.commands.push(command);
          break;
        }
        case "point":
          rejectJointSpring(joint);
          world.commands.push({ ...base, kind: "addPointConstraint" });
          break;
        case "hinge":
        case "slider": {
          rejectJointSpring(joint);
          const axis = joint.axis;
          if (!axis) throw new Error(`${joint.kind === "hinge" ? "Hinge" : "Slider"} joint '${joint.id}' requires an axis.`);
          if (axis[0] === 0 && axis[1] === 0 && axis[2] === 0) {
            throw new Error(`${joint.kind === "hinge" ? "Hinge" : "Slider"} joint '${joint.id}' axis must be non-zero.`);
          }
          if ((joint.min === undefined) !== (joint.max === undefined)) {
            throw new Error(`${joint.kind === "hinge" ? "Hinge" : "Slider"} joint '${joint.id}' min and max must be provided together.`);
          }
          const command: ScenePhysicsJointCommand = {
            ...base,
            kind: joint.kind === "hinge" ? "addHingeConstraint" : "addSliderConstraint",
            axis: toScenePhysicsVec3(axis),
          };
          if (joint.min !== undefined && joint.max !== undefined) {
            command.limitMin = joint.min;
            command.limitMax = joint.max;
          }
          world.commands.push(command);
          break;
        }
        case "sixdof": {
          if (
            !joint.axisX ||
            !joint.axisY ||
            !joint.axisX2 ||
            !joint.axisY2 ||
            !joint.linearLimits ||
            !joint.angularLimits
          ) {
            throw new Error(`Sixdof joint '${joint.id}' requires axes and axis limits.`);
          }
          const command: ScenePhysicsJointCommand = {
            ...base,
            kind: "addSixDofConstraint",
            axisX: toScenePhysicsVec3(joint.axisX),
            axisY: toScenePhysicsVec3(joint.axisY),
            axisX2: toScenePhysicsVec3(joint.axisX2),
            axisY2: toScenePhysicsVec3(joint.axisY2),
            linearLimits: joint.linearLimits.map((limit) => ({ ...limit })),
            angularLimits: joint.angularLimits.map((limit) => ({ ...limit })),
          };
          appendJointSpring(command, joint);
          world.commands.push(command);
          break;
        }
      }
    }
  }
  return world;
}

export interface ScenePhysicsRayHit {
  nodeId: string;
  distance: number;
  point: ScenePhysicsVec3;
}

export interface ScenePhysicsPlayback {
  readonly bodyCount: number;
  readonly fixedDeltaSeconds: number;
  readonly stepIndex: number;
  /** Advances up to 6 fixed steps (clamped by 0.25s) and writes non-static body transforms back to scene nodes. */
  advance(deltaSeconds: number): number;
  /** Returns and clears trigger/contact events emitted since the previous drain; body ids are scene node ids. */
  drainEvents(): ScenePhysicsEvent[];
  /** Casts a ray against the live world; returns the first hit mapped to its scene node id, or null when missed/disposed. */
  castRay(
    origin: ScenePhysicsVec3,
    direction: ScenePhysicsVec3,
    maxDistance?: number,
    layerMask?: number,
  ): ScenePhysicsRayHit | null;
  /** Applies an impulse to a dynamic physics node; returns false when disposed, unknown, or not dynamic. */
  applyImpulse(nodeId: string, impulse: ScenePhysicsVec3): boolean;
  /** Sets linear velocity on a dynamic physics node; returns false when disposed, unknown, or not dynamic. */
  setVelocity(nodeId: string, velocity: ScenePhysicsVec3): boolean;
  /** Sets angular velocity on a dynamic physics node; returns false when disposed, unknown, or not dynamic. */
  setAngularVelocity(nodeId: string, angularVelocity: ScenePhysicsVec3): boolean;
  /** Applies torque to a dynamic physics node; returns false when disposed, unknown, or not dynamic. */
  applyTorque(nodeId: string, torque: ScenePhysicsVec3): boolean;
  /** Sets world gravity; returns false when disposed. */
  setGravity(gravity: ScenePhysicsVec3): boolean;
  /** Moves a kinematic physics node to a world transform; returns false when disposed, unknown, removed, or not kinematic. */
  moveKinematic(nodeId: string, position: ScenePhysicsVec3, rotation?: ScenePhysicsQuat): boolean;
  /** Removes an assembled physics body from the live world; returns false when disposed, unknown, or already removed. */
  removeBody(nodeId: string): boolean;
  /** Adds a distance constraint between two live scene nodes; returns the constraint id, or null when disposed/unknown/same/removed. */
  addDistanceConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    minDistance: number,
    maxDistance: number,
    spring?: { frequency: number; damping: number },
  ): number | null;
  /** Adds a point constraint between two live scene nodes; returns the constraint id, or null when disposed/unknown/same/removed. */
  addPointConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
  ): number | null;
  /** Adds a hinge constraint around a shared world axis, optionally limited; returns id or null when disposed/unknown/same/removed. */
  addHingeConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    axis: ScenePhysicsVec3,
    limits?: ScenePhysicsJointLimits,
  ): number | null;
  /** Adds a slider constraint along a shared world axis, optionally limited; returns id or null when disposed/unknown/same/removed. */
  addSliderConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    axis: ScenePhysicsVec3,
    limits?: ScenePhysicsJointLimits,
  ): number | null;
  /** Adds a configurable six-DOF constraint; returns id or null when disposed/unknown/same/removed. */
  addSixDofConstraint(
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    options: ScenePhysicsSixDofConstraintOptions,
  ): number | null;
  /** Removes a live constraint by id; returns false when disposed or unknown, throws on invalid ids. */
  removeConstraint(constraintId: number): boolean;
  dispose(): void;
}

const MAX_PLAYBACK_STEPS_PER_ADVANCE = 6;
const MAX_PENDING_PLAYBACK_EVENTS = 2048;
const DEFAULT_SCENE_PHYSICS_RAY_DISTANCE = 1000;

/**
 * Creates a live Jolt WASM playback for the GLB scene's physics metadata and drives scene nodes in their parent
 * space. Returns null when the scene exposes no physics bodies.
 */
export async function createScenePhysicsPlayback(source: THREE.Object3D): Promise<ScenePhysicsPlayback | null> {
  const world = buildScenePhysicsWorld(source);
  if (world.bodies.length === 0) return null;
  const nodeById = new Map<string, THREE.Object3D>();
  source.traverse((object) => {
    const nodeId = readSceneNodeId(object);
    if (nodeId && !nodeById.has(nodeId)) nodeById.set(nodeId, object);
  });
  const nodes = world.bodies.map((body) => {
    const node = nodeById.get(body.nodeId);
    if (!node) throw new Error(`Physics body node '${body.nodeId}' is missing from the scene.`);
    return node;
  });
  const { createPhysicsSession } = await import("./physics-wasm.js");
  const session = await createPhysicsSession(world);
  try {
    for (const command of world.commands) session.applyCommand({ ...command, step: 0 });
  } catch (error) {
    session.dispose();
    throw error;
  }

  const fixedDeltaSeconds = world.fixedDeltaSeconds;
  const worldPosition = new THREE.Vector3();
  const worldQuaternion = new THREE.Quaternion();
  const parentQuaternion = new THREE.Quaternion();
  let accumulator = 0;
  let stepIndex = 0;
  let disposed = false;
  const pendingEvents: ScenePhysicsEvent[] = [];

  const applyStates = (states: WasmBodyState[]) => {
    for (let index = 0; index < nodes.length; index += 1) {
      const state = states[index];
      const node = nodes[index];
      const body = world.bodies[index];
      if (!state || !node || !body || body.motion === "static" || state.removed) continue;
      worldPosition.set(state.position.x, state.position.y, state.position.z);
      worldQuaternion.set(state.rotation.x, state.rotation.y, state.rotation.z, state.rotation.w);
      const parent = node.parent;
      if (!parent) {
        node.position.copy(worldPosition);
        node.quaternion.copy(worldQuaternion);
        continue;
      }
      parent.updateWorldMatrix(true, false);
      parent.getWorldQuaternion(parentQuaternion);
      node.position.copy(parent.worldToLocal(worldPosition));
      node.quaternion.copy(parentQuaternion.invert().multiply(worldQuaternion));
    }
  };

  const removedBodies = new Set<number>();
  const bodyIndex = (nodeId: string): number | null => {
    const index = world.bodyIndexByNodeId[nodeId];
    if (index === undefined || removedBodies.has(index)) return null;
    return index;
  };
  const dynamicBodyIndex = (nodeId: string): number | null => {
    const index = bodyIndex(nodeId);
    if (index === null) return null;
    const body = world.bodies[index];
    if (!body || body.motion !== "dynamic") return null;
    return index;
  };
  const kinematicBodyIndex = (nodeId: string): number | null => {
    const index = bodyIndex(nodeId);
    if (index === null) return null;
    const body = world.bodies[index];
    if (!body || body.motion !== "kinematic") return null;
    return index;
  };
  const constraintBodyPair = (nodeA: string, nodeB: string): [number, number] | null => {
    const bodyA = bodyIndex(nodeA);
    const bodyB = bodyIndex(nodeB);
    if (bodyA === null || bodyB === null || bodyA === bodyB) return null;
    return [bodyA, bodyB];
  };
  const addAxisConstraint = (
    kind: "addHingeConstraint" | "addSliderConstraint",
    nodeA: string,
    nodeB: string,
    worldPointA: ScenePhysicsVec3,
    worldPointB: ScenePhysicsVec3,
    axis: ScenePhysicsVec3,
    limits?: ScenePhysicsJointLimits,
  ): number | null => {
    if (disposed) return null;
    const pair = constraintBodyPair(nodeA, nodeB);
    if (pair === null) return null;
    const base = {
      step: stepIndex,
      kind,
      body: pair[0],
      bodyB: pair[1],
      value: worldPointA,
      pointB: worldPointB,
      axis,
    };
    const constraintId = session.applyCommand(
      limits === undefined ? base : { ...base, limitMin: limits.min, limitMax: limits.max },
    );
    return typeof constraintId === "number" ? constraintId : null;
  };

  return {
    bodyCount: world.bodies.length,
    fixedDeltaSeconds,
    get stepIndex() {
      return stepIndex;
    },
    advance(deltaSeconds) {
      if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return 0;
      accumulator += Math.min(deltaSeconds, 0.25);
      let stepped = 0;
      while (accumulator >= fixedDeltaSeconds && stepped < MAX_PLAYBACK_STEPS_PER_ADVANCE) {
        try {
          const result = session.step();
          stepIndex = result.step + 1;
          for (const event of result.triggerEvents) {
            const bodyA = world.bodies[event.bodyA]?.nodeId;
            const bodyB = world.bodies[event.bodyB]?.nodeId;
            if (!bodyA || !bodyB) continue;
            pendingEvents.push({ kind: "trigger", step: result.step, type: event.type, bodyA, bodyB });
          }
          for (const event of result.contactEvents) {
            const bodyA = world.bodies[event.bodyA]?.nodeId;
            const bodyB = world.bodies[event.bodyB]?.nodeId;
            if (!bodyA || !bodyB) continue;
            pendingEvents.push({
              kind: "contact",
              step: result.step,
              type: event.type,
              bodyA,
              bodyB,
              point: { ...event.point },
              normal: { ...event.normal },
              penetration: event.penetration,
              linearImpulse: { ...event.linearImpulse },
            });
          }
          if (pendingEvents.length > MAX_PENDING_PLAYBACK_EVENTS) {
            pendingEvents.splice(0, pendingEvents.length - MAX_PENDING_PLAYBACK_EVENTS);
          }
          applyStates(result.bodies);
        } catch {
          break;
        }
        accumulator -= fixedDeltaSeconds;
        stepped += 1;
      }
      if (stepped === MAX_PLAYBACK_STEPS_PER_ADVANCE) accumulator = 0;
      return stepped;
    },
    drainEvents() {
      return pendingEvents.splice(0, pendingEvents.length);
    },
    castRay(origin, direction, maxDistance = DEFAULT_SCENE_PHYSICS_RAY_DISTANCE, layerMask) {
      if (disposed) return null;
      const hit = session.castRay(origin, direction, maxDistance, layerMask);
      if (!hit) return null;
      const body = world.bodies[hit.body];
      if (!body) return null;
      return { nodeId: body.nodeId, distance: hit.distance, point: { ...hit.point } };
    },
    applyImpulse(nodeId, impulse) {
      if (disposed) return false;
      const body = dynamicBodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand({ step: stepIndex, kind: "applyImpulse", body, value: impulse });
      return true;
    },
    setVelocity(nodeId, velocity) {
      if (disposed) return false;
      const body = dynamicBodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand({ step: stepIndex, kind: "setVelocity", body, value: velocity });
      return true;
    },
    setAngularVelocity(nodeId, angularVelocity) {
      if (disposed) return false;
      const body = dynamicBodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand({ step: stepIndex, kind: "setAngularVelocity", body, value: angularVelocity });
      return true;
    },
    applyTorque(nodeId, torque) {
      if (disposed) return false;
      const body = dynamicBodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand({ step: stepIndex, kind: "applyTorque", body, value: torque });
      return true;
    },
    setGravity(gravity) {
      if (disposed) return false;
      session.applyCommand({ step: stepIndex, kind: "setGravity", value: gravity });
      return true;
    },
    moveKinematic(nodeId, position, rotation) {
      if (disposed) return false;
      const body = kinematicBodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand(
        rotation === undefined
          ? { step: stepIndex, kind: "moveKinematic", body, value: position }
          : { step: stepIndex, kind: "moveKinematic", body, value: position, rotation },
      );
      return true;
    },
    removeBody(nodeId) {
      if (disposed) return false;
      const body = bodyIndex(nodeId);
      if (body === null) return false;
      session.applyCommand({ step: stepIndex, kind: "removeBody", body });
      removedBodies.add(body);
      return true;
    },
    addDistanceConstraint(nodeA, nodeB, worldPointA, worldPointB, minDistance, maxDistance, spring) {
      if (disposed) return null;
      const pair = constraintBodyPair(nodeA, nodeB);
      if (pair === null) return null;
      const base = {
        step: stepIndex,
        kind: "addDistanceConstraint" as const,
        body: pair[0],
        bodyB: pair[1],
        value: worldPointA,
        pointB: worldPointB,
        minDistance,
        maxDistance,
      };
      const constraintId = session.applyCommand(
        spring === undefined
          ? base
          : { ...base, springFrequency: spring.frequency, springDamping: spring.damping },
      );
      return typeof constraintId === "number" ? constraintId : null;
    },
    addPointConstraint(nodeA, nodeB, worldPointA, worldPointB) {
      if (disposed) return null;
      const pair = constraintBodyPair(nodeA, nodeB);
      if (pair === null) return null;
      const constraintId = session.applyCommand({
        step: stepIndex,
        kind: "addPointConstraint",
        body: pair[0],
        bodyB: pair[1],
        value: worldPointA,
        pointB: worldPointB,
      });
      return typeof constraintId === "number" ? constraintId : null;
    },
    addHingeConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) {
      return addAxisConstraint("addHingeConstraint", nodeA, nodeB, worldPointA, worldPointB, axis, limits);
    },
    addSliderConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) {
      return addAxisConstraint("addSliderConstraint", nodeA, nodeB, worldPointA, worldPointB, axis, limits);
    },
    addSixDofConstraint(nodeA, nodeB, worldPointA, worldPointB, options) {
      if (disposed) return null;
      const pair = constraintBodyPair(nodeA, nodeB);
      if (pair === null) return null;
      const base = {
        step: stepIndex,
        kind: "addSixDofConstraint" as const,
        body: pair[0],
        bodyB: pair[1],
        value: worldPointA,
        pointB: worldPointB,
        linearLimits: options.linearLimits.map((limit) => ({ ...limit })),
        angularLimits: options.angularLimits.map((limit) => ({ ...limit })),
      };
      const command = {
        ...base,
        ...(options.axisX === undefined ? {} : { axisX: options.axisX }),
        ...(options.axisY === undefined ? {} : { axisY: options.axisY }),
        ...(options.axisX2 === undefined ? {} : { axisX2: options.axisX2 }),
        ...(options.axisY2 === undefined ? {} : { axisY2: options.axisY2 }),
        ...(options.spring === undefined
          ? {}
          : { springFrequency: options.spring.frequency, springDamping: options.spring.damping }),
      };
      const constraintId = session.applyCommand(command);
      return typeof constraintId === "number" ? constraintId : null;
    },
    removeConstraint(constraintId) {
      if (disposed) return false;
      return session.removeConstraint(constraintId);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pendingEvents.length = 0;
      session.dispose();
    },
  };
}

export function readToneMapping(value: unknown): THREE.ToneMapping {
  switch (value) {
    case "aces":
      return THREE.ACESFilmicToneMapping;
    case "agx":
      return THREE.AgXToneMapping;
    case "reinhard":
      return THREE.ReinhardToneMapping;
    default:
      return THREE.LinearToneMapping;
  }
}

export async function applyMaterialExtensions(root: THREE.Object3D, resolveAssetUrl?: AssetUrlResolver): Promise<void> {
  const entries: Array<{ mesh: THREE.Mesh; material: THREE.Material }> = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) entries.push({ mesh: object, material });
  });
  const textureLoader = new THREE.TextureLoader();
  const cache = new Map<string, THREE.Texture>();
  const configuredTextures = new Map<string, THREE.Texture>();
  const replacements = new Map<THREE.Material, THREE.Material>();

  for (const { mesh, material } of entries) {
    const extensions = readMaterialExtensions(material);
    if (Object.keys(extensions).length === 0) continue;
    const hasClearcoat = (extensions.clearcoat ?? 0) > 0 || (extensions.clearcoatRoughness ?? 0) > 0;
    let target = replacements.get(material) ?? material;
    if (hasClearcoat && target instanceof THREE.MeshStandardMaterial && !(target instanceof THREE.MeshPhysicalMaterial)) {
      const source = target;
      const physical = new THREE.MeshPhysicalMaterial();
      physical.name = source.name;
      physical.userData = source.userData;
      physical.color.copy(source.color);
      physical.roughness = source.roughness;
      physical.metalness = source.metalness;
      physical.map = source.map;
      physical.normalMap = source.normalMap;
      physical.normalScale.copy(source.normalScale);
      physical.roughnessMap = source.roughnessMap;
      physical.metalnessMap = source.metalnessMap;
      physical.aoMap = source.aoMap;
      physical.aoMapIntensity = source.aoMapIntensity;
      physical.emissive.copy(source.emissive);
      physical.emissiveIntensity = source.emissiveIntensity;
      physical.emissiveMap = source.emissiveMap;
      physical.alphaMap = source.alphaMap;
      physical.alphaTest = source.alphaTest;
      physical.transparent = source.transparent;
      physical.opacity = source.opacity;
      physical.side = source.side;
      physical.depthTest = source.depthTest;
      physical.depthWrite = source.depthWrite;
      physical.wireframe = source.wireframe;
      physical.vertexColors = source.vertexColors;
      physical.flatShading = source.flatShading;
      physical.envMap = source.envMap;
      physical.envMapIntensity = source.envMapIntensity;
      physical.fog = source.fog;
      physical.lightMap = source.lightMap;
      physical.lightMapIntensity = source.lightMapIntensity;
      physical.displacementMap = source.displacementMap;
      physical.displacementScale = source.displacementScale;
      physical.displacementBias = source.displacementBias;
      replacements.set(material, physical);
      target = physical;
    }
    if (target instanceof THREE.MeshPhysicalMaterial) {
      if (extensions.clearcoat !== undefined) target.clearcoat = extensions.clearcoat;
      if (extensions.clearcoatRoughness !== undefined) target.clearcoatRoughness = extensions.clearcoatRoughness;
    }
    if (!(target instanceof THREE.MeshStandardMaterial)) continue;
    if (extensions.emissiveStrength !== undefined) target.emissiveIntensity = extensions.emissiveStrength;
    if (extensions.textures && resolveAssetUrl) {
      for (const slot of TEXTURE_SLOTS) {
        const reference = extensions.textures[slot];
        if (!reference) continue;
        const url = resolveAssetUrl(reference.assetId);
        if (!url) continue;
        try {
          let base = cache.get(url);
          if (!base) {
            base = await textureLoader.loadAsync(url);
            cache.set(url, base);
          }
          const key = `${reference.assetId}|${slot}|${reference.uvSet}`;
          let texture = configuredTextures.get(key);
          if (!texture) {
            texture = base.clone();
            texture.colorSpace = slot === "baseColor" || slot === "emissive" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            texture.channel = reference.uvSet;
            texture.needsUpdate = true;
            configuredTextures.set(key, texture);
          }
          if (slot === "baseColor") target.map = texture;
          else if (slot === "normal") target.normalMap = texture;
          else if (slot === "emissive") target.emissiveMap = texture;
          else if (slot === "occlusion") target.aoMap = texture;
          else if (slot === "metallicRoughness") {
            target.roughnessMap = texture;
            target.metalnessMap = texture;
          }
        } catch {
          // Missing or undecodable texture assets degrade to the scalar material values.
        }
      }
    }
    target.needsUpdate = true;
    if (replacements.has(material) && target !== material) {
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((item) => (item === material ? target : item));
      else mesh.material = target;
    }
  }
}

export interface AnimationPlayOptions {
  loop?: boolean;
  timeScale?: number;
  startTime?: number;
}

export class AnimationController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private action: THREE.AnimationAction | null = null;

  constructor(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) this.clips.set(clip.name, clip);
  }

  playClip(id: string, options: AnimationPlayOptions = {}): boolean {
    const clip = this.clips.get(id);
    if (!clip) return false;
    this.action?.stop();
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(options.loop === false ? THREE.LoopOnce : THREE.LoopRepeat,
      options.loop === false ? 1 : Infinity);
    action.clampWhenFinished = options.loop === false;
    action.timeScale = options.timeScale ?? 1;
    if (options.startTime !== undefined) action.time = options.startTime;
    action.play();
    this.action = action;
    return true;
  }

  pause(): void {
    if (this.action) this.action.paused = true;
  }

  resume(): void {
    if (this.action) this.action.paused = false;
  }

  seek(time: number): boolean {
    if (!this.action) return false;
    const wasPaused = this.action.paused;
    this.action.paused = true;
    this.action.time = Math.max(0, Math.min(time, this.action.getClip().duration - 1e-6));
    this.mixer.update(0);
    this.action.paused = wasPaused;
    return true;
  }

  stop(): void {
    this.action?.stop();
    this.action = null;
  }

  update(deltaSeconds: number): void {
    this.mixer.update(Math.max(0, deltaSeconds));
  }

  get time(): number {
    return this.action?.time ?? 0;
  }

  get currentClip(): string | null {
    return this.action?.getClip().name ?? null;
  }

  get clipNames(): string[] {
    return [...this.clips.keys()];
  }

  /** Clip ids with durations, for director/viewer transport controls. */
  listClips(): Array<{ id: string; duration: number }> {
    return [...this.clips.values()].map((clip) => ({ id: clip.name, duration: clip.duration }));
  }

  get duration(): number {
    return this.action?.getClip().duration ?? 0;
  }

  get isPaused(): boolean {
    return this.action?.paused ?? false;
  }
}

export interface LightingLightUpdate {
  id: string;
  kind: "directional" | "point" | "spot";
  color: [number, number, number];
  intensity: number;
  position?: [number, number, number];
  rotation?: [number, number, number, number];
  range?: number;
  innerConeAngle?: number;
  outerConeAngle?: number;
}

export interface LightingUpdate {
  environment: {
    backgroundColor: [number, number, number];
    ambientColor: [number, number, number];
    ambientIntensity: number;
    toneMapping?: "linear" | "aces" | "agx" | "reinhard";
    exposure?: number;
    preset?: string;
    environmentIntensity?: number;
    rotationY?: number;
  };
  lights: LightingLightUpdate[];
}

export function applyLightingToScene(scene: THREE.Scene, update: LightingUpdate): void {
  const lights: THREE.Light[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Light) lights.push(object);
  });
  for (const light of lights) light.removeFromParent();
  const environment = update.environment;
  scene.background = new THREE.Color().setRGB(...environment.backgroundColor, THREE.LinearSRGBColorSpace);
  if (environment.ambientIntensity > 0) {
    const ambient = new THREE.AmbientLight(
      new THREE.Color().setRGB(...environment.ambientColor, THREE.LinearSRGBColorSpace),
      environment.ambientIntensity,
    );
    ambient.userData.gloamingLighting = true;
    scene.add(ambient);
  }
  for (const entry of update.lights) {
    const color = new THREE.Color().setRGB(...entry.color, THREE.LinearSRGBColorSpace);
    let light: THREE.Light;
    if (entry.kind === "directional") {
      const directional = new THREE.DirectionalLight(color, entry.intensity);
      const rotation = new THREE.Quaternion(...(entry.rotation ?? [0, 0, 0, 1]));
      directional.position.copy(new THREE.Vector3(0, 0, -1).applyQuaternion(rotation).multiplyScalar(10));
      directional.target.position.set(0, 0, 0);
      scene.add(directional.target);
      light = directional;
    } else if (entry.kind === "spot") {
      const outer = entry.outerConeAngle ?? Math.PI / 6;
      const inner = entry.innerConeAngle ?? outer * 0.5;
      const spot = new THREE.SpotLight(color, entry.intensity, entry.range ?? 0, outer);
      spot.penumbra = Math.max(0, Math.min(1, 1 - inner / Math.max(outer, 0.0001)));
      spot.position.set(...(entry.position ?? [0, 0, 0]));
      spot.quaternion.set(...(entry.rotation ?? [0, 0, 0, 1]));
      spot.target.position.set(0, 0, 0);
      scene.add(spot.target);
      light = spot;
    } else {
      const point = new THREE.PointLight(color, entry.intensity, entry.range ?? 0);
      point.position.set(...(entry.position ?? [0, 0, 0]));
      light = point;
    }
    light.userData.gloamingLighting = true;
    scene.add(light);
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

interface PostPipeline {
  render(deltaSeconds: number): void;
  setSize(width: number, height: number): void;
  setPixelRatio(pixelRatio: number): void;
  dispose(): void;
}

const VignetteGrainShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    intensity: { value: 0 },
    grain: { value: 0 },
    time: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float intensity;
    uniform float grain;
    uniform float time;
    varying vec2 vUv;
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453);
    }
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float dist = length(vUv - 0.5);
      float vignette = smoothstep(0.85, 0.35, dist);
      color.rgb *= mix(1.0, vignette, clamp(intensity, 0.0, 1.0));
      float noise = hash(vUv * vec2(1920.0, 1080.0)) - 0.5;
      color.rgb += noise * grain;
      gl_FragColor = color;
    }
  `,
};

const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    saturation: { value: 1 },
    contrast: { value: 1 },
    temperature: { value: 0 },
    shadowTint: { value: new THREE.Vector3(0, 0, 0) },
    highlightTint: { value: new THREE.Vector3(0, 0, 0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform float temperature;
    uniform vec3 shadowTint;
    uniform vec3 highlightTint;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec3 c = max(color.rgb, vec3(0.0));
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma), c, saturation);
      c = (c - vec3(0.18)) * contrast + vec3(0.18);
      c.r *= 1.0 + temperature * 0.35;
      c.b *= 1.0 - temperature * 0.35;
      c += shadowTint * (1.0 - smoothstep(0.0, 0.4, luma));
      c += highlightTint * smoothstep(0.45, 1.0, luma);
      gl_FragColor = vec4(max(c, vec3(0.0)), color.a);
    }
  `,
};

const HalationShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0.6 },
    threshold: { value: 1.0 },
    radius: { value: 0.03 },
    tint: { value: new THREE.Vector3(1.0, 0.36, 0.16) },
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float threshold;
    uniform float radius;
    uniform vec3 tint;
    uniform float aspect;
    varying vec2 vUv;
    float luma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float safeAspect = max(aspect, 0.001);
      float safeRadius = max(radius, 0.0001);
      vec3 halo = vec3(0.0);
      for (int i = 1; i <= 16; i++) {
        float fi = float(i);
        float angle = fi * 2.399963;
        float dist = sqrt(fi / 16.0) * radius;
        vec2 offset = vec2(cos(angle) / safeAspect, sin(angle)) * dist;
        vec3 sampleColor = texture2D(tDiffuse, clamp(vUv + offset, vec2(0.001), vec2(0.999))).rgb;
        float bright = smoothstep(threshold, threshold * 1.6, luma(sampleColor));
        float weight = 1.0 - 0.45 * (dist / safeRadius);
        halo += sampleColor * bright * weight;
      }
      halo /= 16.0;
      vec3 bleed = halo * tint * strength * 1.9;
      gl_FragColor = vec4(color.rgb + bleed, color.a);
    }
  `,
};

const AnamorphicStreakShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0.7 },
    threshold: { value: 1.0 },
    tint: { value: new THREE.Vector3(0.35, 0.55, 1) },
    stretch: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float threshold;
    uniform vec3 tint;
    uniform float stretch;
    varying vec2 vUv;
    float luma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec3 streak = vec3(0.0);
      float norm = 0.0;
      for (int i = 1; i <= 24; i++) {
        float t = float(i) / 24.0;
        float w = exp(-t * t * 4.5);
        vec2 offset = vec2(stretch * t, 0.0);
        vec3 leftSample = texture2D(tDiffuse, clamp(vUv - offset, vec2(0.001), vec2(0.999))).rgb;
        vec3 rightSample = texture2D(tDiffuse, clamp(vUv + offset, vec2(0.001), vec2(0.999))).rgb;
        float leftWeight = smoothstep(threshold, threshold * 1.8, luma(leftSample));
        float rightWeight = smoothstep(threshold, threshold * 1.8, luma(rightSample));
        streak += (leftSample * leftWeight + rightSample * rightWeight) * w;
        norm += 2.0 * w;
      }
      streak /= max(norm, 0.0001);
      vec3 flare = streak * tint * strength * 2.8;
      gl_FragColor = vec4(color.rgb + flare, color.a);
    }
  `,
};

const VolumetricLightShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    intensity: { value: 0.5 },
    decay: { value: 0.93 },
    threshold: { value: 0.6 },
    samples: { value: 24 },
    aspect: { value: 1 },
    center: { value: new THREE.Vector2(0.5, 0.55) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float intensity;
    uniform float decay;
    uniform float threshold;
    uniform float samples;
    uniform float aspect;
    uniform vec2 center;
    varying vec2 vUv;
    void main() {
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      vec2 aspectScale = vec2(aspect, 1.0);
      vec2 delta = (center * aspectScale - vUv * aspectScale) / max(samples, 1.0) * 0.92;
      vec2 uv = vUv;
      float weight = 1.0;
      vec3 accum = vec3(0.0);
      for (int i = 0; i < 48; i++) {
        float sampleOn = step(float(i) + 0.5, samples);
        uv += (delta / aspectScale) * sampleOn;
        vec3 sampleColor = texture2D(tDiffuse, uv).rgb;
        float brightness = max(sampleColor.r, max(sampleColor.g, sampleColor.b));
        float contribution = smoothstep(threshold, threshold + 0.45, brightness);
        accum += sampleColor * (contribution * weight * sampleOn);
        weight *= mix(1.0, decay, sampleOn);
      }
      accum /= max(samples, 1.0);
      float edgeFade = smoothstep(0.0, 0.08, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
      gl_FragColor = vec4(base + accum * intensity * 1.2 * edgeFade, 1.0);
    }
  `,
};

const SkyScatteringShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    intensity: { value: 1 },
    coverage: { value: 0.48 },
    density: { value: 0.55 },
    speed: { value: 0.15 },
    steps: { value: 10 },
    time: { value: 0 },
    sunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
    zenithColor: { value: new THREE.Vector3(0.14, 0.3, 0.65) },
    horizonColor: { value: new THREE.Vector3(0.86, 0.6, 0.42) },
    sunColor: { value: new THREE.Vector3(1, 0.78, 0.5) },
    cloudColor: { value: new THREE.Vector3(1, 0.97, 0.92) },
    inverseProjection: { value: new THREE.Matrix4() },
    cameraWorld: { value: new THREE.Matrix4() },
    skyCameraPosition: { value: new THREE.Vector3() },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float intensity;
    uniform float coverage;
    uniform float density;
    uniform float speed;
    uniform float steps;
    uniform float time;
    uniform vec3 sunDirection;
    uniform vec3 zenithColor;
    uniform vec3 horizonColor;
    uniform vec3 sunColor;
    uniform vec3 cloudColor;
    uniform mat4 inverseProjection;
    uniform mat4 cameraWorld;
    uniform vec3 skyCameraPosition;
    uniform float cameraNear;
    uniform float cameraFar;
    varying vec2 vUv;
    float hash31(vec3 p) {
      p = fract(p * vec3(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float valueNoise(vec3 p) {
      vec3 cell = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float n000 = hash31(cell);
      float n100 = hash31(cell + vec3(1.0, 0.0, 0.0));
      float n010 = hash31(cell + vec3(0.0, 1.0, 0.0));
      float n110 = hash31(cell + vec3(1.0, 1.0, 0.0));
      float n001 = hash31(cell + vec3(0.0, 0.0, 1.0));
      float n101 = hash31(cell + vec3(1.0, 0.0, 1.0));
      float n011 = hash31(cell + vec3(0.0, 1.0, 1.0));
      float n111 = hash31(cell + vec3(1.0, 1.0, 1.0));
      return mix(
        mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
        mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
        f.z
      );
    }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      float depth = texture2D(tDepth, vUv).x;
      float surfaceDistance = (cameraNear * cameraFar) / max(cameraFar + depth * (cameraNear - cameraFar), 0.0001);
      float skyMask = smoothstep(cameraFar * 0.995, cameraFar, surfaceDistance);
      if (skyMask <= 0.001) {
        gl_FragColor = base;
        return;
      }
      vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
      vec4 view = inverseProjection * clip;
      view /= view.w;
      vec3 dirView = normalize(view.xyz);
      vec3 dirWorld = normalize((cameraWorld * vec4(dirView, 0.0)).xyz);
      vec3 sunDir = normalize(sunDirection);
      float elevation = clamp(dirWorld.y, 0.0, 1.0);
      float horizon = pow(1.0 - elevation, 2.4);
      vec3 sky = mix(zenithColor, horizonColor, horizon);
      float sunAmount = max(dot(dirWorld, sunDir), 0.0);
      sky += sunColor * (pow(sunAmount, 10.0) * 0.55 + pow(sunAmount, 220.0) * 2.0);
      float transmittance = 1.0;
      vec3 cloudScatter = vec3(0.0);
      if (dirWorld.y > 0.025 && density > 0.001) {
        float tStart = max(28.0 / dirWorld.y, 1.0);
        float tEnd = min(72.0 / dirWorld.y, 600.0);
        if (tEnd > tStart) {
          float stepLength = (tEnd - tStart) / max(steps, 1.0);
          float drift = time * speed;
          for (int i = 0; i < 24; i++) {
            float on = step(float(i) + 0.5, steps);
            float travel = tStart + stepLength * (float(i) + 0.5);
            vec3 pos = skyCameraPosition + dirWorld * travel;
            vec3 samplePos = pos * 0.035 + vec3(drift * 0.35, 0.0, drift * 0.15);
            float n = valueNoise(samplePos) * 0.65 + valueNoise(samplePos * 2.1 + 13.7) * 0.35;
            float threshold = 1.0 - coverage;
            float localDensity = smoothstep(threshold, threshold + 0.25, n) * density * 1.8;
            float alpha = (1.0 - exp(-localDensity * stepLength * 0.02 * on)) * on;
            float lightSample = valueNoise(samplePos + sunDir * 0.6);
            float sunFactor = pow(max(dot(dirWorld, sunDir), 0.0), 2.0);
            vec3 lit = cloudColor * (0.55 + 0.45 * lightSample) + sunColor * sunFactor * 0.35;
            cloudScatter += transmittance * alpha * lit;
            transmittance *= 1.0 - alpha;
          }
        }
      }
      vec3 skyFinal = (sky * transmittance + cloudScatter) * intensity;
      gl_FragColor = vec4(mix(base.rgb, skyFinal, skyMask), base.a);
    }
  `,
};

const CameraMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    velocity: { value: new THREE.Vector2(0, 0) },
    zoom: { value: 0 },
    rotation: { value: 0 },
    samples: { value: 10 },
    depthParallax: { value: 0 },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 velocity;
    uniform float zoom;
    uniform float rotation;
    uniform float samples;
    uniform float depthParallax;
    uniform float cameraNear;
    uniform float cameraFar;
    varying vec2 vUv;
    float linearizeDepth(float depth) {
      return (cameraNear * cameraFar) / max(cameraFar + depth * (cameraNear - cameraFar), 0.0001);
    }
    void main() {
      vec4 baseColor = texture2D(tDiffuse, vUv);
      vec2 centered = vUv - 0.5;
      vec2 swirl = vec2(-centered.y, centered.x) * rotation;
      float depthScale = 1.0;
      if (depthParallax > 0.001 && cameraFar > cameraNear) {
        float focusDepth = linearizeDepth(texture2D(tDepth, vec2(0.5)).x);
        float pixelDepth = linearizeDepth(texture2D(tDepth, vUv).x);
        float ratio = clamp(focusDepth / max(pixelDepth, 0.0001), 0.15, 4.0);
        depthScale = mix(1.0, ratio, depthParallax);
      }
      vec2 offset = (velocity + swirl + centered * zoom) * depthScale;
      vec3 accum = vec3(0.0);
      float weight = 0.0;
      for (int i = 0; i < 24; i++) {
        float on = step(float(i) + 0.5, samples);
        float t = ((float(i) + 0.5) / max(samples, 1.0)) - 0.5;
        vec2 sampleUv = clamp(vUv + offset * t * on, vec2(0.001), vec2(0.999));
        accum += texture2D(tDiffuse, sampleUv).rgb * on;
        weight += on;
      }
      gl_FragColor = vec4(accum / max(weight, 1.0), baseColor.a);
    }
  `,
};

const LutShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tLut: { value: null as THREE.Texture | null },
    lutSize: { value: COLOR_LUT_SIZE },
    intensity: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tLut;
    uniform float lutSize;
    uniform float intensity;
    varying vec2 vUv;
    vec3 lookup(vec3 color) {
      float scale = lutSize - 1.0;
      float height = lutSize * lutSize;
      float blue = color.b * scale;
      float slice0 = floor(blue);
      float slice1 = min(slice0 + 1.0, scale);
      float blend = blue - slice0;
      float r = color.r * scale;
      float g = color.g * scale;
      float u = (r + 0.5) / lutSize;
      float v0 = (slice0 * lutSize + g + 0.5) / height;
      float v1 = (slice1 * lutSize + g + 0.5) / height;
      vec3 a = texture2D(tLut, vec2(u, v0)).rgb;
      vec3 b = texture2D(tLut, vec2(u, v1)).rgb;
      return mix(a, b, blend);
    }
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec3 c = max(color.rgb, vec3(0.0));
      float peak = max(max(c.r, c.g), c.b);
      vec3 normalized = peak > 1.0 ? c / peak : c;
      vec3 mapped = lookup(clamp(normalized, vec3(0.0), vec3(1.0))) * max(peak, 1.0);
      vec3 result = mix(c, mapped, clamp(intensity, 0.0, 2.0));
      gl_FragColor = vec4(result, color.a);
    }
  `,
};

const WidescreenMatteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    opacity: { value: 1 },
    aspect: { value: 2.39 },
    viewAspect: { value: 16 / 9 },
    feather: { value: 0.004 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float opacity;
    uniform float aspect;
    uniform float viewAspect;
    uniform float feather;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float safeView = max(viewAspect, 0.001);
      float safeTarget = max(aspect, 0.001);
      float f = max(feather, 0.0001);
      float inside;
      if (safeTarget >= safeView) {
        float halfHeight = 0.5 * safeView / safeTarget;
        float lo = 0.5 - halfHeight;
        float hi = 0.5 + halfHeight;
        inside = smoothstep(lo - f, lo + f, vUv.y) * (1.0 - smoothstep(hi - f, hi + f, vUv.y));
      } else {
        float halfWidth = 0.5 * safeTarget / safeView;
        float lo = 0.5 - halfWidth;
        float hi = 0.5 + halfWidth;
        inside = smoothstep(lo - f, lo + f, vUv.x) * (1.0 - smoothstep(hi - f, hi + f, vUv.x));
      }
      float barMix = clamp(opacity * (1.0 - inside), 0.0, 1.0);
      gl_FragColor = vec4(color.rgb * (1.0 - barMix), color.a);
    }
  `,
};

const LensDistortionShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    distortion: { value: 0.25 },
    chromatic: { value: 0.006 },
    center: { value: new THREE.Vector2(0.5, 0.5) },
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float distortion;
    uniform float chromatic;
    uniform vec2 center;
    uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec2 delta = vUv - center;
      vec2 aspectDelta = delta * vec2(aspect, 1.0);
      float maxRadiusSq = 0.25 * aspect * aspect + 0.25;
      float r2 = clamp(dot(aspectDelta, aspectDelta) / max(0.0001, maxRadiusSq), 0.0, 1.0);
      float scale = 1.0 - distortion * 0.6 * (1.0 - r2);
      vec2 edge = vec2(0.001);
      vec2 baseUv = clamp(center + delta * scale, edge, vec2(0.999));
      vec2 redUv = clamp(center + delta * (scale + chromatic * r2), edge, vec2(0.999));
      vec2 blueUv = clamp(center + delta * (scale - chromatic * r2), edge, vec2(0.999));
      float red = texture2D(tDiffuse, redUv).r;
      float green = texture2D(tDiffuse, baseUv).g;
      float blue = texture2D(tDiffuse, blueUv).b;
      gl_FragColor = vec4(red, green, blue, 1.0);
    }
  `,
};

const VolumetricFogShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.DepthTexture | null },
    density: { value: 0.06 },
    fogColor: { value: new THREE.Vector3(0.62, 0.68, 0.8) },
    heightFalloff: { value: 0.2 },
    baseHeight: { value: 0 },
    maxDistance: { value: 14 },
    steps: { value: 16 },
    sunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.4) },
    sunColor: { value: new THREE.Vector3(1, 0.75, 0.5) },
    time: { value: 0 },
    inverseProjection: { value: new THREE.Matrix4() },
    cameraWorld: { value: new THREE.Matrix4() },
    fogCameraPosition: { value: new THREE.Vector3() },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float density;
    uniform vec3 fogColor;
    uniform float heightFalloff;
    uniform float baseHeight;
    uniform float maxDistance;
    uniform float steps;
    uniform vec3 sunDirection;
    uniform vec3 sunColor;
    uniform float time;
    uniform mat4 inverseProjection;
    uniform mat4 cameraWorld;
    uniform vec3 fogCameraPosition;
    uniform float cameraNear;
    uniform float cameraFar;
    varying vec2 vUv;
    float hash31(vec3 p) {
      p = fract(p * vec3(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float valueNoise(vec3 p) {
      vec3 cell = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float n000 = hash31(cell);
      float n100 = hash31(cell + vec3(1.0, 0.0, 0.0));
      float n010 = hash31(cell + vec3(0.0, 1.0, 0.0));
      float n110 = hash31(cell + vec3(1.0, 1.0, 0.0));
      float n001 = hash31(cell + vec3(0.0, 0.0, 1.0));
      float n101 = hash31(cell + vec3(1.0, 0.0, 1.0));
      float n011 = hash31(cell + vec3(0.0, 1.0, 1.0));
      float n111 = hash31(cell + vec3(1.0, 1.0, 1.0));
      return mix(
        mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
        mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
        f.z
      );
    }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      float depth = texture2D(tDepth, vUv).x;
      float surfaceDistance = (cameraNear * cameraFar) / (cameraFar + depth * (cameraNear - cameraFar));
      float endDistance = min(surfaceDistance, maxDistance);
      vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
      vec4 view = inverseProjection * clip;
      view /= view.w;
      vec3 dirView = normalize(view.xyz);
      vec3 dirWorld = normalize((cameraWorld * vec4(dirView, 0.0)).xyz);
      float stepLength = endDistance / max(steps, 1.0);
      vec3 sunDir = normalize(sunDirection);
      float sunPhase = pow(max(dot(dirWorld, sunDir), 0.0), 6.0);
      vec3 lightColor = fogColor + sunColor * sunPhase * 0.45;
      float transmittance = 1.0;
      vec3 scattered = vec3(0.0);
      for (int i = 0; i < 48; i++) {
        float sampleOn = step(float(i) + 0.5, steps);
        float travel = stepLength * (float(i) + 0.5);
        vec3 pos = fogCameraPosition + dirWorld * travel;
        float height = max(0.0, pos.y - baseHeight);
        float wisp = 0.72 + 0.28 * valueNoise(pos * 0.85 + vec3(time * 0.04, 0.0, 0.0));
        float localDensity = density * exp(-heightFalloff * height) * wisp;
        float alpha = 1.0 - exp(-localDensity * stepLength * sampleOn);
        scattered += transmittance * alpha * lightColor;
        transmittance *= 1.0 - alpha;
      }
      base.rgb = base.rgb * transmittance + scattered;
      gl_FragColor = vec4(base.rgb, base.a);
    }
  `,
};

/**
 * Builds the WebGL2 post chain for a v2 scene: RenderPass -> VolumetricFog -> SSAO -> Bokeh -> Bloom -> Halation
 * -> AnamorphicStreak -> ColorGrade -> Lut -> VolumetricLight -> LensDistortion -> CameraMotionBlur -> Vignette/Grain
 * -> WidescreenMatte -> SMAA -> OutputPass. Returns null when post is absent/disabled or quality is low.
 */
function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  environment: EnvironmentSettings,
  quality: QualityTier,
): PostPipeline | null {
  const settings = resolvePostSettings(environment, quality);
  if (!settings.enabled) return null;
  const width = Math.max(1, renderer.domElement.width);
  const height = Math.max(1, renderer.domElement.height);
  let logicalWidth = Math.max(1, renderer.domElement.clientWidth || width);
  let logicalHeight = Math.max(1, renderer.domElement.clientHeight || height);
  let pixelRatio = renderer.getPixelRatio();
  let elapsed = 0;
  const depthTextures: THREE.DepthTexture[] = [];
  let skyDepthTarget: THREE.WebGLRenderTarget | null = null;
  let skyDepthTexture: THREE.DepthTexture | null = null;
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.addPass(new RenderPass(scene, camera));
  if (settings.fog) {
    const attachDepth = (target: THREE.WebGLRenderTarget) => {
      const depthTexture = new THREE.DepthTexture(width, height);
      depthTexture.name = "Gloaming.FogDepth";
      depthTextures.push(depthTexture);
      target.depthTexture = depthTexture;
    };
    attachDepth(composer.renderTarget1);
    attachDepth(composer.renderTarget2);
    const fogPass = new ShaderPass(VolumetricFogShader);
    const fogUniforms = fogPass.uniforms as {
      tDepth: { value: THREE.Texture | null };
      density: { value: number };
      fogColor: { value: THREE.Vector3 };
      heightFalloff: { value: number };
      baseHeight: { value: number };
      maxDistance: { value: number };
      steps: { value: number };
      sunDirection: { value: THREE.Vector3 };
      sunColor: { value: THREE.Vector3 };
      time: { value: number };
      inverseProjection: { value: THREE.Matrix4 };
      cameraWorld: { value: THREE.Matrix4 };
      fogCameraPosition: { value: THREE.Vector3 };
      cameraNear: { value: number };
      cameraFar: { value: number };
    };
    fogUniforms.density.value = settings.fog.density;
    fogUniforms.fogColor.value.set(...settings.fog.color);
    fogUniforms.heightFalloff.value = settings.fog.heightFalloff;
    fogUniforms.baseHeight.value = settings.fog.baseHeight;
    fogUniforms.maxDistance.value = settings.fog.maxDistance;
    fogUniforms.steps.value = settings.fog.steps;
    fogUniforms.sunDirection.value.set(...settings.fog.sunDirection);
    fogUniforms.sunColor.value.set(...settings.fog.sunColor);
    const originalRender = fogPass.render.bind(fogPass);
    fogPass.render = (passRenderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      const depthTexture = (readBuffer as THREE.WebGLRenderTarget).depthTexture;
      fogUniforms.tDepth.value = depthTexture;
      fogUniforms.time.value = elapsed;
      camera.updateMatrixWorld();
      fogUniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      fogUniforms.cameraWorld.value.copy(camera.matrixWorld);
      fogUniforms.fogCameraPosition.value.setFromMatrixPosition(camera.matrixWorld);
      if (camera instanceof THREE.PerspectiveCamera) {
        fogUniforms.cameraNear.value = camera.near;
        fogUniforms.cameraFar.value = camera.far;
      }
      originalRender(passRenderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    composer.addPass(fogPass);
  }
  if (settings.sky) {
    const sky = settings.sky;
    const effectiveWidth = Math.max(1, Math.round(logicalWidth * pixelRatio));
    const effectiveHeight = Math.max(1, Math.round(logicalHeight * pixelRatio));
    skyDepthTexture = new THREE.DepthTexture(effectiveWidth, effectiveHeight);
    skyDepthTexture.name = "Gloaming.SkyDepth";
    skyDepthTarget = new THREE.WebGLRenderTarget(effectiveWidth, effectiveHeight, {
      depthBuffer: true,
      stencilBuffer: false,
    });
    skyDepthTarget.texture.name = "Gloaming.SkyDepthColor";
    skyDepthTarget.depthTexture = skyDepthTexture;
    const skyPass = new ShaderPass(SkyScatteringShader);
    const skyUniforms = skyPass.uniforms as {
      tDepth: { value: THREE.Texture | null };
      intensity: { value: number };
      coverage: { value: number };
      density: { value: number };
      speed: { value: number };
      steps: { value: number };
      time: { value: number };
      sunDirection: { value: THREE.Vector3 };
      zenithColor: { value: THREE.Vector3 };
      horizonColor: { value: THREE.Vector3 };
      sunColor: { value: THREE.Vector3 };
      cloudColor: { value: THREE.Vector3 };
      inverseProjection: { value: THREE.Matrix4 };
      cameraWorld: { value: THREE.Matrix4 };
      skyCameraPosition: { value: THREE.Vector3 };
      cameraNear: { value: number };
      cameraFar: { value: number };
    };
    skyUniforms.tDepth.value = skyDepthTexture;
    skyUniforms.intensity.value = sky.intensity;
    skyUniforms.coverage.value = sky.coverage;
    skyUniforms.density.value = sky.density;
    skyUniforms.speed.value = sky.speed;
    skyUniforms.steps.value = sky.steps;
    skyUniforms.sunDirection.value.set(...sky.sunDirection);
    skyUniforms.zenithColor.value.set(...sky.zenithColor);
    skyUniforms.horizonColor.value.set(...sky.horizonColor);
    skyUniforms.sunColor.value.set(...sky.sunColor);
    skyUniforms.cloudColor.value.set(...sky.cloudColor);
    const originalSkyRender = skyPass.render.bind(skyPass);
    skyPass.render = (passRenderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      camera.updateMatrixWorld();
      skyUniforms.time.value = elapsed;
      skyUniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      skyUniforms.cameraWorld.value.copy(camera.matrixWorld);
      skyUniforms.skyCameraPosition.value.setFromMatrixPosition(camera.matrixWorld);
      if (camera instanceof THREE.PerspectiveCamera) {
        skyUniforms.cameraNear.value = camera.near;
        skyUniforms.cameraFar.value = camera.far;
      }
      passRenderer.setRenderTarget(skyDepthTarget);
      passRenderer.clear(true, true, true);
      passRenderer.render(scene, camera);
      originalSkyRender(passRenderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    composer.addPass(skyPass);
  }
  if (settings.ao) {
    const ssao = new SSAOPass(scene, camera, width, height);
    ssao.kernelRadius = Math.max(0.05, settings.ao.radius * 8);
    ssao.minDistance = 0.0005;
    ssao.maxDistance = Math.max(0.01, settings.ao.intensity * 0.1);
    composer.addPass(ssao);
  }
  if (settings.dof) {
    const bokeh = new BokehPass(scene, camera, {
      focus: Math.max(0.01, settings.dof.focusDistance),
      aperture: settings.dof.aperture,
      maxblur: 0.01,
    });
    composer.addPass(bokeh);
  }
  if (settings.bloom && settings.bloom.strength > 0) {
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), settings.bloom.strength, settings.bloom.radius, settings.bloom.threshold));
  }
  let halationAspect: { value: number } | null = null;
  if (settings.halation) {
    const halationPass = new ShaderPass(HalationShader);
    const halationUniforms = halationPass.uniforms as {
      strength: { value: number };
      threshold: { value: number };
      radius: { value: number };
      tint: { value: THREE.Vector3 };
      aspect: { value: number };
    };
    halationUniforms.strength.value = settings.halation.strength;
    halationUniforms.threshold.value = settings.halation.threshold;
    halationUniforms.radius.value = settings.halation.radius;
    halationUniforms.tint.value.set(...settings.halation.tint);
    halationUniforms.aspect.value = width / Math.max(1, height);
    halationAspect = halationUniforms.aspect;
    composer.addPass(halationPass);
  }
  if (settings.anamorphic) {
    const anamorphicPass = new ShaderPass(AnamorphicStreakShader);
    const anamorphicUniforms = anamorphicPass.uniforms as {
      strength: { value: number };
      threshold: { value: number };
      tint: { value: THREE.Vector3 };
      stretch: { value: number };
    };
    anamorphicUniforms.strength.value = settings.anamorphic.strength;
    anamorphicUniforms.threshold.value = settings.anamorphic.threshold;
    anamorphicUniforms.tint.value.set(...settings.anamorphic.tint);
    anamorphicUniforms.stretch.value = settings.anamorphic.stretch;
    composer.addPass(anamorphicPass);
  }
  if (settings.grade) {
    const gradePass = new ShaderPass(ColorGradeShader);
    const gradeUniforms = gradePass.uniforms as {
      saturation: { value: number };
      contrast: { value: number };
      temperature: { value: number };
      shadowTint: { value: THREE.Vector3 };
      highlightTint: { value: THREE.Vector3 };
    };
    const params = GRADE_PRESET_PARAMS[settings.grade.preset];
    const mix = clampNumber(settings.grade.intensity, 0, 2);
    gradeUniforms.saturation.value = 1 + (params.saturation - 1) * mix;
    gradeUniforms.contrast.value = 1 + (params.contrast - 1) * mix;
    gradeUniforms.temperature.value = params.temperature * mix;
    gradeUniforms.shadowTint.value.set(...params.shadowTint).multiplyScalar(mix);
    gradeUniforms.highlightTint.value.set(...params.highlightTint).multiplyScalar(mix);
    composer.addPass(gradePass);
  }
  const ownedTextures: THREE.Texture[] = [];
  if (settings.lut) {
    const customLut = settings.lut.custom;
    const presetLut = settings.lut.preset ?? "bleach-bypass";
    const lutData = customLut
      ? { size: customLut.size, data: buildColorLutAtlasFromValues(customLut.size, customLut.values) }
      : buildColorLutData(presetLut);
    const lutTexture = new THREE.DataTexture(lutData.data, lutData.size, lutData.size * lutData.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    lutTexture.name = `Gloaming.Lut.${customLut ? "custom" : presetLut}`;
    lutTexture.minFilter = THREE.LinearFilter;
    lutTexture.magFilter = THREE.LinearFilter;
    lutTexture.wrapS = THREE.ClampToEdgeWrapping;
    lutTexture.wrapT = THREE.ClampToEdgeWrapping;
    lutTexture.generateMipmaps = false;
    lutTexture.flipY = false;
    lutTexture.needsUpdate = true;
    const lutPass = new ShaderPass(LutShader);
    const lutUniforms = lutPass.uniforms as {
      tLut: { value: THREE.Texture | null };
      lutSize: { value: number };
      intensity: { value: number };
    };
    lutUniforms.tLut.value = lutTexture;
    lutUniforms.lutSize.value = lutData.size;
    lutUniforms.intensity.value = settings.lut.intensity;
    ownedTextures.push(lutTexture);
    composer.addPass(lutPass);
  }
  let volumetricPass: ShaderPass | null = null;
  let volumetricAspect: { value: number } | null = null;
  if (settings.volumetric) {
    volumetricPass = new ShaderPass(VolumetricLightShader);
    const volumetricUniforms = volumetricPass.uniforms as {
      intensity: { value: number };
      decay: { value: number };
      threshold: { value: number };
      samples: { value: number };
      aspect: { value: number };
      center: { value: THREE.Vector2 };
    };
    volumetricUniforms.intensity.value = settings.volumetric.intensity;
    volumetricUniforms.decay.value = settings.volumetric.decay;
    volumetricUniforms.threshold.value = settings.volumetric.threshold;
    volumetricUniforms.samples.value = settings.volumetric.samples;
    volumetricUniforms.center.value.set(settings.volumetric.center[0], settings.volumetric.center[1]);
    volumetricUniforms.aspect.value = width / Math.max(1, height);
    volumetricAspect = volumetricUniforms.aspect;
    composer.addPass(volumetricPass);
  }
  let lensAspect: { value: number } | null = null;
  if (settings.lens) {
    const lensPass = new ShaderPass(LensDistortionShader);
    const lensUniforms = lensPass.uniforms as {
      distortion: { value: number };
      chromatic: { value: number };
      center: { value: THREE.Vector2 };
      aspect: { value: number };
    };
    lensUniforms.distortion.value = settings.lens.distortion;
    lensUniforms.chromatic.value = settings.lens.chromatic;
    lensUniforms.center.value.set(settings.lens.center[0], settings.lens.center[1]);
    lensUniforms.aspect.value = width / Math.max(1, height);
    lensAspect = lensUniforms.aspect;
    composer.addPass(lensPass);
  }
  let parallaxDepthTarget: THREE.WebGLRenderTarget | null = null;
  let parallaxDepthTexture: THREE.DepthTexture | null = null;
  if (settings.motionBlur) {
    const motionBlur = settings.motionBlur;
    const motionBlurPass = new ShaderPass(CameraMotionBlurShader);
    const motionUniforms = motionBlurPass.uniforms as {
      tDepth: { value: THREE.Texture | null };
      velocity: { value: THREE.Vector2 };
      zoom: { value: number };
      rotation: { value: number };
      samples: { value: number };
      depthParallax: { value: number };
      cameraNear: { value: number };
      cameraFar: { value: number };
    };
    motionUniforms.samples.value = motionBlur.samples;
    const depthParallax = motionBlur.depthParallax ?? 0;
    motionUniforms.depthParallax.value = depthParallax;
    if (depthParallax > 0) {
      const effectiveWidth = Math.max(1, Math.round(logicalWidth * pixelRatio));
      const effectiveHeight = Math.max(1, Math.round(logicalHeight * pixelRatio));
      parallaxDepthTexture = new THREE.DepthTexture(effectiveWidth, effectiveHeight);
      parallaxDepthTexture.name = "Gloaming.MotionBlurDepth";
      parallaxDepthTarget = new THREE.WebGLRenderTarget(effectiveWidth, effectiveHeight, {
        depthBuffer: true,
        stencilBuffer: false,
      });
      parallaxDepthTarget.texture.name = "Gloaming.MotionBlurDepthColor";
      parallaxDepthTarget.depthTexture = parallaxDepthTexture;
      motionUniforms.tDepth.value = parallaxDepthTexture;
    } else {
      const emptyDepth = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
      emptyDepth.needsUpdate = true;
      ownedTextures.push(emptyDepth);
      motionUniforms.tDepth.value = emptyDepth;
    }
    let previousSample: CameraMotionSample | null = null;
    const originalMotionRender = motionBlurPass.render.bind(motionBlurPass);
    motionBlurPass.render = (passRenderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      let vx = 0;
      let vy = 0;
      let zoom = 0;
      let rotation = 0;
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.updateMatrixWorld();
        motionUniforms.cameraNear.value = camera.near;
        motionUniforms.cameraFar.value = camera.far;
        motionVector.setFromMatrixPosition(camera.matrixWorld);
        camera.getWorldQuaternion(motionQuaternion);
        const sample: CameraMotionSample = {
          position: [motionVector.x, motionVector.y, motionVector.z],
          quaternion: [motionQuaternion.x, motionQuaternion.y, motionQuaternion.z, motionQuaternion.w],
          fov: camera.fov,
          aspect: camera.aspect > 0 ? camera.aspect : logicalWidth / Math.max(1, logicalHeight),
        };
        if (previousSample) {
          const motion = computeCameraMotionVector(previousSample, sample, motionBlur.maxBlur);
          vx = motion.velocity[0] * motionBlur.strength;
          vy = motion.velocity[1] * motionBlur.strength;
          zoom = motion.zoom * motionBlur.strength;
          rotation = motion.rotation * motionBlur.strength;
        }
        previousSample = sample;
      }
      motionUniforms.velocity.value.set(vx, vy);
      motionUniforms.zoom.value = zoom;
      motionUniforms.rotation.value = rotation;
      if (parallaxDepthTarget && camera instanceof THREE.PerspectiveCamera && (vx !== 0 || vy !== 0 || zoom !== 0 || rotation !== 0)) {
        passRenderer.setRenderTarget(parallaxDepthTarget);
        passRenderer.clear(true, true, true);
        passRenderer.render(scene, camera);
      }
      originalMotionRender(passRenderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    composer.addPass(motionBlurPass);
  }
  const vignetteGrain = new ShaderPass(VignetteGrainShader);
  const uniforms = vignetteGrain.uniforms as {
    intensity: { value: number };
    grain: { value: number };
    time: { value: number };
  };
  uniforms.intensity.value = settings.vignette;
  uniforms.grain.value = settings.grain;
  if (settings.vignette > 0 || settings.grain > 0) composer.addPass(vignetteGrain);
  let matteViewAspect: { value: number } | null = null;
  if (settings.matte) {
    const mattePass = new ShaderPass(WidescreenMatteShader);
    const matteUniforms = mattePass.uniforms as {
      opacity: { value: number };
      aspect: { value: number };
      viewAspect: { value: number };
      feather: { value: number };
    };
    matteUniforms.opacity.value = settings.matte.opacity;
    matteUniforms.aspect.value = settings.matte.aspect;
    matteUniforms.viewAspect.value = logicalWidth / logicalHeight;
    matteUniforms.feather.value = settings.matte.feather;
    matteViewAspect = matteUniforms.viewAspect;
    composer.addPass(mattePass);
  }
  if (settings.smaa) composer.addPass(new SMAAPass());
  composer.addPass(new OutputPass());
  const syncDepthTextures = () => {
    const effectiveWidth = Math.max(1, Math.round(logicalWidth * pixelRatio));
    const effectiveHeight = Math.max(1, Math.round(logicalHeight * pixelRatio));
    for (const depthTexture of depthTextures) {
      depthTexture.image.width = effectiveWidth;
      depthTexture.image.height = effectiveHeight;
      depthTexture.dispose();
    }
    if (parallaxDepthTarget && parallaxDepthTexture) {
      parallaxDepthTexture.image.width = effectiveWidth;
      parallaxDepthTexture.image.height = effectiveHeight;
      parallaxDepthTexture.dispose();
      parallaxDepthTarget.setSize(effectiveWidth, effectiveHeight);
    }
    if (skyDepthTarget && skyDepthTexture) {
      skyDepthTexture.image.width = effectiveWidth;
      skyDepthTexture.image.height = effectiveHeight;
      skyDepthTexture.dispose();
      skyDepthTarget.setSize(effectiveWidth, effectiveHeight);
    }
  };
  return {
    render(deltaSeconds: number) {
      elapsed += deltaSeconds;
      uniforms.time.value = elapsed;
      composer.render();
    },
    setSize(nextWidth: number, nextHeight: number) {
      logicalWidth = Math.max(1, nextWidth);
      logicalHeight = Math.max(1, nextHeight);
      composer.setSize(logicalWidth, logicalHeight);
      syncDepthTextures();
      if (volumetricPass && volumetricAspect) {
        volumetricAspect.value = logicalWidth / logicalHeight;
      }
      if (lensAspect) {
        lensAspect.value = logicalWidth / logicalHeight;
      }
      if (halationAspect) {
        halationAspect.value = logicalWidth / logicalHeight;
      }
      if (matteViewAspect) {
        matteViewAspect.value = logicalWidth / logicalHeight;
      }
    },
    setPixelRatio(nextRatio: number) {
      pixelRatio = nextRatio;
      composer.setPixelRatio(pixelRatio);
      syncDepthTextures();
    },
    dispose() {
      for (const depthTexture of depthTextures) depthTexture.dispose();
      depthTextures.length = 0;
      parallaxDepthTexture?.dispose();
      parallaxDepthTexture = null;
      parallaxDepthTarget?.dispose();
      parallaxDepthTarget = null;
      skyDepthTexture?.dispose();
      skyDepthTexture = null;
      skyDepthTarget?.dispose();
      skyDepthTarget = null;
      for (const texture of ownedTextures) texture.dispose();
      ownedTextures.length = 0;
      composer.dispose();
    },
  };
}

interface WebGPUPostModules {
  tsl: any;
  webgpu: any;
  bloom: any;
  ao: any;
  dof: any;
  smaa: any;
}

let webgpuPostModulesPromise: Promise<WebGPUPostModules | null> | null = null;

function loadWebGPUPostModules(): Promise<WebGPUPostModules | null> {
  if (!webgpuPostModulesPromise) {
    webgpuPostModulesPromise = Promise.all([
      import("three/tsl"),
      import("three/webgpu"),
      import("three/addons/tsl/display/BloomNode.js"),
      import("three/addons/tsl/display/GTAONode.js"),
      import("three/addons/tsl/display/DepthOfFieldNode.js"),
      import("three/addons/tsl/display/SMAANode.js"),
    ])
      .then(([tsl, webgpu, bloomModule, aoModule, dofModule, smaaModule]) => ({
        tsl,
        webgpu,
        bloom: (bloomModule as { bloom: unknown }).bloom,
        ao: (aoModule as { ao: unknown }).ao,
        dof: (dofModule as { dof: unknown }).dof,
        smaa: (smaaModule as { smaa: unknown }).smaa,
      }))
      .catch(() => null);
  }
  return webgpuPostModulesPromise;
}

/**
 * Builds the WebGPU TSL post chain mirroring the WebGL2 pass order and shader math.
 * Every stage samples explicit screen UVs so chained effects match the WebGL2 implementation.
 */
function createWebGPUPostPipeline(
  renderer: ExperienceRenderer,
  modules: WebGPUPostModules,
  scene: THREE.Scene,
  camera: THREE.Camera,
  environment: EnvironmentSettings,
  quality: QualityTier,
): PostPipeline | null {
  const settings = resolvePostSettings(environment, quality);
  if (!settings.enabled) return null;
  const { tsl, webgpu } = modules;
  const domElement = renderer.domElement;
  let logicalWidth = Math.max(1, domElement.clientWidth || domElement.width || 1);
  let logicalHeight = Math.max(1, domElement.clientHeight || domElement.height || 1);
  let pixelRatio = Math.max(0.1, (renderer as unknown as { getPixelRatio(): number }).getPixelRatio());
  let elapsed = 0;
  const rttNodes: any[] = [];
  const disposables: any[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const resizeUpdaters: Array<() => void> = [];

  const {
    Fn,
    Loop,
    uv,
    vec2,
    vec3,
    vec4,
    float,
    int,
    uniform,
    mix,
    clamp,
    smoothstep,
    step,
    fract,
    floor,
    exp,
    pow,
    sin,
    cos,
    dot,
    normalize,
    max,
    min,
    select,
    texture,
    convertToTexture,
  } = tsl;

  const hash31 = (p: any) => {
    const p1 = fract(p.mul(vec3(0.1031, 0.103, 0.0973)));
    const p2 = p1.add(dot(p1, vec3(p1.y, p1.z, p1.x).add(33.33)));
    return fract(p2.x.add(p2.y).mul(p2.z));
  };
  const valueNoise = (p: any) => {
    const cell = floor(p);
    const f = fract(p);
    const u = f.mul(f).mul(float(3).sub(f.mul(2)));
    const n000 = hash31(cell);
    const n100 = hash31(cell.add(vec3(1, 0, 0)));
    const n010 = hash31(cell.add(vec3(0, 1, 0)));
    const n110 = hash31(cell.add(vec3(1, 1, 0)));
    const n001 = hash31(cell.add(vec3(0, 0, 1)));
    const n101 = hash31(cell.add(vec3(1, 0, 1)));
    const n011 = hash31(cell.add(vec3(0, 1, 1)));
    const n111 = hash31(cell.add(vec3(1, 1, 1)));
    return mix(
      mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
      mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
      u.z,
    );
  };
  const luma = (color: any) => dot(color, vec3(0.2126, 0.7152, 0.0722));

  // Single-sample pass: multisampled depth breaks GTAO normal reconstruction; SMAA handles AA like the WebGL2 chain.
  const scenePass = tsl.pass(scene, camera, { samples: 0 });
  const sceneDepth = scenePass.getTextureNode("depth");
  let root: any = scenePass.getTextureNode("output");
  const convert = (node: any) => {
    const converted = convertToTexture(node);
    if (converted && converted.isRTTNode && !rttNodes.includes(converted)) rttNodes.push(converted);
    return converted;
  };

  const timeUniform = uniform(0);
  const inverseProjectionUniform = uniform(new THREE.Matrix4());
  const cameraWorldUniform = uniform(new THREE.Matrix4());
  const cameraPositionUniform = uniform(new THREE.Vector3());
  const cameraNearUniform = uniform(0.1);
  const cameraFarUniform = uniform(100);

  if (settings.fog) {
    const fog = settings.fog;
    const fogInput = convert(root);
    const fogFn = Fn(() => {
      const uvNode = uv();
      const base = fogInput.sample(uvNode);
      const depth = sceneDepth.sample(uvNode).r;
      const surfaceDistance = cameraNearUniform
        .mul(cameraFarUniform)
        .div(max(cameraFarUniform.add(depth.mul(cameraNearUniform.sub(cameraFarUniform))), 0.0001));
      const endDistance = min(surfaceDistance, fog.maxDistance);
      const clip = vec4(vec2(uvNode.x, float(1).sub(uvNode.y)).mul(2).sub(1), 1, 1);
      const view = inverseProjectionUniform.mul(clip);
      const viewNormalized = view.div(view.w);
      const dirView = normalize(viewNormalized.xyz);
      const dirWorld = normalize(cameraWorldUniform.mul(vec4(dirView, 0)).xyz);
      const stepLength = endDistance.div(max(float(fog.steps), 1));
      const sunDir = normalize(vec3(fog.sunDirection[0], fog.sunDirection[1], fog.sunDirection[2]));
      const sunPhase = pow(max(dot(dirWorld, sunDir), 0), 6);
      const lightColor = vec3(fog.color[0], fog.color[1], fog.color[2]).add(
        vec3(fog.sunColor[0], fog.sunColor[1], fog.sunColor[2]).mul(sunPhase).mul(0.45),
      );
      const transmittance = float(1).toVar();
      const scattered = vec3(0).toVar();
      const loopEnd = Math.min(48, Math.max(1, Math.ceil(fog.steps)));
      Loop({ start: int(0), end: int(loopEnd), type: "int", condition: "<" }, ({ i }: any) => {
        const fi = float(i);
        const sampleOn = step(fi.add(0.5), float(fog.steps));
        const travel = stepLength.mul(fi.add(0.5));
        const pos = cameraPositionUniform.add(dirWorld.mul(travel));
        const height = max(pos.y.sub(fog.baseHeight), 0);
        const wisp = float(0.72).add(float(0.28).mul(valueNoise(pos.mul(0.85).add(vec3(timeUniform.mul(0.04), 0, 0)))));
        const localDensity = float(fog.density).mul(exp(float(-fog.heightFalloff).mul(height))).mul(wisp);
        const alpha = float(1).sub(exp(localDensity.mul(stepLength).mul(sampleOn).mul(-1))).toVar();
        scattered.addAssign(transmittance.mul(alpha).mul(lightColor));
        transmittance.mulAssign(float(1).sub(alpha));
      });
      return vec4(base.rgb.mul(transmittance).add(scattered), base.a);
    });
    root = fogFn();
  }

  if (settings.sky) {
    const sky = settings.sky;
    const skyInput = convert(root);
    const skyFn = Fn(() => {
      const uvNode = uv();
      const base = skyInput.sample(uvNode);
      const depth = sceneDepth.sample(uvNode).r;
      const surfaceDistance = cameraNearUniform
        .mul(cameraFarUniform)
        .div(max(cameraFarUniform.add(depth.mul(cameraNearUniform.sub(cameraFarUniform))), 0.0001));
      const skyMask = smoothstep(cameraFarUniform.mul(0.995), cameraFarUniform, surfaceDistance);
      const clip = vec4(vec2(uvNode.x, float(1).sub(uvNode.y)).mul(2).sub(1), 1, 1);
      const view = inverseProjectionUniform.mul(clip);
      const viewNormalized = view.div(view.w);
      const dirView = normalize(viewNormalized.xyz);
      const dirWorld = normalize(cameraWorldUniform.mul(vec4(dirView, 0)).xyz);
      const elevation = clamp(dirWorld.y, 0, 1);
      const horizon = pow(float(1).sub(elevation), 2.4);
      const sunDir = normalize(vec3(sky.sunDirection[0], sky.sunDirection[1], sky.sunDirection[2]));
      const sunAmount = max(dot(dirWorld, sunDir), 0);
      const sunGlow = vec3(sky.sunColor[0], sky.sunColor[1], sky.sunColor[2]).mul(
        pow(sunAmount, 10).mul(0.55).add(pow(sunAmount, 220).mul(2)),
      );
      const skyColor = mix(
        vec3(sky.zenithColor[0], sky.zenithColor[1], sky.zenithColor[2]),
        vec3(sky.horizonColor[0], sky.horizonColor[1], sky.horizonColor[2]),
        horizon,
      ).add(sunGlow);
      const transmittance = float(1).toVar();
      const cloudScatter = vec3(0).toVar();
      const dirY = max(dirWorld.y, 0.025);
      const tStart = max(float(28).div(dirY), 1);
      const tEnd = min(float(72).div(dirY), 600);
      const cloudOn = step(0.025, dirWorld.y)
        .mul(step(tStart, tEnd))
        .mul(step(0.001, float(sky.density)));
      const stepLength = tEnd.sub(tStart).div(max(float(sky.steps), 1));
      const drift = timeUniform.mul(sky.speed);
      const threshold = float(1).sub(sky.coverage);
      const cloudColor = vec3(sky.cloudColor[0], sky.cloudColor[1], sky.cloudColor[2]);
      const skySunColor = vec3(sky.sunColor[0], sky.sunColor[1], sky.sunColor[2]);
      const loopEnd = Math.min(24, Math.max(1, Math.ceil(sky.steps)));
      Loop({ start: int(0), end: int(loopEnd), type: "int", condition: "<" }, ({ i }: any) => {
        const fi = float(i);
        const sampleOn = step(fi.add(0.5), float(sky.steps));
        const travel = tStart.add(stepLength.mul(fi.add(0.5)));
        const pos = cameraPositionUniform.add(dirWorld.mul(travel));
        const samplePos = pos.mul(0.035).add(vec3(drift.mul(0.35), 0, drift.mul(0.15)));
        const n = valueNoise(samplePos).mul(0.65).add(valueNoise(samplePos.mul(2.1).add(13.7)).mul(0.35));
        const localDensity = smoothstep(threshold, threshold.add(0.25), n).mul(sky.density).mul(1.8);
        const alpha = float(1)
          .sub(exp(localDensity.mul(stepLength).mul(0.02).mul(sampleOn).mul(-1)))
          .mul(sampleOn)
          .mul(cloudOn);
        const lightSample = valueNoise(samplePos.add(sunDir.mul(0.6)));
        const sunFactor = pow(max(dot(dirWorld, sunDir), 0), 2);
        const lit = cloudColor
          .mul(float(0.55).add(lightSample.mul(0.45)))
          .add(skySunColor.mul(sunFactor).mul(0.35));
        cloudScatter.addAssign(transmittance.mul(alpha).mul(lit));
        transmittance.mulAssign(float(1).sub(alpha));
      });
      const skyFinal = skyColor.mul(transmittance).add(cloudScatter).mul(sky.intensity);
      return vec4(mix(base.rgb, skyFinal, skyMask), base.a);
    });
    root = skyFn();
  }

  if (settings.ao) {
    const aoInput = convert(root);
    const aoNode: any = modules.ao(sceneDepth, null, camera);
    aoNode.radius.value = Math.max(0.05, settings.ao.radius * 8);
    aoNode.scale.value = Math.max(0.01, settings.ao.intensity);
    disposables.push(aoNode);
    const aoTexture = aoNode.getTextureNode();
    root = Fn(() => {
      const uvNode = uv();
      const colorSample = aoInput.sample(uvNode);
      const aoSample = aoTexture.sample(uvNode);
      return vec4(colorSample.rgb.mul(aoSample.rgb), colorSample.a);
    })();
  }

  if (settings.dof) {
    const dof = settings.dof;
    const dofInput = convert(root);
    const bokehUniform = uniform(0.01 * logicalWidth * pixelRatio);
    resizeUpdaters.push(() => {
      bokehUniform.value = 0.01 * logicalWidth * pixelRatio;
    });
    const dofNode: any = modules.dof(
      dofInput,
      scenePass.getViewZNode(),
      Math.max(0.01, dof.focusDistance),
      Math.max(0.01, dof.focalLength),
      bokehUniform,
    );
    disposables.push(dofNode);
    // DepthOfFieldNode's texture node does not reference the node itself, so keep the node in the graph to run updateBefore.
    root = dofNode;
  }

  if (settings.bloom && settings.bloom.strength > 0) {
    const bloomSettings = settings.bloom;
    const bloomInput = convert(root);
    const bloomNode: any = modules.bloom(
      bloomInput,
      bloomSettings.strength,
      bloomSettings.radius,
      bloomSettings.threshold,
    );
    disposables.push(bloomNode);
    const bloomTexture = bloomNode.getTextureNode();
    root = Fn(() => {
      const uvNode = uv();
      const base = bloomInput.sample(uvNode);
      const bloomSample = bloomTexture.sample(uvNode);
      return vec4(base.rgb.add(bloomSample.rgb), base.a);
    })();
  }

  if (settings.halation) {
    const halation = settings.halation;
    const halationInput = convert(root);
    const aspectUniform = uniform(logicalWidth / logicalHeight);
    resizeUpdaters.push(() => {
      aspectUniform.value = logicalWidth / logicalHeight;
    });
    const halationFn = Fn(() => {
      const uvNode = uv();
      const base = halationInput.sample(uvNode);
      const safeAspect = max(aspectUniform, 0.001);
      const safeRadius = Math.max(halation.radius, 0.0001);
      const halo = vec3(0).toVar();
      const tint = vec3(halation.tint[0], halation.tint[1], halation.tint[2]);
      Loop({ start: int(1), end: int(17), type: "int", condition: "<" }, ({ i }: any) => {
        const fi = float(i);
        const angle = fi.mul(2.399963);
        const dist = fi.div(16).sqrt().mul(halation.radius);
        const offset = vec2(cos(angle).div(safeAspect), sin(angle)).mul(dist);
        const sampleColor = halationInput
          .sample(clamp(uvNode.add(offset), vec2(0.001), vec2(0.999)))
          .rgb.toVar();
        const bright = smoothstep(halation.threshold, halation.threshold * 1.6, luma(sampleColor));
        const weight = float(1).sub(float(0.45).mul(dist.div(safeRadius)));
        halo.addAssign(sampleColor.mul(bright).mul(weight));
      });
      halo.divAssign(16);
      const bleed = halo.mul(tint).mul(halation.strength).mul(1.9);
      return vec4(base.rgb.add(bleed), base.a);
    });
    root = halationFn();
  }

  if (settings.anamorphic) {
    const anamorphic = settings.anamorphic;
    const anamorphicInput = convert(root);
    const anamorphicFn = Fn(() => {
      const uvNode = uv();
      const base = anamorphicInput.sample(uvNode);
      const tint = vec3(anamorphic.tint[0], anamorphic.tint[1], anamorphic.tint[2]);
      const streak = vec3(0).toVar();
      const norm = float(0).toVar();
      const minUv = vec2(0.001);
      const maxUv = vec2(0.999);
      Loop({ start: int(1), end: int(25), type: "int", condition: "<" }, ({ i }: any) => {
        const t = float(i).div(24);
        const w = exp(t.mul(t).mul(-4.5));
        const offset = vec2(anamorphic.stretch, 0).mul(t);
        const leftSample = anamorphicInput.sample(clamp(uvNode.sub(offset), minUv, maxUv)).rgb.toVar();
        const rightSample = anamorphicInput.sample(clamp(uvNode.add(offset), minUv, maxUv)).rgb.toVar();
        const leftWeight = smoothstep(anamorphic.threshold, anamorphic.threshold * 1.8, luma(leftSample));
        const rightWeight = smoothstep(anamorphic.threshold, anamorphic.threshold * 1.8, luma(rightSample));
        streak.addAssign(leftSample.mul(leftWeight).add(rightSample.mul(rightWeight)).mul(w));
        norm.addAssign(w.mul(2));
      });
      const normalized = streak.div(max(norm, 0.0001));
      const flare = normalized.mul(tint).mul(anamorphic.strength).mul(2.8);
      return vec4(base.rgb.add(flare), base.a);
    });
    root = anamorphicFn();
  }

  if (settings.grade || settings.lut) {
    const gradeInput = convert(root);
    const grade = settings.grade;
    let gradeParams: {
      saturation: number;
      contrast: number;
      temperature: number;
      shadowTint: [number, number, number];
      highlightTint: [number, number, number];
    } | null = null;
    if (grade) {
      const params = GRADE_PRESET_PARAMS[grade.preset];
      const mixAmount = clampNumber(grade.intensity, 0, 2);
      gradeParams = {
        saturation: 1 + (params.saturation - 1) * mixAmount,
        contrast: 1 + (params.contrast - 1) * mixAmount,
        temperature: params.temperature * mixAmount,
        shadowTint: [
          params.shadowTint[0] * mixAmount,
          params.shadowTint[1] * mixAmount,
          params.shadowTint[2] * mixAmount,
        ],
        highlightTint: [
          params.highlightTint[0] * mixAmount,
          params.highlightTint[1] * mixAmount,
          params.highlightTint[2] * mixAmount,
        ],
      };
    }
    let lutTextureNode: any = null;
    let lutSize = COLOR_LUT_SIZE;
    let lutIntensity = 1;
    if (settings.lut) {
      const customLut = settings.lut.custom;
      const presetLut = settings.lut.preset ?? "bleach-bypass";
      const lutData = customLut
        ? { size: customLut.size, data: buildColorLutAtlasFromValues(customLut.size, customLut.values) }
        : buildColorLutData(presetLut);
      const lutTexture = new THREE.DataTexture(
        lutData.data,
        lutData.size,
        lutData.size * lutData.size,
        THREE.RGBAFormat,
        THREE.UnsignedByteType,
      );
      lutTexture.name = `Gloaming.Lut.${customLut ? "custom" : presetLut}`;
      lutTexture.minFilter = THREE.LinearFilter;
      lutTexture.magFilter = THREE.LinearFilter;
      lutTexture.wrapS = THREE.ClampToEdgeWrapping;
      lutTexture.wrapT = THREE.ClampToEdgeWrapping;
      lutTexture.generateMipmaps = false;
      lutTexture.flipY = false;
      lutTexture.needsUpdate = true;
      ownedTextures.push(lutTexture);
      lutTextureNode = texture(lutTexture);
      lutSize = lutData.size;
      lutIntensity = settings.lut.intensity;
    }
    const colorFn = Fn(() => {
      const uvNode = uv();
      const inputSample = gradeInput.sample(uvNode);
      let color = max(inputSample.rgb, vec3(0)).toVar();
      if (gradeParams) {
        const l = luma(color);
        let graded = mix(vec3(l), color, gradeParams.saturation);
        graded = graded.sub(0.18).mul(gradeParams.contrast).add(0.18);
        graded = vec3(
          graded.x.mul(1 + gradeParams.temperature * 0.35),
          graded.y,
          graded.z.mul(1 - gradeParams.temperature * 0.35),
        );
        graded = graded.add(
          vec3(gradeParams.shadowTint[0], gradeParams.shadowTint[1], gradeParams.shadowTint[2]).mul(
            float(1).sub(smoothstep(0, 0.4, l)),
          ),
        );
        graded = graded.add(
          vec3(gradeParams.highlightTint[0], gradeParams.highlightTint[1], gradeParams.highlightTint[2]).mul(
            smoothstep(0.45, 1, l),
          ),
        );
        color = max(graded, vec3(0)).toVar();
      }
      if (lutTextureNode) {
        const peak = max(max(color.x, color.y), color.z);
        const normalized = clamp(color.div(max(peak, 1)), vec3(0), vec3(1));
        const scale = float(lutSize - 1);
        const height = float(lutSize * lutSize);
        const blue = normalized.z.mul(scale);
        const slice0 = floor(blue);
        const slice1 = min(slice0.add(1), scale);
        const blend = blue.sub(slice0);
        const r = normalized.x.mul(scale);
        const g = normalized.y.mul(scale);
        const u = r.add(0.5).div(lutSize);
        const v0 = slice0.mul(lutSize).add(g).add(0.5).div(height);
        const v1 = slice1.mul(lutSize).add(g).add(0.5).div(height);
        const a = lutTextureNode.sample(vec2(u, v0)).rgb;
        const b = lutTextureNode.sample(vec2(u, v1)).rgb;
        const mapped = mix(a, b, blend).mul(max(peak, 1));
        color = mix(color, mapped, clampNumber(lutIntensity, 0, 2)).toVar();
      }
      return vec4(color, inputSample.a);
    });
    root = colorFn();
  }

  if (settings.volumetric) {
    const volumetric = settings.volumetric;
    const volumetricInput = convert(root);
    const aspectUniform = uniform(logicalWidth / logicalHeight);
    resizeUpdaters.push(() => {
      aspectUniform.value = logicalWidth / logicalHeight;
    });
    const samples = Math.max(1, volumetric.samples);
    const volumetricFn = Fn(() => {
      const uvNode = uv();
      const base = volumetricInput.sample(uvNode).rgb;
      const aspectScale = vec2(aspectUniform, 1);
      const center = vec2(volumetric.center[0], volumetric.center[1]);
      const delta = center.mul(aspectScale).sub(uvNode.mul(aspectScale)).div(max(float(samples), 1)).mul(0.92);
      const sampleUv = uvNode.toVar();
      const weight = float(1).toVar();
      const accum = vec3(0).toVar();
      const loopEnd = Math.min(48, Math.max(1, Math.ceil(samples)));
      Loop({ start: int(0), end: int(loopEnd), type: "int", condition: "<" }, ({ i }: any) => {
        const sampleOn = step(float(i).add(0.5), float(samples));
        sampleUv.addAssign(delta.div(aspectScale).mul(sampleOn));
        const sampleColor = volumetricInput.sample(sampleUv).rgb.toVar();
        const brightness = max(max(sampleColor.x, sampleColor.y), sampleColor.z);
        const contribution = smoothstep(volumetric.threshold, volumetric.threshold + 0.45, brightness);
        accum.addAssign(sampleColor.mul(contribution).mul(weight).mul(sampleOn));
        weight.mulAssign(mix(1, volumetric.decay, sampleOn));
      });
      const scaled = accum.div(max(float(samples), 1));
      const edgeFade = smoothstep(
        0,
        0.08,
        min(min(uvNode.x, float(1).sub(uvNode.x)), min(uvNode.y, float(1).sub(uvNode.y))),
      );
      return vec4(base.add(scaled.mul(volumetric.intensity).mul(1.2).mul(edgeFade)), 1);
    });
    root = volumetricFn();
  }

  if (settings.lens) {
    const lens = settings.lens;
    const lensInput = convert(root);
    const aspectUniform = uniform(logicalWidth / logicalHeight);
    resizeUpdaters.push(() => {
      aspectUniform.value = logicalWidth / logicalHeight;
    });
    const lensFn = Fn(() => {
      const uvNode = uv();
      const center = vec2(lens.center[0], lens.center[1]);
      const delta = uvNode.sub(center);
      const aspectDelta = delta.mul(vec2(aspectUniform, 1));
      const maxRadiusSq = float(0.25).mul(aspectUniform).mul(aspectUniform).add(0.25);
      const r2 = clamp(dot(aspectDelta, aspectDelta).div(max(0.0001, maxRadiusSq)), 0, 1);
      const scale = float(1).sub(float(lens.distortion).mul(0.6).mul(float(1).sub(r2)));
      const minUv = vec2(0.001);
      const maxUv = vec2(0.999);
      const baseUv = clamp(center.add(delta.mul(scale)), minUv, maxUv);
      const redUv = clamp(center.add(delta.mul(scale.add(float(lens.chromatic).mul(r2)))), minUv, maxUv);
      const blueUv = clamp(center.add(delta.mul(scale.sub(float(lens.chromatic).mul(r2)))), minUv, maxUv);
      return vec4(
        lensInput.sample(redUv).r,
        lensInput.sample(baseUv).g,
        lensInput.sample(blueUv).b,
        1,
      );
    });
    root = lensFn();
  }

  let motionUpdate: (() => void) | null = null;
  if (settings.motionBlur) {
    const motionBlur = settings.motionBlur;
    const motionInput = convert(root);
    const velocityUniform = uniform(new THREE.Vector2(0, 0));
    const zoomUniform = uniform(0);
    const rotationUniform = uniform(0);
    const depthParallax = motionBlur.depthParallax ?? 0;
    const hasParallax = depthParallax > 0.001 && camera instanceof THREE.PerspectiveCamera && camera.far > camera.near;
    let previousSample: CameraMotionSample | null = null;
    const motionFn = Fn(() => {
      const uvNode = uv();
      const baseColor = motionInput.sample(uvNode);
      const centered = uvNode.sub(0.5);
      const swirl = vec2(centered.y.mul(-1), centered.x).mul(rotationUniform);
      let depthScale: any = float(1);
      if (hasParallax) {
        const linearize = (depthValue: any) =>
          cameraNearUniform
            .mul(cameraFarUniform)
            .div(max(cameraFarUniform.add(depthValue.mul(cameraNearUniform.sub(cameraFarUniform))), 0.0001));
        const focusDepth = linearize(sceneDepth.sample(vec2(0.5, 0.5)).r);
        const pixelDepth = linearize(sceneDepth.sample(uvNode).r);
        const ratio = clamp(focusDepth.div(max(pixelDepth, 0.0001)), 0.15, 4);
        depthScale = mix(1, ratio, depthParallax);
      }
      const offset = velocityUniform.add(swirl).add(centered.mul(zoomUniform)).mul(depthScale);
      const accum = vec3(0).toVar();
      const weight = float(0).toVar();
      const sampleCount = motionBlur.samples;
      const loopEnd = Math.min(24, Math.max(1, Math.ceil(sampleCount)));
      Loop({ start: int(0), end: int(loopEnd), type: "int", condition: "<" }, ({ i }: any) => {
        const fi = float(i);
        const on = step(fi.add(0.5), float(sampleCount));
        const t = fi.add(0.5).div(max(float(sampleCount), 1)).sub(0.5);
        const sampleUv = clamp(uvNode.add(offset.mul(t).mul(on)), vec2(0.001), vec2(0.999));
        accum.addAssign(motionInput.sample(sampleUv).rgb.mul(on));
        weight.addAssign(on);
      });
      return vec4(accum.div(max(weight, 1)), baseColor.a);
    });
    root = motionFn();
    motionUpdate = () => {
      let vx = 0;
      let vy = 0;
      let zoom = 0;
      let rotation = 0;
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.updateMatrixWorld();
        cameraNearUniform.value = camera.near;
        cameraFarUniform.value = camera.far;
        const position = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
        const quaternion = new THREE.Quaternion();
        camera.getWorldQuaternion(quaternion);
        const sample: CameraMotionSample = {
          position: [position.x, position.y, position.z],
          quaternion: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
          fov: camera.fov,
          aspect: camera.aspect > 0 ? camera.aspect : logicalWidth / Math.max(1, logicalHeight),
        };
        if (previousSample) {
          const motion = computeCameraMotionVector(previousSample, sample, motionBlur.maxBlur);
          vx = motion.velocity[0] * motionBlur.strength;
          vy = motion.velocity[1] * motionBlur.strength;
          zoom = motion.zoom * motionBlur.strength;
          rotation = motion.rotation * motionBlur.strength;
        }
        previousSample = sample;
      }
      velocityUniform.value.set(vx, vy);
      zoomUniform.value = zoom;
      rotationUniform.value = rotation;
    };
  }

  if (settings.vignette > 0 || settings.grain > 0 || settings.matte) {
    const postInput = convert(root);
    const matte = settings.matte;
    const matteViewAspectUniform = uniform(logicalWidth / logicalHeight);
    resizeUpdaters.push(() => {
      matteViewAspectUniform.value = logicalWidth / logicalHeight;
    });
    const vignette = settings.vignette;
    const grain = settings.grain;
    const finishFn = Fn(() => {
      const uvNode = uv();
      let color: any = postInput.sample(uvNode).toVar();
      if (vignette > 0 || grain > 0) {
        const dist = tsl.length(uvNode.sub(0.5));
        const vignetteFactor = float(1).sub(smoothstep(0.35, 0.85, dist));
        const rgb = color.rgb.mul(mix(1, vignetteFactor, clampNumber(vignette, 0, 1)));
        const noise = fract(
          sin(dot(uvNode.mul(vec2(1920, 1080)), vec2(12.9898, 78.233)).add(timeUniform)).mul(43758.5453),
        ).sub(0.5);
        color = vec4(rgb.add(noise.mul(grain)), color.a);
      }
      if (matte) {
        const safeView = max(matteViewAspectUniform, 0.001);
        const safeTarget = max(float(matte.aspect), 0.001);
        const feather = Math.max(matte.feather, 0.0001);
        const halfHeight = float(0.5).mul(safeView).div(safeTarget);
        const loH = float(0.5).sub(halfHeight);
        const hiH = float(0.5).add(halfHeight);
        const vertical = smoothstep(loH.sub(feather), loH.add(feather), uvNode.y).mul(
          float(1).sub(smoothstep(hiH.sub(feather), hiH.add(feather), uvNode.y)),
        );
        const halfWidth = float(0.5).mul(safeTarget).div(safeView);
        const loW = float(0.5).sub(halfWidth);
        const hiW = float(0.5).add(halfWidth);
        const horizontal = smoothstep(loW.sub(feather), loW.add(feather), uvNode.x).mul(
          float(1).sub(smoothstep(hiW.sub(feather), hiW.add(feather), uvNode.x)),
        );
        const inside = select(safeTarget.greaterThanEqual(safeView), vertical, horizontal);
        const barMix = clamp(float(matte.opacity).mul(float(1).sub(inside)), 0, 1);
        color = vec4(color.rgb.mul(float(1).sub(barMix)), color.a);
      }
      return color;
    });
    root = finishFn();
  }

  if (settings.smaa) {
    const smaaNode: any = modules.smaa(root);
    disposables.push(smaaNode);
    root = smaaNode.getTextureNode();
  }

  const postProcessing = new webgpu.PostProcessing(renderer);
  postProcessing.outputColorTransform = true;
  postProcessing.outputNode = root;

  return {
    render(deltaSeconds: number) {
      elapsed += deltaSeconds;
      timeUniform.value = elapsed;
      camera.updateMatrixWorld();
      inverseProjectionUniform.value.copy(camera.projectionMatrixInverse);
      cameraWorldUniform.value.copy(camera.matrixWorld);
      cameraPositionUniform.value.setFromMatrixPosition(camera.matrixWorld);
      if (camera instanceof THREE.PerspectiveCamera) {
        cameraNearUniform.value = camera.near;
        cameraFarUniform.value = camera.far;
      }
      motionUpdate?.();
      postProcessing.render();
    },
    setSize(nextWidth: number, nextHeight: number) {
      logicalWidth = Math.max(1, nextWidth);
      logicalHeight = Math.max(1, nextHeight);
      for (const update of resizeUpdaters) update();
    },
    setPixelRatio(nextRatio: number) {
      pixelRatio = Math.max(0.1, nextRatio);
      for (const update of resizeUpdaters) update();
    },
    dispose() {
      for (const item of disposables) item.dispose?.();
      disposables.length = 0;
      for (const rttNode of rttNodes) {
        rttNode._quadMesh?.material?.dispose?.();
        rttNode.renderTarget?.dispose?.();
      }
      rttNodes.length = 0;
      scenePass.dispose?.();
      for (const ownedTexture of ownedTextures) ownedTexture.dispose();
      ownedTextures.length = 0;
      postProcessing.dispose?.();
    },
  };
}

export async function createExperience(options: CreateExperienceOptions): Promise<Experience> {
  const firstFrameStarted = performance.now();
  if (!options.container) throw new RuntimeError("GLR1003", "A container element is required.");
  const quality = options.quality ?? "high";
  const settings = qualitySettings(quality);
  const dpr = () => Math.min(window.devicePixelRatio || 1, qualitySettings(quality).maxDpr);
  const backendResult = await selectRenderer(createDefaultBackendFactories(), settings, options.backend ?? "auto");
  const renderer = backendResult.renderer;
  const webgpuPost = backendResult.backend === "webgpu" ? await loadWebGPUPostModules() : null;

  const scene = new THREE.Scene();
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = settings.shadows;
    renderer.shadowMap.type = settings.shadowType;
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
  const postState: { pipeline: PostPipeline | null } = { pipeline: null };
  let currentQuality: QualityTier = quality;
  let camera: THREE.Camera;

  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(options.sceneUrl);
    const environment = readEnvironment(gltf.scene);
    const activeEnvironment: EnvironmentSettings = {
      ...environment,
      ...(environment.post ? { post: { ...environment.post } } : {}),
    };
    const animation = new AnimationController(gltf.scene, gltf.animations);
    renderer.toneMapping = environment.toneMapping ?? THREE.LinearToneMapping;
    renderer.toneMappingExposure = environment.exposure ?? 1;
    const environmentTexture = await createEnvironmentTexture(renderer, environment, options.resolveAssetUrl);
    if (environmentTexture) {
      scene.environment = environmentTexture;
      scene.environmentIntensity = environment.environmentIntensity ?? 1;
      scene.environmentRotation.y = environment.rotationY ?? 0;
    }
    await applyMaterialExtensions(gltf.scene, options.resolveAssetUrl);
    scene.background = new THREE.Color().setRGB(...environment.backgroundColor, THREE.LinearSRGBColorSpace);
    scene.add(gltf.scene);
    if (environment.ambientIntensity > 0) {
      const ambient = new THREE.AmbientLight(
        new THREE.Color().setRGB(...environment.ambientColor, THREE.LinearSRGBColorSpace),
        environment.ambientIntensity,
      );
      ambient.userData.gloamingLighting = true;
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
    applyShadows(scene, settings);
    const textureBytes = estimateTextureBytes(scene);
    let firstFrameMs = 0;

    if (options.controls) {
      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.target.set(0, 1.1, 0);
      controls.update();
    }

    const viewport = createViewportController({
      scene,
      camera,
      renderer,
      controls,
      canvas,
      ...(options.onMeasure ? { onMeasure: options.onMeasure } : {}),
    });

    let gizmoMode: GizmoMode = "translate";
    let gizmoSpace: GizmoSpace = "world";
    let gizmoSnap: number | null = null;
    let playing = false;
    let paused = false;
    let transformControls: TransformControls | null = null;
    let transformListener: ((commit: TransformCommit) => void) | null = options.onTransformCommit ?? null;
    let dragSnapshot: {
      nodeId: string;
      position: THREE.Vector3;
      quaternion: THREE.Quaternion;
      scale: THREE.Vector3;
    } | null = null;
    let lookState: LookAngles | null = null;
    let lookPointerId: number | null = null;
    let lastLookX = 0;
    let lastLookY = 0;

    const selectionHelpers: Array<{ nodeId: string; helper: THREE.BoxHelper }> = [];
    const selectedIds = new Set<string>();
    const clearSelection = () => {
      for (const entry of selectionHelpers) {
        entry.helper.removeFromParent();
        entry.helper.geometry.dispose();
        entry.helper.material.dispose();
      }
      selectionHelpers.length = 0;
      selectedIds.clear();
    };
    const syncGizmoAttachment = () => {
      if (!transformControls) return;
      if (gizmoMode === "select" || playing || selectedIds.size !== 1) {
        transformControls.detach();
        return;
      }
      const [nodeId] = selectedIds;
      const object = nodeId ? selectableNodes.get(nodeId) : undefined;
      if (!object || !object.visible || object instanceof THREE.Camera) {
        transformControls.detach();
        return;
      }
      if (transformControls.object !== object) transformControls.attach(object);
    };
    if (options.gizmo) {
      transformControls = new TransformControls(camera, canvas);
      transformControls.setSpace(gizmoSpace);
      const initialSnap = resolveGizmoSnap(gizmoSnap);
      transformControls.setTranslationSnap(initialSnap.translation);
      transformControls.setRotationSnap(initialSnap.rotation);
      transformControls.setScaleSnap(initialSnap.scale);
      transformControls.detach();
      transformControls.addEventListener("mouseDown", () => {
        if (controls) controls.enabled = false;
        const object = transformControls?.object;
        const nodeId = object ? readGloamingId(object) : undefined;
        dragSnapshot =
          object && nodeId
            ? {
                nodeId,
                position: object.position.clone(),
                quaternion: object.quaternion.clone(),
                scale: object.scale.clone(),
              }
            : null;
      });
      transformControls.addEventListener("mouseUp", () => {
        if (controls) controls.enabled = !playing;
        const object = transformControls?.object;
        const snapshot = dragSnapshot;
        dragSnapshot = null;
        if (!object || !snapshot) return;
        const nodeId = readGloamingId(object);
        if (!nodeId) return;
        const moved =
          !object.position.equals(snapshot.position) ||
          !object.quaternion.equals(snapshot.quaternion) ||
          !object.scale.equals(snapshot.scale);
        if (!moved) return;
        transformListener?.({
          nodeId,
          translation: [object.position.x, object.position.y, object.position.z],
          rotation: [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w],
          scale: [object.scale.x, object.scale.y, object.scale.z],
        });
      });
      scene.add(transformControls.getHelper());
    }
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
      if (playing) return;
      if (viewport.measuring) return;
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
    const onLookDown = (event: PointerEvent) => {
      if (!playing || event.button !== 2) return;
      lookPointerId = event.pointerId;
      lastLookX = event.clientX;
      lastLookY = event.clientY;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort; look tracking still works without it.
      }
    };
    const onLookMove = (event: PointerEvent) => {
      if (!playing || lookPointerId !== event.pointerId || !lookState) return;
      const dx = event.movementX || event.clientX - lastLookX;
      const dy = event.movementY || event.clientY - lastLookY;
      lastLookX = event.clientX;
      lastLookY = event.clientY;
      lookState = applyLookDelta(lookState, dx, dy);
      applyLookAngles(camera, lookState);
    };
    const endLook = (event: PointerEvent) => {
      if (lookPointerId !== event.pointerId) return;
      lookPointerId = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const preventContextMenu = (event: Event) => {
      if (playing) event.preventDefault();
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerdown", onLookDown);
    canvas.addEventListener("pointermove", onLookMove);
    canvas.addEventListener("pointerup", endLook);
    canvas.addEventListener("pointercancel", endLook);
    canvas.addEventListener("contextmenu", preventContextMenu);

    const contextLost = (event: Event) => {
      event.preventDefault();
      const runtimeError = new RuntimeError("GLR1006", "WebGL context was lost.");
      options.onError?.(runtimeError);
    };
    canvas.addEventListener("webglcontextlost", contextLost);

    const rebuildPostPipeline = () => {
      postState.pipeline?.dispose();
      postState.pipeline = null;
      if (renderer instanceof THREE.WebGLRenderer) {
        postState.pipeline = createPostPipeline(renderer, scene, camera, activeEnvironment, currentQuality);
        renderer.info.autoReset = postState.pipeline === null;
        if (postState.pipeline) {
          postState.pipeline.setPixelRatio(dpr());
          postState.pipeline.setSize(options.container.clientWidth, options.container.clientHeight);
        }
      } else if (webgpuPost) {
        postState.pipeline = createWebGPUPostPipeline(renderer, webgpuPost, scene, camera, activeEnvironment, currentQuality);
        if (postState.pipeline) {
          postState.pipeline.setPixelRatio(dpr());
          postState.pipeline.setSize(options.container.clientWidth, options.container.clientHeight);
        }
      }
    };
    const resizeTo = (width: number, height: number, pixelRatio: number) => {
      const safeWidth = Math.max(1, width);
      const safeHeight = Math.max(1, height);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(safeWidth, safeHeight, false);
      postState.pipeline?.setPixelRatio(pixelRatio);
      postState.pipeline?.setSize(safeWidth, safeHeight);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = safeWidth / safeHeight;
        camera.updateProjectionMatrix();
      }
    };
    const resize = () => {
      resizeTo(options.container.clientWidth, options.container.clientHeight, dpr());
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(options.container);
    rebuildPostPipeline();

    let physicsPlayback: ScenePhysicsPlayback | null = null;
    let physicsBodyCount = 0;
    let physicsGeneration = 0;
    let physicsStarting: Promise<boolean> | null = null;
    const stopPhysics = () => {
      physicsGeneration += 1;
      physicsPlayback?.dispose();
      physicsPlayback = null;
      physicsBodyCount = 0;
    };
    const startPhysics = (): Promise<boolean> => {
      if (disposed) return Promise.resolve(false);
      if (physicsPlayback) return Promise.resolve(true);
      if (physicsStarting) return physicsStarting;
      const generation = physicsGeneration;
      physicsStarting = (async () => {
        try {
          const playback = await createScenePhysicsPlayback(scene);
          if (disposed || generation !== physicsGeneration) {
            playback?.dispose();
            return false;
          }
          if (!playback) return false;
          physicsPlayback = playback;
          physicsBodyCount = playback.bodyCount;
          return true;
        } finally {
          physicsStarting = null;
        }
      })();
      return physicsStarting;
    };
    const experiencePhysics: ExperiencePhysics = {
      get active() {
        return physicsPlayback !== null && !disposed;
      },
      get bodyCount() {
        return physicsBodyCount;
      },
      get stepIndex() {
        return physicsPlayback?.stepIndex ?? 0;
      },
      start: startPhysics,
      stop: stopPhysics,
      drainEvents() {
        return physicsPlayback?.drainEvents() ?? [];
      },
      castRay(origin, direction, maxDistance, layerMask) {
        return physicsPlayback?.castRay(origin, direction, maxDistance, layerMask) ?? null;
      },
      applyImpulse(nodeId, impulse) {
        return physicsPlayback?.applyImpulse(nodeId, impulse) ?? false;
      },
      setVelocity(nodeId, velocity) {
        return physicsPlayback?.setVelocity(nodeId, velocity) ?? false;
      },
      setAngularVelocity(nodeId, angularVelocity) {
        return physicsPlayback?.setAngularVelocity(nodeId, angularVelocity) ?? false;
      },
      applyTorque(nodeId, torque) {
        return physicsPlayback?.applyTorque(nodeId, torque) ?? false;
      },
      setGravity(gravity) {
        return physicsPlayback?.setGravity(gravity) ?? false;
      },
      moveKinematic(nodeId, position, rotation) {
        return physicsPlayback?.moveKinematic(nodeId, position, rotation) ?? false;
      },
      removeBody(nodeId) {
        return physicsPlayback?.removeBody(nodeId) ?? false;
      },
      addDistanceConstraint(nodeA, nodeB, worldPointA, worldPointB, minDistance, maxDistance, spring) {
        return physicsPlayback?.addDistanceConstraint(
          nodeA,
          nodeB,
          worldPointA,
          worldPointB,
          minDistance,
          maxDistance,
          spring,
        ) ?? null;
      },
      addPointConstraint(nodeA, nodeB, worldPointA, worldPointB) {
        return physicsPlayback?.addPointConstraint(nodeA, nodeB, worldPointA, worldPointB) ?? null;
      },
      addHingeConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) {
        return physicsPlayback?.addHingeConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) ?? null;
      },
      addSliderConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) {
        return physicsPlayback?.addSliderConstraint(nodeA, nodeB, worldPointA, worldPointB, axis, limits) ?? null;
      },
      addSixDofConstraint(nodeA, nodeB, worldPointA, worldPointB, options) {
        return physicsPlayback?.addSixDofConstraint(nodeA, nodeB, worldPointA, worldPointB, options) ?? null;
      },
      removeConstraint(constraintId) {
        return physicsPlayback?.removeConstraint(constraintId) ?? false;
      },
    };

    let lastTime = 0;
    const frameTimes: number[] = [];
    const renderFrame = (deltaSeconds: number) => {
      if (postState.pipeline) {
        if (renderer instanceof THREE.WebGLRenderer) renderer.info.reset();
        postState.pipeline.render(deltaSeconds);
      } else {
        renderer.render(scene, camera);
      }
    };
    const renderLoop = () => {
      if (disposed) return;
      const now = performance.now();
      if (lastTime > 0) {
        frameTimes.push(now - lastTime);
        if (frameTimes.length > 120) frameTimes.shift();
      }
      const deltaSeconds = lastTime > 0 ? (now - lastTime) / 1000 : 0;
      if (!paused) {
        animation.update(deltaSeconds);
        if (playing) physicsPlayback?.advance(deltaSeconds);
      }
      lastTime = now;
      if (!playing) controls?.update();
      for (const entry of selectionHelpers) entry.helper.update();
      renderFrame(deltaSeconds);
    };
    renderer.setAnimationLoop(renderLoop);

    const experience: Experience = {
      scene,
      get camera() {
        return camera;
      },
      animation,
      viewport,
      physics: experiencePhysics,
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
          animationTime: Math.round(animation.time * 100) / 100,
        };
      },
      setSelection(nodeIds) {
        if (disposed) return;
        clearSelection();
        for (const id of nodeIds) {
          const object = selectableNodes.get(id);
          if (!object) continue;
          selectedIds.add(id);
          const helper = new THREE.BoxHelper(object, 0xe8a34a);
          helper.material.depthTest = false;
          helper.material.transparent = true;
          helper.renderOrder = 999;
          helper.visible = object.visible;
          scene.add(helper);
          selectionHelpers.push({ nodeId: id, helper });
        }
        syncGizmoAttachment();
      },
      get gizmoMode() {
        return gizmoMode;
      },
      get gizmoSpace() {
        return gizmoSpace;
      },
      get gizmoSnap() {
        return gizmoSnap;
      },
      get playing() {
        return playing;
      },
      get paused() {
        return paused;
      },
      setGizmoMode(mode) {
        if (disposed) return gizmoMode;
        gizmoMode = normalizeGizmoMode(mode);
        if (transformControls) {
          if (gizmoMode === "select") {
            transformControls.detach();
          } else {
            transformControls.setMode(gizmoMode);
          }
        }
        syncGizmoAttachment();
        return gizmoMode;
      },
      setGizmoSpace(space) {
        gizmoSpace = normalizeGizmoSpace(space);
        transformControls?.setSpace(gizmoSpace);
        return gizmoSpace;
      },
      setGizmoSnap(snap) {
        gizmoSnap = normalizeGizmoSnap(snap);
        const resolved = resolveGizmoSnap(gizmoSnap);
        transformControls?.setTranslationSnap(resolved.translation);
        transformControls?.setRotationSnap(resolved.rotation);
        transformControls?.setScaleSnap(resolved.scale);
        return gizmoSnap;
      },
      setTransformListener(listener) {
        transformListener = listener;
      },
      setPlayMode(next) {
        if (disposed) return;
        if (next === playing) {
          if (next) paused = false;
          return;
        }
        playing = next;
        paused = false;
        if (playing) {
          transformControls?.detach();
          if (controls) controls.enabled = false;
          lookState = anglesFromCamera(camera);
          lookPointerId = null;
        } else {
          lookState = null;
          lookPointerId = null;
          if (controls) {
            controls.enabled = true;
            controls.update();
          }
          syncGizmoAttachment();
        }
      },
      setPaused(next) {
        if (disposed || !playing) return;
        paused = next;
      },
      setNodeVisibility(nodeId, visible) {
        if (disposed) return false;
        const object = selectableNodes.get(nodeId);
        if (!object) return false;
        object.visible = visible;
        for (const entry of selectionHelpers) {
          if (entry.nodeId === nodeId) entry.helper.visible = visible;
        }
        syncGizmoAttachment();
        return true;
      },
      isNodeVisible(nodeId) {
        return selectableNodes.get(nodeId)?.visible ?? false;
      },
      focusSelection() {
        if (disposed) return false;
        const box = new THREE.Box3();
        let hasBounds = false;
        for (const id of selectedIds) {
          const object = selectableNodes.get(id);
          if (!object) continue;
          box.expandByObject(object);
          hasBounds = true;
        }
        if (!hasBounds || box.isEmpty()) return false;
        const view = frameSelection(camera, box);
        camera.position.set(...view.position);
        const target = new THREE.Vector3(...view.target);
        if (controls) {
          controls.target.copy(target);
          controls.update();
        } else {
          camera.lookAt(target);
        }
        return true;
      },
      getCameraPose() {
        const position: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
        let target: [number, number, number];
        if (controls) {
          target = [controls.target.x, controls.target.y, controls.target.z];
        } else {
          const direction = new THREE.Vector3();
          camera.getWorldDirection(direction);
          target = [
            camera.position.x + direction.x * 4,
            camera.position.y + direction.y * 4,
            camera.position.z + direction.z * 4,
          ];
        }
        const pose: CameraPose = { position, target };
        if (camera instanceof THREE.PerspectiveCamera) pose.fov = camera.fov;
        return pose;
      },
      setCameraPose(next) {
        if (disposed) return false;
        let pose: CameraPose;
        try {
          pose = validateCameraPose(next, "cameraPose");
        } catch {
          return false;
        }
        camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
        const target = new THREE.Vector3(pose.target[0], pose.target[1], pose.target[2]);
        if (controls) {
          controls.target.copy(target);
          controls.update();
        } else {
          camera.lookAt(target);
        }
        if (pose.fov !== undefined && camera instanceof THREE.PerspectiveCamera) {
          camera.fov = pose.fov;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        return true;
      },
      captureFrame(options?: CaptureFrameOptions) {
        if (disposed) return null;
        const width = options?.width;
        const height = options?.height;
        const sized = width !== undefined || height !== undefined;
        if (sized) {
          const validWidth = typeof width === "number" && Number.isInteger(width) && width >= 16 && width <= 4096;
          const validHeight = typeof height === "number" && Number.isInteger(height) && height >= 16 && height <= 4096;
          if (!validWidth || !validHeight) return null;
        }
        try {
          if (sized) resizeTo(width as number, height as number, 1);
          // Render synchronously so the drawing buffer is still valid for toDataURL in the same task.
          renderFrame(0);
          return renderer.domElement.toDataURL("image/png");
        } catch {
          return null;
        } finally {
          if (sized) {
            resize();
            renderFrame(0);
          }
        }
      },
      setQuality(next: QualityTier) {
        if (disposed) return;
        qualitySettings(next);
        currentQuality = next;
        const nextSettings = qualitySettings(next);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, nextSettings.maxDpr));
        if (renderer.shadowMap) {
          const typeChanged = renderer.shadowMap.type !== nextSettings.shadowType;
          renderer.shadowMap.enabled = nextSettings.shadows;
          renderer.shadowMap.type = nextSettings.shadowType;
          if (typeChanged) {
            renderer.shadowMap.needsUpdate = true;
            scene.traverse((object) => {
              if (!(object instanceof THREE.Mesh)) return;
              const materials = Array.isArray(object.material) ? object.material : [object.material];
              for (const material of materials) material.needsUpdate = true;
            });
          }
        }
        applyShadows(scene, nextSettings);
        rebuildPostPipeline();
        resize();
      },
      setPostSettings(post) {
        if (disposed) return false;
        if (!(renderer instanceof THREE.WebGLRenderer) && !webgpuPost) return false;
        if (post === null) {
          delete activeEnvironment.post;
        } else {
          const normalized = readPostSettings(post);
          if (normalized) activeEnvironment.post = normalized;
          else delete activeEnvironment.post;
        }
        rebuildPostPipeline();
        return true;
      },
      getPostSettings() {
        return activeEnvironment.post ?? null;
      },
      getExposure() {
        return renderer.toneMappingExposure;
      },
      setExposure(exposure) {
        if (disposed || !Number.isFinite(exposure) || exposure <= 0 || exposure > 10) return false;
        renderer.toneMappingExposure = exposure;
        activeEnvironment.exposure = exposure;
        return true;
      },
      applyLighting(update) {
        if (disposed) return;
        applyLightingToScene(scene, update);
        renderer.toneMapping = readToneMapping(update.environment.toneMapping);
        renderer.toneMappingExposure = update.environment.exposure ?? 1;
        activeEnvironment.exposure = renderer.toneMappingExposure;
        if (update.environment.environmentIntensity !== undefined) {
          scene.environmentIntensity = update.environment.environmentIntensity;
        }
        if (update.environment.rotationY !== undefined) scene.environmentRotation.y = update.environment.rotationY;
        if (shouldUseImageBasedLighting(update.environment) && renderer instanceof THREE.WebGLRenderer) {
          const generator = new THREE.PMREMGenerator(renderer);
          const texture = generator.fromScene(new RoomEnvironment(), 0.04).texture;
          if (scene.environment && scene.environment !== texture) scene.environment.dispose();
          scene.environment = texture;
          generator.dispose();
        }
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        physicsGeneration += 1;
        physicsPlayback?.dispose();
        physicsPlayback = null;
        physicsBodyCount = 0;
        viewport.dispose();
        renderer.setAnimationLoop(null);
        resizeObserver?.disconnect();
        resizeObserver = null;
        controls?.dispose();
        controls = null;
        if (transformControls) {
          transformControls.detach();
          transformControls.dispose();
          transformControls.getHelper().removeFromParent();
          transformControls = null;
        }
        clearSelection();
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointerdown", onLookDown);
        canvas.removeEventListener("pointermove", onLookMove);
        canvas.removeEventListener("pointerup", endLook);
        canvas.removeEventListener("pointercancel", endLook);
        canvas.removeEventListener("contextmenu", preventContextMenu);
        canvas.removeEventListener("webglcontextlost", contextLost);
        postState.pipeline?.dispose();
        postState.pipeline = null;
        if (renderer instanceof THREE.WebGLRenderer) renderer.info.autoReset = true;
        disposeScene(scene);
        renderer.dispose();
        canvas.remove();
      },
    };

    if (options.physics) await startPhysics();

    renderFrame(0);
    firstFrameMs = performance.now() - firstFrameStarted;
    options.onReady?.(experience);
    return experience;
  } catch (error) {
    disposed = true;
    resizeObserver?.disconnect();
    controls?.dispose();
    postState.pipeline?.dispose();
    postState.pipeline = null;
    if (renderer instanceof THREE.WebGLRenderer) renderer.info.autoReset = true;
    canvas.remove();
    renderer.dispose();
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError("GLR1002", `Scene '${options.sceneUrl}' could not be loaded.`, error);
  }
}

async function createEnvironmentTexture(
  renderer: ExperienceRenderer,
  environment: EnvironmentSettings,
  resolveAssetUrl?: AssetUrlResolver,
): Promise<THREE.Texture | null> {
  if (!(renderer instanceof THREE.WebGLRenderer)) return null;
  const useRoomFallback = shouldUseImageBasedLighting(environment);
  const hdriUrl = environment.hdri && resolveAssetUrl ? resolveAssetUrl(environment.hdri) : undefined;
  if (!hdriUrl && !useRoomFallback) return null;
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    if (hdriUrl) {
      try {
        const equirect = await new RGBELoader().loadAsync(hdriUrl);
        const target = generator.fromEquirectangular(equirect);
        equirect.dispose();
        return target.texture;
      } catch {
        return useRoomFallback ? generator.fromScene(new RoomEnvironment(), 0.04).texture : null;
      }
    }
    return useRoomFallback ? generator.fromScene(new RoomEnvironment(), 0.04).texture : null;
  } finally {
    generator.dispose();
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

/** Applies shadow casting/receiving, quality-tier map size and PCSS radius to a runtime scene graph. */
export function applyShadows(root: THREE.Object3D, settings: Pick<ResolvedQualitySettings, "shadows" | "shadowMapSize" | "shadowRadius">): void {
  const enabled = settings.shadows;
  root.traverse((object) => {
    if (object instanceof THREE.Light) {
      object.castShadow = enabled && (object instanceof THREE.DirectionalLight || object instanceof THREE.SpotLight);
      if (object.shadow) {
        if (object.castShadow) {
          const changed = object.shadow.mapSize.x !== settings.shadowMapSize || object.shadow.mapSize.y !== settings.shadowMapSize;
          object.shadow.mapSize.set(settings.shadowMapSize, settings.shadowMapSize);
          object.shadow.radius = settings.shadowRadius;
          if (changed && object.shadow.map) {
            object.shadow.map.dispose();
            object.shadow.map = null;
          }
        } else {
          object.shadow.radius = 0;
          object.shadow.map?.dispose();
          object.shadow.map = null;
        }
      }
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

export * from "./viewport.js";
export * from "./gizmo.js";
export * from "./play.js";
export * from "./camera-timeline.js";
export * from "./walk-collision.js";
export * from "./key-bindings.js";
export * from "three";