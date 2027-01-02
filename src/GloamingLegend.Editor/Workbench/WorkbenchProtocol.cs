// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;

namespace GloamingLegend.Editor.Workbench;

public static class WorkbenchProtocol
{
    public const int Version = 1;
    public const string HostName = "gloaming-workbench-bridge";

    public static readonly IReadOnlyList<string> Capabilities =
    [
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
    ];
}

public static class WorkbenchErrorCodes
{
    public const string InvalidRequest = "GLW1001";
    public const string UnknownRequest = "GLW1002";
    public const string UnknownCommand = "GLW1003";
    public const string InvalidArguments = "GLW1004";
    public const string NoScene = "GLW1005";
    public const string ProtocolMismatch = "GLW1006";
    public const string CommandFailed = "GLW2001";
    public const string NotFound = "GLW2002";
    public const string SaveUnavailable = "GLW7001";
    public const string CapabilityUnavailable = "GLW7002";
}

public sealed record WorkbenchError(string Code, string Message);

public sealed record WorkbenchResponse(int Id, bool Ok, object? Result, WorkbenchError? Error);

public sealed record WorkbenchHello(int ProtocolVersion, string Host, IReadOnlyList<string> Capabilities);

public sealed record WorkbenchSceneDto(string Id, string Name, int SchemaVersion);

public sealed record WorkbenchTreeNodeDto(string Id, string Name, string Kind, bool Opaque, IReadOnlyList<WorkbenchTreeNodeDto> Children);

public sealed record WorkbenchTexturesDto(
    string? BaseColor,
    string? Normal,
    string? MetallicRoughness,
    string? Occlusion,
    string? Emissive);

public sealed record WorkbenchMaterialDto(
    string Id,
    string Name,
    IReadOnlyList<double> BaseColor,
    double Metallic,
    double Roughness,
    IReadOnlyList<double> Emissive,
    bool DoubleSided,
    string AlphaMode,
    double? AlphaCutoff,
    double EmissiveStrength,
    double Clearcoat,
    double ClearcoatRoughness,
    WorkbenchTexturesDto? Textures);

public sealed record WorkbenchGeometryDto(
    string Kind,
    IReadOnlyList<double>? Size,
    double? Radius,
    int? Segments,
    string? AssetId,
    string? Uri,
    string? Node);

public sealed record WorkbenchLightDto(
    string Kind,
    IReadOnlyList<double> Color,
    double Intensity,
    double? Range,
    double? InnerConeAngle,
    double? OuterConeAngle);

public sealed record WorkbenchCameraDto(
    string Kind,
    double? AspectRatio,
    double? Yfov,
    double? Znear,
    double? Zfar,
    double? Xmag,
    double? Ymag);

public sealed record WorkbenchFieldDto(string Id, string Label, string Value, bool ReadOnly);

public sealed record WorkbenchSectionDto(string Title, IReadOnlyList<WorkbenchFieldDto> Fields);

public sealed record WorkbenchPhysicsBodyDto(
    string Motion,
    double Friction,
    double Restitution,
    double LinearDamping,
    double AngularDamping,
    int CollisionLayer,
    bool Trigger,
    string? Shape = null,
    IReadOnlyList<double>? Params = null,
    IReadOnlyList<double>? Points = null,
    IReadOnlyList<double>? Vertices = null,
    IReadOnlyList<int>? Indices = null);

public sealed record WorkbenchPhysicsSolverDto(
    int VelocitySteps,
    int PositionSteps,
    double Baumgarte,
    double SpeculativeContactDistance,
    double PenetrationSlop,
    double MinVelocityForRestitution,
    double TimeBeforeSleep,
    double PointVelocitySleepThreshold);

public sealed record WorkbenchPhysicsAxisLimitDto(
    string Mode,
    double? Min,
    double? Max);

public sealed record WorkbenchPhysicsJointDto(
    string Id,
    string Kind,
    string BodyA,
    string BodyB,
    IReadOnlyList<double> PointA,
    IReadOnlyList<double> PointB,
    IReadOnlyList<double>? Axis,
    double? Min,
    double? Max,
    double? SpringFrequency,
    double? SpringDamping,
    IReadOnlyList<double>? AxisX,
    IReadOnlyList<double>? AxisY,
    IReadOnlyList<double>? AxisX2,
    IReadOnlyList<double>? AxisY2,
    IReadOnlyList<WorkbenchPhysicsAxisLimitDto>? LinearLimits,
    IReadOnlyList<WorkbenchPhysicsAxisLimitDto>? AngularLimits);

public sealed record WorkbenchPhysicsDto(
    bool Enabled,
    IReadOnlyList<double> Gravity,
    double FixedDeltaSeconds,
    int JointCount,
    IReadOnlyList<WorkbenchPhysicsJointDto> Joints,
    bool HasCollisionMatrix,
    IReadOnlyList<long>? CollisionMatrix,
    bool HasSolver,
    WorkbenchPhysicsSolverDto? Solver);

