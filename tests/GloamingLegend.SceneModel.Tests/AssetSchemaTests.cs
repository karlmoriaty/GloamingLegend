// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

public sealed class AssetSchemaTests
{
    private const string BaseJson = """{ "schemaVersion": 2, "id": "asset-scene", "name": "Asset Scene", "nodes": [], "materials": [], "environment": {} }""";
    private const string AssetJson = """{ "schemaVersion": 2, "id": "asset-scene", "name": "Asset Scene", "nodes": [], "materials": [], "environment": {}, "assets": [ { "id": "splat-lobby", "kind": "splat", "uri": "scenes/interior/sample-splat.ply", "format": "ply", "gaussianCount": 48, "shDegree": 0, "runtimeBytes": 2688 } ] }""";

    private static SceneAsset Asset(string id = "splat-lobby", string uri = "scenes/interior/sample-splat.ply")
    {
        return new SceneAsset
        {
            Id = id,
            Kind = AssetKind.Splat,
            Uri = uri,
            Format = SplatFormat.Ply,
            GaussianCount = 48,
            ShDegree = 0,
            RuntimeBytes = 2688,
        };
    }

    private static SceneDocument SceneWith(params SceneAsset[] assets)
    {
        var scene = TestSceneFactory.Empty("asset-scene", "Asset Scene");
        scene.Assets = assets;
        return scene;
    }

    [Fact]
    public void AssetSegmentRoundTripsCanonicallyAndClonesDeeply()
    {
        var scene = SceneJsonSerializer.Deserialize(AssetJson);
        var asset = Assert.Single(scene.Assets);
        Assert.Equal("splat-lobby", asset.Id);
        Assert.Equal(AssetKind.Splat, asset.Kind);
        Assert.Equal("scenes/interior/sample-splat.ply", asset.Uri);
        Assert.Equal(SplatFormat.Ply, asset.Format);
        Assert.Equal(48, asset.GaussianCount);
        Assert.Equal(0, asset.ShDegree);
        Assert.Equal(2688, asset.RuntimeBytes);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalAssets = JsonNode.Parse(canonical)!["assets"]!.ToJsonString();
        Assert.Equal(
            """[{"id":"splat-lobby","kind":"splat","uri":"scenes/interior/sample-splat.ply","format":"ply","gaussianCount":48,"shDegree":0,"runtimeBytes":2688}]""",
            canonicalAssets);
        Assert.True(canonical.IndexOf("\"assets\"", StringComparison.Ordinal) < canonical.IndexOf("\"physics\"", StringComparison.Ordinal) || !canonical.Contains("\"physics\"", StringComparison.Ordinal));

        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(canonical, SceneJsonSerializer.Serialize(roundTrip));
        Assert.NotSame(scene.Assets[0], roundTrip.Assets[0]);
        roundTrip.Assets[0].Uri = "https://example.com/other.spz";
        Assert.Equal("scenes/interior/sample-splat.ply", scene.Assets[0].Uri);
    }

    [Fact]
    public void SceneWithoutAssetsOmitsTheCanonicalSegment()
    {
        var scene = SceneJsonSerializer.Deserialize(BaseJson);
        Assert.Empty(scene.Assets);
        var canonical = SceneJsonSerializer.Serialize(scene);
        Assert.DoesNotContain("\"assets\"", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, SceneJsonSerializer.Serialize(SceneJsonSerializer.Deserialize(canonical)));
    }

    [Fact]
    public void CanonicalSortsAssetsByIdAndOmitsNullOptionalFields()
    {
        const string json = """
            { "schemaVersion": 2, "id": "asset-order", "name": "Asset Order", "nodes": [], "materials": [], "environment": {},
              "assets": [
                { "id": "zeta", "kind": "splat", "uri": "https://example.com/zeta.spz", "format": "spz" },
                { "id": "alpha", "kind": "splat", "uri": "scenes/alpha.ply", "format": "ply", "gaussianCount": 1000 }
              ] }
            """;
        var scene = SceneJsonSerializer.Deserialize(json);
        Assert.Equal(["zeta", "alpha"], scene.Assets.Select(item => item.Id));
        var canonical = SceneJsonSerializer.Serialize(scene);
        var assets = JsonNode.Parse(canonical)!["assets"]!.AsArray();
        Assert.Equal(["alpha", "zeta"], assets.Select(item => item!["id"]!.GetValue<string>()));
        Assert.Equal("""{"id":"alpha","kind":"splat","uri":"scenes/alpha.ply","format":"ply","gaussianCount":1000}""", assets[0]!.ToJsonString());
        Assert.Equal("""{"id":"zeta","kind":"splat","uri":"https://example.com/zeta.spz","format":"spz"}""", assets[1]!.ToJsonString());
    }

