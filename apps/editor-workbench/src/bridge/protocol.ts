// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export const WORKBENCH_PROTOCOL_VERSION = 1;
export const WORKBENCH_SOURCE = "gloaming-workbench";
export const VIEWER_SOURCE = "gloaming-viewer";

export type NodeKind = "group" | "mesh" | "light" | "camera" | "anchor";
export type GeometryKind = "box" | "plane" | "sphere" | "external";
export type LightKind = "directional" | "point" | "spot";
export type CameraKind = "perspective" | "orthographic";
export type AlphaMode = "opaque" | "mask" | "blend";
export type ToneMappingKind = "linear" | "aces" | "agx" | "reinhard";
export type PhysicsMotionKind = "static" | "dynamic" | "kinematic";
export type PhysicsBodyShape = "box" | "sphere" | "plane" | "convex" | "trimesh";
export type GizmoMode = "select" | "translate" | "rotate" | "scale";
export type GizmoSpace = "local" | "world";

export interface WorkbenchError {
  code: string;
  message: string;
}

export interface HelloResult {
  protocolVersion: number;
  host: string;
  capabilities: string[];
}

export interface WorkbenchTreeNode {
  id: string;
  name: string;
  kind: NodeKind;
  opaque: boolean;
  children: WorkbenchTreeNode[];
}

export interface MaterialTexturesDto {
  baseColor: string | null;
  normal: string | null;
  metallicRoughness: string | null;
  occlusion: string | null;
  emissive: string | null;
}

export interface MaterialDto {
  id: string;
  name: string;
  baseColor: number[];
  metallic: number;
  roughness: number;
  emissive: number[];
  doubleSided: boolean;
  alphaMode: AlphaMode;
  alphaCutoff: number | null;
  emissiveStrength: number;
  clearcoat: number;
  clearcoatRoughness: number;
  textures: MaterialTexturesDto | null;
}

export interface GeometryDto {
  kind: GeometryKind;
  size: number[] | null;
  radius: number | null;
  segments: number | null;
  assetId: string | null;
  uri: string | null;
  node: string | null;
}

export interface LightDto {
  kind: LightKind;
  color: number[];
  intensity: number;
  range: number | null;
  innerConeAngle: number | null;
  outerConeAngle: number | null;
}

export interface CameraDto {
  kind: CameraKind;
  aspectRatio: number | null;
  yfov: number | null;
  znear: number | null;
  zfar: number | null;
  xmag: number | null;
  ymag: number | null;
}

export interface PhysicsBodyDto {
  motion: PhysicsMotionKind;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  collisionLayer: number;
  trigger: boolean;
  shape?: PhysicsBodyShape | null;
  params?: number[] | null;
  points?: number[] | null;
  vertices?: number[] | null;
  indices?: number[] | null;
}

export interface PhysicsSolverDto {
  velocitySteps: number;
  positionSteps: number;
  baumgarte: number;
  speculativeContactDistance: number;
  penetrationSlop: number;
  minVelocityForRestitution: number;
  timeBeforeSleep: number;
  pointVelocitySleepThreshold: number;
}

export type PhysicsJointKind = "distance" | "point" | "hinge" | "slider" | "sixdof";
export type PhysicsAxisMode = "fixed" | "free" | "limited";

export interface PhysicsAxisLimitDto {
  mode: PhysicsAxisMode;
  min: number | null;
  max: number | null;
}

export interface PhysicsJointDto {
  id: string;
  kind: PhysicsJointKind;
  bodyA: string;
  bodyB: string;
  pointA: number[];
  pointB: number[];
  axis: number[] | null;
  min: number | null;
  max: number | null;
  springFrequency: number | null;
  springDamping: number | null;
  axisX: number[] | null;
  axisY: number[] | null;
  axisX2: number[] | null;
  axisY2: number[] | null;
  linearLimits: PhysicsAxisLimitDto[] | null;
  angularLimits: PhysicsAxisLimitDto[] | null;
}

