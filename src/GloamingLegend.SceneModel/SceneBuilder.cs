using System.Numerics;

namespace GloamingLegend.SceneModel;

public sealed class SceneBuilder
{
    private readonly List<SceneNode> _nodes = [];
    private readonly List<Material> _materials = [];
    private EnvironmentSettings _environment = new();
    private PhysicsSettings? _physics;

    public SceneBuilder(string id, string name)
    {
        Id = id;
        Name = name;
    }

    public string Id { get; }
    public string Name { get; }

    public SceneBuilder Environment(Action<EnvironmentBuilder> configure)
    {
        var builder = new EnvironmentBuilder();
        configure(builder);
        _environment = builder.Value;
        return this;
    }

    public SceneBuilder Physics(Action<PhysicsBuilder> configure)
    {
        var builder = new PhysicsBuilder();
        configure(builder);
        _physics = builder.Value;
        return this;
    }

    public SceneBuilder Material(string id, string name, Action<MaterialBuilder>? configure = null)
    {
        var builder = new MaterialBuilder(id, name);
        configure?.Invoke(builder);
        _materials.Add(builder.Value);
        return this;
    }

    public SceneBuilder Node(string id, string name, NodeKind kind, Action<NodeBuilder>? configure = null)
    {
        var builder = new NodeBuilder(id, name, kind);
        configure?.Invoke(builder);
        _nodes.Add(builder.Value);
        return this;
    }

    public SceneDocument Build(string? sourceDirectory = null)
    {
        var document = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = Id,
            Name = Name,
            Nodes = _nodes,
            Materials = _materials,
            Environment = _environment,
            Physics = _physics,
        };
        var result = SceneModelCloner.Clone(document);
        SceneValidator.Validate(result, sourceDirectory).ThrowIfInvalid();
        return result;
    }
}

public sealed class PhysicsBuilder
{
    internal PhysicsSettings Value { get; } = new();

    public PhysicsBuilder Gravity(double x, double y, double z)
    {
        Value.Gravity = [x, y, z];
        return this;
    }

        public PhysicsBuilder FixedDeltaSeconds(double seconds)
        {
            Value.FixedDeltaSeconds = seconds;
            return this;
        }

        public PhysicsBuilder Joint(PhysicsJointSettings joint)
        {
            Value.Joints = [.. Value.Joints, joint];
            return this;
        }

        public PhysicsBuilder CollisionMatrix(IReadOnlyList<long> matrix)
        {
            Value.CollisionMatrix = matrix;
            return this;
        }

        public PhysicsBuilder Solver(PhysicsSolverSettings solver)
        {
            Value.Solver = solver;
            return this;
        }
    }

public sealed class EnvironmentBuilder
{
    internal EnvironmentSettings Value { get; } = new();

    public EnvironmentBuilder Background(double red, double green, double blue)
    {
        Value.BackgroundColor = [red, green, blue];
        return this;
    }

    public EnvironmentBuilder Ambient(double red, double green, double blue, double intensity)
    {
        Value.AmbientColor = [red, green, blue];
        Value.AmbientIntensity = intensity;
        return this;
    }
}

public sealed class MaterialBuilder
{
    internal MaterialBuilder(string id, string name)
    {
        Value = new Material { Id = id, Name = name };
    }

    internal Material Value { get; }

    public MaterialBuilder BaseColor(double red, double green, double blue, double alpha = 1)
    {
        Value.BaseColor = [red, green, blue, alpha];
        return this;
    }

    public MaterialBuilder Metallic(double value) { Value.Metallic = value; return this; }
    public MaterialBuilder Roughness(double value) { Value.Roughness = value; return this; }

    public MaterialBuilder Emissive(double red, double green, double blue)
    {
        Value.Emissive = [red, green, blue];
        return this;
    }

    public MaterialBuilder DoubleSided(bool value = true) { Value.DoubleSided = value; return this; }
    public MaterialBuilder AlphaMode(AlphaMode value) { Value.AlphaMode = value; return this; }
    public MaterialBuilder AlphaCutoff(double value) { Value.AlphaCutoff = value; return this; }
}

public sealed class NodeBuilder
{
    internal NodeBuilder(string id, string name, NodeKind kind)
    {
        Value = new SceneNode { Id = id, Name = name, Kind = kind };
    }

    internal SceneNode Value { get; }

    public NodeBuilder Parent(string parentId) { Value.ParentId = parentId; return this; }
    public NodeBuilder Transform(Transform transform) { Value.Transform = transform; return this; }
    public NodeBuilder Position(double x, double y, double z) { Value.Transform.Translation = [x, y, z]; return this; }

    public NodeBuilder Rotation(double x, double y, double z, double w)
    {
        Value.Transform.Rotation = [x, y, z, w];
        return this;
    }

