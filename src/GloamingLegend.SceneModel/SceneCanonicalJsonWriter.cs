using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace GloamingLegend.SceneModel;

internal static class SceneCanonicalJsonWriter
{
    private static readonly double[] DefaultTranslation = [0, 0, 0];
    private static readonly double[] DefaultRotation = [0, 0, 0, 1];
    private static readonly double[] DefaultScale = [1, 1, 1];
    private static readonly double[] DefaultBaseColor = [1, 1, 1, 1];
    private static readonly double[] DefaultEmissive = [0, 0, 0];
    private static readonly double[] DefaultLightColor = [1, 1, 1];
    private static readonly double[] DefaultBackground = [0.02, 0.022, 0.025];

    internal static string Write(SceneDocument scene)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions
        {
            Indented = true,
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
            NewLine = "\n",
        }))
        {
            WriteScene(writer, scene);
        }
        return Encoding.UTF8.GetString(stream.ToArray()) + "\n";
    }

    private static void WriteScene(Utf8JsonWriter writer, SceneDocument scene)
    {
        writer.WriteStartObject();
        writer.WriteNumber("schemaVersion", scene.SchemaVersion);
        writer.WriteString("id", scene.Id);
        writer.WriteString("name", scene.Name);
        writer.WritePropertyName("nodes");
        writer.WriteStartArray();
        foreach (var node in scene.Nodes)
        {
            WriteNode(writer, node);
        }
        writer.WriteEndArray();
        writer.WritePropertyName("materials");
        writer.WriteStartArray();
        foreach (var material in scene.Materials.OrderBy(static item => item.Id, StringComparer.Ordinal))
        {
            WriteMaterial(writer, material);
        }
        writer.WriteEndArray();
        writer.WritePropertyName("environment");
        WriteEnvironment(writer, scene.Environment);
        if (scene.Assets.Count > 0)
        {
            writer.WritePropertyName("assets");
            writer.WriteStartArray();
            foreach (var asset in scene.Assets.OrderBy(static item => item.Id, StringComparer.Ordinal))
            {
                writer.WriteStartObject();
                writer.WriteString("id", asset.Id);
                writer.WriteString("kind", EnumName(asset.Kind));
                writer.WriteString("uri", asset.Uri);
                writer.WriteString("format", EnumName(asset.Format));
                if (asset.GaussianCount is { } gaussianCount) writer.WriteNumber("gaussianCount", gaussianCount);
                if (asset.ShDegree is { } shDegree) writer.WriteNumber("shDegree", shDegree);
                if (asset.RuntimeBytes is { } runtimeBytes) writer.WriteNumber("runtimeBytes", Normalize(runtimeBytes));
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
        }
        if (scene.Physics is { } physics)
        {
            writer.WritePropertyName("physics");
            writer.WriteStartObject();
            writer.WritePropertyName("gravity");
            writer.WriteStartArray();
            foreach (var component in physics.Gravity)
            {
                writer.WriteNumberValue(Normalize(component));
            }
            writer.WriteEndArray();
                writer.WriteNumber("fixedDeltaSeconds", Normalize(physics.FixedDeltaSeconds));
                if (physics.CollisionMatrix is { } collisionMatrix)
                {
                    writer.WritePropertyName("collisionMatrix");
                    writer.WriteStartArray();
                    foreach (var mask in collisionMatrix) writer.WriteNumberValue(mask);
                    writer.WriteEndArray();
                }
                if (physics.Solver is { } solver)
                {
                    writer.WritePropertyName("solver");
                    writer.WriteStartObject();
                    writer.WriteNumber("velocitySteps", solver.VelocitySteps);
                    writer.WriteNumber("positionSteps", solver.PositionSteps);
                    writer.WriteNumber("baumgarte", Normalize(solver.Baumgarte));
                    writer.WriteNumber("speculativeContactDistance", Normalize(solver.SpeculativeContactDistance));
                    writer.WriteNumber("penetrationSlop", Normalize(solver.PenetrationSlop));
                    writer.WriteNumber("minVelocityForRestitution", Normalize(solver.MinVelocityForRestitution));
                    writer.WriteNumber("timeBeforeSleep", Normalize(solver.TimeBeforeSleep));
                    writer.WriteNumber("pointVelocitySleepThreshold", Normalize(solver.PointVelocitySleepThreshold));
                    writer.WriteEndObject();
                }
                if (physics.Joints.Count > 0)
                {
                    writer.WritePropertyName("joints");
                    writer.WriteStartArray();
                    foreach (var joint in physics.Joints.OrderBy(static item => item.Id, StringComparer.Ordinal))
                    {
                        writer.WriteStartObject();
                        writer.WriteString("id", joint.Id);
                        writer.WriteString("kind", EnumName(joint.Kind));
                        writer.WriteString("bodyA", joint.BodyA);
                        writer.WriteString("bodyB", joint.BodyB);
                        WriteNumbers(writer, "pointA", joint.PointA);
                        WriteNumbers(writer, "pointB", joint.PointB);
                        if (joint.Axis is { } axis)
                        {
                            WriteNumbers(writer, "axis", axis);
                        }
                        if (joint.Min is { } min)
                        {
                            writer.WriteNumber("min", Normalize(min));
                        }
                        if (joint.Max is { } max)
                        {
                            writer.WriteNumber("max", Normalize(max));
                        }
                        if (joint.SpringFrequency is { } springFrequency)
                        {
                            writer.WriteNumber("springFrequency", Normalize(springFrequency));
                        }
                        if (joint.SpringDamping is { } springDamping)
                        {
                            writer.WriteNumber("springDamping", Normalize(springDamping));
                        }
                        if (joint.Kind == PhysicsJointKind.SixDof)
                        {
                            double[] axisX = joint.AxisX is null ? [1, 0, 0] : [.. joint.AxisX];
                            double[] axisY = joint.AxisY is null ? [0, 1, 0] : [.. joint.AxisY];
                            WriteNumbers(writer, "axisX", axisX);
                            WriteNumbers(writer, "axisY", axisY);
                            WriteNumbers(writer, "axisX2", joint.AxisX2 ?? axisX);
                            WriteNumbers(writer, "axisY2", joint.AxisY2 ?? axisY);
                            WriteAxisLimits(writer, "linearLimits", joint.LinearLimits);
                            WriteAxisLimits(writer, "angularLimits", joint.AngularLimits);
                        }
                        writer.WriteEndObject();
                    }
                    writer.WriteEndArray();
                }
                writer.WriteEndObject();
            }
        if (scene.Animations.Count > 0)
        {
            writer.WritePropertyName("animations");
            writer.WriteStartArray();
            foreach (var clip in scene.Animations.OrderBy(static item => item.Id, StringComparer.Ordinal))
            {
                WriteAnimationClip(writer, clip);
            }
            writer.WriteEndArray();
        }
        writer.WriteEndObject();
    }

    private static void WriteNode(Utf8JsonWriter writer, SceneNode node)
    {
        writer.WriteStartObject();
        writer.WriteString("id", node.Id);
        writer.WriteString("name", node.Name);
        writer.WriteString("kind", EnumName(node.Kind));
        if (node.ParentId is not null) writer.WriteString("parentId", node.ParentId);
        if (!IsIdentity(node.Transform))
        {
            writer.WritePropertyName("transform");
            WriteTransform(writer, node.Transform);
        }
        if (node.Geometry is not null)
        {
            writer.WritePropertyName("geometry");
            WriteGeometry(writer, node.Geometry);
        }
        if (node.MaterialId is not null) writer.WriteString("materialId", node.MaterialId);
        if (node.Light is not null)
        {
            writer.WritePropertyName("light");
            WriteLight(writer, node.Light);
        }
        if (node.Camera is not null)
        {
            writer.WritePropertyName("camera");
            WriteCamera(writer, node.Camera);
        }
        if (node.PhysicsBody is { } physicsBody)
        {
            writer.WritePropertyName("physicsBody");
            writer.WriteStartObject();
            writer.WriteString("motion", EnumName(physicsBody.Motion));
            if (physicsBody.Friction != 0.5)
            {
                writer.WriteNumber("friction", Normalize(physicsBody.Friction));
            }
                    if (physicsBody.Restitution != 0)
                    {
                        writer.WriteNumber("restitution", Normalize(physicsBody.Restitution));
                    }
                    if (physicsBody.LinearDamping != 0.05)
                    {
                        writer.WriteNumber("linearDamping", Normalize(physicsBody.LinearDamping));
                    }
                    if (physicsBody.AngularDamping != 0.05)
                    {
                        writer.WriteNumber("angularDamping", Normalize(physicsBody.AngularDamping));
                    }
                    if (physicsBody.CollisionLayer != 0)
                    {
                        writer.WriteNumber("collisionLayer", physicsBody.CollisionLayer);
                    }
                    if (physicsBody.Trigger)
                    {
                        writer.WriteBoolean("trigger", true);
                    }
                    if (physicsBody.Shape is { } shape)
                    {
                        writer.WriteString("shape", EnumName(shape));
                    }
                    if (physicsBody.Params is { Count: > 0 } parameters)
                    {
                        writer.WritePropertyName("params");
                        writer.WriteStartArray();
                        foreach (var value in parameters) writer.WriteNumberValue(Normalize(value));
                        writer.WriteEndArray();
                    }
                    if (physicsBody.Points is { Count: > 0 } points)
                    {
                        writer.WritePropertyName("points");
                        writer.WriteStartArray();
                        foreach (var value in points) writer.WriteNumberValue(Normalize(value));
                        writer.WriteEndArray();
                    }
                    if (physicsBody.Vertices is { Count: > 0 } vertices)
                    {
                        writer.WritePropertyName("vertices");
                        writer.WriteStartArray();
                        foreach (var value in vertices) writer.WriteNumberValue(Normalize(value));
                        writer.WriteEndArray();
                    }
                    if (physicsBody.Indices is { Count: > 0 } indices)
                    {
                        writer.WritePropertyName("indices");
                        writer.WriteStartArray();
                        foreach (var value in indices) writer.WriteNumberValue(value);
                        writer.WriteEndArray();
                    }
                    writer.WriteEndObject();
        }
        if (node.Tags.Count > 0)
        {
            writer.WritePropertyName("tags");
            writer.WriteStartArray();
            foreach (var tag in node.Tags.OrderBy(static item => item, StringComparer.Ordinal)) writer.WriteStringValue(tag);
            writer.WriteEndArray();
        }
        if (node.Opaque) writer.WriteBoolean("opaque", true);
        if (node.Anchors.Count > 0)
        {
            writer.WritePropertyName("anchors");
            writer.WriteStartArray();
            foreach (var anchor in node.Anchors.OrderBy(static item => item.Name, StringComparer.Ordinal))
            {
                WriteAnchor(writer, anchor);
            }
            writer.WriteEndArray();
        }
        if (node.Slots.Count > 0)
        {
            writer.WritePropertyName("slots");
            writer.WriteStartArray();
            foreach (var slot in node.Slots.OrderBy(static item => item.Name, StringComparer.Ordinal))
            {
                writer.WriteStartObject();
                writer.WriteString("name", slot.Name);
                writer.WriteString("targetNodeId", slot.TargetNodeId);
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
        }
        writer.WriteEndObject();
    }

    private static void WriteTransform(Utf8JsonWriter writer, Transform transform)
    {
        writer.WriteStartObject();
        WriteNumbersIfNotDefault(writer, "translation", transform.Translation, DefaultTranslation);
        WriteNumbersIfNotDefault(writer, "rotation", transform.Rotation, DefaultRotation);
        WriteNumbersIfNotDefault(writer, "scale", transform.Scale, DefaultScale);
        writer.WriteEndObject();
    }

    private static void WriteGeometry(Utf8JsonWriter writer, GeometryRef geometry)
    {
        writer.WriteStartObject();
        writer.WriteString("kind", EnumName(geometry.Kind));
        switch (geometry.Kind)
        {
            case GeometryKind.Box:
                WriteNumbersIfNotDefault(writer, "size", geometry.Size, DefaultScale);
                break;
            case GeometryKind.Plane:
                WriteNumbersIfNotDefault(writer, "size", geometry.Size, [1, 1]);
                break;
            case GeometryKind.Sphere:
                if (geometry.Radius is { } radius && radius != 0.5) writer.WriteNumber("radius", Normalize(radius));
                if (geometry.Segments is { } segments && segments != 32) writer.WriteNumber("segments", segments);
                break;
            case GeometryKind.External:
                if (geometry.AssetId is not null) writer.WriteString("assetId", geometry.AssetId);
                writer.WriteString("uri", geometry.Uri);
                if (geometry.Node is not null) writer.WriteString("node", geometry.Node);
                break;
            default:
                throw new InvalidOperationException("Validated geometry has an unknown kind.");
        }
        writer.WriteEndObject();
    }

    private static void WriteMaterial(Utf8JsonWriter writer, Material material)
    {
        writer.WriteStartObject();
        writer.WriteString("id", material.Id);
        writer.WriteString("name", material.Name);
        WriteNumbersIfNotDefault(writer, "baseColor", material.BaseColor, DefaultBaseColor);
        if (material.Metallic != 0) writer.WriteNumber("metallic", Normalize(material.Metallic));
        if (material.Roughness != 1) writer.WriteNumber("roughness", Normalize(material.Roughness));
        WriteNumbersIfNotDefault(writer, "emissive", material.Emissive, DefaultEmissive);
        if (material.DoubleSided) writer.WriteBoolean("doubleSided", true);
        if (material.AlphaMode != AlphaMode.Opaque) writer.WriteString("alphaMode", EnumName(material.AlphaMode));
        if (material.AlphaCutoff is { } cutoff && cutoff != 0.5) writer.WriteNumber("alphaCutoff", Normalize(cutoff));
        if (material.EmissiveStrength != 1) writer.WriteNumber("emissiveStrength", Normalize(material.EmissiveStrength));
        if (material.Clearcoat != 0) writer.WriteNumber("clearcoat", Normalize(material.Clearcoat));
        if (material.ClearcoatRoughness != 0) writer.WriteNumber("clearcoatRoughness", Normalize(material.ClearcoatRoughness));
        if (material.Textures is { } textures
            && (textures.BaseColor is not null || textures.Normal is not null || textures.MetallicRoughness is not null
                || textures.Occlusion is not null || textures.Emissive is not null))
        {
            writer.WritePropertyName("textures");
            writer.WriteStartObject();
            WriteTextureRef(writer, "baseColor", textures.BaseColor);
            WriteTextureRef(writer, "normal", textures.Normal);
            WriteTextureRef(writer, "metallicRoughness", textures.MetallicRoughness);
            WriteTextureRef(writer, "occlusion", textures.Occlusion);
            WriteTextureRef(writer, "emissive", textures.Emissive);
            writer.WriteEndObject();
        }
        writer.WriteEndObject();
    }

    private static void WriteTextureRef(Utf8JsonWriter writer, string name, TextureRef? reference)
    {
        if (reference is null) return;
        writer.WritePropertyName(name);
        writer.WriteStartObject();
        writer.WriteString("assetId", reference.AssetId);
        if (reference.UvSet != 0) writer.WriteNumber("uvSet", reference.UvSet);
        writer.WriteEndObject();
    }

    private static void WriteLight(Utf8JsonWriter writer, LightSettings light)
    {
        writer.WriteStartObject();
        writer.WriteString("kind", EnumName(light.Kind));
        WriteNumbersIfNotDefault(writer, "color", light.Color, DefaultLightColor);
        if (light.Intensity != 1) writer.WriteNumber("intensity", Normalize(light.Intensity));
        if (light.Range is { } range) writer.WriteNumber("range", Normalize(range));
        if (light.InnerConeAngle is { } inner && inner != 0) writer.WriteNumber("innerConeAngle", Normalize(inner));
        if (light.OuterConeAngle is { } outer && outer != Math.PI / 4)
        {
            writer.WriteNumber("outerConeAngle", Normalize(outer));
        }
        writer.WriteEndObject();
    }

    private static void WriteCamera(Utf8JsonWriter writer, CameraSettings camera)
    {
        writer.WriteStartObject();
        writer.WriteString("kind", EnumName(camera.Kind));
        if (camera.Kind == CameraKind.Perspective)
        {
            if (camera.AspectRatio is { } aspect) writer.WriteNumber("aspectRatio", Normalize(aspect));
            if (camera.Yfov is { } yfov && yfov != Math.PI / 4) writer.WriteNumber("yfov", Normalize(yfov));
            if (camera.Znear is { } znear && znear != 0.01) writer.WriteNumber("znear", Normalize(znear));
            if (camera.Zfar is { } zfar) writer.WriteNumber("zfar", Normalize(zfar));
        }
        else
        {
            if (camera.Xmag is { } xmag && xmag != 1) writer.WriteNumber("xmag", Normalize(xmag));
            if (camera.Ymag is { } ymag && ymag != 1) writer.WriteNumber("ymag", Normalize(ymag));
            if (camera.Znear is { } znear && znear != 0) writer.WriteNumber("znear", Normalize(znear));
            if (camera.Zfar is { } zfar && zfar != 1000) writer.WriteNumber("zfar", Normalize(zfar));
        }
        writer.WriteEndObject();
    }

    private static void WriteEnvironment(Utf8JsonWriter writer, EnvironmentSettings environment)
    {
        writer.WriteStartObject();
        WriteNumbersIfNotDefault(writer, "backgroundColor", environment.BackgroundColor, DefaultBackground);
        WriteNumbersIfNotDefault(writer, "ambientColor", environment.AmbientColor, DefaultLightColor);
        if (environment.AmbientIntensity != 0.2)
        {
            writer.WriteNumber("ambientIntensity", Normalize(environment.AmbientIntensity));
        }
        if (environment.ToneMapping != ToneMappingKind.Linear)
        {
            writer.WriteString("toneMapping", EnumName(environment.ToneMapping));
        }
        if (environment.Exposure != 1.0)
        {
            writer.WriteNumber("exposure", Normalize(environment.Exposure));
        }
        if (!string.Equals(environment.Preset, "custom", StringComparison.Ordinal))
        {
            writer.WriteString("preset", environment.Preset);
        }
        if (environment.Hdri is not null) writer.WriteString("hdri", environment.Hdri);
        if (environment.EnvironmentIntensity != 1)
        {
            writer.WriteNumber("environmentIntensity", Normalize(environment.EnvironmentIntensity));
        }
        if (environment.RotationY != 0)
        {
            writer.WriteNumber("rotationY", Normalize(environment.RotationY));
        }
        if (environment.Post is { } post)
        {
            writer.WritePropertyName("post");
            writer.WriteStartObject();
            if (post.Bloom is { } bloom)
            {
                writer.WritePropertyName("bloom");
                writer.WriteStartObject();
                writer.WriteNumber("threshold", Normalize(bloom.Threshold));
                writer.WriteNumber("strength", Normalize(bloom.Strength));
                writer.WriteNumber("radius", Normalize(bloom.Radius));
                writer.WriteEndObject();
            }
            if (post.Ao is { } ao)
            {
                writer.WritePropertyName("ao");
                writer.WriteStartObject();
                writer.WriteBoolean("enabled", ao.Enabled);
                writer.WriteNumber("radius", Normalize(ao.Radius));
                writer.WriteNumber("intensity", Normalize(ao.Intensity));
                writer.WriteEndObject();
            }
            if (post.Dof is { } dof)
            {
                writer.WritePropertyName("dof");
                writer.WriteStartObject();
                writer.WriteBoolean("enabled", dof.Enabled);
                writer.WriteNumber("focusDistance", Normalize(dof.FocusDistance));
                writer.WriteNumber("aperture", Normalize(dof.Aperture));
                writer.WriteNumber("focalLength", Normalize(dof.FocalLength));
                writer.WriteEndObject();
            }
            writer.WriteBoolean("smaa", post.Smaa);
            if (post.Vignette != 0) writer.WriteNumber("vignette", Normalize(post.Vignette));
            if (post.Grain != 0) writer.WriteNumber("grain", Normalize(post.Grain));
            writer.WriteEndObject();
        }
        writer.WriteEndObject();
    }

    private static void WriteAnimationClip(Utf8JsonWriter writer, AnimationClip clip)
    {
        writer.WriteStartObject();
        writer.WriteString("id", clip.Id);
        writer.WriteString("name", clip.Name);
        writer.WriteNumber("duration", Normalize(clip.Duration));
        writer.WritePropertyName("tracks");
        writer.WriteStartArray();
        foreach (var track in clip.Tracks)
        {
            writer.WriteStartObject();
            writer.WriteString("nodeId", track.NodeId);
            writer.WriteString("property", EnumName(track.Property));
            writer.WritePropertyName("keyframes");
            writer.WriteStartArray();
            foreach (var keyframe in track.Keyframes.OrderBy(static item => item.Time))
            {
                writer.WriteStartObject();
                writer.WriteNumber("time", Normalize(keyframe.Time));
                writer.WritePropertyName("value");
                writer.WriteStartArray();
                foreach (var value in keyframe.Value) writer.WriteNumberValue(Normalize(value));
                writer.WriteEndArray();
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
            writer.WriteEndObject();
        }
        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static void WriteAnchor(Utf8JsonWriter writer, Anchor anchor)
    {
        writer.WriteStartObject();
        writer.WriteString("name", anchor.Name);
        WriteNumbersIfNotDefault(writer, "translation", anchor.Translation, DefaultTranslation);
        WriteNumbersIfNotDefault(writer, "rotation", anchor.Rotation, DefaultRotation);
        writer.WriteEndObject();
    }

        private static void WriteAxisLimits(Utf8JsonWriter writer, string name, IReadOnlyList<PhysicsAxisLimit>? limits)
        {
            if (limits is null) return;
            writer.WritePropertyName(name);
            writer.WriteStartArray();
            foreach (var limit in limits)
            {
                writer.WriteStartObject();
                writer.WriteString("mode", EnumName(limit.Mode));
                if (limit.Min is { } min) writer.WriteNumber("min", Normalize(min));
                if (limit.Max is { } max) writer.WriteNumber("max", Normalize(max));
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
        }

        private static void WriteNumbers(Utf8JsonWriter writer, string name, IReadOnlyList<double> values)
        {
            writer.WritePropertyName(name);
            writer.WriteStartArray();
            foreach (var value in values) writer.WriteNumberValue(Normalize(value));
            writer.WriteEndArray();
        }

        private static void WriteNumbersIfNotDefault(Utf8JsonWriter writer, string name,
        IReadOnlyList<double>? values, IReadOnlyList<double> defaults)
    {
        if (values is null || ValuesEqual(values, defaults)) return;
        writer.WritePropertyName(name);
        writer.WriteStartArray();
        foreach (var value in values) writer.WriteNumberValue(Normalize(value));
        writer.WriteEndArray();
    }

    private static bool ValuesEqual(IReadOnlyList<double> left, IReadOnlyList<double> right)
    {
        if (left.Count != right.Count) return false;
        for (var index = 0; index < left.Count; index++)
        {
            if (left[index] != right[index]) return false;
        }
        return true;
    }

    private static bool IsIdentity(Transform transform)
    {
        return ValuesEqual(transform.Translation, DefaultTranslation)
            && ValuesEqual(transform.Rotation, DefaultRotation)
            && ValuesEqual(transform.Scale, DefaultScale);
    }

    private static double Normalize(double value) => value == 0 ? 0 : value;

    private static string EnumName<T>(T value) where T : struct, Enum => value.ToString().ToLowerInvariant();
}