public sealed record WorkbenchTransformDto(IReadOnlyList<double> Translation, IReadOnlyList<double> Rotation, IReadOnlyList<double> Scale);

public sealed record WorkbenchSelectionDto(
    string NodeId,
    string Name,
    string Kind,
    string? ParentId,
    bool Opaque,
    bool ReadOnly,
    WorkbenchTransformDto Transform,
    string? MaterialId,
    WorkbenchMaterialDto? Material,
    WorkbenchGeometryDto? Geometry,
    WorkbenchLightDto? Light,
    WorkbenchCameraDto? Camera,
    WorkbenchPhysicsBodyDto? PhysicsBody,
    IReadOnlyList<string> Tags,
    IReadOnlyList<WorkbenchSectionDto> Sections);

public sealed record WorkbenchBloomDto(double Threshold, double Strength, double Radius);

public sealed record WorkbenchAoDto(bool Enabled, double Radius, double Intensity);

public sealed record WorkbenchDofDto(bool Enabled, double FocusDistance, double Aperture, double FocalLength);

public sealed record WorkbenchPostDto(
    WorkbenchBloomDto? Bloom,
    WorkbenchAoDto? Ao,
    WorkbenchDofDto? Dof,
    bool Smaa,
    double Vignette,
    double Grain);

public sealed record WorkbenchWorldDto(
    IReadOnlyList<double> BackgroundColor,
    IReadOnlyList<double> AmbientColor,
    double AmbientIntensity,
    string ToneMapping,
    double Exposure,
    string Preset,
    string? Hdri,
    double EnvironmentIntensity,
    double RotationY,
    WorkbenchPostDto? Post);

public sealed record WorkbenchHistoryDto(int UndoCount, int RedoCount, int Capacity, bool Dirty, bool CanUndo, bool CanRedo);

public sealed record WorkbenchAnimationKeyframeDto(double Time, IReadOnlyList<double> Value);

public sealed record WorkbenchAnimationTrackDto(string NodeId, string Property, IReadOnlyList<WorkbenchAnimationKeyframeDto> Keyframes);

public sealed record WorkbenchAnimationClipDto(string Id, string Name, double Duration, IReadOnlyList<WorkbenchAnimationTrackDto> Tracks);

public sealed record WorkbenchProblemDto(string Code, string Severity, string Path, string Message);

public sealed record WorkbenchSnapshotFileDto(string Name, string Sha256, long Size);

public sealed record WorkbenchSnapshotInfoDto(
    string Id,
    string Reason,
    DateTimeOffset CreatedAt,
    IReadOnlyList<WorkbenchSnapshotFileDto> Files,
    long TotalBytes);

public sealed record WorkbenchSnapshotListDto(IReadOnlyList<WorkbenchSnapshotInfoDto> Snapshots);

public sealed record WorkbenchSnapshotRestoreDto(
    string RestoredId,
    string? PreRestoreId,
    IReadOnlyList<WorkbenchSnapshotInfoDto> Snapshots);

public sealed record WorkbenchAuditEntryDto(
    long Sequence,
    DateTimeOffset Timestamp,
    string CommandId,
    string Title,
    string BeforeHash,
    string AfterHash);

public sealed record WorkbenchAuditListDto(IReadOnlyList<WorkbenchAuditEntryDto> Entries);

public sealed record WorkbenchDriftRequest(
    byte[] FaithfulPng,
    int Width,
    int Height,
    double ThresholdPercent);

public sealed record WorkbenchDriftResultDto(
    int Width,
    int Height,
    double MeanDiffPercent,
    double ChangedPixelRatio,
    double ThresholdPercent,
    bool Warning,
    string? Error,
    string FaithfulPng,
    string NativePng,
    string ReportPath);

public sealed record WorkbenchNativeDraftDto(bool Opened);

public sealed record WorkbenchViewportStateDto(JsonElement? State);

public sealed record WorkbenchViewportStateSavedDto(bool Saved);

public sealed record WorkbenchSnapshotDto(
    int ProtocolVersion,
    WorkbenchSceneDto Scene,
    IReadOnlyList<WorkbenchTreeNodeDto> Tree,
    int NodeCount,
    IReadOnlyList<WorkbenchMaterialDto> Materials,
    WorkbenchWorldDto World,
    WorkbenchPhysicsDto Physics,
    IReadOnlyList<WorkbenchAnimationClipDto> Animations,
    IReadOnlyList<WorkbenchProblemDto> Problems,
    WorkbenchSelectionDto? Selection,
    WorkbenchHistoryDto History);

internal sealed class WorkbenchBridgeException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
