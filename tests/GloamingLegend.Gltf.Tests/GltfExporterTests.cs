using System.Numerics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using SharpGLTF.Schema2;
using Xunit;
using static GloamingLegend.Gltf.Tests.GlbContainer;
using AlphaMode = GloamingLegend.SceneModel.AlphaMode;

namespace GloamingLegend.Gltf.Tests;

public sealed class GltfExporterTests
{
    internal static SceneDocument SampleScene()
    {
        return new SceneBuilder("interior", "暮色室内")
            .Environment(environment => environment
                .Background(0.02, 0.022, 0.025)
                .Ambient(1.0, 0.92, 0.8, 0.35))
            .Material("linen", "Linen", material => material
                .BaseColor(0.62, 0.56, 0.48, 1.0)
                .Metallic(0.05)
                .Roughness(0.82)
                .Emissive(0.1, 0.05, 0)
                .DoubleSided())
            .Material("curtain", "Curtain", material => material
                .AlphaMode(AlphaMode.Mask)
                .AlphaCutoff(0.35))
            .Material("glass", "Glass", material => material.AlphaMode(AlphaMode.Blend))
            .Node("room", "Room", NodeKind.Group)
            .Node("sofa", "Sofa", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(0, 0, -2.4)
                .Box(2.0, 0.8, 0.9)
                .Material("linen")
                .Tags("seating", "furniture")
                .Opaque()
                .Anchor("zeta-mount", new Vector3(0, 1, 0))
                .Anchor("alpha-mount", new Vector3(0.9f, 1.2f, 0))
                .Slot("interaction", "trigger"))
            .Node("trigger", "Trigger", NodeKind.Anchor, node => node.Parent("room"))
            .Node("floor", "Floor", NodeKind.Mesh, node => node
                .Plane(12, 10)
                .Material("curtain"))
            .Node("lamp-shade", "Lamp Shade", NodeKind.Mesh, node => node
                .Sphere(0.35, 16)
                .Material("glass"))
            .Node("default-mesh", "Default Mesh", NodeKind.Mesh, node => node.Box())
            .Node("sun", "Sun", NodeKind.Light, node => node.Light(light => light
                .Directional().Color(1, 0.95, 0.85).Intensity(2.5)))
            .Node("bulb", "Bulb", NodeKind.Light, node => node.Light(light => light
                .Point().Intensity(30).Range(6)))
            .Node("spot", "Spot", NodeKind.Light, node => node.Light(light => light
                .Spot().Cones(0.2, 0.6).Intensity(12)))
            .Node("main-camera", "Main Camera", NodeKind.Camera, node => node
                .PerspectiveCamera(yfov: 0.9, znear: 0.05, zfar: 200, aspectRatio: 1.6))
            .Node("infinite-camera", "Infinite Camera", NodeKind.Camera, node => node
                .PerspectiveCamera())
            .Node("top-camera", "Top Camera", NodeKind.Camera, node => node
                .OrthographicCamera(xmag: 6, ymag: 4, znear: 0.1, zfar: 80))
            .Build();
    }

    [Fact]
    public void ExportProducesValidGlbContainer()
    {
        var bytes = GltfExporter.Export(SampleScene());
        var (json, _) = GlbContainer.Parse(bytes);
        Assert.Equal("2.0", json["asset"]!["version"]!.GetValue<string>());
        Assert.Equal(0, json["scene"]!.GetValue<int>());
        Assert.Single(json["scenes"]!.AsArray());
    }

    [Fact]
    public void HierarchyAndParentExtrasStayConsistent()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var roomIndex = json["nodes"]!.AsArray()
            .Select((node, index) => (node, index))
            .Single(pair => pair.node!["extras"]?["gloamingLegend"]?["id"]?.GetValue<string>() == "room").index;

        var sofa = NodeById(json, "sofa");
        Assert.Equal("room", sofa["extras"]!["gloamingLegend"]!["parentId"]!.GetValue<string>());
        var roomChildren = json["nodes"]!.AsArray()[roomIndex]!["children"]!.AsArray()
            .Select(child => child!.GetValue<int>()).ToArray();
        var sofaIndex = json["nodes"]!.AsArray()
            .Select((node, index) => (node, index))
            .Single(pair => pair.node!["extras"]?["gloamingLegend"]?["id"]?.GetValue<string>() == "sofa").index;
        Assert.Contains(sofaIndex, roomChildren);

