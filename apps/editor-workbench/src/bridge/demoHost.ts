// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { HostTransport } from "./bridgeClient";
import {
  ErrorCodes,
  WORKBENCH_PROTOCOL_VERSION,
  type AlphaMode,
  type AnimationClipDto,
  type AuditEntryDto,
  type AuditListDto,
  type CameraDto,
  type DriftCheckResultDto,
  type CameraKind,
  type GeometryDto,
  type GeometryKind,
  type HelloResult,
  type LightDto,
  type LightKind,
  type MaterialDto,
  type NativeDraftResultDto,
  type NodeKind,
  type PhysicsAxisLimitDto,
  type PhysicsBodyDto,
  type PhysicsBodyShape,
  type PhysicsDto,
  type PhysicsJointDto,
  type PhysicsJointKind,
  type PhysicsMotionKind,
  type PhysicsSolverDto,
  type PostSettingsDto,
  type SceneSnapshotInfoDto,
  type SceneSnapshotListDto,
  type SceneSnapshotRestoreDto,
  type SelectionDto,
  type ToneMappingKind,
  type ViewportStateDto,
  type ViewportStateResultDto,
  type ViewportStateSavedDto,
  type WorkbenchResponse,
  type WorkbenchSnapshot,
  type WorldSettingsDto,
  type WorkbenchTreeNode,
} from "./protocol";

interface DemoNode {
  id: string;
  name: string;
  kind: NodeKind;
  parentId: string | null;
  opaque: boolean;
  transform: { translation: number[]; rotation: number[]; scale: number[] };
  geometry: GeometryDto | null;
  materialId: string | null;
  light: LightDto | null;
  camera: CameraDto | null;
  physicsBody?: PhysicsBodyDto | null;
  tags: string[];
}

interface DemoDocument {
  id: string;
  name: string;
  schemaVersion: number;
  nodes: DemoNode[];
  materials: MaterialDto[];
  world: WorldSettingsDto;
  physics: PhysicsDto;
  animations: AnimationClipDto[];
}

class HostError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是非空字符串`);
  }
  return value;
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是数字`);
  }
  return value;
}

function requireInteger(value: unknown, field: string): number {
  const parsed = requireNumber(value, field);
  if (!Number.isInteger(parsed)) {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是整数`);
  }
  return parsed;
}

function requireBool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是布尔值`);
  }
  return value;
}

function requireNumberList(value: unknown, field: string): number[] {
  if (!Array.isArray(value)) throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是数字数组`);
  return value.map((item, index) => requireNumber(item, `${field}[${index}]`));
}

function requireIntegerList(value: unknown, field: string): number[] {
  if (!Array.isArray(value)) throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是整数数组`);
  return value.map((item, index) => requireInteger(item, `${field}[${index}]`));
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return requireNumber(value, field);
}

function numberArray(value: unknown, length: number, field: string): number[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new HostError(ErrorCodes.invalidArguments, `${field} 需要 ${length} 个数字`);
  }
  return value.map((item, index) => requireNumber(item, `${field}[${index}]`));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value === "string") {
    const lowered = value.toLowerCase() as T;
    if (allowed.includes(lowered)) return lowered;
  }
  throw new HostError(ErrorCodes.invalidArguments, `${field} 取值无效`);
}

function nullableVector(value: unknown, field: string): number[] | null {
  if (value === null || value === undefined) return null;
  return numberArray(value, 3, field);
}

const JOINT_KIND_NAMES: Record<PhysicsJointKind, string> = {
  distance: "Distance",
  point: "Point",
  hinge: "Hinge",
  slider: "Slider",
  sixdof: "SixDof",
};

function parseAxisLimit(value: unknown, field: string): PhysicsAxisLimitDto {
  const item = asRecord(value, field);
  return {
    mode: pick(item.mode, ["fixed", "free", "limited"], `${field}.mode`),
    min: nullableNumber(item.min, `${field}.min`),
    max: nullableNumber(item.max, `${field}.max`),
  };
}

function parseAxisLimits(value: unknown, field: string): PhysicsAxisLimitDto[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) throw new HostError(ErrorCodes.invalidArguments, `${field} 必须是数组或 null`);
  return value.map((item, index) => parseAxisLimit(item, `${field}[${index}]`));
}

function parsePhysicsJoint(value: unknown, index: number): PhysicsJointDto {
  const field = `joints[${index}]`;
  const item = asRecord(value, field);
  return {
    id: requireString(item.id, `${field}.id`),
    kind: pick<PhysicsJointKind>(item.kind, ["distance", "point", "hinge", "slider", "sixdof"], `${field}.kind`),
    bodyA: requireString(item.bodyA, `${field}.bodyA`),
    bodyB: requireString(item.bodyB, `${field}.bodyB`),
    pointA: numberArray(item.pointA, 3, `${field}.pointA`),
    pointB: numberArray(item.pointB, 3, `${field}.pointB`),
    axis: nullableVector(item.axis, `${field}.axis`),
    min: nullableNumber(item.min, `${field}.min`),
    max: nullableNumber(item.max, `${field}.max`),
    springFrequency: nullableNumber(item.springFrequency, `${field}.springFrequency`),
    springDamping: nullableNumber(item.springDamping, `${field}.springDamping`),
    axisX: nullableVector(item.axisX, `${field}.axisX`),
    axisY: nullableVector(item.axisY, `${field}.axisY`),
    axisX2: nullableVector(item.axisX2, `${field}.axisX2`),
    axisY2: nullableVector(item.axisY2, `${field}.axisY2`),
    linearLimits: parseAxisLimits(item.linearLimits, `${field}.linearLimits`),
    angularLimits: parseAxisLimits(item.angularLimits, `${field}.angularLimits`),
  };
}

function isNonZeroVector(vector: number[]): boolean {
  return vector.some((component) => Math.abs(component) > 1e-9);
}

function areCollinear(a: number[], b: number[]): boolean {
  const crossX = a[1] * b[2] - a[2] * b[1];
  const crossY = a[2] * b[0] - a[0] * b[2];
  const crossZ = a[0] * b[1] - a[1] * b[0];
  return crossX * crossX + crossY * crossY + crossZ * crossZ <= 1e-12;
}

function isValidStableId(value: string): boolean {
  return (
    value.length <= 64 &&
    /^[a-z][a-z0-9-]*$/.test(value) &&
    !value.endsWith("-") &&
    !value.includes("--")
  );
}

