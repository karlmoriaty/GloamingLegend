// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SchemaV2Tests
{
    private static SceneDocument V2Scene()
    {
        return new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "v2-scene",
            Name = "V2 Scene",
            Nodes =
            [
                new SceneNode
                {
                    Id = "box",
                    Name = "Box",
                    Kind = NodeKind.Mesh,
                    MaterialId = "oak",
                    Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] },
                },
            ],
            Materials =
            [
                new Material
                {
                    Id = "oak",
                    Name = "Oak",
                    Roughness = 0.6,
                    Emissive = [1, 0.5, 0],
                    EmissiveStrength = 4,
                    Clearcoat = 0.8,
                    ClearcoatRoughness = 0.2,
                    Textures = new MaterialTextures
                    {
                        BaseColor = new TextureRef { AssetId = "oak-albedo", UvSet = 1 },
                        Normal = new TextureRef { AssetId = "oak-normal" },
                        MetallicRoughness = new TextureRef { AssetId = "oak-orm" },
                        Occlusion = new TextureRef { AssetId = "oak-orm" },
                        Emissive = new TextureRef { AssetId = "oak-emissive" },
                    },
                },
            ],
            Environment = new EnvironmentSettings
            {
                ToneMapping = ToneMappingKind.AgX,
                Exposure = 1.1,
                Preset = "custom",
                Hdri = "studio-hdri",
                EnvironmentIntensity = 1.4,
                RotationY = 0.5,
                Post = new PostSettings
                {
                    Bloom = new BloomSettings { Threshold = 0.9, Strength = 0.5, Radius = 0.6 },
                    Ao = new AmbientOcclusionSettings { Enabled = true, Radius = 0.3, Intensity = 1.2 },
                    Dof = new DepthOfFieldSettings { Enabled = true, FocusDistance = 0.05, Aperture = 0.0002, FocalLength = 60 },
                    Smaa = true,
                    Vignette = 0.25,
                    Grain = 0.1,
                },
            },
            Animations = [],
        };
    }

    [Fact]
    public void SchemaV2FieldsRoundTripThroughCanonicalJson()
    {
        var scene = V2Scene();
        var json = SceneJsonSerializer.Serialize(scene);
        Assert.Contains("\"schemaVersion\": 2", json);
        Assert.Contains("\"emissiveStrength\": 4", json);
        Assert.Contains("\"clearcoat\": 0.8", json);
        Assert.Contains("\"clearcoatRoughness\": 0.2", json);
        Assert.Contains("\"textures\"", json);
        Assert.Contains("\"assetId\": \"oak-albedo\"", json);
        Assert.Contains("\"uvSet\": 1", json);
        Assert.Contains("\"toneMapping\": \"agx\"", json);
        Assert.Contains("\"hdri\": \"studio-hdri\"", json);
        Assert.Contains("\"environmentIntensity\": 1.4", json);
        Assert.Contains("\"rotationY\": 0.5", json);
        Assert.Contains("\"post\"", json);
        Assert.Contains("\"smaa\": true", json);
        Assert.Contains("\"vignette\": 0.25", json);
        Assert.Contains("\"grain\": 0.1", json);

        var reloaded = SceneJsonSerializer.Deserialize(json);
        var material = Assert.Single(reloaded.Materials);
        Assert.Equal(4, material.EmissiveStrength);
        Assert.Equal(0.8, material.Clearcoat);
        Assert.Equal(0.2, material.ClearcoatRoughness);
        Assert.NotNull(material.Textures);
        Assert.Equal("oak-albedo", material.Textures!.BaseColor!.AssetId);
        Assert.Equal(1, material.Textures.BaseColor.UvSet);
        Assert.Equal("oak-normal", material.Textures.Normal!.AssetId);
        Assert.Equal(0, material.Textures.Normal.UvSet);
        Assert.Equal("oak-orm", material.Textures.MetallicRoughness!.AssetId);
        Assert.Equal("oak-orm", material.Textures.Occlusion!.AssetId);
        Assert.Equal("oak-emissive", material.Textures.Emissive!.AssetId);

        var environment = reloaded.Environment;
        Assert.Equal(ToneMappingKind.AgX, environment.ToneMapping);
        Assert.Equal("studio-hdri", environment.Hdri);
        Assert.Equal(1.4, environment.EnvironmentIntensity);
        Assert.Equal(0.5, environment.RotationY);
        Assert.NotNull(environment.Post);
        Assert.Equal(0.9, environment.Post!.Bloom!.Threshold);
        Assert.Equal(0.5, environment.Post.Bloom.Strength);
        Assert.Equal(0.6, environment.Post.Bloom.Radius);
        Assert.Equal(0.3, environment.Post.Ao!.Radius);
        Assert.Equal(1.2, environment.Post.Ao.Intensity);
        Assert.True(environment.Post.Dof!.Enabled);
        Assert.Equal(0.05, environment.Post.Dof.FocusDistance);
        Assert.Equal(0.0002, environment.Post.Dof.Aperture);
        Assert.Equal(60, environment.Post.Dof.FocalLength);
        Assert.True(environment.Post.Smaa);
        Assert.Equal(0.25, environment.Post.Vignette);
        Assert.Equal(0.1, environment.Post.Grain);
        Assert.Equal(json, SceneJsonSerializer.Serialize(reloaded));
    }

    [Fact]
    public void Version1DocumentsMigrateToVersion2WithDefaultsPreserved()
    {
        const string legacy = """
            {
              "schemaVersion": 1,
              "id": "legacy",
              "name": "Legacy",
              "nodes": [],
              "materials": [
                { "id": "linen", "name": "Linen", "roughness": 0.5 }
              ],
              "environment": { "toneMapping": "aces", "exposure": 1.2 }
            }
            """;
        var scene = SceneJsonSerializer.Deserialize(legacy);
        Assert.Equal(2, scene.SchemaVersion);
        var material = Assert.Single(scene.Materials);
        Assert.Equal(1, material.EmissiveStrength);
        Assert.Equal(0, material.Clearcoat);
        Assert.Equal(0, material.ClearcoatRoughness);
        Assert.Null(material.Textures);
        Assert.Equal(ToneMappingKind.Aces, scene.Environment.ToneMapping);
        Assert.Equal(1.2, scene.Environment.Exposure);
        Assert.Null(scene.Environment.Hdri);
        Assert.Equal(1, scene.Environment.EnvironmentIntensity);
        Assert.Equal(0, scene.Environment.RotationY);
        Assert.Null(scene.Environment.Post);

        var migrated = SceneJsonSerializer.Serialize(scene);
        Assert.Contains("\"schemaVersion\": 2", migrated);
        Assert.DoesNotContain("emissiveStrength", migrated);
        Assert.DoesNotContain("clearcoat", migrated);
        Assert.DoesNotContain("\"textures\"", migrated);
        Assert.DoesNotContain("\"hdri\"", migrated);
        Assert.DoesNotContain("\"post\"", migrated);
    }

    [Fact]
    public void InvalidSchemaV2ValuesAreRejected()
    {
        AssertDiagnostic(scene => scene.Materials[0].Clearcoat = 1.5, DiagnosticCodes.InvalidMaterial, "/materials/0/clearcoat");
        AssertDiagnostic(scene => scene.Materials[0].ClearcoatRoughness = -0.1, DiagnosticCodes.InvalidMaterial, "/materials/0/clearcoatRoughness");
        AssertDiagnostic(scene => scene.Materials[0].EmissiveStrength = -1, DiagnosticCodes.InvalidMaterial, "/materials/0/emissiveStrength");
        AssertDiagnostic(scene => scene.Materials[0].Textures!.BaseColor!.UvSet = 8, DiagnosticCodes.InvalidMaterial, "/materials/0/textures/baseColor/uvSet");
        AssertDiagnostic(scene => scene.Materials[0].Textures!.Normal!.AssetId = "Bad Id", DiagnosticCodes.InvalidId, "/materials/0/textures/normal/assetId");
        AssertDiagnostic(scene => scene.Environment.Hdri = "Bad HDRI", DiagnosticCodes.InvalidId, "/environment/hdri");
        AssertDiagnostic(scene => scene.Environment.EnvironmentIntensity = -0.5, DiagnosticCodes.InvalidEnvironment, "/environment/environmentIntensity");
        AssertDiagnostic(scene => scene.Environment.Post!.Bloom!.Strength = -0.1, DiagnosticCodes.InvalidEnvironment, "/environment/post/bloom/strength");
        AssertDiagnostic(scene => scene.Environment.Post!.Ao!.Radius = 0, DiagnosticCodes.InvalidEnvironment, "/environment/post/ao/radius");
        AssertDiagnostic(scene => scene.Environment.Post!.Dof!.Aperture = 0, DiagnosticCodes.InvalidEnvironment, "/environment/post/dof/aperture");
        AssertDiagnostic(scene => scene.Environment.Post!.Dof!.FocalLength = 0, DiagnosticCodes.InvalidEnvironment, "/environment/post/dof/focalLength");
        AssertDiagnostic(scene => scene.Environment.Post!.Vignette = 2, DiagnosticCodes.InvalidEnvironment, "/environment/post/vignette");
        AssertDiagnostic(scene => scene.Environment.Post!.Grain = -0.1, DiagnosticCodes.InvalidEnvironment, "/environment/post/grain");
    }

    [Theory]
    [InlineData("\"clearcoat\": null", "/materials/0/clearcoat")]
    [InlineData("\"emissiveStrength\": null", "/materials/0/emissiveStrength")]
    [InlineData("\"textures\": null", "/materials/0/textures")]
    [InlineData("\"textures\": { \"baseColor\": { \"assetId\": null } }", "/materials/0/textures/baseColor/assetId")]
    [InlineData("\"textures\": { \"normal\": { \"uvSet\": null } }", "/materials/0/textures/normal/uvSet")]
    public void NullMaterialV2FieldsAreRejected(string member, string expectedPath)
    {
        var json = $$"""
            {
              "schemaVersion": 2,
              "id": "shape",
              "name": "Shape",
              "nodes": [],
              "materials": [ { "id": "m", "name": "M", {{member}} } ],
              "environment": {}
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Contains(exception.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == expectedPath);
    }

    [Theory]
    [InlineData("\"hdri\": null", "/environment/hdri")]
    [InlineData("\"environmentIntensity\": null", "/environment/environmentIntensity")]
    [InlineData("\"post\": null", "/environment/post")]
    [InlineData("\"post\": { \"bloom\": { \"strength\": null } }", "/environment/post/bloom/strength")]
    [InlineData("\"post\": { \"ao\": { \"radius\": null } }", "/environment/post/ao/radius")]
    [InlineData("\"post\": { \"dof\": { \"aperture\": null } }", "/environment/post/dof/aperture")]
    [InlineData("\"post\": { \"smaa\": null }", "/environment/post/smaa")]
    public void NullEnvironmentV2FieldsAreRejected(string member, string expectedPath)
    {
        var json = $$"""
            {
              "schemaVersion": 2,
              "id": "shape",
              "name": "Shape",
              "nodes": [],
              "materials": [],
              "environment": { {{member}} }
            }
            """;
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Contains(exception.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == expectedPath);
    }

    private static void AssertDiagnostic(Action<SceneDocument> mutate, string code, string path)
    {
        var scene = V2Scene();
        mutate(scene);
        var result = SceneValidator.Validate(scene);
        Assert.False(result.IsValid);
        Assert.Contains(result.Diagnostics, item => item.Code == code && item.Path == path);
    }
}
