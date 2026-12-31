namespace GloamingLegend.SceneModel;

internal static class SceneModelCloner
{
    public static SceneDocument Clone(SceneDocument source)
    {
        return new SceneDocument
        {
            SchemaVersion = source.SchemaVersion,
            Id = source.Id,
            Name = source.Name,
            Nodes = source.Nodes.Select(CloneNode).ToList().AsReadOnly(),
            Materials = source.Materials.Select(CloneMaterial).ToList().AsReadOnly(),
            Environment = new EnvironmentSettings
            {
                BackgroundColor = ReadOnlyNumbers(source.Environment.BackgroundColor),
                AmbientColor = ReadOnlyNumbers(source.Environment.AmbientColor),
                AmbientIntensity = source.Environment.AmbientIntensity,
                ToneMapping = source.Environment.ToneMapping,
                Exposure = source.Environment.Exposure,
                Preset = source.Environment.Preset,
                Hdri = source.Environment.Hdri,
                EnvironmentIntensity = source.Environment.EnvironmentIntensity,
                RotationY = source.Environment.RotationY,
                Post = source.Environment.Post is null ? null : new PostSettings
                {
                    Bloom = source.Environment.Post.Bloom is null ? null : new BloomSettings
                    {
                        Threshold = source.Environment.Post.Bloom.Threshold,
                        Strength = source.Environment.Post.Bloom.Strength,
                        Radius = source.Environment.Post.Bloom.Radius,
                    },
                    Ao = source.Environment.Post.Ao is null ? null : new AmbientOcclusionSettings
                    {
                        Enabled = source.Environment.Post.Ao.Enabled,
                        Radius = source.Environment.Post.Ao.Radius,
                        Intensity = source.Environment.Post.Ao.Intensity,
                    },
                    Dof = source.Environment.Post.Dof is null ? null : new DepthOfFieldSettings
                    {
                        Enabled = source.Environment.Post.Dof.Enabled,
                        FocusDistance = source.Environment.Post.Dof.FocusDistance,
                        Aperture = source.Environment.Post.Dof.Aperture,
                        FocalLength = source.Environment.Post.Dof.FocalLength,
                    },
                    Smaa = source.Environment.Post.Smaa,
                    Vignette = source.Environment.Post.Vignette,
                    Grain = source.Environment.Post.Grain,
                },
            },
            Assets = source.Assets.Select(asset => new SceneAsset
            {
                Id = asset.Id,
                Kind = asset.Kind,
                Uri = asset.Uri,
                Format = asset.Format,
                GaussianCount = asset.GaussianCount,
                ShDegree = asset.ShDegree,
                RuntimeBytes = asset.RuntimeBytes,
            }).ToList().AsReadOnly(),
            Physics = source.Physics is null ? null : new PhysicsSettings
            {
                Gravity = ReadOnlyNumbers(source.Physics.Gravity),
                FixedDeltaSeconds = source.Physics.FixedDeltaSeconds,
                CollisionMatrix = source.Physics.CollisionMatrix?.ToList().AsReadOnly(),
                Solver = source.Physics.Solver is null ? null : new PhysicsSolverSettings
                {
                    VelocitySteps = source.Physics.Solver.VelocitySteps,
                    PositionSteps = source.Physics.Solver.PositionSteps,
                    Baumgarte = source.Physics.Solver.Baumgarte,
                    SpeculativeContactDistance = source.Physics.Solver.SpeculativeContactDistance,
                    PenetrationSlop = source.Physics.Solver.PenetrationSlop,
                    MinVelocityForRestitution = source.Physics.Solver.MinVelocityForRestitution,
                    TimeBeforeSleep = source.Physics.Solver.TimeBeforeSleep,
                    PointVelocitySleepThreshold = source.Physics.Solver.PointVelocitySleepThreshold,
                },
                Joints = source.Physics.Joints.Select(joint => new PhysicsJointSettings
                {
                    Id = joint.Id,
                    Kind = joint.Kind,
                    BodyA = joint.BodyA,
                    BodyB = joint.BodyB,
                    PointA = ReadOnlyNumbers(joint.PointA),
                    PointB = ReadOnlyNumbers(joint.PointB),
                    Axis = joint.Axis is null ? null : ReadOnlyNumbers(joint.Axis),
                    Min = joint.Min,
                    Max = joint.Max,
                    SpringFrequency = joint.SpringFrequency,
                    SpringDamping = joint.SpringDamping,
                    AxisX = joint.AxisX is null ? null : ReadOnlyNumbers(joint.AxisX),
                    AxisY = joint.AxisY is null ? null : ReadOnlyNumbers(joint.AxisY),
                    AxisX2 = joint.AxisX2 is null ? null : ReadOnlyNumbers(joint.AxisX2),
                    AxisY2 = joint.AxisY2 is null ? null : ReadOnlyNumbers(joint.AxisY2),
                    LinearLimits = CloneAxisLimits(joint.LinearLimits),
                    AngularLimits = CloneAxisLimits(joint.AngularLimits),
                }).ToList().AsReadOnly(),
            },
            Animations = source.Animations.Select(CloneAnimationClip).ToList().AsReadOnly(),
        };
    }

    private static IReadOnlyList<PhysicsAxisLimit>? CloneAxisLimits(IReadOnlyList<PhysicsAxisLimit>? source) =>
        source?.Select(static item => new PhysicsAxisLimit { Mode = item.Mode, Min = item.Min, Max = item.Max }).ToList().AsReadOnly();