function validatePhysicsJoints(joints: PhysicsJointDto[], nodeIds: Set<string>): void {
  const fail = (message: string): never => {
    throw new HostError(ErrorCodes.commandFailed, `场景校验失败：${message}`);
  };
  const ids = new Set<string>();
  for (const joint of joints) {
    if (!isValidStableId(joint.id)) fail(`'${joint.id}' is not a valid lowercase stable ID.`);
    if (ids.has(joint.id)) fail(`Duplicate physics joint id '${joint.id}'.`);
    ids.add(joint.id);
    const kindName = JOINT_KIND_NAMES[joint.kind];
    if (!nodeIds.has(joint.bodyA)) fail(`Joint bodyA references unknown node '${joint.bodyA}'.`);
    if (!nodeIds.has(joint.bodyB)) fail(`Joint bodyB references unknown node '${joint.bodyB}'.`);
    if (joint.bodyA === joint.bodyB) fail("A physics joint must connect two different nodes.");
    if (joint.kind === "hinge" || joint.kind === "slider") {
      if (joint.axis === null) fail(`${kindName} joints require an axis.`);
      if (!isNonZeroVector(joint.axis!)) fail("Vector must not be zero.");
    } else if (joint.axis !== null) {
      fail(`${kindName} joints do not accept an axis.`);
    }
    if (joint.kind !== "distance" && joint.kind !== "sixdof") {
      if (joint.springFrequency !== null) fail(`${kindName} joints do not accept springFrequency.`);
      if (joint.springDamping !== null) fail(`${kindName} joints do not accept springDamping.`);
    }
    if (joint.kind !== "sixdof") {
      if (joint.axisX !== null) fail(`${kindName} joints do not accept axisX.`);
      if (joint.axisY !== null) fail(`${kindName} joints do not accept axisY.`);
      if (joint.axisX2 !== null) fail(`${kindName} joints do not accept axisX2.`);
      if (joint.axisY2 !== null) fail(`${kindName} joints do not accept axisY2.`);
      if (joint.linearLimits !== null) fail(`${kindName} joints do not accept linearLimits.`);
      if (joint.angularLimits !== null) fail(`${kindName} joints do not accept angularLimits.`);
    }
    const validateSpring = () => {
      if ((joint.springFrequency === null) !== (joint.springDamping === null)) {
        fail(`${kindName} joint springFrequency and springDamping must be provided together.`);
      }
      if (joint.springFrequency !== null && joint.springDamping !== null) {
        if (joint.springFrequency <= 0 || joint.springFrequency > 100) {
          fail(`${kindName} joint springFrequency must be greater than 0 and at most 100.`);
        }
        if (joint.springDamping < 0 || joint.springDamping > 10) {
          fail(`${kindName} joint springDamping must be within 0 and 10.`);
        }
      }
    };
    switch (joint.kind) {
      case "distance":
        if (joint.min === null || joint.max === null) fail("Distance joints require min and max distances.");
        if (joint.min! < 0 || joint.min! > joint.max!) fail("Distance joint requires 0 <= min <= max.");
        validateSpring();
        break;
      case "point":
        if (joint.min !== null) fail("Point joints do not accept min.");
        if (joint.max !== null) fail("Point joints do not accept max.");
        break;
      case "hinge":
        if ((joint.min === null) !== (joint.max === null)) fail("Hinge joint min and max must be provided together.");
        else if (
          joint.min !== null &&
          joint.max !== null &&
          (joint.min < -Math.PI - 1e-9 || joint.max > Math.PI + 1e-9 || joint.min > 0 || joint.max < 0)
        ) {
          fail("Hinge joint limits require -pi <= min <= 0 <= max <= pi.");
        }
        break;
      case "slider":
        if ((joint.min === null) !== (joint.max === null)) fail("Slider joint min and max must be provided together.");
        else if (joint.min !== null && joint.max !== null && (joint.min > 0 || joint.max < 0)) {
          fail("Slider joint limits require min <= 0 <= max.");
        }
        break;
      case "sixdof": {
        validateSpring();
        if ((joint.axisX === null) !== (joint.axisY === null)) {
          fail("Sixdof joint axisX and axisY must be provided together (or both omitted for world X/Y defaults).");
        } else if (joint.axisX !== null && joint.axisY !== null) {
          if (!isNonZeroVector(joint.axisX) || !isNonZeroVector(joint.axisY)) fail("Vector must not be zero.");
          if (areCollinear(joint.axisX, joint.axisY)) fail("Sixdof joint axisX and axisY must not be collinear.");
        }
        if ((joint.axisX2 === null) !== (joint.axisY2 === null)) {
          fail("Sixdof joint axisX2 and axisY2 must be provided together (or both omitted to reuse body A axes).");
        } else if (joint.axisX2 !== null && joint.axisY2 !== null) {
          if (!isNonZeroVector(joint.axisX2) || !isNonZeroVector(joint.axisY2)) fail("Vector must not be zero.");
          if (areCollinear(joint.axisX2, joint.axisY2)) fail("Sixdof joint axisX2 and axisY2 must not be collinear.");
        }
        validateSixDofLimits(joint.linearLimits, false, fail);
        validateSixDofLimits(joint.angularLimits, true, fail);
        break;
      }
    }
  }
}

function validateSixDofLimits(
  limits: PhysicsAxisLimitDto[] | null,
  angular: boolean,
  fail: (message: string) => never,
): void {
  if (limits === null) {
    fail("Sixdof joint requires linearLimits and angularLimits arrays with three axes each (translation/rotation X, Y, Z).");
  }
  if (limits!.length !== 3) fail(`Expected 3 axis limits (X, Y, Z); actual ${limits!.length}.`);
  for (const limit of limits!) {
    if (limit.mode !== "limited") {
      if (limit.min !== null) fail("Sixdof min is only valid when mode is limited.");
      if (limit.max !== null) fail("Sixdof max is only valid when mode is limited.");
      continue;
    }
    if (limit.min === null || limit.max === null) fail("Sixdof limited axis requires both min and max.");
    if (limit.min! > limit.max!) fail("Sixdof limited axis requires min <= max.");
    if (angular && (limit.min! < -Math.PI - 1e-9 || limit.max! > Math.PI + 1e-9)) {
      fail("Sixdof angular limits must be within [-pi, pi].");
    }
  }
}

function validatePhysicsBodyShape(body: PhysicsBodyDto): void {
  const fail = (message: string): never => {
    throw new HostError(ErrorCodes.commandFailed, `场景校验失败：${message}`);
  };
  const hasEntries = (values: number[] | null | undefined): boolean =>
    values !== null && values !== undefined && values.length > 0;
  const rejectPayload = (shape: PhysicsBodyShape, allowPoints: boolean, allowVertices: boolean): void => {
    if (!allowPoints && hasEntries(body.points)) fail(`Field 'points' is not valid for physics shape '${shape}'.`);
    if (!allowVertices && hasEntries(body.vertices)) fail(`Field 'vertices' is not valid for physics shape '${shape}'.`);
    if (!allowVertices && hasEntries(body.indices)) fail(`Field 'indices' is not valid for physics shape '${shape}'.`);
  };
  const requireEmptyParams = (shape: PhysicsBodyShape): void => {
    if (hasEntries(body.params)) fail(`${shape} shape params must be empty; omit or use [].`);
  };
  const requirePositiveParams = (count: number): void => {
    if (!body.params) fail(`Shape params must contain ${count} component(s).`);
    if (body.params!.length !== count) fail(`Expected ${count} shape parameter(s); actual ${body.params!.length}.`);
    if (body.params!.some((value) => !(value > 0))) fail("Shape parameters must be positive.");
  };
  const shape = body.shape ?? null;
  if (shape === null) {
    if (hasEntries(body.params) || hasEntries(body.points) || hasEntries(body.vertices) || hasEntries(body.indices)) {
      fail("Explicit shape payload (params/points/vertices/indices) requires physicsBody.shape.");
    }
    return;
  }
  switch (shape) {
    case "box":
      requirePositiveParams(3);
      rejectPayload(shape, false, false);
      break;
    case "sphere":
      requirePositiveParams(1);
      rejectPayload(shape, false, false);
      break;
    case "plane":
      requireEmptyParams(shape);
      rejectPayload(shape, false, false);
      if (body.motion !== "static") fail("Plane physics shape must use static motion.");
      if (body.trigger) fail("Plane physics shape cannot be a trigger.");
      break;
    case "convex":
      requireEmptyParams(shape);
      rejectPayload(shape, true, false);
      if (!body.points) fail("Shape requires 'points' as flat xyz triples.");
      if (body.points!.length % 3 !== 0) fail("Field 'points' must contain a multiple of 3 coordinates.");
      if (body.points!.length % 3 === 0) {
        const pointCount = body.points!.length / 3;
        if (pointCount < 4 || pointCount > 256) {
          fail(`Field 'points' must contain 4..256 points; actual ${pointCount}.`);
        }
      }
      if (body.points!.some((value) => !Number.isFinite(value))) fail("Field 'points' must be finite.");
      break;
    case "trimesh": {
      requireEmptyParams(shape);
      rejectPayload(shape, false, true);
      if (!body.vertices) fail("Shape requires 'vertices' as flat xyz triples.");
      if (body.vertices!.length % 3 !== 0) fail("Field 'vertices' must contain a multiple of 3 coordinates.");
      if (body.vertices!.length % 3 === 0) {
        const pointCount = body.vertices!.length / 3;
        if (pointCount < 3) fail(`Field 'vertices' must contain at least 3 points; actual ${pointCount}.`);
      }
      if (body.vertices!.some((value) => !Number.isFinite(value))) fail("Field 'vertices' must be finite.");
      if (!body.indices) fail("Trimesh shape requires 'indices'.");
      if (body.indices!.length === 0 || body.indices!.length % 3 !== 0) {
        fail("Trimesh indices must contain a positive multiple of 3 entries.");
      }
      const vertexCount = body.vertices!.length % 3 === 0 ? body.vertices!.length / 3 : null;
      for (const value of body.indices!) {
        if (value < 0) fail("Trimesh indices cannot be negative.");
        if (vertexCount !== null && value >= vertexCount) {
          fail(`Trimesh index ${value} is out of range for ${vertexCount} vertices.`);
        }
      }
      for (let start = 0; start + 2 < body.indices!.length; start += 3) {
        const a = body.indices![start];
        const b = body.indices![start + 1];
        const c = body.indices![start + 2];
        if (a === b || a === c || b === c) fail("Trimesh triangle indices must reference distinct vertices.");
      }
      if (body.motion !== "static") fail("Trimesh physics shape must use static motion.");
      break;
    }
  }
}