    public NodeBuilder RotationDegrees(double x, double y, double z, double angleDegrees)
    {
        var quaternion = System.Numerics.Quaternion.CreateFromAxisAngle(
            Vector3.Normalize(new Vector3((float)x, (float)y, (float)z)),
            (float)(angleDegrees * Math.PI / 180));
        return Rotation(quaternion.X, quaternion.Y, quaternion.Z, quaternion.W);
    }

    public NodeBuilder Scale(double x, double y, double z) { Value.Transform.Scale = [x, y, z]; return this; }
    public NodeBuilder UniformScale(double value) => Scale(value, value, value);

        public NodeBuilder PhysicsBody(PhysicsMotionKind motion, double friction = 0.5, double restitution = 0, double linearDamping = 0.05, double angularDamping = 0.05, int collisionLayer = 0, bool trigger = false)
        {
            Value.PhysicsBody = new PhysicsBodySettings { Motion = motion, Friction = friction, Restitution = restitution, LinearDamping = linearDamping, AngularDamping = angularDamping, CollisionLayer = collisionLayer, Trigger = trigger };
            return this;
        }

    public NodeBuilder Box(double x = 1, double y = 1, double z = 1)
    {
        Value.Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [x, y, z] };
        return this;
    }

    public NodeBuilder Plane(double x = 1, double z = 1)
    {
        Value.Geometry = new GeometryRef { Kind = GeometryKind.Plane, Size = [x, z] };
        return this;
    }

    public NodeBuilder Sphere(double radius = 0.5, int segments = 32)
    {
        Value.Geometry = new GeometryRef { Kind = GeometryKind.Sphere, Radius = radius, Segments = segments };
        return this;
    }

    public NodeBuilder External(string uri, string? node = null)
    {
        Value.Geometry = new GeometryRef { Kind = GeometryKind.External, Uri = uri, Node = node };
        return this;
    }

    public NodeBuilder AssetId(string assetId)
    {
        if (Value.Geometry is null) throw new InvalidOperationException("AssetId requires external geometry.");
        Value.Geometry.AssetId = assetId;
        return this;
    }

    public NodeBuilder Material(string materialId) { Value.MaterialId = materialId; return this; }
    public NodeBuilder Opaque(bool value = true) { Value.Opaque = value; return this; }
    public NodeBuilder Tags(params string[] tags) { Value.Tags = tags; return this; }

    public NodeBuilder Anchor(string name, Vector3 translation, System.Numerics.Quaternion? rotation = null)
    {
        var rotationValue = rotation ?? System.Numerics.Quaternion.Identity;
        var anchors = Value.Anchors.ToList();
        anchors.Add(new Anchor
        {
            Name = name,
            Translation = [translation.X, translation.Y, translation.Z],
            Rotation = [rotationValue.X, rotationValue.Y, rotationValue.Z, rotationValue.W],
        });
        Value.Anchors = anchors;
        return this;
    }

    public NodeBuilder Slot(string name, string targetNodeId)
    {
        var slots = Value.Slots.ToList();
        slots.Add(new SlotReference { Name = name, TargetNodeId = targetNodeId });
        Value.Slots = slots;
        return this;
    }

    public NodeBuilder Light(Action<LightBuilder> configure)
    {
        var builder = new LightBuilder();
        configure(builder);
        Value.Light = builder.Value;
        return this;
    }

    public NodeBuilder PerspectiveCamera(
        double yfov = Math.PI / 4,
        double znear = 0.01,
        double? zfar = null,
        double? aspectRatio = null)
    {
        Value.Camera = new CameraSettings
        {
            Kind = CameraKind.Perspective,
            Yfov = yfov,
            Znear = znear,
            Zfar = zfar,
            AspectRatio = aspectRatio,
        };
        return this;
    }

    public NodeBuilder OrthographicCamera(
        double xmag = 1,
        double ymag = 1,
        double znear = 0,
        double zfar = 1000)
    {
        Value.Camera = new CameraSettings
        {
            Kind = CameraKind.Orthographic,
            Xmag = xmag,
            Ymag = ymag,
            Znear = znear,
            Zfar = zfar,
        };
        return this;
    }
}

public sealed class LightBuilder
{
    internal LightSettings Value { get; } = new() { Kind = LightKind.Point };

    public LightBuilder Directional() { Value.Kind = LightKind.Directional; return this; }
    public LightBuilder Point() { Value.Kind = LightKind.Point; return this; }
    public LightBuilder Spot() { Value.Kind = LightKind.Spot; return this; }

    public LightBuilder Color(double red, double green, double blue)
    {
        Value.Color = [red, green, blue];
        return this;
    }

    public LightBuilder Intensity(double value) { Value.Intensity = value; return this; }
    public LightBuilder Range(double value) { Value.Range = value; return this; }

    public LightBuilder Cones(double innerRadians, double outerRadians)
    {
        Value.InnerConeAngle = innerRadians;
        Value.OuterConeAngle = outerRadians;
        return this;
    }
}