    private static AnimationClip CloneAnimationClip(AnimationClip source)
    {
        return new AnimationClip
        {
            Id = source.Id,
            Name = source.Name,
            Duration = source.Duration,
            Tracks = source.Tracks.Select(track => new AnimationTrack
            {
                NodeId = track.NodeId,
                Property = track.Property,
                Keyframes = track.Keyframes.Select(keyframe => new AnimationKeyframe
                {
                    Time = keyframe.Time,
                    Value = ReadOnlyNumbers(keyframe.Value),
                }).ToList().AsReadOnly(),
            }).ToList().AsReadOnly(),
        };
    }

    private static SceneNode CloneNode(SceneNode source)
    {
        return new SceneNode
        {
            Id = source.Id,
            Name = source.Name,
            Kind = source.Kind,
            ParentId = source.ParentId,
            Transform = new Transform
            {
                Translation = ReadOnlyNumbers(source.Transform.Translation),
                Rotation = ReadOnlyNumbers(source.Transform.Rotation),
                Scale = ReadOnlyNumbers(source.Transform.Scale),
            },
            Geometry = source.Geometry is null ? null : new GeometryRef
            {
                Kind = source.Geometry.Kind,
                Size = source.Geometry.Size is null ? null : ReadOnlyNumbers(source.Geometry.Size),
                Radius = source.Geometry.Radius,
                Segments = source.Geometry.Segments,
                AssetId = source.Geometry.AssetId,
                Uri = source.Geometry.Uri,
                Node = source.Geometry.Node,
            },
            MaterialId = source.MaterialId,
            Light = source.Light is null ? null : new LightSettings
            {
                Kind = source.Light.Kind,
                Color = ReadOnlyNumbers(source.Light.Color),
                Intensity = source.Light.Intensity,
                Range = source.Light.Range,
                InnerConeAngle = source.Light.InnerConeAngle,
                OuterConeAngle = source.Light.OuterConeAngle,
            },
            Camera = source.Camera is null ? null : new CameraSettings
            {
                Kind = source.Camera.Kind,
                AspectRatio = source.Camera.AspectRatio,
                Yfov = source.Camera.Yfov,
                Znear = source.Camera.Znear,
                Zfar = source.Camera.Zfar,
                Xmag = source.Camera.Xmag,
                Ymag = source.Camera.Ymag,
            },
            PhysicsBody = source.PhysicsBody is null ? null : new PhysicsBodySettings
            {
                Motion = source.PhysicsBody.Motion,
                Shape = source.PhysicsBody.Shape,
                Params = source.PhysicsBody.Params is null ? null : ReadOnlyNumbers(source.PhysicsBody.Params),
                Points = source.PhysicsBody.Points is null ? null : ReadOnlyNumbers(source.PhysicsBody.Points),
                Vertices = source.PhysicsBody.Vertices is null ? null : ReadOnlyNumbers(source.PhysicsBody.Vertices),
                Indices = source.PhysicsBody.Indices is null ? null : ReadOnlyInts(source.PhysicsBody.Indices),
                Friction = source.PhysicsBody.Friction,
                Restitution = source.PhysicsBody.Restitution,
                LinearDamping = source.PhysicsBody.LinearDamping,
                AngularDamping = source.PhysicsBody.AngularDamping,
                CollisionLayer = source.PhysicsBody.CollisionLayer,
                Trigger = source.PhysicsBody.Trigger,
            },
            Tags = source.Tags.ToList().AsReadOnly(),
            Opaque = source.Opaque,
            Anchors = source.Anchors.Select(anchor => new Anchor
            {
                Name = anchor.Name,
                Translation = ReadOnlyNumbers(anchor.Translation),
                Rotation = ReadOnlyNumbers(anchor.Rotation),
            }).ToList().AsReadOnly(),
            Slots = source.Slots.Select(slot => new SlotReference
            {
                Name = slot.Name,
                TargetNodeId = slot.TargetNodeId,
            }).ToList().AsReadOnly(),
        };
    }

    private static Material CloneMaterial(Material source)
    {
        return new Material
        {
            Id = source.Id,
            Name = source.Name,
            BaseColor = ReadOnlyNumbers(source.BaseColor),
            Metallic = source.Metallic,
            Roughness = source.Roughness,
            Emissive = ReadOnlyNumbers(source.Emissive),
            DoubleSided = source.DoubleSided,
            AlphaMode = source.AlphaMode,
            AlphaCutoff = source.AlphaCutoff,
            EmissiveStrength = source.EmissiveStrength,
            Clearcoat = source.Clearcoat,
            ClearcoatRoughness = source.ClearcoatRoughness,
            Textures = source.Textures is null ? null : new MaterialTextures
            {
                BaseColor = CloneTextureRef(source.Textures.BaseColor),
                Normal = CloneTextureRef(source.Textures.Normal),
                MetallicRoughness = CloneTextureRef(source.Textures.MetallicRoughness),
                Occlusion = CloneTextureRef(source.Textures.Occlusion),
                Emissive = CloneTextureRef(source.Textures.Emissive),
            },
        };
    }

    private static TextureRef? CloneTextureRef(TextureRef? source)
    {
        return source is null ? null : new TextureRef { AssetId = source.AssetId, UvSet = source.UvSet };
    }

    private static IReadOnlyList<double> ReadOnlyNumbers(IEnumerable<double> values)
    {
        return Array.AsReadOnly(values.ToArray());
    }

    private static IReadOnlyList<int> ReadOnlyInts(IEnumerable<int> values)
    {
        return Array.AsReadOnly(values.ToArray());
    }
}