function createInitialDocument(): DemoDocument {
  return {
    id: "interior-demo",
    name: "室内样例 · Workbench Demo",
    schemaVersion: 2,
    nodes: [
      {
        id: "room",
        name: "room",
        kind: "group",
        parentId: null,
        opaque: true,
        transform: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: null,
        materialId: null,
        light: null,
        camera: null,
        tags: ["procedural"],
      },
      {
        id: "floor",
        name: "floor",
        kind: "mesh",
        parentId: "room",
        opaque: false,
        transform: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: { kind: "plane", size: [6, 4], radius: null, segments: null, assetId: null, uri: null, node: null },
        materialId: "mat-floor",
        light: null,
        camera: null,
        tags: [],
      },
      {
        id: "wall-back",
        name: "wall-back",
        kind: "mesh",
        parentId: "room",
        opaque: false,
        transform: { translation: [0, 1.4, -2], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: { kind: "box", size: [6, 2.8, 0.1], radius: null, segments: null, assetId: null, uri: null, node: null },
        materialId: "mat-wall",
        light: null,
        camera: null,
        tags: [],
      },
      {
        id: "table",
        name: "table",
        kind: "mesh",
        parentId: "room",
        opaque: false,
        transform: { translation: [0, 0.375, 0.2], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: { kind: "box", size: [1.6, 0.75, 0.9], radius: null, segments: null, assetId: null, uri: null, node: null },
        materialId: "mat-wood",
        light: null,
        camera: null,
        tags: [],
      },
      {
        id: "lamp",
        name: "lamp",
        kind: "light",
        parentId: "room",
        opaque: false,
        transform: { translation: [0, 2.2, 0.2], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: null,
        materialId: null,
        light: { kind: "point", color: [1, 0.86, 0.68], intensity: 25, range: 8, innerConeAngle: null, outerConeAngle: null },
        camera: null,
        tags: [],
      },
      {
        id: "sun",
        name: "sun",
        kind: "light",
        parentId: null,
        opaque: false,
        transform: { translation: [0, 3, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: null,
        materialId: null,
        light: { kind: "directional", color: [1, 0.96, 0.9], intensity: 1.6, range: null, innerConeAngle: null, outerConeAngle: null },
        camera: null,
        tags: [],
      },
      {
        id: "camera-main",
        name: "camera-main",
        kind: "camera",
        parentId: null,
        opaque: false,
        transform: { translation: [4.2, 1.8, 5.6], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: null,
        materialId: null,
        light: null,
        camera: { kind: "perspective", aspectRatio: 1.7777777777777777, yfov: 0.8, znear: 0.1, zfar: 100, xmag: null, ymag: null },
        tags: [],
      },
      {
        id: "anchor-door",
        name: "anchor-door",
        kind: "anchor",
        parentId: "room",
        opaque: false,
        transform: { translation: [-2.6, 1.1, 1.8], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        geometry: null,
        materialId: null,
        light: null,
        camera: null,
        tags: [],
      },
    ],
    materials: [
      {
        id: "mat-floor",
        name: "terrazzo",
        baseColor: [0.32, 0.31, 0.29, 1],
        metallic: 0,
        roughness: 0.72,
        emissive: [0, 0, 0],
        doubleSided: false,
        alphaMode: "opaque",
        alphaCutoff: null,
        emissiveStrength: 1,
        clearcoat: 0,
        clearcoatRoughness: 0,
        textures: null,
      },
      {
        id: "mat-wall",
        name: "plaster",
        baseColor: [0.78, 0.74, 0.68, 1],
        metallic: 0,
        roughness: 0.9,
        emissive: [0, 0, 0],
        doubleSided: false,
        alphaMode: "opaque",
        alphaCutoff: null,
        emissiveStrength: 1,
        clearcoat: 0,
        clearcoatRoughness: 0,
        textures: null,
      },
      {
        id: "mat-wood",
        name: "walnut",
        baseColor: [0.36, 0.22, 0.12, 1],
        metallic: 0,
        roughness: 0.55,
        emissive: [0, 0, 0],
        doubleSided: false,
        alphaMode: "opaque",
        alphaCutoff: null,
        emissiveStrength: 1,
        clearcoat: 0,
        clearcoatRoughness: 0,
        textures: null,
      },
    ],
    world: {
      backgroundColor: [0.02, 0.022, 0.025],
      ambientColor: [1, 1, 1],
      ambientIntensity: 0.2,
      toneMapping: "linear",
      exposure: 1,
      preset: "custom",
      hdri: null,
      environmentIntensity: 1,
      rotationY: 0,
      post: {
        bloom: { threshold: 0.8, strength: 0.35, radius: 0.4 },
        ao: { enabled: true, radius: 0.25, intensity: 1 },
        dof: { enabled: false, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 },
        smaa: true,
        vignette: 0.08,
        grain: 0.02,
      },
    },
    physics: {
      enabled: false,
      gravity: [0, -9.81, 0],
      fixedDeltaSeconds: 1 / 60,
      jointCount: 0,
      joints: [],
      hasCollisionMatrix: false,
      collisionMatrix: null,
      hasSolver: false,
      solver: null,
    },
    animations: [
      {
        id: "lamp-pulse",
        name: "Lamp pulse",
        duration: 4,
        tracks: [
          {
            nodeId: "lamp",
            property: "translation",
            keyframes: [
              { time: 0, value: [0, 2.2, 0.2] },
              { time: 2, value: [0, 2.35, 0.2] },
              { time: 4, value: [0, 2.2, 0.2] },
            ],
          },
        ],
      },
    ],
  };
}

const PRESET_WORLDS: Record<string, Pick<WorldSettingsDto, "backgroundColor" | "ambientColor" | "ambientIntensity" | "toneMapping" | "exposure" | "preset">> = {
  studio: {
    backgroundColor: [0.02, 0.022, 0.025],
    ambientColor: [1, 1, 1],
    ambientIntensity: 0.35,
    toneMapping: "aces",
    exposure: 1,
    preset: "studio",
  },
  sunset: {
    backgroundColor: [0.06, 0.03, 0.018],
    ambientColor: [1, 0.72, 0.5],
    ambientIntensity: 0.22,
    toneMapping: "aces",
    exposure: 1.1,
    preset: "sunset",
  },
  night: {
    backgroundColor: [0.004, 0.006, 0.012],
    ambientColor: [0.35, 0.45, 0.75],
    ambientIntensity: 0.08,
    toneMapping: "reinhard",
    exposure: 0.8,
    preset: "night",
  },
};

function formatNumbers(values: number[]): string {
  return values.map((value) => Number(value.toFixed(3)).toString()).join(", ");
}

function buildTree(nodes: DemoNode[]): WorkbenchTreeNode[] {
  const known = new Set(nodes.map((node) => node.id));
  const childrenByParent = new Map<string, DemoNode[]>();
  const roots: DemoNode[] = [];
  for (const node of nodes) {
    if (node.parentId === null || !known.has(node.parentId)) {
      roots.push(node);
      continue;
    }
    const bucket = childrenByParent.get(node.parentId) ?? [];
    bucket.push(node);
    childrenByParent.set(node.parentId, bucket);
  }
  const visited = new Set<string>();
  const build = (node: DemoNode): WorkbenchTreeNode => {
    const firstVisit = !visited.has(node.id);
    visited.add(node.id);
    return {
      id: node.id,
      name: node.name,
      kind: node.kind,
      opaque: node.opaque,
      children: firstVisit ? (childrenByParent.get(node.id) ?? []).map(build) : [],
    };
  };
  return roots.map(build);
}

function buildSelection(document: DemoDocument, node: DemoNode): SelectionDto {
  const readOnly = node.opaque;
  const material = node.materialId === null ? null : document.materials.find((item) => item.id === node.materialId) ?? null;
  const sections = [
    {
      title: "对象",
      fields: [
        { id: "name", label: "名称", value: node.name, readOnly },
        { id: "kind", label: "类型", value: node.kind, readOnly: true },
        { id: "id", label: "id", value: node.id, readOnly: true },
      ],
    },
    {
      title: "变换",
      fields: [
        { id: "translation", label: "位置", value: formatNumbers(node.transform.translation), readOnly },
        { id: "rotation", label: "旋转", value: formatNumbers(node.transform.rotation), readOnly },
        { id: "scale", label: "缩放", value: formatNumbers(node.transform.scale), readOnly },
      ],
    },
  ];
  if (node.geometry) {
    sections.push({
      title: "几何",
      fields: [
        { id: "geometry.kind", label: "类型", value: node.geometry.kind, readOnly: true },
        { id: "geometry.source", label: "来源", value: node.geometry.uri ?? node.geometry.node ?? "程序化", readOnly: true },
      ],
    });
  }
  if (material) {
    sections.push({
      title: "材质",
      fields: [
        { id: "material.id", label: "材质", value: material.name, readOnly: true },
        { id: "material.baseColor", label: "基础色", value: formatNumbers(material.baseColor), readOnly },
        { id: "material.metallic", label: "金属度", value: String(material.metallic), readOnly },
        { id: "material.roughness", label: "粗糙度", value: String(material.roughness), readOnly },
      ],
    });
  }
  if (node.physicsBody) {
    const body = node.physicsBody;
    sections.push({
      title: "物理",
      fields: [
        { id: "physics.motion", label: "运动类型", value: body.motion, readOnly },
        { id: "physics.friction", label: "摩擦", value: String(body.friction), readOnly },
        { id: "physics.restitution", label: "弹性", value: String(body.restitution), readOnly },
        { id: "physics.linearDamping", label: "线性阻尼", value: String(body.linearDamping), readOnly },
        { id: "physics.angularDamping", label: "角阻尼", value: String(body.angularDamping), readOnly },
        { id: "physics.collisionLayer", label: "碰撞层", value: String(body.collisionLayer), readOnly },
        { id: "physics.trigger", label: "触发器", value: body.trigger ? "true" : "false", readOnly },
      ],
    });
  }
  if (node.tags.length > 0) {
    sections.push({
      title: "元数据",
      fields: [{ id: "tags", label: "tags", value: node.tags.join(", "), readOnly: true }],
    });
  }
  return {
    nodeId: node.id,
    name: node.name,
    kind: node.kind,
    parentId: node.parentId,
    opaque: node.opaque,
    readOnly,
    transform: clone(node.transform),
    materialId: node.materialId,
    material: material ? clone(material) : null,
    geometry: node.geometry ? clone(node.geometry) : null,
    light: node.light ? clone(node.light) : null,
    camera: node.camera ? clone(node.camera) : null,
    physicsBody: node.physicsBody ? clone(node.physicsBody) : null,
    tags: [...node.tags],
    sections,
  };
}

function descendantIds(nodes: DemoNode[], rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parentId !== null && result.has(node.parentId) && !result.has(node.id)) {
        result.add(node.id);
        changed = true;
      }
    }
  }
  return result;
}

export class DemoHost {
  private document = createInitialDocument();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private selectedId: string | null = null;
  private dirty = false;
  private snapshots: Array<{ info: SceneSnapshotInfoDto; documentJson: string }> = [];
  private audit: AuditEntryDto[] = [];
  private auditSequence = 0;
  private snapshotCounter = 0;
  private viewportState: ViewportStateDto | null = null;

  handle(message: unknown): WorkbenchResponse {
    const record = typeof message === "object" && message !== null ? (message as Record<string, unknown>) : null;
    const id = record && typeof record.id === "number" ? record.id : 0;
    try {
      if (!record || typeof record.type !== "string") {
        throw new HostError(ErrorCodes.invalidRequest, "请求缺少字符串字段 type");
      }
      const result = this.dispatch(record);
      return { id, ok: true, result };
    } catch (error) {
      if (error instanceof HostError) {
        return { id, ok: false, error: { code: error.code, message: error.message } };
      }
      return { id, ok: false, error: { code: ErrorCodes.commandFailed, message: error instanceof Error ? error.message : String(error) } };
    }
  }

  private dispatch(request: Record<string, unknown>): unknown {
    const type = request.type as string;
    if (type === "workbench.hello") {
      if (request.protocolVersion !== WORKBENCH_PROTOCOL_VERSION) {
        throw new HostError(ErrorCodes.protocolMismatch, `协议版本不匹配：期望 ${WORKBENCH_PROTOCOL_VERSION}`);
      }
      const hello: HelloResult = {
        protocolVersion: WORKBENCH_PROTOCOL_VERSION,
        host: "gloaming-demo-host",
        capabilities: [
          "scene.authoring",
          "selection",
          "inspector",
          "undo-redo",
          "snapshot",
          "snapshot.center",
          "audit",
          "drift.check",
          "native.draft",
          "viewport.state",
        ],
      };
      return hello;
    }
    if (type === "scene.snapshot") return this.snapshot();
    if (type === "scene.select") {
      const nodeId = request.nodeId;
      if (nodeId === null || nodeId === undefined) {
        this.selectedId = null;
        return this.snapshot();
      }
      const target = this.requireNode(requireString(nodeId, "nodeId"));
      this.selectedId = target.id;
      return this.snapshot();
    }
    if (type === "edit.undo") {
      const previous = this.undoStack.pop();
      if (previous !== undefined) {
        this.redoStack.push(JSON.stringify(this.document));
        this.document = JSON.parse(previous) as DemoDocument;
        this.dirty = true;
        this.ensureSelection();
      }
      return this.snapshot();
    }
    if (type === "edit.redo") {
      const next = this.redoStack.pop();
      if (next !== undefined) {
        this.undoStack.push(JSON.stringify(this.document));
        this.document = JSON.parse(next) as DemoDocument;
        this.dirty = true;
        this.ensureSelection();
      }
      return this.snapshot();
    }
    if (type === "scene.save") {
      this.dirty = false;
      return this.snapshot();
    }
    if (type === "scene.reload") {
      this.ensureSelection();
      return this.snapshot();
    }
    if (type === "command.execute") {
      const command = requireString(request.command, "command");
      const before = JSON.stringify(this.document);
      const args = request.args === undefined ? {} : asRecord(request.args, "args");
      this.executeCommand(command, args);
      this.undoStack.push(before);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.dirty = true;
      this.ensureSelection();
      this.recordAudit(command, args, before, JSON.stringify(this.document));
      return this.snapshot();
    }
    if (type === "snapshot.list") {
      return { snapshots: this.snapshotList() } satisfies SceneSnapshotListDto;
    }
    if (type === "snapshot.create") {
      this.createSnapshot("Manual");
      return { snapshots: this.snapshotList() } satisfies SceneSnapshotListDto;
    }
    if (type === "snapshot.restore") {
      const snapshotId = requireString(request.snapshotId, "snapshotId");
      if (!this.snapshots.some((entry) => entry.info.id === snapshotId)) {
        throw new HostError(ErrorCodes.notFound, `快照 '${snapshotId}' 不存在`);
      }
      const preRestore = this.createSnapshot("BeforeRestore");
      const target = this.snapshots.find((entry) => entry.info.id === snapshotId)!;
      this.document = JSON.parse(target.documentJson) as DemoDocument;
      this.undoStack = [];
      this.redoStack = [];
      this.dirty = false;
      this.ensureSelection();
      return {
        restoredId: target.info.id,
        preRestoreId: preRestore.id,
        snapshots: this.snapshotList(),
      } satisfies SceneSnapshotRestoreDto;
    }
    if (type === "audit.list") {
      const limit = request.limit === undefined ? 100 : requireNumber(request.limit, "limit");
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        throw new HostError(ErrorCodes.invalidArguments, "limit 必须是 1–500 的整数");
      }
      return { entries: clone(this.audit.slice(0, limit)) } satisfies AuditListDto;
    }
    if (type === "drift.check") {
      let thresholdPercent = 5;
      if (request.thresholdPercent !== undefined) {
        thresholdPercent = requireNumber(request.thresholdPercent, "thresholdPercent");
        if (thresholdPercent < 0 || thresholdPercent > 100) {
          throw new HostError(ErrorCodes.invalidArguments, "thresholdPercent 必须是 0–100 的数字");
        }
      }
      if (request.faithfulPngBase64 !== undefined) {
        requireString(request.faithfulPngBase64, "faithfulPngBase64");
        const width = requireInteger(request.width, "width");
        const height = requireInteger(request.height, "height");
        if (width < 16 || width > 4096 || height < 16 || height > 4096) {
          throw new HostError(ErrorCodes.invalidArguments, "width/height 必须是 16–4096 的整数");
        }
      }
      const meanDiffPercent = 0.42;
      return {
        width: 1280,
        height: 720,
        meanDiffPercent,
        changedPixelRatio: 0.03125,
        thresholdPercent,
        warning: meanDiffPercent > thresholdPercent,
        error: null,
        faithfulPng: "demo://drift-faithful.png",
        nativePng: "demo://drift-native.png",
        reportPath: "demo://drift-report.json",
      } satisfies DriftCheckResultDto;
    }
    if (type === "native.open") {
      return { opened: true } satisfies NativeDraftResultDto;
    }
    if (type === "viewport.state.load") {
      return { state: this.viewportState ? clone(this.viewportState) : null } satisfies ViewportStateResultDto;
    }
    if (type === "viewport.state.save") {
      const state = asRecord(request.state, "state");
      this.viewportState = clone(state);
      return { saved: true } satisfies ViewportStateSavedDto;
    }
    throw new HostError(ErrorCodes.unknownRequest, `未知请求类型 '${type}'`);
  }

  private executeCommand(command: string, args: Record<string, unknown>): void {
    switch (command) {
      case "renameNode": {
        const node = this.requireEditable(requireString(args.nodeId, "nodeId"));
        node.name = requireString(args.name, "name");
        return;
      }
      case "setNodeTransform": {
        const node = this.requireNode(requireString(args.nodeId, "nodeId"));
        node.transform = {
          translation: numberArray(args.translation, 3, "translation"),
          rotation: numberArray(args.rotation, 4, "rotation"),
          scale: numberArray(args.scale, 3, "scale"),
        };
        return;
      }
      case "setLightProperty": {
        const node = this.requireNode(requireString(args.nodeId, "nodeId"));
        if (!node.light) throw new HostError(ErrorCodes.commandFailed, `节点 '${node.id}' 不是灯光`);
        const property = requireString(args.property, "property");
        applyProperty(node.light as unknown as Record<string, unknown>, property, args.value, {
          kind: ["directional", "point", "spot"],
          color: 3,
        });
        return;
      }
      case "setCameraProperty": {
        const node = this.requireNode(requireString(args.nodeId, "nodeId"));
        if (!node.camera) throw new HostError(ErrorCodes.commandFailed, `节点 '${node.id}' 不是相机`);
        const property = requireString(args.property, "property");
        applyProperty(node.camera as unknown as Record<string, unknown>, property, args.value, {
          kind: ["perspective", "orthographic"],
        });
        return;
      }
      case "setMaterialProperty": {
        const materialId = requireString(args.materialId, "materialId");
        const material = this.document.materials.find((item) => item.id === materialId);
        if (!material) throw new HostError(ErrorCodes.notFound, `材质 '${materialId}' 不存在`);
        const property = requireString(args.property, "property");
        applyProperty(material as unknown as Record<string, unknown>, property, args.value, {
          alphaMode: ["opaque", "mask", "blend"],
          baseColor: 4,
          emissive: 3,
        });
        return;
      }
      case "setEnvironment": {
        const next: WorldSettingsDto = clone(this.document.world);
        if (args.backgroundColor !== undefined) next.backgroundColor = numberArray(args.backgroundColor, 3, "backgroundColor");
        if (args.ambientColor !== undefined) next.ambientColor = numberArray(args.ambientColor, 3, "ambientColor");
        if (args.ambientIntensity !== undefined) next.ambientIntensity = requireNumber(args.ambientIntensity, "ambientIntensity");
        if (args.exposure !== undefined) next.exposure = requireNumber(args.exposure, "exposure");
        if (args.toneMapping !== undefined) {
          next.toneMapping = pick<ToneMappingKind>(args.toneMapping, ["linear", "aces", "agx", "reinhard"], "toneMapping");
        }
        if (args.preset !== undefined) next.preset = requireString(args.preset, "preset");
        if (args.hdri !== undefined) next.hdri = args.hdri === null ? null : requireString(args.hdri, "hdri");
        if (args.environmentIntensity !== undefined) next.environmentIntensity = requireNumber(args.environmentIntensity, "environmentIntensity");
        if (args.rotationY !== undefined) next.rotationY = requireNumber(args.rotationY, "rotationY");
        if (args.post !== undefined) next.post = applyPostPatch(next.post, args.post);
        this.document.world = next;
        return;
      }
      case "setPhysics": {
        const enabled =
          args.enabled === undefined ? this.document.physics.enabled : requireBool(args.enabled, "enabled");
        if (!enabled) {
          this.document.physics = {
            enabled: false,
            gravity: [0, -9.81, 0],
            fixedDeltaSeconds: 1 / 60,
            jointCount: 0,
            joints: [],
            hasCollisionMatrix: false,
            collisionMatrix: null,
            hasSolver: false,
            solver: null,
          };
          return;
        }
        const next = clone(this.document.physics);
        next.enabled = true;
        if (args.gravity !== undefined) next.gravity = numberArray(args.gravity, 3, "gravity");
        if (args.fixedDeltaSeconds !== undefined) {
          const fixedDelta = requireNumber(args.fixedDeltaSeconds, "fixedDeltaSeconds");
          if (fixedDelta < 0.001 || fixedDelta > 0.25) {
            throw new HostError(
              ErrorCodes.commandFailed,
              "场景校验失败：Physics fixedDeltaSeconds must be within 0.001 and 0.25.",
            );
          }
          next.fixedDeltaSeconds = fixedDelta;
        }
        this.document.physics = next;
        return;
      }
      case "setPhysicsSolver": {
        if (!this.document.physics.enabled) {
          throw new HostError(ErrorCodes.commandFailed, "Physics settings are not enabled.");
        }
        const existing = this.document.physics.solver ?? null;
        const enabled = args.enabled === undefined ? existing !== null : requireBool(args.enabled, "enabled");
        if (!enabled) {
          this.document.physics = { ...this.document.physics, hasSolver: false, solver: null };
          return;
        }
        const next: PhysicsSolverDto = existing
          ? clone(existing)
          : {
              velocitySteps: 10,
              positionSteps: 2,
              baumgarte: 0.2,
              speculativeContactDistance: 0.02,
              penetrationSlop: 0.02,
              minVelocityForRestitution: 1,
              timeBeforeSleep: 0.5,
              pointVelocitySleepThreshold: 0.03,
            };
        if (args.velocitySteps !== undefined) {
          const velocitySteps = requireInteger(args.velocitySteps, "velocitySteps");
          if (velocitySteps < 1 || velocitySteps > 64) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Solver velocitySteps must be within 1..64.");
          }
          next.velocitySteps = velocitySteps;
        }
        if (args.positionSteps !== undefined) {
          const positionSteps = requireInteger(args.positionSteps, "positionSteps");
          if (positionSteps < 0 || positionSteps > 32) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Solver positionSteps must be within 0..32.");
          }
          next.positionSteps = positionSteps;
        }
        const ranges: Array<[keyof PhysicsSolverDto, number, number]> = [
          ["baumgarte", 0, 1],
          ["speculativeContactDistance", 0, 1],
          ["penetrationSlop", 0, 1],
          ["minVelocityForRestitution", 0, 100],
          ["timeBeforeSleep", 0, 60],
          ["pointVelocitySleepThreshold", 0, 10],
        ];
        for (const [field, minimum, maximum] of ranges) {
          if (args[field] === undefined) continue;
          const value = requireNumber(args[field], field);
          if (value < minimum || value > maximum) {
            throw new HostError(
              ErrorCodes.commandFailed,
              `场景校验失败：Value must be between ${minimum} and ${maximum}.`,
            );
          }
          next[field] = value;
        }
        this.document.physics = { ...this.document.physics, hasSolver: true, solver: next };
        return;
      }
      case "setPhysicsCollisionMatrix": {
        if (!this.document.physics.enabled) {
          throw new HostError(ErrorCodes.commandFailed, "Physics settings are not enabled.");
        }
        const existing = this.document.physics.collisionMatrix ?? null;
        const enabled = args.enabled === undefined ? existing !== null : requireBool(args.enabled, "enabled");
        if (!enabled) {
          this.document.physics = { ...this.document.physics, hasCollisionMatrix: false, collisionMatrix: null };
          return;
        }
        let next: number[] = existing ? [...existing] : Array.from({ length: 32 }, () => 0xffffffff);
        if (args.matrix !== undefined) {
          if (!Array.isArray(args.matrix) || args.matrix.length !== 32) {
            throw new HostError(ErrorCodes.invalidArguments, "matrix 必须是长度 32 的整数数组");
          }
          next = args.matrix.map((item, index) => requireInteger(item, `matrix[${index}]`));
        }
        for (let index = 0; index < 32; index++) {
          if (next[index] < 0 || next[index] > 0xffffffff) {
            throw new HostError(
              ErrorCodes.commandFailed,
              "场景校验失败：Collision mask must be an unsigned 32-bit integer.",
            );
          }
        }
        for (let layerA = 0; layerA < 32; layerA++) {
          for (let layerB = layerA + 1; layerB < 32; layerB++) {
            const allowedAB = ((next[layerA] >> layerB) & 1) !== 0;
            const allowedBA = ((next[layerB] >> layerA) & 1) !== 0;
            if (allowedAB !== allowedBA) {
              throw new HostError(
                ErrorCodes.commandFailed,
                `场景校验失败：Collision matrix must be symmetric between layers ${layerA} and ${layerB}.`,
              );
            }
          }
        }
        this.document.physics = { ...this.document.physics, hasCollisionMatrix: true, collisionMatrix: next };
        return;
      }
      case "setPhysicsJoints": {
        if (!this.document.physics.enabled) {
          throw new HostError(ErrorCodes.commandFailed, "Physics settings are not enabled.");
        }
        if (!Array.isArray(args.joints)) {
          throw new HostError(ErrorCodes.invalidArguments, "joints 必须是数组");
        }
        const joints = args.joints.map((item, index) => parsePhysicsJoint(item, index));
        validatePhysicsJoints(joints, new Set(this.document.nodes.map((node) => node.id)));
        this.document.physics = { ...this.document.physics, jointCount: joints.length, joints };
        return;
      }
      case "setPhysicsBody": {
        const node = this.requireNode(requireString(args.nodeId, "nodeId"));
        const existing = node.physicsBody ?? null;
        const enabled = args.enabled === undefined ? existing !== null : requireBool(args.enabled, "enabled");
        if (!enabled) {
          node.physicsBody = null;
          return;
        }
        const next: PhysicsBodyDto = existing
          ? clone(existing)
          : {
              motion: "static",
              friction: 0.5,
              restitution: 0,
              linearDamping: 0.05,
              angularDamping: 0.05,
              collisionLayer: 0,
              trigger: false,
            };
        if (args.motion !== undefined) {
          next.motion = pick<PhysicsMotionKind>(args.motion, ["static", "dynamic", "kinematic"], "motion");
        }
        if (args.friction !== undefined) {
          const friction = requireNumber(args.friction, "friction");
          if (friction < 0) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Physics friction cannot be negative.");
          }
          next.friction = friction;
        }
        if (args.restitution !== undefined) {
          const restitution = requireNumber(args.restitution, "restitution");
          if (restitution < 0 || restitution > 1) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Physics restitution must be within 0 and 1.");
          }
          next.restitution = restitution;
        }
        if (args.linearDamping !== undefined) {
          const linearDamping = requireNumber(args.linearDamping, "linearDamping");
          if (linearDamping < 0 || linearDamping > 100) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Physics linearDamping must be within 0 and 100.");
          }
          next.linearDamping = linearDamping;
        }
        if (args.angularDamping !== undefined) {
          const angularDamping = requireNumber(args.angularDamping, "angularDamping");
          if (angularDamping < 0 || angularDamping > 100) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Physics angularDamping must be within 0 and 100.");
          }
          next.angularDamping = angularDamping;
        }
        if (args.collisionLayer !== undefined) {
          const collisionLayer = requireInteger(args.collisionLayer, "collisionLayer");
          if (collisionLayer < 0 || collisionLayer > 31) {
            throw new HostError(ErrorCodes.commandFailed, "场景校验失败：Physics collisionLayer must be within 0..31.");
          }
          next.collisionLayer = collisionLayer;
        }
        if (args.trigger !== undefined) {
          next.trigger = requireBool(args.trigger, "trigger");
        }
        if (args.shape !== undefined) {
          if (args.shape === null) {
            delete next.shape;
            delete next.params;
            delete next.points;
            delete next.vertices;
            delete next.indices;
          } else {
            next.shape = pick<PhysicsBodyShape>(args.shape, ["box", "sphere", "plane", "convex", "trimesh"], "shape");
            delete next.params;
            delete next.points;
            delete next.vertices;
            delete next.indices;
          }
        }
        if (args.params !== undefined) {
          if (args.params === null) delete next.params;
          else next.params = requireNumberList(args.params, "params");
        }
        if (args.points !== undefined) {
          if (args.points === null) delete next.points;
          else next.points = requireNumberList(args.points, "points");
        }
        if (args.vertices !== undefined) {
          if (args.vertices === null) delete next.vertices;
          else next.vertices = requireNumberList(args.vertices, "vertices");
        }
        if (args.indices !== undefined) {
          if (args.indices === null) delete next.indices;
          else next.indices = requireIntegerList(args.indices, "indices");
        }
        validatePhysicsBodyShape(next);
        node.physicsBody = next;
        return;
      }
      case "applyLightingPreset": {
        const preset = requireString(args.preset, "preset").toLowerCase();
        const next = PRESET_WORLDS[preset];
        if (!next) throw new HostError(ErrorCodes.commandFailed, `未知灯光预设 '${preset}'`);
        this.document.world = {
          ...clone(next),
          hdri: this.document.world.hdri,
          environmentIntensity: this.document.world.environmentIntensity,
          rotationY: this.document.world.rotationY,
          post: this.document.world.post ? clone(this.document.world.post) : null,
        };
        return;
      }
      case "addNode": {
        const input = asRecord(args.node, "node");
        const parentId = args.parentId === undefined || args.parentId === null ? null : requireString(args.parentId, "parentId");
        const node = this.parseNewNode(input, parentId);
        if (this.document.nodes.some((item) => item.id === node.id)) {
          throw new HostError(ErrorCodes.commandFailed, `节点 '${node.id}' 已存在`);
        }
        if (parentId !== null && !this.document.nodes.some((item) => item.id === parentId)) {
          throw new HostError(ErrorCodes.commandFailed, `父节点 '${parentId}' 不存在`);
        }
        this.document.nodes.push(node);
        return;
      }
      case "deleteNode": {
        const nodeId = requireString(args.nodeId, "nodeId");
        this.requireNode(nodeId);
        const removed = descendantIds(this.document.nodes, nodeId);
        this.document.nodes = this.document.nodes.filter((node) => !removed.has(node.id));
        if (this.selectedId !== null && removed.has(this.selectedId)) this.selectedId = null;
        return;
      }
      case "duplicateNode": {
        const nodeId = requireString(args.nodeId, "nodeId");
        const newId = requireString(args.newId, "newId");
        const source = this.requireNode(nodeId);
        if (this.document.nodes.some((item) => item.id === newId)) {
          throw new HostError(ErrorCodes.commandFailed, `节点 '${newId}' 已存在`);
        }
        const copy = clone(source);
        copy.id = newId;
        copy.name = `${source.name} Copy`;
        const index = this.lastSubtreeIndex(nodeId);
        this.document.nodes.splice(index + 1, 0, copy);
        this.selectedId = newId;
        return;
      }
      case "moveAnimationKeyframe": {
        const clip = this.requireClip(requireString(args.clipId, "clipId"));
        const trackIndex = requireInteger(args.trackIndex, "trackIndex");
        const keyframeIndex = requireInteger(args.keyframeIndex, "keyframeIndex");
        const newTime = requireNumber(args.newTime, "newTime");
        const track = clip.tracks[trackIndex];
        if (!track) throw new HostError(ErrorCodes.invalidArguments, `轨道索引 ${trackIndex} 超出范围`);
        const keyframe = track.keyframes[keyframeIndex];
        if (!keyframe) throw new HostError(ErrorCodes.invalidArguments, `关键帧索引 ${keyframeIndex} 超出范围`);
        if (newTime < 0 || newTime > clip.duration) {
          throw new HostError(ErrorCodes.invalidArguments, "关键帧时间必须在片段时长范围内");
        }
        keyframe.time = newTime;
        track.keyframes.sort((left, right) => left.time - right.time);
        return;
      }
      case "setAnimationClipRange": {
        const clip = this.requireClip(requireString(args.clipId, "clipId"));
        const start = requireNumber(args.start, "start");
        const end = requireNumber(args.end, "end");
        if (start < 0 || end <= start || end > clip.duration) {
          throw new HostError(ErrorCodes.invalidArguments, "裁剪范围必须满足 0 ≤ start < end ≤ duration");
        }
        clip.tracks = clip.tracks
          .map((track) => ({
            ...track,
            keyframes: track.keyframes
              .filter((keyframe) => keyframe.time >= start - 1e-9 && keyframe.time <= end + 1e-9)
              .map((keyframe) => ({ ...keyframe, time: keyframe.time - start }))
              .sort((left, right) => left.time - right.time),
          }))
          .filter((track) => track.keyframes.length >= 2);
        clip.duration = end - start;
        return;
      }
      default:
        throw new HostError(ErrorCodes.unknownCommand, `未知命令 '${command}'`);
    }
  }

  private requireClip(clipId: string): AnimationClipDto {
    const clip = this.document.animations.find((item) => item.id === clipId);
    if (!clip) throw new HostError(ErrorCodes.commandFailed, `动画片段 '${clipId}' 不存在`);
    return clip;
  }

  private parseNewNode(input: Record<string, unknown>, parentId: string | null): DemoNode {
    const id = requireString(input.id, "node.id");
    const name = requireString(input.name, "node.name");
    const kind = pick<NodeKind>(input.kind, ["group", "mesh", "light", "camera", "anchor"], "node.kind");
    const transformInput = input.transform === undefined ? {} : asRecord(input.transform, "node.transform");
    const transform = {
      translation: transformInput.translation === undefined ? [0, 0, 0] : numberArray(transformInput.translation, 3, "node.transform.translation"),
      rotation: transformInput.rotation === undefined ? [0, 0, 0, 1] : numberArray(transformInput.rotation, 4, "node.transform.rotation"),
      scale: transformInput.scale === undefined ? [1, 1, 1] : numberArray(transformInput.scale, 3, "node.transform.scale"),
    };
    let geometry: GeometryDto | null = null;
    if (input.geometry !== undefined && input.geometry !== null) {
      const raw = asRecord(input.geometry, "node.geometry");
      geometry = {
        kind: pick<GeometryKind>(raw.kind, ["box", "plane", "sphere", "external"], "node.geometry.kind"),
        size: raw.size === undefined || raw.size === null ? null : numberArray(raw.size, 3, "node.geometry.size"),
        radius: nullableNumber(raw.radius, "node.geometry.radius"),
        segments: raw.segments === undefined || raw.segments === null ? null : Math.trunc(requireNumber(raw.segments, "node.geometry.segments")),
        assetId: typeof raw.assetId === "string" ? raw.assetId : null,
        uri: typeof raw.uri === "string" ? raw.uri : null,
        node: typeof raw.node === "string" ? raw.node : null,
      };
    }
    let light: LightDto | null = null;
    if (input.light !== undefined && input.light !== null) {
      const raw = asRecord(input.light, "node.light");
      light = {
        kind: pick<LightKind>(raw.kind, ["directional", "point", "spot"], "node.light.kind"),
        color: raw.color === undefined ? [1, 1, 1] : numberArray(raw.color, 3, "node.light.color"),
        intensity: raw.intensity === undefined ? 1 : requireNumber(raw.intensity, "node.light.intensity"),
        range: nullableNumber(raw.range, "node.light.range"),
        innerConeAngle: nullableNumber(raw.innerConeAngle, "node.light.innerConeAngle"),
        outerConeAngle: nullableNumber(raw.outerConeAngle, "node.light.outerConeAngle"),
      };
    }
    let camera: CameraDto | null = null;
    if (input.camera !== undefined && input.camera !== null) {
      const raw = asRecord(input.camera, "node.camera");
      camera = {
        kind: pick<CameraKind>(raw.kind, ["perspective", "orthographic"], "node.camera.kind"),
        aspectRatio: nullableNumber(raw.aspectRatio, "node.camera.aspectRatio"),
        yfov: nullableNumber(raw.yfov, "node.camera.yfov"),
        znear: nullableNumber(raw.znear, "node.camera.znear"),
        zfar: nullableNumber(raw.zfar, "node.camera.zfar"),
        xmag: nullableNumber(raw.xmag, "node.camera.xmag"),
        ymag: nullableNumber(raw.ymag, "node.camera.ymag"),
      };
    }
    return {
      id,
      name,
      kind,
      parentId,
      opaque: input.opaque === true,
      transform,
      geometry,
      materialId: typeof input.materialId === "string" ? input.materialId : null,
      light,
      camera,
      tags: Array.isArray(input.tags) ? input.tags.filter((tag): tag is string => typeof tag === "string") : [],
    };
  }

  private requireNode(nodeId: string): DemoNode {
    const node = this.document.nodes.find((item) => item.id === nodeId);
    if (!node) throw new HostError(ErrorCodes.notFound, `节点 '${nodeId}' 不存在`);
    return node;
  }

  private requireEditable(nodeId: string): DemoNode {
    const node = this.requireNode(nodeId);
    if (node.opaque) throw new HostError(ErrorCodes.commandFailed, `节点 '${nodeId}' 由代码生成，只读`);
    return node;
  }

  private ensureSelection(): void {
    if (this.selectedId !== null && !this.document.nodes.some((node) => node.id === this.selectedId)) {
      this.selectedId = null;
    }
  }

  private lastSubtreeIndex(nodeId: string): number {
    const index = this.document.nodes.findIndex((node) => node.id === nodeId);
    const subtree = descendantIds(this.document.nodes, nodeId);
    let last = index;
    for (let cursor = index + 1; cursor < this.document.nodes.length; cursor++) {
      if (subtree.has(this.document.nodes[cursor].id)) last = cursor;
    }
    return last;
  }

  private hash(value: string): string {
    let primary = 0x811c9dc5;
    let secondary = 0x01000193;
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      primary = Math.imul(primary ^ code, 0x01000193) >>> 0;
      secondary = Math.imul(secondary + code, 0x85ebca6b) >>> 0;
    }
    return primary.toString(16).padStart(8, "0") + secondary.toString(16).padStart(8, "0");
  }

  private recordAudit(commandId: string, args: Record<string, unknown>, before: string, after: string): void {
    const target = typeof args.nodeId === "string" ? args.nodeId : typeof args.clipId === "string" ? args.clipId : "";
    this.audit.unshift({
      sequence: ++this.auditSequence,
      timestamp: new Date().toISOString(),
      commandId,
      title: target ? `${commandId} ${target}` : commandId,
      beforeHash: this.hash(before),
      afterHash: this.hash(after),
    });
    if (this.audit.length > 500) this.audit.length = 500;
  }

  private snapshotList(): SceneSnapshotInfoDto[] {
    return clone(this.snapshots.map((entry) => entry.info));
  }

  private createSnapshot(reason: string): SceneSnapshotInfoDto {
    const json = JSON.stringify(this.document);
    const bytes = new TextEncoder().encode(json).length;
    const info: SceneSnapshotInfoDto = {
      id: `demo-${String(++this.snapshotCounter).padStart(4, "0")}-${reason.toLowerCase()}`,
      reason,
      createdAt: new Date().toISOString(),
      files: [{ name: "demo.scene.json", sha256: this.hash(json), size: bytes }],
      totalBytes: bytes,
    };
    this.snapshots.unshift({ info, documentJson: json });
    return info;
  }

  private snapshot(): WorkbenchSnapshot {
    const document = this.document;
    const selected = this.selectedId === null ? null : document.nodes.find((node) => node.id === this.selectedId) ?? null;
    return {
      protocolVersion: WORKBENCH_PROTOCOL_VERSION,
      scene: { id: document.id, name: document.name, schemaVersion: document.schemaVersion },
      tree: buildTree(document.nodes),
      nodeCount: document.nodes.length,
      materials: clone(document.materials),
      world: clone(document.world),
      physics: clone(document.physics),
      animations: clone(document.animations),
      problems: [],
      selection: selected ? buildSelection(document, selected) : null,
      history: {
        undoCount: this.undoStack.length,
        redoCount: this.redoStack.length,
        capacity: 100,
        dirty: this.dirty,
        canUndo: this.undoStack.length > 0,
        canRedo: this.redoStack.length > 0,
      },
    };
  }
}

