// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

internal static class SceneCloner
{
    public static IReadOnlyList<double> Copy(IReadOnlyList<double> values) => Array.AsReadOnly(values.ToArray());

    public static SceneNode Clone(SceneNode source)
    {
        return new SceneNode
        {
            Id = source.Id,
            Name = source.Name,
            Kind = source.Kind,
            ParentId = source.ParentId,
            Transform = new Transform
            {
                Translation = Copy(source.Transform.Translation),
                Rotation = Copy(source.Transform.Rotation),
                Scale = Copy(source.Transform.Scale),
            },
            Geometry = source.Geometry is null ? null : CloneGeometry(source.Geometry),
            MaterialId = source.MaterialId,
            Light = source.Light is null ? null : CloneLight(source.Light),
            Camera = source.Camera is null ? null : CloneCamera(source.Camera),
            PhysicsBody = source.PhysicsBody is null ? null : ClonePhysicsBody(source.PhysicsBody),
            Tags = Array.AsReadOnly(source.Tags.ToArray()),
            Opaque = source.Opaque,
            Anchors = source.Anchors.Select(anchor => new Anchor
            {
                Name = anchor.Name,
                Translation = Copy(anchor.Translation),
                Rotation = Copy(anchor.Rotation),
            }).ToList().AsReadOnly(),
            Slots = source.Slots.Select(slot => new SlotReference
            {
                Name = slot.Name,
                TargetNodeId = slot.TargetNodeId,
            }).ToList().AsReadOnly(),
        };
    }

    public static GeometryRef CloneGeometry(GeometryRef source)
    {
        return new GeometryRef
        {
            Kind = source.Kind,
            Size = source.Size is null ? null : Copy(source.Size),
            Radius = source.Radius,
            Segments = source.Segments,
            AssetId = source.AssetId,
            Uri = source.Uri,
            Node = source.Node,
        };
    }

    public static LightSettings CloneLight(LightSettings source)
    {
        return new LightSettings
        {
            Kind = source.Kind,
            Color = Copy(source.Color),
            Intensity = source.Intensity,
            Range = source.Range,
            InnerConeAngle = source.InnerConeAngle,
            OuterConeAngle = source.OuterConeAngle,
        };
    }

    public static CameraSettings CloneCamera(CameraSettings source)
    {
        return new CameraSettings
        {
            Kind = source.Kind,
            AspectRatio = source.AspectRatio,
            Yfov = source.Yfov,
            Znear = source.Znear,
            Zfar = source.Zfar,
            Xmag = source.Xmag,
            Ymag = source.Ymag,
        };
    }

    public static PhysicsBodySettings ClonePhysicsBody(PhysicsBodySettings source)
    {
        return new PhysicsBodySettings
        {
            Motion = source.Motion,
            Shape = source.Shape,
            Params = source.Params is null ? null : source.Params.ToArray(),
            Points = source.Points is null ? null : source.Points.ToArray(),
            Vertices = source.Vertices is null ? null : source.Vertices.ToArray(),
            Indices = source.Indices is null ? null : source.Indices.ToArray(),
            Friction = source.Friction,
            Restitution = source.Restitution,
            LinearDamping = source.LinearDamping,
            AngularDamping = source.AngularDamping,
            CollisionLayer = source.CollisionLayer,
            Trigger = source.Trigger,
        };
    }

    public static PhysicsSolverSettings ClonePhysicsSolver(PhysicsSolverSettings source)
    {
        return new PhysicsSolverSettings
        {
            VelocitySteps = source.VelocitySteps,
            PositionSteps = source.PositionSteps,
            Baumgarte = source.Baumgarte,
            SpeculativeContactDistance = source.SpeculativeContactDistance,
            PenetrationSlop = source.PenetrationSlop,
            MinVelocityForRestitution = source.MinVelocityForRestitution,
            TimeBeforeSleep = source.TimeBeforeSleep,
            PointVelocitySleepThreshold = source.PointVelocitySleepThreshold,
        };
    }