    [Fact]
    public void ValidatorRejectsInvalidAssets()
    {
        Assert.True(SceneValidator.Validate(SceneWith(Asset())).IsValid);

        var duplicate = SceneValidator.Validate(SceneWith(Asset(), Asset()));
        Assert.Contains(duplicate.Diagnostics, item => item.Code == DiagnosticCodes.DuplicateId && item.Path == "/assets/1/id");

        var badId = SceneValidator.Validate(SceneWith(Asset("Bad_ID")));
        Assert.Contains(badId.Diagnostics, item => item.Code == DiagnosticCodes.InvalidId && item.Path == "/assets/0/id");

        foreach (var uri in new[] { "", "   ", "../secret.ply", "scenes/../secret.ply", "/absolute.ply", "\\\\server\\share\\a.ply", "file:///C:/a.ply", "ftp://example.com/a.ply", "bad\u0001uri.ply" })
        {
            var invalidUri = SceneValidator.Validate(SceneWith(Asset(uri: uri)));
            Assert.Contains(invalidUri.Diagnostics, item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/uri");
        }
        var longUri = SceneValidator.Validate(SceneWith(Asset(uri: "a/" + new string('b', 512) + ".ply")));
        Assert.Contains(longUri.Diagnostics, item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/uri");
        Assert.True(SceneValidator.Validate(SceneWith(Asset(uri: "https://example.com/assets/sample.spz"))).IsValid);

        var negativeCount = Asset();
        negativeCount.GaussianCount = -1;
        Assert.Contains(SceneValidator.Validate(SceneWith(negativeCount)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/gaussianCount");

        var badDegree = Asset();
        badDegree.ShDegree = 4;
        Assert.Contains(SceneValidator.Validate(SceneWith(badDegree)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/shDegree");

        var negativeBytes = Asset();
        negativeBytes.RuntimeBytes = -1;
        Assert.Contains(SceneValidator.Validate(SceneWith(negativeBytes)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/runtimeBytes");

        var nanBytes = Asset();
        nanBytes.RuntimeBytes = double.NaN;
        Assert.Contains(SceneValidator.Validate(SceneWith(nanBytes)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/runtimeBytes");

        var badKind = Asset();
        badKind.Kind = (AssetKind)99;
        Assert.Contains(SceneValidator.Validate(SceneWith(badKind)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/kind");

        var badFormat = Asset();
        badFormat.Format = (SplatFormat)99;
        Assert.Contains(SceneValidator.Validate(SceneWith(badFormat)).Diagnostics,
            item => item.Code == DiagnosticCodes.InvalidAsset && item.Path == "/assets/0/format");
    }

    [Fact]
    public void JsonShapeAndUnmappedMembersRejectInvalidAssetJson()
    {
        const string prefix = """{ "schemaVersion": 2, "id": "asset-json", "name": "Asset JSON", "nodes": [], "materials": [], "environment": {}""";

        var nullRegistry = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": null }"""));
        Assert.Contains(nullRegistry.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == "/assets");

        var nullEntry = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": [null] }"""));
        Assert.Contains(nullEntry.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == "/assets/0");

        var nullField = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": [ { "id": "s", "kind": "splat", "uri": "a.ply", "format": "ply", "runtimeBytes": null } ] }"""));
        Assert.Contains(nullField.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == "/assets/0/runtimeBytes");

        var unknownField = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": [ { "id": "s", "kind": "splat", "uri": "a.ply", "format": "ply", "extra": 1 } ] }"""));
        Assert.Equal(DiagnosticCodes.JsonStructure, Assert.Single(unknownField.Diagnostics).Code);

        var badFormat = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": [ { "id": "s", "kind": "splat", "uri": "a.ply", "format": "obj" } ] }"""));
        Assert.Equal(DiagnosticCodes.JsonStructure, Assert.Single(badFormat.Diagnostics).Code);

        var missingFormat = Assert.Throws<SceneValidationException>(() =>
            SceneJsonSerializer.Deserialize(prefix + """, "assets": [ { "id": "s", "kind": "splat", "uri": "a.ply" } ] }"""));
        Assert.Contains(missingFormat.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure);
    }
}
