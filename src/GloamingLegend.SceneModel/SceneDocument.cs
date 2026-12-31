// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Serialization;

namespace GloamingLegend.SceneModel;

public sealed class SceneDocument
{
    public required int SchemaVersion { get; set; } = SceneSchema.CurrentVersion;
    public required string Id { get; set; }
    public required string Name { get; set; }
    public required IReadOnlyList<SceneNode> Nodes { get; set; } = [];
    public required IReadOnlyList<Material> Materials { get; set; } = [];
    public required EnvironmentSettings Environment { get; set; } = new();
    public IReadOnlyList<SceneAsset> Assets { get; set; } = [];
    public PhysicsSettings? Physics { get; set; }
    public IReadOnlyList<AnimationClip> Animations { get; set; } = [];
}

[JsonConverter(typeof(LowercaseEnumConverter<AssetKind>))]
public enum AssetKind { Splat }

[JsonConverter(typeof(LowercaseEnumConverter<SplatFormat>))]
public enum SplatFormat { Ply, Spz }

/// <summary>Registry entry for external/derived scene assets (currently 3DGS splat libraries).</summary>
public sealed class SceneAsset
{
    public required string Id { get; set; }
    public required AssetKind Kind { get; set; }
    public required string Uri { get; set; }
    public required SplatFormat Format { get; set; }
    public int? GaussianCount { get; set; }
    public int? ShDegree { get; set; }
    public double? RuntimeBytes { get; set; }
}

public sealed class SceneNode
{
    public required string Id { get; set; }
    public required string Name { get; set; }
    public required NodeKind Kind { get; set; }
    public string? ParentId { get; set; }
    public Transform Transform { get; set; } = new();
    public GeometryRef? Geometry { get; set; }
    public string? MaterialId { get; set; }
    public LightSettings? Light { get; set; }
    public CameraSettings? Camera { get; set; }
    public PhysicsBodySettings? PhysicsBody { get; set; }
    public IReadOnlyList<string> Tags { get; set; } = [];
    public bool Opaque { get; set; }
    public IReadOnlyList<Anchor> Anchors { get; set; } = [];
    public IReadOnlyList<SlotReference> Slots { get; set; } = [];
}

public sealed class Transform
{
    public IReadOnlyList<double> Translation { get; set; } = [0, 0, 0];
    public IReadOnlyList<double> Rotation { get; set; } = [0, 0, 0, 1];
    public IReadOnlyList<double> Scale { get; set; } = [1, 1, 1];
}

public sealed class GeometryRef
{
    public required GeometryKind Kind { get; set; }
    public IReadOnlyList<double>? Size { get; set; }
    public double? Radius { get; set; }
    public int? Segments { get; set; }
    public string? AssetId { get; set; }
    public string? Uri { get; set; }
    public string? Node { get; set; }
}

public sealed class Material
{
    public required string Id { get; set; }
    public required string Name { get; set; }
    public IReadOnlyList<double> BaseColor { get; set; } = [1, 1, 1, 1];
    public double Metallic { get; set; }
    public double Roughness { get; set; } = 1;
    public IReadOnlyList<double> Emissive { get; set; } = [0, 0, 0];
    public bool DoubleSided { get; set; }
    public AlphaMode AlphaMode { get; set; }
    public double? AlphaCutoff { get; set; }
    public double EmissiveStrength { get; set; } = 1;
    public double Clearcoat { get; set; }
    public double ClearcoatRoughness { get; set; }
    public MaterialTextures? Textures { get; set; }
}

public sealed class MaterialTextures
{
    public TextureRef? BaseColor { get; set; }
    public TextureRef? Normal { get; set; }
    public TextureRef? MetallicRoughness { get; set; }
    public TextureRef? Occlusion { get; set; }
    public TextureRef? Emissive { get; set; }
}

public sealed class TextureRef
{
    public required string AssetId { get; set; }
    public int UvSet { get; set; }
}

