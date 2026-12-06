using System.Collections;
using System.Numerics;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneBuilderTests
{
    [Fact]
    public void ContractExampleBuildsExpectedModel()
    {
        var scene = new SceneBuilder("interior", "暮色室内")
            .Environment(environment => environment
                .Background(0.02, 0.022, 0.025)
                .Ambient(1.0, 0.92, 0.8, 0.35))
            .Material("linen", "Linen", material => material
                .BaseColor(0.62, 0.56, 0.48, 1.0)
                .Roughness(0.82))
            .Node("room", "Room", NodeKind.Group)
            .Node("sofa-01", "Sofa", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(0, 0, -2.4)
                .Box(2.0, 0.8, 0.9)
                .Material("linen")
                .Tags("furniture", "seating")
                .Anchor("lamp-mount", new Vector3(0.9f, 1.2f, 0))
                .Slot("interaction", "sofa-01-trigger"))
            .Node("sofa-01-trigger", "Trigger", NodeKind.Anchor)
            .Build();

        Assert.Equal("interior", scene.Id);
        Assert.Equal("暮色室内", scene.Name);
        Assert.Equal(SceneSchema.CurrentVersion, scene.SchemaVersion);
        Assert.Equal(3, scene.Nodes.Count);
        Assert.Equal([0.02, 0.022, 0.025], scene.Environment.BackgroundColor);
        Assert.Equal(0.35, scene.Environment.AmbientIntensity);

        var sofa = scene.Nodes[1];
        Assert.Equal("room", sofa.ParentId);
        Assert.Equal([0.0, 0.0, -2.4], sofa.Transform.Translation);
        Assert.Equal([2.0, 0.8, 0.9], sofa.Geometry!.Size);
        Assert.Equal(GeometryKind.Box, sofa.Geometry.Kind);
        Assert.Equal("linen", sofa.MaterialId);
        Assert.Equal(["furniture", "seating"], sofa.Tags);

        var anchor = Assert.Single(sofa.Anchors);
        Assert.Equal("lamp-mount", anchor.Name);
        Assert.Equal([0.8999999761581421, 1.2000000476837158, 0.0], anchor.Translation);
        Assert.Equal([0.0, 0.0, 0.0, 1.0], anchor.Rotation);

        var slot = Assert.Single(sofa.Slots);
        Assert.Equal("interaction", slot.Name);
        Assert.Equal("sofa-01-trigger", slot.TargetNodeId);

        var linen = Assert.Single(scene.Materials);
        Assert.Equal(0.82, linen.Roughness);
        Assert.Equal([0.62, 0.56, 0.48, 1.0], linen.BaseColor);
    }

    [Fact]
    public void BuildReturnsSnapshotIndependentOfLaterBuilderChanges()
    {
        var builder = new SceneBuilder("scene", "Scene")
            .Node("first", "First", NodeKind.Group);
        var document = builder.Build();
        builder.Node("second", "Second", NodeKind.Group);
        Assert.Single(document.Nodes);
        Assert.Equal(2, builder.Build().Nodes.Count);
    }

    [Fact]
    public void BuiltCollectionsAreReadOnly()
    {
        var document = new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group, node => node.Tags("a"))
            .Build();
        Assert.True(((IList)document.Nodes).IsReadOnly);
        Assert.True(((IList)document.Materials).IsReadOnly);
        Assert.True(((IList)document.Nodes[0].Tags).IsReadOnly);
        Assert.True(((IList)document.Nodes[0].Transform.Translation).IsReadOnly);
    }

    [Fact]
    public void TagInputArrayIsCopiedDuringBuild()
    {
        var tags = new[] { "furniture" };
        var document = new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group, node => node.Tags(tags))
            .Build();
        tags[0] = "mutated";
        Assert.Equal("furniture", document.Nodes[0].Tags[0]);
    }

    [Fact]
    public void DuplicateNodeIdsThrowValidationException()
    {
        var exception = Assert.Throws<SceneValidationException>(() => new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group)
            .Node("room", "Duplicate", NodeKind.Group)
            .Build());
        Assert.Equal(DiagnosticCodes.DuplicateId, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void UnknownParentThrowsValidationException()
    {
        var exception = Assert.Throws<SceneValidationException>(() => new SceneBuilder("scene", "Scene")
            .Node("child", "Child", NodeKind.Group, node => node.Parent("missing"))
            .Build());
        Assert.Equal(DiagnosticCodes.MissingParent, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void PayloadMismatchThrowsValidationException()
    {
        var exception = Assert.Throws<SceneValidationException>(() => new SceneBuilder("scene", "Scene")
            .Node("sofa", "Sofa", NodeKind.Mesh)
            .Build());
        Assert.Equal(DiagnosticCodes.RequiredValue, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void InvalidSceneIdThrowsValidationException()
    {
        var exception = Assert.Throws<SceneValidationException>(() => new SceneBuilder("Scene", "Scene").Build());
        Assert.Equal(DiagnosticCodes.InvalidId, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void RotationDegreesCreatesQuaternion()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group, node => node.RotationDegrees(0, 1, 0, 90))
            .Build();
        var rotation = scene.Nodes[0].Transform.Rotation;
        var expected = Math.Sqrt(0.5);
        Assert.Equal(0, rotation[0], 6);
        Assert.Equal(expected, rotation[1], 5);
        Assert.Equal(0, rotation[2], 6);
        Assert.Equal(expected, rotation[3], 5);
    }

    [Fact]
    public void ExplicitRotationQuaternionIsStored()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group, node => node.Rotation(0, 0, 0, 1))
            .Build();
        Assert.Equal([0.0, 0.0, 0.0, 1.0], scene.Nodes[0].Transform.Rotation);
    }

    [Fact]
    public void UniformScaleAppliesToAllAxes()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("room", "Room", NodeKind.Group, node => node.UniformScale(2.5))
            .Build();
        Assert.Equal([2.5, 2.5, 2.5], scene.Nodes[0].Transform.Scale);
    }

    [Fact]
    public void ScaleAndTransformCanBeAssignedDirectly()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("a", "A", NodeKind.Group, node => node.Scale(1, 2, 3))
            .Node("b", "B", NodeKind.Group, node => node.Transform(new Transform
            {
                Translation = [4, 5, 6],
            }))
            .Build();
        Assert.Equal([1.0, 2.0, 3.0], scene.Nodes[0].Transform.Scale);
        Assert.Equal([4.0, 5.0, 6.0], scene.Nodes[1].Transform.Translation);
    }

    [Fact]
    public void GeometryHelpersProduceExpectedReferences()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("floor", "Floor", NodeKind.Mesh, node => node.Plane(8, 6))
            .Node("lamp", "Lamp", NodeKind.Mesh, node => node.Sphere(0.3, 16))
            .Node("chair", "Chair", NodeKind.Mesh, node => node.External("models/chair.glb", "Chair"))
            .Build();
        var floor = scene.Nodes[0].Geometry!;
        var lamp = scene.Nodes[1].Geometry!;
        var chair = scene.Nodes[2].Geometry!;
        Assert.Equal([8.0, 6.0], floor.Size);
        Assert.Equal(GeometryKind.Plane, floor.Kind);
        Assert.Equal(0.3, lamp.Radius);
        Assert.Equal(16, lamp.Segments);
        Assert.Equal(GeometryKind.External, chair.Kind);
        Assert.Equal("models/chair.glb", chair.Uri);
        Assert.Equal("Chair", chair.Node);
    }

    [Fact]
    public void MaterialWithoutConfigurationUsesDefaults()
    {
        var scene = new SceneBuilder("scene", "Scene").Material("plain", "Plain").Build();
        var material = Assert.Single(scene.Materials);
        Assert.Equal([1.0, 1.0, 1.0, 1.0], material.BaseColor);
        Assert.Equal(0, material.Metallic);
        Assert.Equal(1, material.Roughness);
        Assert.Equal(AlphaMode.Opaque, material.AlphaMode);
        Assert.Null(material.AlphaCutoff);
    }

    [Fact]
    public void MaterialBuilderAppliesAllSettings()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Material("glow", "Glow", material => material
                .BaseColor(0.5, 0.6, 0.7, 0.8)
                .Metallic(0.9)
                .Roughness(0.1)
                .Emissive(1, 2, 3)
                .DoubleSided()
                .AlphaMode(AlphaMode.Mask)
                .AlphaCutoff(0.4))
            .Build();
        var material = Assert.Single(scene.Materials);
        Assert.Equal(0.9, material.Metallic);
        Assert.Equal([1.0, 2.0, 3.0], material.Emissive);
        Assert.True(material.DoubleSided);
        Assert.Equal(AlphaMode.Mask, material.AlphaMode);
        Assert.Equal(0.4, material.AlphaCutoff);
    }

    [Fact]
    public void LightHelpersConfigureEachKind()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("sun", "Sun", NodeKind.Light, node => node.Light(light => light
                .Directional().Color(1, 0.9, 0.8).Intensity(3)))
            .Node("bulb", "Bulb", NodeKind.Light, node => node.Light(light => light
                .Point().Range(4)))
            .Node("spot", "Spot", NodeKind.Light, node => node.Light(light => light
                .Spot().Cones(0.1, 0.4)))
            .Build();
        var sun = scene.Nodes[0].Light!;
        var spot = scene.Nodes[2].Light!;
        Assert.Equal(LightKind.Directional, sun.Kind);
        Assert.Equal([1.0, 0.9, 0.8], sun.Color);
        Assert.Equal(3, sun.Intensity);
        Assert.Equal(4, scene.Nodes[1].Light!.Range);
        Assert.Equal(0.1, spot.InnerConeAngle);
        Assert.Equal(0.4, spot.OuterConeAngle);
    }

    [Fact]
    public void CameraHelpersApplyDefaults()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("perspective", "Perspective", NodeKind.Camera, node => node.PerspectiveCamera())
            .Node("ortho", "Ortho", NodeKind.Camera, node => node.OrthographicCamera())
            .Build();
        var perspective = scene.Nodes[0].Camera!;
        Assert.Equal(Math.PI / 4, perspective.Yfov);
        Assert.Equal(0.01, perspective.Znear);
        Assert.Null(perspective.Zfar);
        Assert.Null(perspective.AspectRatio);
        var orthographic = scene.Nodes[1].Camera!;
        Assert.Equal(1, orthographic.Xmag);
        Assert.Equal(1, orthographic.Ymag);
        Assert.Equal(0, orthographic.Znear);
        Assert.Equal(1000, orthographic.Zfar);
    }

    [Fact]
    public void AnchorsAndSlotsAccumulateAcrossCalls()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("a", "A", NodeKind.Group)
            .Node("b", "B", NodeKind.Group, node => node
                .Anchor("first", Vector3.Zero)
                .Anchor("second", Vector3.One, Quaternion.Identity)
                .Slot("s-one", "a")
                .Slot("s-two", "a")
                .Opaque())
            .Build();
        var node = scene.Nodes[1];
        Assert.Equal(2, node.Anchors.Count);
        Assert.Equal(2, node.Slots.Count);
        Assert.True(node.Opaque);
        Assert.Equal([1.0, 1.0, 1.0], node.Anchors[1].Translation);
    }

    [Fact]
    public void BuildWithSourceDirectoryChecksExternalFiles()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-tests-");
        try
        {
            var exception = Assert.Throws<SceneValidationException>(() => new SceneBuilder("scene", "Scene")
                .Node("chair", "Chair", NodeKind.Mesh, node => node.External("models/chair.glb"))
                .Build(directory.FullName));
            Assert.Equal(DiagnosticCodes.MissingResource, exception.Diagnostics[0].Code);
        }
        finally
        {
            Directory.Delete(directory.FullName, recursive: true);
        }
    }

    [Fact]
    public void BuilderExposesIdAndName()
    {
        var builder = new SceneBuilder("scene", "Scene");
        Assert.Equal("scene", builder.Id);
        Assert.Equal("Scene", builder.Name);
    }
}