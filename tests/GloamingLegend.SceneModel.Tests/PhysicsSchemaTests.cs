// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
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

    [Fact]
    public void PhysicsBodyComponentRoundTripsThroughCanonicalJsonAndBuilder()
    {
        const string json = """{ "schemaVersion": 2, "id": "physics-body", "name": "Physics Body", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 2, 3] }, "physicsBody": { "motion": "dynamic", "friction": 0.3, "restitution": 0.8 } } ], "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        var body = Assert.IsType<PhysicsBodySettings>(scene.Nodes[0].PhysicsBody);
        Assert.Equal(PhysicsMotionKind.Dynamic, body.Motion);
        Assert.Equal(0.3, body.Friction);
        Assert.Equal(0.8, body.Restitution);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalBody = JsonNode.Parse(canonical)!["nodes"]![0]!["physicsBody"]!.ToJsonString();
        Assert.Equal("{\"motion\":\"dynamic\",\"friction\":0.3,\"restitution\":0.8}", canonicalBody);
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(PhysicsMotionKind.Dynamic, roundTrip.Nodes[0].PhysicsBody!.Motion);

        var built = new SceneBuilder("physics-body-builder", "Physics Body Builder")
            .Node("crate", "Crate", NodeKind.Mesh, node => node.Box(1, 2, 3).PhysicsBody(PhysicsMotionKind.Kinematic, 0.2, 0.4))
            .Build();
        Assert.Equal(PhysicsMotionKind.Kinematic, built.Nodes[0].PhysicsBody!.Motion);
        Assert.Equal(0.2, built.Nodes[0].PhysicsBody!.Friction);
        Assert.Equal(0.4, built.Nodes[0].PhysicsBody!.Restitution);

        const string defaultsJson = """{ "schemaVersion": 2, "id": "physics-body-defaults", "name": "Defaults", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 }, "physicsBody": { "motion": "static" } } ], "materials": [], "environment": {} }""";
        var defaults = SceneJsonSerializer.Deserialize(defaultsJson);
        Assert.Equal("{\"motion\":\"static\"}", JsonNode.Parse(SceneJsonSerializer.Serialize(defaults))!["nodes"]![0]!["physicsBody"]!.ToJsonString());
        Assert.Equal(0.5, defaults.Nodes[0].PhysicsBody!.Friction);
        Assert.Equal(0, defaults.Nodes[0].PhysicsBody!.Restitution);
    }

    [Fact]
    public void InvalidPhysicsBodyComponentValuesAreRejected()
    {
        var negativeFriction = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "bad-friction",
            Name = "Bad Friction",
            Nodes = [new SceneNode { Id = "crate", Name = "Crate", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, Friction = -0.1 } }],
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        var frictionResult = SceneValidator.Validate(negativeFriction);
        Assert.False(frictionResult.IsValid);
        Assert.Contains(frictionResult.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/nodes/0/physicsBody/friction");

        var tooBouncy = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "bad-restitution",
            Name = "Bad Restitution",
            Nodes = [new SceneNode { Id = "crate", Name = "Crate", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Sphere, Radius = 0.5 }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, Restitution = 1.5 } }],
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        var restitutionResult = SceneValidator.Validate(tooBouncy);
        Assert.False(restitutionResult.IsValid);
        Assert.Contains(restitutionResult.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/nodes/0/physicsBody/restitution");

        const string baseJson = """{ "schemaVersion": 2, "id": "physics-body-null", "name": "Null Body", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": BODY } ], "materials": [], "environment": {} }""";
        foreach (var (fragment, path) in new[] { ("{ \"motion\": null }", "/nodes/0/physicsBody/motion"), ("{ \"motion\": \"dynamic\", \"friction\": null }", "/nodes/0/physicsBody/friction"), ("{ \"motion\": \"dynamic\", \"restitution\": null }", "/nodes/0/physicsBody/restitution"), ("null", "/nodes/0/physicsBody") })
        {
            var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(baseJson.Replace("BODY", fragment, StringComparison.Ordinal)));
            Assert.Contains(exception.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == path);
        }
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