public sealed class LightSettings
{
    public required LightKind Kind { get; set; }
    public IReadOnlyList<double> Color { get; set; } = [1, 1, 1];
    public double Intensity { get; set; } = 1;
    public double? Range { get; set; }
    public double? InnerConeAngle { get; set; }
    public double? OuterConeAngle { get; set; }
}

public sealed class CameraSettings
{
    public required CameraKind Kind { get; set; }
    public double? AspectRatio { get; set; }
    public double? Yfov { get; set; }
    public double? Znear { get; set; }
    public double? Zfar { get; set; }
    public double? Xmag { get; set; }
    public double? Ymag { get; set; }
}

public sealed class EnvironmentSettings
{
    public IReadOnlyList<double> BackgroundColor { get; set; } = [0.02, 0.022, 0.025];
    public IReadOnlyList<double> AmbientColor { get; set; } = [1, 1, 1];
    public double AmbientIntensity { get; set; } = 0.2;
    public ToneMappingKind ToneMapping { get; set; } = ToneMappingKind.Linear;
    public double Exposure { get; set; } = 1.0;
    public string Preset { get; set; } = "custom";
    public string? Hdri { get; set; }
    public double EnvironmentIntensity { get; set; } = 1;
    public double RotationY { get; set; }
    public PostSettings? Post { get; set; }
}

[JsonConverter(typeof(LowercaseEnumConverter<PhysicsMotionKind>))]
public enum PhysicsMotionKind { Static, Dynamic, Kinematic }

[JsonConverter(typeof(LowercaseEnumConverter<PhysicsBodyShapeKind>))]
public enum PhysicsBodyShapeKind { Box, Sphere, Plane, Convex, Trimesh }

public sealed class PhysicsSettings
{
    public IReadOnlyList<double> Gravity { get; set; } = [0, -9.81, 0];
    public double FixedDeltaSeconds { get; set; } = 1.0 / 60.0;
    public IReadOnlyList<long>? CollisionMatrix { get; set; }
    public PhysicsSolverSettings? Solver { get; set; }
    public IReadOnlyList<PhysicsJointSettings> Joints { get; set; } = [];
}

public sealed class PhysicsSolverSettings
{
    public int VelocitySteps { get; set; } = 10;
    public int PositionSteps { get; set; } = 2;
    public double Baumgarte { get; set; } = 0.2;
    public double SpeculativeContactDistance { get; set; } = 0.02;
    public double PenetrationSlop { get; set; } = 0.02;
    public double MinVelocityForRestitution { get; set; } = 1.0;
    public double TimeBeforeSleep { get; set; } = 0.5;
    public double PointVelocitySleepThreshold { get; set; } = 0.03;
}

[JsonConverter(typeof(LowercaseEnumConverter<PhysicsJointKind>))]
public enum PhysicsJointKind { Distance, Point, Hinge, Slider, SixDof }

[JsonConverter(typeof(LowercaseEnumConverter<PhysicsAxisMode>))]
public enum PhysicsAxisMode { Fixed, Free, Limited }

public sealed class PhysicsAxisLimit
{
    public PhysicsAxisMode Mode { get; set; } = PhysicsAxisMode.Fixed;
    public double? Min { get; set; }
    public double? Max { get; set; }
}

public sealed class PhysicsJointSettings
{
    public string Id { get; set; } = string.Empty;
    public PhysicsJointKind Kind { get; set; } = PhysicsJointKind.Distance;
    public string BodyA { get; set; } = string.Empty;
    public string BodyB { get; set; } = string.Empty;
    public IReadOnlyList<double> PointA { get; set; } = [0, 0, 0];
    public IReadOnlyList<double> PointB { get; set; } = [0, 0, 0];
    public IReadOnlyList<double>? Axis { get; set; }
    public double? Min { get; set; }
    public double? Max { get; set; }
    public double? SpringFrequency { get; set; }
    public double? SpringDamping { get; set; }
    public IReadOnlyList<double>? AxisX { get; set; }
    public IReadOnlyList<double>? AxisY { get; set; }
    public IReadOnlyList<double>? AxisX2 { get; set; }
    public IReadOnlyList<double>? AxisY2 { get; set; }
    public IReadOnlyList<PhysicsAxisLimit>? LinearLimits { get; set; }
    public IReadOnlyList<PhysicsAxisLimit>? AngularLimits { get; set; }
}