interface PropertyRules {
  kind?: readonly string[];
  color?: number;
  baseColor?: number;
  emissive?: number;
  alphaMode?: readonly AlphaMode[];
}

function applyPostPatch(current: PostSettingsDto | null, raw: unknown): PostSettingsDto | null {
  if (raw === null) return null;
  const patch = asRecord(raw, "post");
  const post: PostSettingsDto = current
    ? clone(current)
    : { bloom: null, ao: null, dof: null, smaa: true, vignette: 0, grain: 0 };
  if (patch.bloom !== undefined) {
    if (patch.bloom === null) post.bloom = null;
    else {
      const value = asRecord(patch.bloom, "post.bloom");
      const base = post.bloom ?? { threshold: 0.8, strength: 0.35, radius: 0.4 };
      post.bloom = {
        threshold: value.threshold === undefined ? base.threshold : requireNumber(value.threshold, "post.bloom.threshold"),
        strength: value.strength === undefined ? base.strength : requireNumber(value.strength, "post.bloom.strength"),
        radius: value.radius === undefined ? base.radius : requireNumber(value.radius, "post.bloom.radius"),
      };
    }
  }
  if (patch.ao !== undefined) {
    if (patch.ao === null) post.ao = null;
    else {
      const value = asRecord(patch.ao, "post.ao");
      const base = post.ao ?? { enabled: true, radius: 0.25, intensity: 1 };
      if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
        throw new HostError(ErrorCodes.invalidArguments, "post.ao.enabled 必须是布尔值");
      }
      post.ao = {
        enabled: value.enabled === undefined ? base.enabled : (value.enabled as boolean),
        radius: value.radius === undefined ? base.radius : requireNumber(value.radius, "post.ao.radius"),
        intensity: value.intensity === undefined ? base.intensity : requireNumber(value.intensity, "post.ao.intensity"),
      };
    }
  }
  if (patch.dof !== undefined) {
    if (patch.dof === null) post.dof = null;
    else {
      const value = asRecord(patch.dof, "post.dof");
      const base = post.dof ?? { enabled: false, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 };
      if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
        throw new HostError(ErrorCodes.invalidArguments, "post.dof.enabled 必须是布尔值");
      }
      post.dof = {
        enabled: value.enabled === undefined ? base.enabled : (value.enabled as boolean),
        focusDistance: value.focusDistance === undefined ? base.focusDistance : requireNumber(value.focusDistance, "post.dof.focusDistance"),
        aperture: value.aperture === undefined ? base.aperture : requireNumber(value.aperture, "post.dof.aperture"),
        focalLength: value.focalLength === undefined ? base.focalLength : requireNumber(value.focalLength, "post.dof.focalLength"),
      };
    }
  }
  if (patch.smaa !== undefined) {
    if (typeof patch.smaa !== "boolean") throw new HostError(ErrorCodes.invalidArguments, "post.smaa 必须是布尔值");
    post.smaa = patch.smaa;
  }
  if (patch.vignette !== undefined) post.vignette = requireNumber(patch.vignette, "post.vignette");
  if (patch.grain !== undefined) post.grain = requireNumber(patch.grain, "post.grain");
  return post;
}
function applyProperty(
  target: Record<string, unknown>,
  rawProperty: string,
  value: unknown,
  rules: PropertyRules,
): void {
  const property = rawProperty.charAt(0).toLowerCase() + rawProperty.slice(1);
  if (rules.kind && property === "kind") {
    target.kind = pick(value, rules.kind, "kind");
    return;
  }
  if (rules.color && property === "color") {
    target.color = numberArray(value, rules.color, "color");
    return;
  }
  if (rules.baseColor && property === "baseColor") {
    target.baseColor = numberArray(value, rules.baseColor, "baseColor");
    return;
  }
  if (rules.emissive && property === "emissive") {
    target.emissive = numberArray(value, rules.emissive, "emissive");
    return;
  }
  if (property === "doubleSided") {
    if (typeof value !== "boolean") throw new HostError(ErrorCodes.invalidArguments, "doubleSided 必须是布尔值");
    target.doubleSided = value;
    return;
  }
  if (rules.alphaMode && property === "alphaMode") {
    target.alphaMode = pick<AlphaMode>(value, rules.alphaMode, "alphaMode");
    return;
  }
  if (["metallic", "roughness", "intensity", "emissiveStrength", "clearcoat", "clearcoatRoughness"].includes(property)) {
    target[property] = requireNumber(value, property);
    return;
  }
  if (["alphaCutoff", "range", "innerConeAngle", "outerConeAngle", "aspectRatio", "yfov", "znear", "zfar", "xmag", "ymag"].includes(property)) {
    target[property] = nullableNumber(value, property);
    return;
  }
  throw new HostError(ErrorCodes.invalidArguments, `不支持的属性 '${rawProperty}'`);
}

export function createDemoTransport(): HostTransport {
  const host = new DemoHost();
  const listeners = new Set<(message: unknown) => void>();
  return {
    kind: "demo",
    send: (message) => {
      const response = host.handle(message);
      queueMicrotask(() => {
        for (const listener of listeners) listener(response);
      });
    },
    subscribe: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
  };
}
