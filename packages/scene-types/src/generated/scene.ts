/* AUTO-GENERATED — DO NOT EDIT. Run npm run generate:types. */
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export type Id = string;
export type DisplayName = string;
export type SceneNode = {
  id: Id;
  name: DisplayName;
  kind: "group" | "mesh" | "light" | "camera" | "anchor";
  parentId?: Id | null;
  transform?: Transform;
  geometry?: Geometry | null;
  materialId?: Id | null;
  light?: Light | null;
  camera?: Camera | null;
  physicsBody?: PhysicsBody | null;
  tags?: string[];
  opaque?: boolean;
  anchors?: Anchor[];
  slots?: SlotReference[];
};
/**
 * @minItems 3
 * @maxItems 3
 */
export type Translation = [number, number, number];
/**
 * @minItems 4
 * @maxItems 4
 */
export type Rotation = [number, number, number, number];
/**
 * @minItems 3
 * @maxItems 3
 */
export type Scale = [number, number, number];
export type Geometry =
  | {
      kind: "box";
      /**
       * @minItems 3
       * @maxItems 3
       */
      size?: [number, number, number];
    }
  | {
      kind: "plane";
      /**
       * @minItems 2
       * @maxItems 2
       */
      size?: [number, number];
    }
  | {
      kind: "sphere";
      radius?: number;
      segments?: number;
    }
  | {
      kind: "external";
      uri: string;
      node?: string | null;
      assetId?: string;
    };
export type Light = {
  kind: "directional" | "point" | "spot";
  color?: RgbColor;
  intensity?: number;
  range?: number | null;
  innerConeAngle?: number;
  outerConeAngle?: number;
};
/**
 * @minItems 3
 * @maxItems 3
 */
export type RgbColor = [number, number, number];
export type Camera =
  | {
      kind: "perspective";
      aspectRatio?: number | null;
      yfov?: number;
      znear?: number;
      zfar?: number | null;
    }
  | {
      kind: "orthographic";
      xmag?: number;
      ymag?: number;
      znear?: number;
      zfar?: number;
    };
export type Material = {
  id: Id;
  name: DisplayName;
  /**
   * @minItems 4
   * @maxItems 4
   */
  baseColor?: [number, number, number, number];
  metallic?: number;
  roughness?: number;
  /**
   * @minItems 3
   * @maxItems 3
   */
  emissive?: [number, number, number];
  doubleSided?: boolean;
  alphaMode?: "opaque" | "mask" | "blend";
  alphaCutoff?: number;
  emissiveStrength?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  textures?: MaterialTextures;
};
/**
 * @minItems 3
 * @maxItems 3
 */
export type RgbColor1 = [number, number, number];
/**
 * @minItems 3
 * @maxItems 3
 */
export type RgbColor2 = [number, number, number];

/**
 * Machine-readable contract for GloamingLegend schemaVersion 2 scene documents.
 */