    public static IReadOnlyList<long>? CloneCollisionMatrix(IReadOnlyList<long>? source)
    {
        return source is null ? null : Array.AsReadOnly(source.ToArray());
    }

    public static IReadOnlyList<PhysicsJointSettings> ClonePhysicsJoints(IReadOnlyList<PhysicsJointSettings> source)
    {
        return source.Select(ClonePhysicsJoint).ToList().AsReadOnly();
    }

    public static PhysicsJointSettings ClonePhysicsJoint(PhysicsJointSettings source)
    {
        return new PhysicsJointSettings
        {
            Id = source.Id,
            Kind = source.Kind,
            BodyA = source.BodyA,
            BodyB = source.BodyB,
            PointA = Copy(source.PointA),
            PointB = Copy(source.PointB),
            Axis = source.Axis is null ? null : Copy(source.Axis),
            Min = source.Min,
            Max = source.Max,
            SpringFrequency = source.SpringFrequency,
            SpringDamping = source.SpringDamping,
            AxisX = source.AxisX is null ? null : Copy(source.AxisX),
            AxisY = source.AxisY is null ? null : Copy(source.AxisY),
            AxisX2 = source.AxisX2 is null ? null : Copy(source.AxisX2),
            AxisY2 = source.AxisY2 is null ? null : Copy(source.AxisY2),
            LinearLimits = CloneAxisLimits(source.LinearLimits),
            AngularLimits = CloneAxisLimits(source.AngularLimits),
        };
    }

    public static PhysicsSettings ClonePhysics(PhysicsSettings source)
    {
        return new PhysicsSettings
        {
            Gravity = Copy(source.Gravity),
            FixedDeltaSeconds = source.FixedDeltaSeconds,
            CollisionMatrix = CloneCollisionMatrix(source.CollisionMatrix),
            Solver = source.Solver is null ? null : ClonePhysicsSolver(source.Solver),
            Joints = ClonePhysicsJoints(source.Joints),
        };
    }

    private static IReadOnlyList<PhysicsAxisLimit>? CloneAxisLimits(IReadOnlyList<PhysicsAxisLimit>? source)
    {
        return source?.Select(item => new PhysicsAxisLimit { Mode = item.Mode, Min = item.Min, Max = item.Max }).ToList().AsReadOnly();
    }

    public static EnvironmentSettings Clone(EnvironmentSettings source)
    {
        return new EnvironmentSettings
        {
            BackgroundColor = Copy(source.BackgroundColor),
            AmbientColor = Copy(source.AmbientColor),
            AmbientIntensity = source.AmbientIntensity,
            ToneMapping = source.ToneMapping,
            Exposure = source.Exposure,
            Preset = source.Preset,
            Hdri = source.Hdri,
            EnvironmentIntensity = source.EnvironmentIntensity,
            RotationY = source.RotationY,
            Post = ClonePost(source.Post),
        };
    }

    internal static PostSettings? ClonePost(PostSettings? source)
    {
        if (source is null) return null;
        return new PostSettings
        {
            Bloom = source.Bloom is null ? null : new BloomSettings
            {
                Threshold = source.Bloom.Threshold,
                Strength = source.Bloom.Strength,
                Radius = source.Bloom.Radius,
            },
            Ao = source.Ao is null ? null : new AmbientOcclusionSettings
            {
                Enabled = source.Ao.Enabled,
                Radius = source.Ao.Radius,
                Intensity = source.Ao.Intensity,
            },
            Dof = source.Dof is null ? null : new DepthOfFieldSettings
            {
                Enabled = source.Dof.Enabled,
                FocusDistance = source.Dof.FocusDistance,
                Aperture = source.Dof.Aperture,
                FocalLength = source.Dof.FocalLength,
            },
            Smaa = source.Smaa,
            Vignette = source.Vignette,
            Grain = source.Grain,
        };
    }
}
