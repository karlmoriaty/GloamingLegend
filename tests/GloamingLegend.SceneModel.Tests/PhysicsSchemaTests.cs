// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

public sealed class PhysicsSchemaTests
{
    private const string BaseJson = """{ "schemaVersion": 2, "id": "physics-scene", "name": "Physics Scene", "nodes": [], "materials": [], "environment": {} }""";
    private const string PhysicsJson = """{ "schemaVersion": 2, "id": "physics-scene", "name": "Physics Scene", "nodes": [], "materials": [], "environment": {}, "physics": { "gravity": [0, -3.71, 0], "fixedDeltaSeconds": 0.02 } }""";

    [Fact]
    public void PhysicsSegmentRoundTripsCanonicallyAndClonesDeeply()
    {
        var scene = SceneJsonSerializer.Deserialize(PhysicsJson);
        Assert.NotNull(scene.Physics);
        Assert.Equal([0d, -3.71, 0d], scene.Physics!.Gravity);
        Assert.Equal(0.02, scene.Physics.FixedDeltaSeconds);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalPhysics = System.Text.Json.Nodes.JsonNode.Parse(canonical)!["physics"]!.ToJsonString();
        Assert.Equal("{\"gravity\":[0,-3.71,0],\"fixedDeltaSeconds\":0.02}", canonicalPhysics);
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(canonical, SceneJsonSerializer.Serialize(roundTrip));

        Assert.NotSame(scene.Physics, roundTrip.Physics);
        Assert.Equal(scene.Physics.Gravity, roundTrip.Physics!.Gravity);
        Assert.Equal(0.02, roundTrip.Physics.FixedDeltaSeconds);
        roundTrip.Physics.Gravity = [0, -1, 0];
        Assert.Equal(-3.71, scene.Physics.Gravity[1]);
    }

    [Fact]
    public void SceneWithoutPhysicsOmitsTheCanonicalSegment()
    {
        var scene = SceneJsonSerializer.Deserialize(BaseJson);
        Assert.Null(scene.Physics);
        var canonical = SceneJsonSerializer.Serialize(scene);
        Assert.DoesNotContain("\"physics\"", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, SceneJsonSerializer.Serialize(SceneJsonSerializer.Deserialize(canonical)));
    }

    [Fact]
    public void DefaultsApplyWhenPhysicsFieldsAreOmitted()
    {
        var scene = SceneJsonSerializer.Deserialize(BaseJson.Replace("\"environment\": {}", "\"environment\": {}, \"physics\": {}", StringComparison.Ordinal));
        Assert.NotNull(scene.Physics);
        Assert.Equal([0d, -9.81, 0d], scene.Physics!.Gravity);
        Assert.Equal(1.0 / 60.0, scene.Physics.FixedDeltaSeconds);
        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalPhysics = System.Text.Json.Nodes.JsonNode.Parse(canonical)!["physics"]!;
        Assert.Equal("[0,-9.81,0]", canonicalPhysics["gravity"]!.ToJsonString());
        Assert.Equal(1.0 / 60.0, canonicalPhysics["fixedDeltaSeconds"]!.GetValue<double>(), 12);
    }

    [Fact]
    public void BuilderConstructsPhysicsAndValidatorRejectsBadValues()
    {
        var scene = new SceneBuilder("physics-builder", "Physics Builder")
            .Physics(physics => physics.Gravity(0, -1.62, 0).FixedDeltaSeconds(0.02))
            .Build();
        Assert.NotNull(scene.Physics);
        Assert.Equal([0d, -1.62, 0d], scene.Physics!.Gravity);
        Assert.Equal(0.02, scene.Physics.FixedDeltaSeconds);

        var badDelta = Assert.Throws<SceneValidationException>(() => new SceneBuilder("bad-delta", "Bad Delta")
            .Physics(physics => physics.FixedDeltaSeconds(0.5))
            .Build());
        Assert.Contains(badDelta.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/fixedDeltaSeconds");
        var tinyDelta = Assert.Throws<SceneValidationException>(() => new SceneBuilder("tiny-delta", "Tiny Delta")
            .Physics(physics => physics.FixedDeltaSeconds(0.0001))
            .Build());
        Assert.Contains(tinyDelta.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/fixedDeltaSeconds");
        var badGravity = Assert.Throws<SceneValidationException>(() => new SceneBuilder("bad-gravity", "Bad Gravity")
            .Physics(physics => physics.Gravity(0, double.NaN, 0))
            .Build());
        Assert.Contains(badGravity.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/gravity/1");

        var shortGravity = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "short-gravity",
            Name = "Short Gravity",
            Nodes = [],
            Materials = [],
            Environment = new EnvironmentSettings(),
            Physics = new PhysicsSettings { Gravity = [0, -9.81] },
        };
        var result = SceneValidator.Validate(shortGravity);
        Assert.False(result.IsValid);
        Assert.Contains(result.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/gravity");
    }

    [Theory]
    [InlineData("\"physics\": null", "/physics")]
    [InlineData("\"physics\": { \"gravity\": null }", "/physics/gravity")]
    [InlineData("\"physics\": { \"fixedDeltaSeconds\": null }", "/physics/fixedDeltaSeconds")]
    public void NullPhysicsFieldsAreRejectedAsJsonStructure(string fragment, string path)
    {
        var json = BaseJson.Replace("\"environment\": {}", "\"environment\": {}, " + fragment, StringComparison.Ordinal);
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(json));
        Assert.Contains(exception.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == path);
    }
}
