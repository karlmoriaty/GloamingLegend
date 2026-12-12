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
            },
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
        };
    }

    private static IReadOnlyList<double> ReadOnlyNumbers(IEnumerable<double> values)
    {
        return Array.AsReadOnly(values.ToArray());
    }
}