public sealed class PhysicsBodySettings
{
    public PhysicsMotionKind Motion { get; set; } = PhysicsMotionKind.Static;
    public PhysicsBodyShapeKind? Shape { get; set; }
    public IReadOnlyList<double>? Params { get; set; }
    public IReadOnlyList<double>? Points { get; set; }
    public IReadOnlyList<double>? Vertices { get; set; }
    public IReadOnlyList<int>? Indices { get; set; }
    public double Friction { get; set; } = 0.5;
    public double Restitution { get; set; }
    public double LinearDamping { get; set; } = 0.05;
    public double AngularDamping { get; set; } = 0.05;
    public int CollisionLayer { get; set; }
    public bool Trigger { get; set; }
}

public sealed class PostSettings
{
    public BloomSettings? Bloom { get; set; }
    public AmbientOcclusionSettings? Ao { get; set; }
    public DepthOfFieldSettings? Dof { get; set; }
    public bool Smaa { get; set; } = true;
    public double Vignette { get; set; }
    public double Grain { get; set; }
}

public sealed class BloomSettings
{
    public double Threshold { get; set; } = 0.8;
    public double Strength { get; set; } = 0.35;
    public double Radius { get; set; } = 0.4;
}

public sealed class AmbientOcclusionSettings
{
    public bool Enabled { get; set; } = true;
    public double Radius { get; set; } = 0.25;
    public double Intensity { get; set; } = 1;
}

public sealed class DepthOfFieldSettings
{
    public bool Enabled { get; set; }
    public double FocusDistance { get; set; } = 0.02;
    public double Aperture { get; set; } = 0.0001;
    public double FocalLength { get; set; } = 50;
}

public sealed class Anchor
{
    public required string Name { get; set; }
    public IReadOnlyList<double> Translation { get; set; } = [0, 0, 0];
    public IReadOnlyList<double> Rotation { get; set; } = [0, 0, 0, 1];
}

public sealed class AnimationClip
{
    public required string Id { get; set; }
    public required string Name { get; set; }
    public double Duration { get; set; }
    public IReadOnlyList<AnimationTrack> Tracks { get; set; } = [];
}

public sealed class AnimationTrack
{
    public required string NodeId { get; set; }
    public required AnimationProperty Property { get; set; }
    public IReadOnlyList<AnimationKeyframe> Keyframes { get; set; } = [];
}

public sealed class AnimationKeyframe
{
    public double Time { get; set; }
    public IReadOnlyList<double> Value { get; set; } = [];
}

public sealed class SlotReference
{
    public required string Name { get; set; }
    public required string TargetNodeId { get; set; }
}

public static class SceneSchema
{
    public const int CurrentVersion = 2;
}

[JsonConverter(typeof(LowercaseEnumConverter<NodeKind>))]
public enum NodeKind { Group, Mesh, Light, Camera, Anchor }

[JsonConverter(typeof(LowercaseEnumConverter<GeometryKind>))]
public enum GeometryKind { Box, Plane, Sphere, External }

[JsonConverter(typeof(LowercaseEnumConverter<AlphaMode>))]
public enum AlphaMode { Opaque, Mask, Blend }

[JsonConverter(typeof(LowercaseEnumConverter<LightKind>))]
public enum LightKind { Directional, Point, Spot }

[JsonConverter(typeof(LowercaseEnumConverter<ToneMappingKind>))]
public enum ToneMappingKind { Linear, Aces, AgX, Reinhard }

[JsonConverter(typeof(LowercaseEnumConverter<CameraKind>))]
public enum CameraKind { Perspective, Orthographic }
[JsonConverter(typeof(LowercaseEnumConverter<AnimationProperty>))]
public enum AnimationProperty { Translation, Rotation, Scale }