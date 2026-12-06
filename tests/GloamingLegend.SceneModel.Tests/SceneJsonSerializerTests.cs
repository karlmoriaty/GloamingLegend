using System.Text;
using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneJsonSerializerTests
{
    private const string MinimalJson = """
        {
          "schemaVersion": 1,
          "id": "scene",
          "name": "Scene",
          "nodes": [],
          "materials": [],
          "environment": {}
        }
        """;

    private static SceneDocument RoundtrippableScene()
    {
        return new SceneBuilder("interior", "暮色室内")
            .Environment(environment => environment
                .Background(0.02, 0.022, 0.025)
                .Ambient(1.0, 0.92, 0.8, 0.35))
            .Material("linen", "Linen", material => material
                .BaseColor(0.62, 0.56, 0.48, 1.0)
                .Roughness(0.82)
                .Metallic(0.05)
                .Emissive(0.1, 0.05, 0)
                .DoubleSided())
            .Material("glass", "Glass", material => material
                .AlphaMode(AlphaMode.Blend)
                .BaseColor(0.9, 0.95, 1, 0.4))
            .Material("curtain", "Curtain", material => material
                .AlphaMode(AlphaMode.Mask)
                .AlphaCutoff(0.35))
            .Node("room", "Room", NodeKind.Group)
            .Node("sofa-01", "Sofa", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(0, 0, -2.4)
                .RotationDegrees(0, 1, 0, 45)
                .UniformScale(1.5)
                .Box(2.0, 0.8, 0.9)
                .Material("linen")
                .Tags("seating", "furniture")
                .Opaque()
                .Anchor("lamp-mount", new System.Numerics.Vector3(0.9f, 1.2f, 0))
                .Slot("interaction", "sofa-01-trigger"))
            .Node("sofa-01-trigger", "Sofa Trigger", NodeKind.Anchor, node => node.Parent("room"))
            .Node("floor", "Floor", NodeKind.Mesh, node => node.Plane(12, 10))
            .Node("lamp-shade", "Lamp Shade", NodeKind.Mesh, node => node
                .Sphere(0.35, 24)
                .Material("glass"))
            .Node("curtain-mesh", "Curtain", NodeKind.Mesh, node => node
                .Box(0.05, 2.8, 1.4)
                .Material("curtain"))
            .Node("default-mesh", "Default Mesh", NodeKind.Mesh, node => node.Box())
            .Node("sun", "Sun", NodeKind.Light, node => node.Light(light => light
                .Directional()
                .Color(1, 0.95, 0.85)
                .Intensity(2.5)))
            .Node("desk-lamp", "Desk Lamp", NodeKind.Light, node => node.Light(light => light
                .Point()
                .Intensity(30)
                .Range(6)))
            .Node("spot", "Spot", NodeKind.Light, node => node.Light(light => light
                .Spot()
                .Cones(0.2, 0.6)
                .Intensity(12)))
            .Node("main-camera", "Main Camera", NodeKind.Camera, node => node
                .PerspectiveCamera(yfov: 0.9, znear: 0.05, zfar: 200, aspectRatio: 1.6))
            .Node("top-camera", "Top Camera", NodeKind.Camera, node => node
                .OrthographicCamera(xmag: 6, ymag: 4, znear: 0.1, zfar: 80))
            .Build();
    }

    [Fact]
    public void CanonicalRoundtripProducesIdenticalBytes()
    {
        var scene = RoundtrippableScene();
        var json = SceneJsonSerializer.Serialize(scene);
        var reloaded = SceneJsonSerializer.Deserialize(json);
        Assert.Equal(json, SceneJsonSerializer.Serialize(reloaded));
    }

    [Fact]
    public void RoundtripPreservesSemanticContent()
    {
        var scene = RoundtrippableScene();
        var reloaded = SceneJsonSerializer.Deserialize(SceneJsonSerializer.Serialize(scene));

        Assert.Equal(scene.Id, reloaded.Id);
        Assert.Equal(scene.Name, reloaded.Name);
        Assert.Equal(scene.SchemaVersion, reloaded.SchemaVersion);
        Assert.Equal(scene.Nodes.Count, reloaded.Nodes.Count);
        Assert.Equal(scene.Materials.Count, reloaded.Materials.Count);

        var sofa = reloaded.Nodes.Single(node => node.Id == "sofa-01");
        Assert.Equal("room", sofa.ParentId);
        Assert.Equal([0.0, 0.0, -2.4], sofa.Transform.Translation);
        Assert.Equal([1.5, 1.5, 1.5], sofa.Transform.Scale);
        Assert.Equal("linen", sofa.MaterialId);
        Assert.True(sofa.Opaque);
        Assert.Equal(["furniture", "seating"], sofa.Tags.Order(StringComparer.Ordinal));
        var anchor = Assert.Single(sofa.Anchors);
        Assert.Equal("lamp-mount", anchor.Name);
        var slot = Assert.Single(sofa.Slots);
        Assert.Equal("interaction", slot.Name);
        Assert.Equal("sofa-01-trigger", slot.TargetNodeId);

        var spot = reloaded.Nodes.Single(node => node.Id == "spot").Light!;
        Assert.Equal(0.2, spot.InnerConeAngle);
        Assert.Equal(0.6, spot.OuterConeAngle);

        var camera = reloaded.Nodes.Single(node => node.Id == "main-camera").Camera!;
        Assert.Equal(0.9, camera.Yfov);
        Assert.Equal(0.05, camera.Znear);
        Assert.Equal(200, camera.Zfar);
        Assert.Equal(1.6, camera.AspectRatio);

        Assert.Equal(0.35, reloaded.Environment.AmbientIntensity);
        Assert.Equal([1.0, 0.92, 0.8], reloaded.Environment.AmbientColor);
    }

    [Fact]
    public void RepositorySampleRoundtripsByteForByte()
    {
        var path = Path.GetFullPath("interior.scene.json");
        var original = File.ReadAllText(path);
        var scene = SceneJsonSerializer.Load(path);
        Assert.Equal(original, SceneJsonSerializer.Serialize(scene));
    }

    [Fact]
    public void SerializedOutputUsesLfAndEndsWithSingleNewline()
    {
        var json = SceneJsonSerializer.Serialize(RoundtrippableScene());
        Assert.DoesNotContain("\r", json, StringComparison.Ordinal);
        Assert.EndsWith("\n", json, StringComparison.Ordinal);
        Assert.False(json.EndsWith("\n\n", StringComparison.Ordinal));
        Assert.StartsWith("{\n  \"schemaVersion\": 1,", json, StringComparison.Ordinal);
    }

    [Fact]
    public void SaveWritesUtf8WithoutBom()
    {
        var path = Path.Combine(Path.GetTempPath(), $"gloaming-{Guid.NewGuid():N}.scene.json");
        try
        {
            SceneJsonSerializer.Save(RoundtrippableScene(), path);
            var bytes = File.ReadAllBytes(path);
            Assert.False(bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF);
            Assert.Equal((byte)'\n', bytes[^1]);
            var scene = SceneJsonSerializer.Load(path);
            Assert.Equal("interior", scene.Id);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void UnknownFieldIsRejected()
    {
        var json = MinimalJson.Replace("\"name\": \"Scene\",", "\"name\": \"Scene\",\n  \"title\": \"Extra\",");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void DuplicateFieldIsRejected()
    {
        var json = MinimalJson.Replace("\"name\": \"Scene\",", "\"name\": \"Scene\",\n  \"name\": \"Twice\",");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.DuplicateField, exception.Diagnostics[0].Code);
        Assert.Equal("/name", exception.Diagnostics[0].Path);
    }

    [Fact]
    public void WrongCasingIsRejected()
    {
        var json = MinimalJson.Replace("\"name\":", "\"Name\":");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void WrongEnumCasingIsRejected()
    {
        const string json = """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Scene",
              "nodes": [{ "id": "room", "name": "Room", "kind": "Group" }],
              "materials": [],
              "environment": {}
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void CommentsAreRejected()
    {
        var json = MinimalJson.Replace("\"nodes\": [],", "\"nodes\": [], // comment");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonSyntax, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void TrailingCommasAreRejected()
    {
        var json = MinimalJson.Replace("\"environment\": {}", "\"environment\": {},");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonSyntax, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void UnsupportedSchemaVersionIsRejected()
    {
        var json = MinimalJson.Replace("\"schemaVersion\": 1", "\"schemaVersion\": 2");
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.SchemaVersion, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void ExcessiveDepthIsRejected()
    {
        var json = new StringBuilder("{\"schemaVersion\":1,\"id\":\"scene\",\"name\":\"Scene\",\"nodes\":[],\"materials\":[],\"environment\":");
        json.Append('[');
        json.Append('[');
        for (var index = 0; index < 70; index++) json.Append('[');
        for (var index = 0; index < 72; index++) json.Append(']');
        json.Append('}');
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json.ToString()));
        Assert.Equal(DiagnosticCodes.JsonSyntax, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void NullDocumentIsRejected()
    {
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize("null"));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void MalformedJsonIsRejected()
    {
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize("{ not json"));
        Assert.Equal(DiagnosticCodes.JsonSyntax, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void SemanticallyInvalidJsonFailsValidationAfterParsing()
    {
        const string json = """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Scene",
              "nodes": [
                { "id": "child", "name": "Child", "kind": "group", "parentId": "room" },
                { "id": "room", "name": "Room", "kind": "group" }
              ],
              "materials": [],
              "environment": {}
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.MissingParent, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void InvalidUtf8FileIsRejected()
    {
        var path = Path.Combine(Path.GetTempPath(), $"gloaming-{Guid.NewGuid():N}.scene.json");
        try
        {
            File.WriteAllBytes(path, [0xFF, 0xFE, 0x00, 0x7B]);
            var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Load(path));
            Assert.Equal(DiagnosticCodes.JsonSyntax, exception.Diagnostics[0].Code);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void SerializingInvalidSceneThrows()
    {
        Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Serialize(Empty(id: "BAD")));
    }

    [Fact]
    public void DiagnosticsSerializeAsCamelCaseJsonArray()
    {
        var json = SceneJsonSerializer.SerializeDiagnostics(
            [new SceneDiagnostic("GL1102", DiagnosticSeverity.Error, "Bad id.", "/id")]);
        Assert.Equal(
            "[{\"code\":\"GL1102\",\"severity\":\"error\",\"message\":\"Bad id.\",\"path\":\"/id\"}]\n",
            json);
    }

    [Fact]
    public void NonStringEnumValueIsRejected()
    {
        const string json = """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Scene",
              "nodes": [{ "id": "room", "name": "Room", "kind": 5 }],
              "materials": [],
              "environment": {}
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void UnknownEnumNameIsRejected()
    {
        const string json = """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Scene",
              "nodes": [{ "id": "room", "name": "Room", "kind": "invalid-kind" }],
              "materials": [],
              "environment": {}
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Equal(DiagnosticCodes.JsonStructure, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void DeserializeAppliesSourceDirectoryForExternalResources()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-tests-");
        try
        {
            const string json = """
                {
                  "schemaVersion": 1,
                  "id": "scene",
                  "name": "Scene",
                  "nodes": [
                    {
                      "id": "chair",
                      "name": "Chair",
                      "kind": "mesh",
                      "geometry": { "kind": "external", "uri": "models/chair.glb" }
                    }
                  ],
                  "materials": [],
                  "environment": {}
                }
                """;
            var missing = Assert.Throws<SceneValidationException>(
                () => SceneJsonSerializer.Deserialize(json, directory.FullName));
            Assert.Equal(DiagnosticCodes.MissingResource, missing.Diagnostics[0].Code);

            Directory.CreateDirectory(Path.Combine(directory.FullName, "models"));
            File.WriteAllBytes(Path.Combine(directory.FullName, "models", "chair.glb"), [1, 2, 3]);
            var scene = SceneJsonSerializer.Deserialize(json, directory.FullName);
            Assert.Equal("models/chair.glb", scene.Nodes[0].Geometry!.Uri);
        }
        finally
        {
            Directory.Delete(directory.FullName, recursive: true);
        }
    }
}