export interface PhysicsDto {
  enabled: boolean;
  gravity: number[];
  fixedDeltaSeconds: number;
  jointCount: number;
  joints: PhysicsJointDto[];
  hasCollisionMatrix: boolean;
  collisionMatrix: number[] | null;
  hasSolver: boolean;
  solver: PhysicsSolverDto | null;
}

export interface InspectorFieldDto {
  id: string;
  label: string;
  value: string;
  readOnly: boolean;
}

export interface InspectorSectionDto {
  title: string;
  fields: InspectorFieldDto[];
}

export interface TransformDto {
  translation: number[];
  rotation: number[];
  scale: number[];
}

export interface SelectionDto {
  nodeId: string;
  name: string;
  kind: NodeKind;
  parentId: string | null;
  opaque: boolean;
  readOnly: boolean;
  transform: TransformDto;
  materialId: string | null;
  material: MaterialDto | null;
  geometry: GeometryDto | null;
  light: LightDto | null;
  camera: CameraDto | null;
  physicsBody: PhysicsBodyDto | null;
  tags: string[];
  sections: InspectorSectionDto[];
}

export interface BloomSettingsDto {
  threshold: number;
  strength: number;
  radius: number;
}

export interface AoSettingsDto {
  enabled: boolean;
  radius: number;
  intensity: number;
}

export interface DofSettingsDto {
  enabled: boolean;
  focusDistance: number;
  aperture: number;
  focalLength: number;
}

export interface PostSettingsDto {
  bloom: BloomSettingsDto | null;
  ao: AoSettingsDto | null;
  dof: DofSettingsDto | null;
  smaa: boolean;
  vignette: number;
  grain: number;
}

export interface WorldSettingsDto {
  backgroundColor: number[];
  ambientColor: number[];
  ambientIntensity: number;
  toneMapping: ToneMappingKind;
  exposure: number;
  preset: string;
  hdri: string | null;
  environmentIntensity: number;
  rotationY: number;
  post: PostSettingsDto | null;
}

