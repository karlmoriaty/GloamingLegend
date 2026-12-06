using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

internal static class TestSceneFactory
{
    public static SceneDocument Empty(string id = "scene", string name = "Scene")
    {
        return new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = id,
            Name = name,
            Nodes = [],
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
    }

    public static SceneDocument WithNodes(params SceneNode[] nodes)
    {
        return new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "scene",
            Name = "Scene",
            Nodes = nodes,
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
    }

    public static SceneNode Group(string id = "group", string name = "Group")
    {
        return new SceneNode { Id = id, Name = name, Kind = NodeKind.Group };
    }

    public static SceneNode Mesh(string id = "mesh", GeometryRef? geometry = null)
    {
        return new SceneNode
        {
            Id = id,
            Name = "Mesh",
            Kind = NodeKind.Mesh,
            Geometry = geometry ?? new GeometryRef { Kind = GeometryKind.Box },
        };
    }

    public static SceneNode Light(LightSettings light, string id = "lamp")
    {
        return new SceneNode { Id = id, Name = "Lamp", Kind = NodeKind.Light, Light = light };
    }

    public static SceneNode Camera(CameraSettings camera, string id = "camera")
    {
        return new SceneNode { Id = id, Name = "Camera", Kind = NodeKind.Camera, Camera = camera };
    }

    public static SceneDocument WithMaterial(Material material, params SceneNode[] nodes)
    {
        return new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "scene",
            Name = "Scene",
            Nodes = nodes,
            Materials = [material],
            Environment = new EnvironmentSettings(),
        };
    }

    public static Material Material(string id = "linen")
    {
        return new Material { Id = id, Name = "Linen" };
    }

    public static string SingleError(SceneDocument scene, string? sourceDirectory = null)
    {
        var result = SceneValidator.Validate(scene, sourceDirectory);
        var diagnostic = Assert.Single(result.Diagnostics);
        Assert.Equal(DiagnosticSeverity.Error, diagnostic.Severity);
        return diagnostic.Code;
    }

    public static SceneDiagnostic SingleDiagnostic(SceneDocument scene, string? sourceDirectory = null)
    {
        var result = SceneValidator.Validate(scene, sourceDirectory);
        return Assert.Single(result.Diagnostics);
    }
}