        var sceneRoots = json["scenes"]!.AsArray()[0]!["nodes"]!.AsArray()
            .Select(child => child!.GetValue<int>()).ToArray();
        Assert.Contains(roomIndex, sceneRoots);
        Assert.DoesNotContain(sofaIndex, sceneRoots);
        Assert.Null(NodeById(json, "room")["extras"]!["gloamingLegend"]!["parentId"]);
    }

    [Fact]
    public void LocalTransformsAreExported()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var sofa = NodeById(json, "sofa");
        var translation = sofa["translation"]!.AsArray();
        AssertClose(0, translation[0]);
        AssertClose(0, translation[1]);
        AssertClose(-2.4, translation[2]);
    }

    [Fact]
    public void BoxGeometryHasExpectedTopologyAndBounds()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var positions = AccessorForAttribute(json, "sofa", "POSITION");
        Assert.Equal(24, positions["count"]!.GetValue<int>());
        Assert.Equal("VEC3", positions["type"]!.GetValue<string>());

        var minimum = positions["min"]!.AsArray();
        var maximum = positions["max"]!.AsArray();
        AssertClose(-1.0, minimum[0]);
        AssertClose(-0.4, minimum[1]);
        AssertClose(-0.45, minimum[2]);
        AssertClose(1.0, maximum[0]);
        AssertClose(0.4, maximum[1]);
        AssertClose(0.45, maximum[2]);

        Assert.NotNull(AccessorForAttribute(json, "sofa", "NORMAL"));
        Assert.NotNull(AccessorForAttribute(json, "sofa", "TEXCOORD_0"));

        var node = NodeById(json, "sofa");
        var primitive = json["meshes"]!.AsArray()[node["mesh"]!.GetValue<int>()]!["primitives"]!.AsArray()[0]!;
        var indices = Accessors(json)[primitive["indices"]!.GetValue<int>()]!;
        Assert.Equal(36, indices["count"]!.GetValue<int>());
    }

    [Fact]
    public void PlaneGeometryHasFourVerticesAndUpNormal()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var positions = AccessorForAttribute(json, "floor", "POSITION");
        Assert.Equal(4, positions["count"]!.GetValue<int>());
        AssertClose(-6, positions["min"]!.AsArray()[0]);
        AssertClose(0, positions["min"]!.AsArray()[1]);
        AssertClose(-5, positions["min"]!.AsArray()[2]);
        AssertClose(6, positions["max"]!.AsArray()[0]);
        AssertClose(5, positions["max"]!.AsArray()[2]);
        Assert.NotNull(AccessorForAttribute(json, "floor", "TEXCOORD_0"));
    }

    [Fact]
    public void SphereGeometryHasRadiusBounds()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var positions = AccessorForAttribute(json, "lamp-shade", "POSITION");
        Assert.True(positions["count"]!.GetValue<int>() > 0);
        AssertClose(-0.35, positions["min"]!.AsArray()[1], 1e-4);
        AssertClose(0.35, positions["max"]!.AsArray()[1], 1e-4);
        Assert.NotNull(AccessorForAttribute(json, "lamp-shade", "NORMAL"));
    }

    [Fact]
    public void MaterialsMapToMetallicRoughnessPbr()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var materials = json["materials"]!.AsArray();
        var linen = materials.Single(material => material!["name"]!.GetValue<string>() == "linen")!;
        var pbr = linen["pbrMetallicRoughness"]!;
        var baseColor = pbr["baseColorFactor"]!.AsArray();
        AssertClose(0.62, baseColor[0]);
        AssertClose(0.56, baseColor[1]);
        AssertClose(0.48, baseColor[2]);
        AssertClose(1.0, baseColor[3]);
        AssertClose(0.05, pbr["metallicFactor"]);
        AssertClose(0.82, pbr["roughnessFactor"]);
        Assert.True(linen["doubleSided"]!.GetValue<bool>());
        var emissive = linen["emissiveFactor"]!.AsArray();
        AssertClose(0.1, emissive[0]);
        AssertClose(0.05, emissive[1]);
        AssertClose(0, emissive[2]);

        var curtain = materials.Single(material => material!["name"]!.GetValue<string>() == "curtain")!;
        Assert.Equal("MASK", curtain["alphaMode"]!.GetValue<string>());
        AssertClose(0.35, curtain["alphaCutoff"]);

        var glass = materials.Single(material => material!["name"]!.GetValue<string>() == "glass")!;
        Assert.Equal("BLEND", glass["alphaMode"]!.GetValue<string>());
    }

    [Fact]
    public void MeshWithoutMaterialUsesExplicitDefaultMaterial()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var node = NodeById(json, "default-mesh");
        var mesh = json["meshes"]!.AsArray()[node["mesh"]!.GetValue<int>()]!;
        var materialIndex = mesh["primitives"]!.AsArray()[0]!["material"]!.GetValue<int>();
        var material = json["materials"]!.AsArray()[materialIndex]!;
        Assert.Equal("__gloaming_default", material["name"]!.GetValue<string>());
    }

    [Fact]
    public void LightsUseStandardKhrPunctualExtension()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        Assert.Contains("KHR_lights_punctual", json["extensionsUsed"]!.AsArray()
            .Select(extension => extension!.GetValue<string>()));
        Assert.DoesNotContain(json["extensionsUsed"]!.AsArray(),
            extension => extension!.GetValue<string>().StartsWith("GLOAMING", StringComparison.Ordinal));

        var lights = json["extensions"]!["KHR_lights_punctual"]!["lights"]!.AsArray();
        Assert.Equal(3, lights.Count);
        var directional = lights.Single(light => light!["type"]!.GetValue<string>() == "directional")!;
        AssertClose(2.5, directional["intensity"]);
        var color = directional["color"]!.AsArray();
        AssertClose(1, color[0]);
        AssertClose(0.95, color[1]);
        AssertClose(0.85, color[2]);
        Assert.Null(directional["range"]);

        var point = lights.Single(light => light!["type"]!.GetValue<string>() == "point")!;
        AssertClose(30, point["intensity"]);
        AssertClose(6, point["range"]);

        var spot = lights.Single(light => light!["type"]!.GetValue<string>() == "spot")!;
        AssertClose(0.2, spot["spot"]!["innerConeAngle"]);
        AssertClose(0.6, spot["spot"]!["outerConeAngle"]);

        var sunNode = NodeById(json, "sun");
        Assert.NotNull(sunNode["extensions"]!["KHR_lights_punctual"]!["light"]);
    }

    [Fact]
    public void CamerasAreExportedIncludingInfiniteZfar()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var cameras = json["cameras"]!.AsArray();
        Assert.Equal(3, cameras.Count);

        var main = cameras.Single(camera => camera!["name"]!.GetValue<string>() == "main-camera")!;
        Assert.Equal("perspective", main["type"]!.GetValue<string>());
        AssertClose(0.9, main["perspective"]!["yfov"]);
        AssertClose(200, main["perspective"]!["zfar"]);
        AssertClose(1.6, main["perspective"]!["aspectRatio"]);

        var infinite = cameras.Single(camera => camera!["name"]!.GetValue<string>() == "infinite-camera")!;
        Assert.Null(infinite["perspective"]!["zfar"]);
        AssertClose(Math.PI / 4, infinite["perspective"]!["yfov"]);
        AssertClose(0.01, infinite["perspective"]!["znear"]);

        var orthographic = cameras.Single(camera => camera!["name"]!.GetValue<string>() == "top-camera")!;
        AssertClose(6, orthographic["orthographic"]!["xmag"]);
        AssertClose(4, orthographic["orthographic"]!["ymag"]);
        AssertClose(0.1, orthographic["orthographic"]!["znear"]);
        AssertClose(80, orthographic["orthographic"]!["zfar"]);
    }

    [Fact]
    public void SceneExtrasCarryEnvironmentAndIdentity()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var extras = json["scenes"]!.AsArray()[0]!["extras"]!["gloamingLegend"]!;
        Assert.Equal(SceneSchema.CurrentVersion, extras["schemaVersion"]!.GetValue<int>());
        Assert.Equal("interior", extras["sceneId"]!.GetValue<string>());
        var environment = extras["environment"]!;
        var background = environment["backgroundColor"]!.AsArray();
        AssertClose(0.02, background[0]);
        AssertClose(0.022, background[1]);
        AssertClose(0.025, background[2]);
        var ambient = environment["ambientColor"]!.AsArray();
        AssertClose(1, ambient[0]);
        AssertClose(0.92, ambient[1]);
        AssertClose(0.8, ambient[2]);
        AssertClose(0.35, environment["ambientIntensity"]);
    }

    [Fact]
    public void NodeExtrasCarrySortedMetadata()
    {
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        var extras = NodeById(json, "sofa")["extras"]!["gloamingLegend"]!;
        Assert.Equal("sofa", extras["id"]!.GetValue<string>());
        Assert.True(extras["opaque"]!.GetValue<bool>());
        Assert.Equal(["furniture", "seating"], extras["tags"]!.AsArray()
            .Select(tag => tag!.GetValue<string>()).ToArray());
        Assert.Equal(["alpha-mount", "zeta-mount"], extras["anchors"]!.AsArray()
            .Select(anchor => anchor!["name"]!.GetValue<string>()).ToArray());
        var slot = Assert.Single(extras["slots"]!.AsArray());
        Assert.Equal("interaction", slot!["name"]!.GetValue<string>());
        Assert.Equal("trigger", slot["targetNodeId"]!.GetValue<string>());
        var anchor = extras["anchors"]!.AsArray()[0]!;
        AssertClose(0.9, anchor["translation"]!.AsArray()[0], 1e-6);
        AssertClose(1.2, anchor["translation"]!.AsArray()[1], 1e-6);
    }

    [Fact]
    public void ExternalGeometryRequiresSourceDirectory()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("chair", "Chair", NodeKind.Mesh, node => node.External("models/chair.glb"))
            .Build();
        var exception = Assert.Throws<SceneValidationException>(() => GltfExporter.Export(scene));
        Assert.Equal(DiagnosticCodes.ExternalGeometryError, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void ExportIsDeterministicWithinProcess()
    {
        var scene = SampleScene();
        var first = GltfExporter.Export(scene);
        var second = GltfExporter.Export(scene);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(first)), Convert.ToHexString(SHA256.HashData(second)));
        Assert.Equal(first, second);
    }

    [Fact]
    public void ExportRejectsSemanticallyInvalidScene()
    {
        var scene = new SceneBuilder("scene", "Scene").Node("room", "Room", NodeKind.Group).Build();
        scene.Nodes[0].Transform.Scale = [0, 1, 1];
        Assert.Throws<SceneValidationException>(() => GltfExporter.Export(scene));
    }

    [Fact]
    public void SharpGltfReadsBackHierarchyTransformsAndExtras()
    {
        var scene = SampleScene();
        var bytes = GltfExporter.Export(scene);
        using var stream = new MemoryStream(bytes);
        var model = ModelRoot.ReadGLB(stream);

        var logicalScene = model.DefaultScene;
        Assert.NotNull(logicalScene);
        Assert.Equal("暮色室内", logicalScene.Name);

        var allNodes = model.LogicalNodes.ToArray();
        Assert.Equal(scene.Nodes.Count, allNodes.Length);

        var sofa = allNodes.Single(node => node.Extras?["gloamingLegend"]?["id"]?.GetValue<string>() == "sofa");
        Assert.Equal("Sofa", sofa.Name);
        AssertClose(-2.4, JsonValue(sofa.LocalTransform.Translation.Z));
        var parent = sofa.VisualParent;
        Assert.NotNull(parent);
        Assert.Equal("room", parent!.Extras!["gloamingLegend"]!["id"]!.GetValue<string>());

        var sceneExtras = JsonNode.Parse(logicalScene.Extras!.ToJsonString())!["gloamingLegend"]!;
        Assert.Equal("interior", sceneExtras["sceneId"]!.GetValue<string>());
        AssertClose(0.35, sceneExtras["environment"]!["ambientIntensity"]);

        Assert.Equal(3, model.LogicalPunctualLights.Count);
        Assert.Equal(3, model.LogicalCameras.Count);
        Assert.NotNull(sofa.Mesh);
    }

    [Fact]
    public void SchemaV2MaterialAndEnvironmentExtrasAreExported()
    {
        var scene = SampleScene();
        var material = scene.Materials.Single(item => item.Id == "linen");
        material.EmissiveStrength = 3;
        material.Clearcoat = 0.7;
        material.ClearcoatRoughness = 0.2;
        material.Textures = new MaterialTextures
        {
            BaseColor = new TextureRef { AssetId = "linen-albedo", UvSet = 1 },
        };
        scene.Environment.ToneMapping = ToneMappingKind.AgX;
        scene.Environment.Hdri = "studio-hdri";
        scene.Environment.EnvironmentIntensity = 1.5;
        scene.Environment.RotationY = 0.4;
        scene.Environment.Post = new PostSettings
        {
            Bloom = new BloomSettings { Threshold = 0.9, Strength = 0.5, Radius = 0.6 },
            Ao = new AmbientOcclusionSettings { Enabled = true, Radius = 0.3, Intensity = 1.2 },
            Dof = new DepthOfFieldSettings { Enabled = true, FocusDistance = 0.05, Aperture = 0.0002, FocalLength = 60 },
            Smaa = true,
            Vignette = 0.2,
            Grain = 0.1,
        };

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));
        var environment = json["scenes"]![0]!["extras"]!["gloamingLegend"]!["environment"]!;
        Assert.Equal("agx", environment["toneMapping"]!.GetValue<string>());
        Assert.Equal("studio-hdri", environment["hdri"]!.GetValue<string>());
        AssertClose(1.5, environment["environmentIntensity"]);
        AssertClose(0.4, environment["rotationY"]);
        AssertClose(0.9, environment["post"]!["bloom"]!["threshold"]);
        AssertClose(0.5, environment["post"]!["bloom"]!["strength"]);
        AssertClose(0.3, environment["post"]!["ao"]!["radius"]);
        AssertClose(1.2, environment["post"]!["ao"]!["intensity"]);
        Assert.True(environment["post"]!["dof"]!["enabled"]!.GetValue<bool>());
        AssertClose(0.0002, environment["post"]!["dof"]!["aperture"], 1e-9);
        Assert.True(environment["post"]!["smaa"]!.GetValue<bool>());
        AssertClose(0.2, environment["post"]!["vignette"]);
        AssertClose(0.1, environment["post"]!["grain"]);

        var materialJson = json["materials"]!.AsArray().Single(item => item!["name"]!.GetValue<string>() == "linen")!;
        var legend = materialJson["extras"]!["gloamingLegend"]!;
        AssertClose(3, legend["emissiveStrength"]);
        AssertClose(0.7, legend["clearcoat"]);
        AssertClose(0.2, legend["clearcoatRoughness"]);
        var texture = legend["textures"]!["baseColor"]!;
        Assert.Equal("linen-albedo", texture["assetId"]!.GetValue<string>());
        Assert.Equal(1, texture["uvSet"]!.GetValue<int>());
    }

    [Fact]
    public void SceneAssetRegistryIsExportedToSceneExtras()
    {
        var scene = SampleScene();
        scene.Assets =
        [
            new SceneAsset { Id = "zeta", Kind = AssetKind.Splat, Uri = "https://example.com/zeta.spz", Format = SplatFormat.Spz },
            new SceneAsset
            {
                Id = "alpha", Kind = AssetKind.Splat, Uri = "scenes/alpha.ply", Format = SplatFormat.Ply,
                GaussianCount = 48, ShDegree = 1, RuntimeBytes = 2688.5,
            },
        ];
        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));
        var legend = json["scenes"]![0]!["extras"]!["gloamingLegend"]!;
        var assets = legend["assets"]!.AsArray();
        Assert.Equal(["alpha", "zeta"], assets.Select(item => item!["id"]!.GetValue<string>()));
        Assert.Equal("splat", assets[0]!["kind"]!.GetValue<string>());
        Assert.Equal("ply", assets[0]!["format"]!.GetValue<string>());
        Assert.Equal("scenes/alpha.ply", assets[0]!["uri"]!.GetValue<string>());
        Assert.Equal(48, assets[0]!["gaussianCount"]!.GetValue<int>());
        Assert.Equal(1, assets[0]!["shDegree"]!.GetValue<int>());
        AssertClose(2688.5, assets[0]!["runtimeBytes"]);
        Assert.Equal("splat", assets[1]!["kind"]!.GetValue<string>());
        Assert.Equal("spz", assets[1]!["format"]!.GetValue<string>());
        Assert.Null(assets[1]!["gaussianCount"]);
        Assert.Null(assets[1]!["shDegree"]);
        Assert.Null(assets[1]!["runtimeBytes"]);

        var (plain, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        Assert.Null(plain["scenes"]![0]!["extras"]!["gloamingLegend"]!["assets"]);
    }

    [Fact]
    public void PhysicsMetadataIsExportedToSceneAndNodeExtras()
    {
        var matrix = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        var scene = new SceneBuilder("physics", "Physics")
            .Node("a", "A", NodeKind.Mesh, node => node
                .Box(1, 1, 1)
                .PhysicsBody(PhysicsMotionKind.Dynamic, friction: 0.3, restitution: 0.2, linearDamping: 0.2, angularDamping: 0.4, collisionLayer: 2))
            .Node("b", "B", NodeKind.Mesh, node => node
                .Box(1, 1, 1)
                .PhysicsBody(PhysicsMotionKind.Kinematic))
            .Node("c", "C", NodeKind.Group)
            .Physics(physics => physics
                .Gravity(0, -3.71, 0)
                .FixedDeltaSeconds(0.02)
                .CollisionMatrix(matrix)
                .Solver(new PhysicsSolverSettings
                {
                    VelocitySteps = 14,
                    PositionSteps = 4,
                    Baumgarte = 0.3,
                    SpeculativeContactDistance = 0.03,
                    PenetrationSlop = 0.04,
                    MinVelocityForRestitution = 1.5,
                    TimeBeforeSleep = 0.8,
                    PointVelocitySleepThreshold = 0.05,
                })
                .Joint(new PhysicsJointSettings
                {
                    Id = "rope",
                    Kind = PhysicsJointKind.Distance,
                    BodyA = "a",
                    BodyB = "b",
                    PointA = [0, 0, 0],
                    PointB = [0, 1, 0],
                    Min = 0.5,
                    Max = 2,
                    SpringFrequency = 4,
                    SpringDamping = 0.8,
                })
                .Joint(new PhysicsJointSettings
                {
                    Id = "door",
                    Kind = PhysicsJointKind.Hinge,
                    BodyA = "a",
                    BodyB = "c",
                    PointA = [0, 0, 0],
                    PointB = [0, 1, 0],
                    Axis = [0, 1, 0],
                    Min = -0.5,
                    Max = 0.5,
                })
                .Joint(new PhysicsJointSettings
                {
                    Id = "six",
                    Kind = PhysicsJointKind.SixDof,
                    BodyA = "b",
                    BodyB = "c",
                    PointA = [0, 0, 0],
                    PointB = [0, 0, 0],
                    LinearLimits =
                    [
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Limited, Min = -0.5, Max = 0.5 },
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed },
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Free },
                    ],
                    AngularLimits =
                    [
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed },
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Limited, Min = -0.25, Max = 0.25 },
                        new PhysicsAxisLimit { Mode = PhysicsAxisMode.Free },
                    ],
                }))
            .Build();

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));
        var physics = json["scenes"]![0]!["extras"]!["gloamingLegend"]!["physics"]!;
        AssertClose(0, physics["gravity"]![0]);
        AssertClose(-3.71, physics["gravity"]![1]);
        AssertClose(0, physics["gravity"]![2]);
        AssertClose(0.02, physics["fixedDeltaSeconds"]);
        var exportedMatrix = physics["collisionMatrix"]!.AsArray();
        Assert.Equal(32, exportedMatrix.Count);
        Assert.Equal(0xFFFFFFFFL, exportedMatrix[0]!.GetValue<long>());

        var solver = physics["solver"]!;
        Assert.Equal(14, solver["velocitySteps"]!.GetValue<int>());
        Assert.Equal(4, solver["positionSteps"]!.GetValue<int>());
        AssertClose(0.3, solver["baumgarte"]);
        AssertClose(0.03, solver["speculativeContactDistance"]);
        AssertClose(0.04, solver["penetrationSlop"]);
        AssertClose(1.5, solver["minVelocityForRestitution"]);
        AssertClose(0.8, solver["timeBeforeSleep"]);
        AssertClose(0.05, solver["pointVelocitySleepThreshold"]);

        var joints = physics["joints"]!.AsArray();
        Assert.Equal(["door", "rope", "six"], joints.Select(item => item!["id"]!.GetValue<string>()));
        var hinge = joints[0]!;
        Assert.Equal("hinge", hinge["kind"]!.GetValue<string>());
        AssertClose(0, hinge["axis"]![0]);
        AssertClose(1, hinge["axis"]![1]);
        AssertClose(-0.5, hinge["min"]);
        AssertClose(0.5, hinge["max"]);
        Assert.Null(hinge["springFrequency"]);

        var rope = joints[1]!;
        Assert.Equal("distance", rope["kind"]!.GetValue<string>());
        AssertClose(0.5, rope["min"]);
        AssertClose(2, rope["max"]);
        AssertClose(4, rope["springFrequency"]);
        AssertClose(0.8, rope["springDamping"]);

        var six = joints[2]!;
        Assert.Equal("sixdof", six["kind"]!.GetValue<string>());
        AssertClose(1, six["axisX"]![0]);
        AssertClose(0, six["axisX"]![1]);
        AssertClose(1, six["axisY"]![1]);
        AssertClose(1, six["axisX2"]![0]);
        AssertClose(1, six["axisY2"]![1]);
        var linearLimits = six["linearLimits"]!.AsArray();
        Assert.Equal(["limited", "fixed", "free"], linearLimits.Select(item => item!["mode"]!.GetValue<string>()));
        AssertClose(-0.5, linearLimits[0]!["min"]);
        AssertClose(0.5, linearLimits[0]!["max"]);
        Assert.Null(linearLimits[1]!["min"]);
        var angularLimits = six["angularLimits"]!.AsArray();
        Assert.Equal(["fixed", "limited", "free"], angularLimits.Select(item => item!["mode"]!.GetValue<string>()));
        AssertClose(-0.25, angularLimits[1]!["min"]);
        AssertClose(0.25, angularLimits[1]!["max"]);

        var bodyA = NodeById(json, "a")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("dynamic", bodyA["motion"]!.GetValue<string>());
        AssertClose(0.3, bodyA["friction"]);
        AssertClose(0.2, bodyA["restitution"]);
        AssertClose(0.2, bodyA["linearDamping"]);
        AssertClose(0.4, bodyA["angularDamping"]);
        Assert.Equal(2, bodyA["collisionLayer"]!.GetValue<int>());
        Assert.Null(bodyA["trigger"]);

        var bodyB = NodeById(json, "b")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("kinematic", bodyB["motion"]!.GetValue<string>());
        Assert.Null(bodyB["friction"]);
        Assert.Null(bodyB["restitution"]);
        Assert.Null(bodyB["linearDamping"]);
        Assert.Null(bodyB["angularDamping"]);
        Assert.Null(bodyB["collisionLayer"]);
        Assert.Null(NodeById(json, "c")["extras"]!["gloamingLegend"]!["physicsBody"]);

        var (plain, _) = GlbContainer.Parse(GltfExporter.Export(SampleScene()));
        Assert.Null(plain["scenes"]![0]!["extras"]!["gloamingLegend"]!["physics"]);
        Assert.Null(NodeById(plain, "sofa")["extras"]!["gloamingLegend"]!["physicsBody"]);
    }

    [Fact]
    public void PhysicsBodyExtrasIncludeDerivedColliderShape()
    {
        var scene = new SceneBuilder("shapes", "Shapes")
            .Node("box", "Box", NodeKind.Mesh, node => node
                .Box(2.0, 1.0, 0.5)
                .PhysicsBody(PhysicsMotionKind.Dynamic))
            .Node("sphere", "Sphere", NodeKind.Mesh, node => node
                .Sphere(0.25, 16)
                .PhysicsBody(PhysicsMotionKind.Dynamic))
            .Node("ground", "Ground", NodeKind.Mesh, node => node
                .Plane(4, 3)
                .PhysicsBody(PhysicsMotionKind.Static))
            .Node("group", "Group", NodeKind.Group, node => node
                .PhysicsBody(PhysicsMotionKind.Kinematic))
            .Build();

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));
        var box = NodeById(json, "box")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("box", box["shape"]!.GetValue<string>());
        Assert.Equal([1.0, 0.5, 0.25], box["params"]!.AsArray().Select(item => item!.GetValue<double>()).ToArray());
        var sphere = NodeById(json, "sphere")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("sphere", sphere["shape"]!.GetValue<string>());
        AssertClose(0.25, sphere["params"]![0]);
        var ground = NodeById(json, "ground")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("plane", ground["shape"]!.GetValue<string>());
        Assert.Empty(ground["params"]!.AsArray());
        var group = NodeById(json, "group")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("kinematic", group["motion"]!.GetValue<string>());
        Assert.Null(group["shape"]);
        Assert.Null(group["params"]);
    }

    [Fact]
    public void PhysicsBodyExtrasExportExplicitColliderShapes()
    {
        var scene = new SceneBuilder("explicit-shapes", "Explicit Shapes")
            .Node("hull", "Hull", NodeKind.Mesh, node => node
                .Sphere(0.5, 16)
                .PhysicsBody(PhysicsMotionKind.Dynamic))
            .Node("floor", "Floor", NodeKind.Mesh, node => node
                .Box(1, 1, 1)
                .PhysicsBody(PhysicsMotionKind.Static))
            .Node("crate", "Crate", NodeKind.Mesh, node => node
                .Sphere(0.25, 16)
                .PhysicsBody(PhysicsMotionKind.Dynamic))
            .Build();
        var hullBody = scene.Nodes.Single(node => node.Id == "hull").PhysicsBody!;
        hullBody.Shape = PhysicsBodyShapeKind.Convex;
        hullBody.Params = [];
        hullBody.Points = [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5];
        var floorBody = scene.Nodes.Single(node => node.Id == "floor").PhysicsBody!;
        floorBody.Shape = PhysicsBodyShapeKind.Trimesh;
        floorBody.Vertices = [-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5];
        floorBody.Indices = [0, 1, 2, 0, 2, 3];
        var crateBody = scene.Nodes.Single(node => node.Id == "crate").PhysicsBody!;
        crateBody.Shape = PhysicsBodyShapeKind.Box;
        crateBody.Params = [1, 0.5, 0.25];

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));
        var hull = NodeById(json, "hull")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("convex", hull["shape"]!.GetValue<string>());
        Assert.Empty(hull["params"]!.AsArray());
        Assert.Equal([0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5],
            hull["points"]!.AsArray().Select(item => item!.GetValue<double>()).ToArray());
        Assert.Null(hull["vertices"]);
        Assert.Null(hull["indices"]);

        var floor = NodeById(json, "floor")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("trimesh", floor["shape"]!.GetValue<string>());
        Assert.Empty(floor["params"]!.AsArray());
        Assert.Equal([-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5],
            floor["vertices"]!.AsArray().Select(item => item!.GetValue<double>()).ToArray());
        Assert.Equal([0, 1, 2, 0, 2, 3],
            floor["indices"]!.AsArray().Select(item => item!.GetValue<int>()).ToArray());
        Assert.Null(floor["points"]);

        var crate = NodeById(json, "crate")["extras"]!["gloamingLegend"]!["physicsBody"]!;
        Assert.Equal("box", crate["shape"]!.GetValue<string>());
        Assert.Equal([1, 0.5, 0.25], crate["params"]!.AsArray().Select(item => item!.GetValue<double>()).ToArray());
        Assert.Null(crate["points"]);
        Assert.Null(crate["vertices"]);
        Assert.Null(crate["indices"]);
    }

    private static JsonNode JsonValue(float value) => System.Text.Json.Nodes.JsonValue.Create((double)value)!;
}