export interface HistoryDto {
  undoCount: number;
  redoCount: number;
  capacity: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface SceneSummaryDto {
  id: string;
  name: string;
  schemaVersion: number;
}

export interface AnimationKeyframeDto {
  time: number;
  value: number[];
}

export interface AnimationTrackDto {
  nodeId: string;
  property: "translation" | "rotation" | "scale" | string;
  keyframes: AnimationKeyframeDto[];
}

export interface AnimationClipDto {
  id: string;
  name: string;
  duration: number;
  tracks: AnimationTrackDto[];
}

export interface ProblemDto {
  code: string;
  severity: string;
  path: string;
  message: string;
}

export interface SceneSnapshotFileDto {
  name: string;
  sha256: string;
  size: number;
}

export interface SceneSnapshotInfoDto {
  id: string;
  reason: string;
  createdAt: string;
  files: SceneSnapshotFileDto[];
  totalBytes: number;
}

export interface SceneSnapshotListDto {
  snapshots: SceneSnapshotInfoDto[];
}

export interface SceneSnapshotRestoreDto {
  restoredId: string;
  preRestoreId: string | null;
  snapshots: SceneSnapshotInfoDto[];
}

export interface AuditEntryDto {
  sequence: number;
  timestamp: string;
  commandId: string;
  title: string;
  beforeHash: string;
  afterHash: string;
}

export interface AuditListDto {
  entries: AuditEntryDto[];
}

export interface DriftCheckResultDto {
  width: number;
  height: number;
  meanDiffPercent: number;
  changedPixelRatio: number;
  thresholdPercent: number;
  warning: boolean;
  error: string | null;
  faithfulPng: string;
  nativePng: string;
  reportPath: string;
}

export interface NativeDraftResultDto {
  opened: boolean;
}

export type ViewportStateDto = Record<string, unknown>;

export interface ViewportStateResultDto {
  state: ViewportStateDto | null;
}

export interface ViewportStateSavedDto {
  saved: boolean;
}

export interface WorkbenchSnapshot {
  protocolVersion: number;
  scene: SceneSummaryDto;
  tree: WorkbenchTreeNode[];
  nodeCount: number;
  materials: MaterialDto[];
  world: WorldSettingsDto;
  physics: PhysicsDto;
  animations: AnimationClipDto[];
  problems: ProblemDto[];
  selection: SelectionDto | null;
  history: HistoryDto;
}

export type WorkbenchCommandName =
  | "renameNode"
  | "setNodeTransform"
  | "setMaterialProperty"
  | "setLightProperty"
  | "setCameraProperty"
  | "setEnvironment"
  | "setPhysics"
  | "setPhysicsSolver"
  | "setPhysicsCollisionMatrix"
  | "setPhysicsJoints"
  | "setPhysicsBody"
  | "addNode"
  | "deleteNode"
  | "duplicateNode"
  | "applyLightingPreset"
  | "moveAnimationKeyframe"
  | "setAnimationClipRange";

export type WorkbenchRequestPayload =
  | { type: "workbench.hello"; protocolVersion: number }
  | { type: "scene.snapshot" }
  | { type: "scene.select"; nodeId: string | null }
  | { type: "command.execute"; command: WorkbenchCommandName; args: Record<string, unknown> }
  | { type: "edit.undo" }
  | { type: "edit.redo" }
  | { type: "scene.save" }
  | { type: "scene.reload" }
  | { type: "snapshot.list" }
  | { type: "snapshot.create" }
  | { type: "snapshot.restore"; snapshotId: string }
  | { type: "audit.list"; limit?: number }
  | {
      type: "drift.check";
      faithfulPngBase64?: string;
      width?: number;
      height?: number;
      thresholdPercent?: number;
    }
  | { type: "native.open" }
  | { type: "viewport.state.load" }
  | { type: "viewport.state.save"; state: ViewportStateDto };

export interface WorkbenchResponse<T = unknown> {
  id: number;
  ok: boolean;
  result?: T;
  error?: WorkbenchError;
}

export interface HostEvent {
  type: "event";
  event: string;
  [key: string]: unknown;
}

export function isHostEvent(data: unknown): data is HostEvent {
  if (typeof data !== "object" || data === null) return false;
  const record = data as Record<string, unknown>;
  return record.type === "event" && typeof record.event === "string";
}

export const ErrorCodes = {
  invalidRequest: "GLW1001",
  unknownRequest: "GLW1002",
  unknownCommand: "GLW1003",
  invalidArguments: "GLW1004",
  noScene: "GLW1005",
  protocolMismatch: "GLW1006",
  commandFailed: "GLW2001",
  notFound: "GLW2002",
  saveUnavailable: "GLW7001",
  capabilityUnavailable: "GLW7002",
} as const;

export interface ViewerStats {
  quality: string;
  backend: string;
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

export interface ViewerMessage {
  source: typeof VIEWER_SOURCE;
  type: string;
  [key: string]: unknown;
}

export interface ViewerCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
}

export interface ViewerCommand {
  source: typeof WORKBENCH_SOURCE;
  command: string;
  [key: string]: unknown;
}

export function isViewerMessage(data: unknown): data is ViewerMessage {
  if (typeof data !== "object" || data === null) return false;
  const record = data as Record<string, unknown>;
  return record.source === VIEWER_SOURCE && typeof record.type === "string";
}

export function isWorkbenchResponse(data: unknown): data is WorkbenchResponse {
  if (typeof data !== "object" || data === null) return false;
  const record = data as Record<string, unknown>;
  return typeof record.id === "number" && typeof record.ok === "boolean";
}

export function viewerCommand(command: string, payload: Record<string, unknown> = {}): ViewerCommand {
  return { source: WORKBENCH_SOURCE, command, ...payload };
}
