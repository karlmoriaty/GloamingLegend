using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneCanonicalJsonWriterTests
{
    [Fact]
    public void RequiredCollectionsAreWrittenEvenWhenEmpty()
    {
        var json = SceneJsonSerializer.Serialize(Empty());
        Assert.Contains("\"nodes\": [],", json, StringComparison.Ordinal);
        Assert.Contains("\"materials\": [],", json, StringComparison.Ordinal);
    }

    [Fact]
    public void DefaultEnvironmentIsWrittenAsEmptyObject()
    {
        var json = SceneJsonSerializer.Serialize(Empty());
        Assert.Contains("\"environment\": {}", json, StringComparison.Ordinal);
    }

    [Fact]
    public void IdentityTransformIsOmitted()
    {
        var json = SceneJsonSerializer.Serialize(WithNodes(Group()));
        Assert.DoesNotContain("\"transform\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void DefaultTransformComponentsAreOmittedIndividually()
    {
        var node = Group();
        node.Transform.Translation = [0, 0, -2.4];
        var json = SceneJsonSerializer.Serialize(WithNodes(node));
        Assert.Contains("\"translation\":", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"rotation\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"scale\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void MaterialsAreSortedByIdOrdinally()
    {
        var scene = Empty();
        scene.Materials = [Material("zebra"), Material("alpha"), Material("mango")];
        var json = SceneJsonSerializer.Serialize(scene);
        var alpha = json.IndexOf("\"id\": \"alpha\"", StringComparison.Ordinal);
        var mango = json.IndexOf("\"id\": \"mango\"", StringComparison.Ordinal);
        var zebra = json.IndexOf("\"id\": \"zebra\"", StringComparison.Ordinal);
        Assert.True(alpha < mango && mango < zebra);
    }

    [Fact]
    public void TagsAreSortedOrdinally()
    {
        var node = Group();
        node.Tags = ["beta", "Alpha", "alpha"];
        var json = SceneJsonSerializer.Serialize(WithNodes(node));
        var upper = json.IndexOf("\"Alpha\"", StringComparison.Ordinal);
        var lower = json.IndexOf("\"alpha\"", StringComparison.Ordinal);
        var beta = json.IndexOf("\"beta\"", StringComparison.Ordinal);
        Assert.True(upper < lower && lower < beta);
    }

    [Fact]
    public void AnchorsAndSlotsAreSortedByName()
    {
        var first = Group("a");
        var second = Group("b");
        first.Anchors = [new Anchor { Name = "zeta" }, new Anchor { Name = "alpha" }];
        first.Slots =
        [
            new SlotReference { Name = "zeta", TargetNodeId = "b" },
            new SlotReference { Name = "alpha", TargetNodeId = "b" },
        ];
        var json = SceneJsonSerializer.Serialize(WithNodes(first, second));
        var anchorSection = json.IndexOf("\"anchors\"", StringComparison.Ordinal);
        var alphaAnchor = json.IndexOf("\"name\": \"alpha\"", anchorSection, StringComparison.Ordinal);
        var zetaAnchor = json.IndexOf("\"name\": \"zeta\"", anchorSection, StringComparison.Ordinal);
        Assert.True(alphaAnchor < zetaAnchor);

        var slotSection = json.IndexOf("\"slots\"", StringComparison.Ordinal);
        var alphaSlot = json.IndexOf("\"name\": \"alpha\"", slotSection, StringComparison.Ordinal);
        var zetaSlot = json.IndexOf("\"name\": \"zeta\"", slotSection, StringComparison.Ordinal);
        Assert.True(alphaSlot < zetaSlot);
    }

    [Fact]
    public void NodeOrderIsPreserved()
    {
        var json = SceneJsonSerializer.Serialize(WithNodes(Group("zebra"), Group("alpha")));
        var zebra = json.IndexOf("\"id\": \"zebra\"", StringComparison.Ordinal);
        var alpha = json.IndexOf("\"id\": \"alpha\"", StringComparison.Ordinal);
        Assert.True(zebra < alpha);
    }

    [Fact]
    public void EmptyMetadataAndFalseOpaqueAreOmitted()
    {
        var json = SceneJsonSerializer.Serialize(WithNodes(Group()));
        Assert.DoesNotContain("\"tags\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"opaque\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"anchors\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"slots\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void OpaqueTrueIsWritten()
    {
        var node = Group();
        node.Opaque = true;
        var json = SceneJsonSerializer.Serialize(WithNodes(node));
        Assert.Contains("\"opaque\": true", json, StringComparison.Ordinal);
    }

    [Fact]
    public void DefaultMaterialValuesAreOmitted()
    {
        var json = SceneJsonSerializer.Serialize(WithMaterial(Material()));
        Assert.DoesNotContain("\"baseColor\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"metallic\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"roughness\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"emissive\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"doubleSided\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"alphaMode\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"alphaCutoff\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void DefaultMaskCutoffIsOmittedButCustomCutoffIsWritten()
    {
        var material = Material();
        material.AlphaMode = AlphaMode.Mask;
        material.AlphaCutoff = 0.5;
        var json = SceneJsonSerializer.Serialize(WithMaterial(material));
        Assert.Contains("\"alphaMode\": \"mask\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"alphaCutoff\"", json, StringComparison.Ordinal);

        material.AlphaCutoff = 0.35;
        json = SceneJsonSerializer.Serialize(WithMaterial(material));
        Assert.Contains("\"alphaCutoff\": 0.35", json, StringComparison.Ordinal);
    }

    [Fact]
    public void DefaultBuiltInGeometryParametersAreOmitted()
    {
        var json = SceneJsonSerializer.Serialize(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Sphere,
            Radius = 0.5,
            Segments = 32,
        })));
        Assert.Contains("\"kind\": \"sphere\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"radius\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"segments\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void BoxWithDefaultSizeOmitsSize()
    {
        var json = SceneJsonSerializer.Serialize(WithNodes(Mesh()));
        Assert.Contains("\"kind\": \"box\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"size\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void NegativeZeroIsNormalizedToZero()
    {
        var node = Group();
        node.Transform.Translation = [-0.0, 1, -0.0];
        var json = SceneJsonSerializer.Serialize(WithNodes(node));
        Assert.DoesNotContain("-0", json, StringComparison.Ordinal);
        Assert.Contains("\"translation\":", json, StringComparison.Ordinal);
    }

    [Fact]
    public void NumbersUseShortestRoundtripRepresentation()
    {
        var node = Group();
        node.Transform.Translation = [0.1, 1.5, 0.30000000000000004];
        var json = SceneJsonSerializer.Serialize(WithNodes(node));
        Assert.Contains("0.1", json, StringComparison.Ordinal);
        Assert.Contains("0.30000000000000004", json, StringComparison.Ordinal);
        Assert.DoesNotContain("0.1000000000000000", json, StringComparison.Ordinal);
    }

    [Fact]
    public void ScenePropertiesFollowContractOrder()
    {
        var json = SceneJsonSerializer.Serialize(Empty());
        var schema = json.IndexOf("\"schemaVersion\"", StringComparison.Ordinal);
        var id = json.IndexOf("\"id\"", StringComparison.Ordinal);
        var name = json.IndexOf("\"name\"", StringComparison.Ordinal);
        var nodes = json.IndexOf("\"nodes\"", StringComparison.Ordinal);
        var materials = json.IndexOf("\"materials\"", StringComparison.Ordinal);
        var environment = json.IndexOf("\"environment\"", StringComparison.Ordinal);
        Assert.True(schema < id && id < name && name < nodes && nodes < materials && materials < environment);
    }

    [Fact]
    public void NodePropertiesFollowContractOrder()
    {
        var node = Mesh();
        node.MaterialId = "linen";
        node.Opaque = true;
        node.Tags = ["furniture"];
        var json = SceneJsonSerializer.Serialize(WithMaterial(Material(), node));
        var id = json.IndexOf("\"id\": \"mesh\"", StringComparison.Ordinal);
        var kind = json.IndexOf("\"kind\"", id, StringComparison.Ordinal);
        var geometry = json.IndexOf("\"geometry\"", StringComparison.Ordinal);
        var materialId = json.IndexOf("\"materialId\"", StringComparison.Ordinal);
        var tags = json.IndexOf("\"tags\"", StringComparison.Ordinal);
        var opaque = json.IndexOf("\"opaque\"", StringComparison.Ordinal);
        Assert.True(id < kind && kind < geometry && geometry < materialId && materialId < tags && tags < opaque);
    }

    [Fact]
    public void OutputUsesTwoSpaceIndentationWithoutTabs()
    {
        var node = Group("room");
        var child = Group("child");
        child.ParentId = "room";
        var json = SceneJsonSerializer.Serialize(WithNodes(node, child));
        Assert.DoesNotContain("\t", json, StringComparison.Ordinal);
        Assert.Contains("\n  \"nodes\": [\n    {\n      \"id\": \"room\",", json, StringComparison.Ordinal);
    }

    [Fact]
    public void NonAsciiNamesAreWrittenWithoutEscaping()
    {
        var json = SceneJsonSerializer.Serialize(Empty(name: "暮色室内"));
        Assert.Contains("暮色室内", json, StringComparison.Ordinal);
    }

    [Fact]
    public void LightDefaultsAreOmitted()
    {
        var light = new LightSettings { Kind = LightKind.Point };
        var json = SceneJsonSerializer.Serialize(WithNodes(Light(light)));
        Assert.Contains("\"kind\": \"point\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"color\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"intensity\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"range\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void PerspectiveDefaultsAreOmitted()
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective };
        var json = SceneJsonSerializer.Serialize(WithNodes(Camera(camera)));
        Assert.Contains("\"kind\": \"perspective\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"yfov\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"znear\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"zfar\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"aspectRatio\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void OrthographicDefaultsAreOmitted()
    {
        var camera = new CameraSettings { Kind = CameraKind.Orthographic };
        var json = SceneJsonSerializer.Serialize(WithNodes(Camera(camera)));
        Assert.Contains("\"kind\": \"orthographic\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"xmag\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"ymag\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"znear\"", json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"zfar\"", json, StringComparison.Ordinal);
    }
}