export interface SceneDocument {
  schemaVersion: 2;
  id: Id;
  name: DisplayName;
  nodes: SceneNode[];
  materials: Material[];
  environment: Environment;
  assets?: Asset[];
  physics?: Physics;
  animations?: AnimationClip[];
}
export interface Transform {
  translation?: Translation;
  rotation?: Rotation;
  scale?: Scale;
}
export interface PhysicsBody {
  motion?: "static" | "dynamic" | "kinematic";
  shape?: "box" | "sphere" | "plane" | "convex" | "trimesh";
  params?: number[];
  points?: number[];
  vertices?: number[];
  indices?: number[];
  friction?: number;
  restitution?: number;
  linearDamping?: number;
  angularDamping?: number;
  collisionLayer?: number;
  trigger?: boolean;
}
export interface Anchor {
  name: Id;
  translation?: Translation;
  rotation?: Rotation;
}
export interface SlotReference {
  name: Id;
  targetNodeId: Id;
}
export interface MaterialTextures {
  baseColor?: TextureRef;
  normal?: TextureRef;
  metallicRoughness?: TextureRef;
  occlusion?: TextureRef;
  emissive?: TextureRef;
}
export interface TextureRef {
  assetId: Id;
  uvSet?: number;
}
export interface Environment {
  backgroundColor?: RgbColor1;
  ambientColor?: RgbColor2;
  ambientIntensity?: number;
  toneMapping?: "linear" | "aces" | "agx" | "reinhard";
  exposure?: number;
  preset?: "custom" | "studio" | "sunset" | "night";
  hdri?: Id;
  environmentIntensity?: number;
  rotationY?: number;
  post?: PostSettings;
}
export interface PostSettings {
  bloom?: BloomSettings;
  ao?: AoSettings;
  dof?: DofSettings;
  smaa?: boolean;
  vignette?: number;
  grain?: number;
}
export interface BloomSettings {
  threshold?: number;
  strength?: number;
  radius?: number;
}
export interface AoSettings {
  enabled?: boolean;
  radius?: number;
  intensity?: number;
}
export interface DofSettings {
  enabled?: boolean;
  focusDistance?: number;
  aperture?: number;
  focalLength?: number;
}
export interface Asset {
  id: Id;
  kind: "splat";
  uri: string;
  format: "ply" | "spz";
  gaussianCount?: number;
  shDegree?: number;
  runtimeBytes?: number;
}
export interface Physics {
  /**
   * @minItems 3
   * @maxItems 3
   */
  gravity?: [number, number, number];
  fixedDeltaSeconds?: number;
  /**
   * @minItems 32
   * @maxItems 32
   */
  collisionMatrix?: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number
  ];
  solver?: PhysicsSolver;
  joints?: PhysicsJoint[];
}
export interface PhysicsSolver {
  velocitySteps?: number;
  positionSteps?: number;
  baumgarte?: number;
  speculativeContactDistance?: number;
  penetrationSlop?: number;
  minVelocityForRestitution?: number;
  timeBeforeSleep?: number;
  pointVelocitySleepThreshold?: number;
}
export interface PhysicsJoint {
  id: string;
  kind: "distance" | "point" | "hinge" | "slider" | "sixdof";
  bodyA: string;
  bodyB: string;
  /**
   * @minItems 3
   * @maxItems 3
   */
  pointA: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  pointB: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  axis?: [number, number, number];
  min?: number;
  max?: number;
  springFrequency?: number;
  springDamping?: number;
  /**
   * @minItems 3
   * @maxItems 3
   */
  axisX?: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  axisY?: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  axisX2?: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  axisY2?: [number, number, number];
  /**
   * @minItems 3
   * @maxItems 3
   */
  linearLimits?: [PhysicsAxisLimit, PhysicsAxisLimit, PhysicsAxisLimit];
  /**
   * @minItems 3
   * @maxItems 3
   */
  angularLimits?: [PhysicsAxisLimit, PhysicsAxisLimit, PhysicsAxisLimit];
}
export interface PhysicsAxisLimit {
  mode: "fixed" | "free" | "limited";
  min?: number;
  max?: number;
}
export interface AnimationClip {
  id: Id;
  name: DisplayName;
  duration: number;
  tracks: AnimationTrack[];
}
export interface AnimationTrack {
  nodeId: Id;
  property: "translation" | "rotation" | "scale";
  /**
   * @minItems 2
   */
  keyframes: [AnimationKeyframe, AnimationKeyframe, ...AnimationKeyframe[]];
}
export interface AnimationKeyframe {
  time: number;
  /**
   * @minItems 3
   * @maxItems 4
   */
  value: [number, number, number] | [number, number, number, number];
}

export type NodeKind = SceneNode["kind"];
export type GeometryKind = Geometry["kind"];
export type LightKind = Light["kind"];
export type CameraKind = Camera["kind"];
export type AlphaMode = NonNullable<Material["alphaMode"]>;

