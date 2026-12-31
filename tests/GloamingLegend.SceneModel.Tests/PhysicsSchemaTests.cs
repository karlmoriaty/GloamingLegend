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
        const string json = """{ "schemaVersion": 2, "id": "physics-body", "name": "Physics Body", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 2, 3] }, "physicsBody": { "motion": "dynamic", "friction": 0.3, "restitution": 0.8, "linearDamping": 0.25, "angularDamping": 0.5, "trigger": true } } ], "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        var body = Assert.IsType<PhysicsBodySettings>(scene.Nodes[0].PhysicsBody);
        Assert.Equal(PhysicsMotionKind.Dynamic, body.Motion);
        Assert.Equal(0.3, body.Friction);
        Assert.Equal(0.8, body.Restitution);
        Assert.Equal(0.25, body.LinearDamping);
        Assert.Equal(0.5, body.AngularDamping);
        Assert.True(body.Trigger);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalBody = JsonNode.Parse(canonical)!["nodes"]![0]!["physicsBody"]!.ToJsonString();
        Assert.Equal("{\"motion\":\"dynamic\",\"friction\":0.3,\"restitution\":0.8,\"linearDamping\":0.25,\"angularDamping\":0.5,\"trigger\":true}", canonicalBody);
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(PhysicsMotionKind.Dynamic, roundTrip.Nodes[0].PhysicsBody!.Motion);
        Assert.Equal(0.25, roundTrip.Nodes[0].PhysicsBody!.LinearDamping);
        Assert.Equal(0.5, roundTrip.Nodes[0].PhysicsBody!.AngularDamping);

        var built = new SceneBuilder("physics-body-builder", "Physics Body Builder")
            .Node("crate", "Crate", NodeKind.Mesh, node => node.Box(1, 2, 3).PhysicsBody(PhysicsMotionKind.Kinematic, 0.2, 0.4, 0.3, 0.6, 0, true))
            .Build();
        Assert.Equal(PhysicsMotionKind.Kinematic, built.Nodes[0].PhysicsBody!.Motion);
        Assert.Equal(0.2, built.Nodes[0].PhysicsBody!.Friction);
        Assert.Equal(0.4, built.Nodes[0].PhysicsBody!.Restitution);
        Assert.Equal(0.3, built.Nodes[0].PhysicsBody!.LinearDamping);
        Assert.Equal(0.6, built.Nodes[0].PhysicsBody!.AngularDamping);
        Assert.True(built.Nodes[0].PhysicsBody!.Trigger);

        const string defaultsJson = """{ "schemaVersion": 2, "id": "physics-body-defaults", "name": "Defaults", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 }, "physicsBody": { "motion": "static" } } ], "materials": [], "environment": {} }""";
        var defaults = SceneJsonSerializer.Deserialize(defaultsJson);
        Assert.Equal("{\"motion\":\"static\"}", JsonNode.Parse(SceneJsonSerializer.Serialize(defaults))!["nodes"]![0]!["physicsBody"]!.ToJsonString());
        Assert.Equal(0.5, defaults.Nodes[0].PhysicsBody!.Friction);
        Assert.Equal(0, defaults.Nodes[0].PhysicsBody!.Restitution);
        Assert.Equal(0.05, defaults.Nodes[0].PhysicsBody!.LinearDamping);
        Assert.Equal(0.05, defaults.Nodes[0].PhysicsBody!.AngularDamping);
        Assert.False(defaults.Nodes[0].PhysicsBody!.Trigger);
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

        var badDamping = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "bad-damping",
            Name = "Bad Damping",
            Nodes = [new SceneNode { Id = "crate", Name = "Crate", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, LinearDamping = -0.1, AngularDamping = 100.5 } }],
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        var dampingResult = SceneValidator.Validate(badDamping);
        Assert.False(dampingResult.IsValid);
        Assert.Contains(dampingResult.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/nodes/0/physicsBody/linearDamping");
        Assert.Contains(dampingResult.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/nodes/0/physicsBody/angularDamping");

        const string baseJson = """{ "schemaVersion": 2, "id": "physics-body-null", "name": "Null Body", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": BODY } ], "materials": [], "environment": {} }""";
        foreach (var (fragment, path) in new[] { ("{ \"motion\": null }", "/nodes/0/physicsBody/motion"), ("{ \"motion\": \"dynamic\", \"friction\": null }", "/nodes/0/physicsBody/friction"), ("{ \"motion\": \"dynamic\", \"restitution\": null }", "/nodes/0/physicsBody/restitution"), ("{ \"motion\": \"dynamic\", \"linearDamping\": null }", "/nodes/0/physicsBody/linearDamping"), ("{ \"motion\": \"dynamic\", \"angularDamping\": null }", "/nodes/0/physicsBody/angularDamping"), ("{ \"motion\": \"dynamic\", \"trigger\": null }", "/nodes/0/physicsBody/trigger"), ("null", "/nodes/0/physicsBody"), ("{ \"motion\": \"dynamic\", \"shape\": null }", "/nodes/0/physicsBody/shape"), ("{ \"motion\": \"dynamic\", \"shape\": \"box\", \"params\": null }", "/nodes/0/physicsBody/params"), ("{ \"motion\": \"dynamic\", \"shape\": \"convex\", \"points\": null }", "/nodes/0/physicsBody/points"), ("{ \"motion\": \"static\", \"shape\": \"trimesh\", \"vertices\": null }", "/nodes/0/physicsBody/vertices"), ("{ \"motion\": \"static\", \"shape\": \"trimesh\", \"indices\": null }", "/nodes/0/physicsBody/indices") })
        {
            var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(baseJson.Replace("BODY", fragment, StringComparison.Ordinal)));
            Assert.Contains(exception.Diagnostics, item => item.Code == DiagnosticCodes.JsonStructure && item.Path == path);
        }
    }

    [Fact]
    public void PhysicsJointsRoundTripCanonicallyAndValidate()
    {
        const string json = """{ "schemaVersion": 2, "id": "physics-joints", "name": "Joints", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "static" } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "physicsBody": { "motion": "dynamic" } } ], "physics": { "joints": [ { "id": "spider", "kind": "distance", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 2, 0], "pointB": [0, 0, 0], "min": 0.5, "max": 2, "springFrequency": 3, "springDamping": 0.7 }, { "id": "hinge-1", "kind": "hinge", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axis": [0, 1, 0], "min": -0.5, "max": 0.5 } ] }, "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        Assert.Equal(2, scene.Physics!.Joints.Count);
        var canonical = SceneJsonSerializer.Serialize(scene);
        var joints = JsonNode.Parse(canonical)!["physics"]!["joints"]!.AsArray();
        Assert.Equal("hinge-1", joints[0]!["id"]!.GetValue<string>());
        Assert.Equal("hinge", joints[0]!["kind"]!.GetValue<string>());
        Assert.Equal(-0.5, joints[0]!["min"]!.GetValue<double>());
        Assert.Equal("spider", joints[1]!["id"]!.GetValue<string>());
        Assert.Equal("distance", joints[1]!["kind"]!.GetValue<string>());
        Assert.Equal(2, joints[1]!["max"]!.GetValue<double>());
        Assert.Equal(3, joints[1]!["springFrequency"]!.GetValue<double>());
        Assert.Equal(0.7, joints[1]!["springDamping"]!.GetValue<double>());
        Assert.Null(joints[0]!["springFrequency"]);
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(PhysicsJointKind.Hinge, roundTrip.Physics!.Joints.Single(item => item.Id == "hinge-1").Kind);
        Assert.Equal([0, 1, 0], roundTrip.Physics!.Joints.Single(item => item.Id == "hinge-1").Axis!);
        var spiderRoundTrip = roundTrip.Physics!.Joints.Single(item => item.Id == "spider");
        Assert.Equal(3, spiderRoundTrip.SpringFrequency);
        Assert.Equal(0.7, spiderRoundTrip.SpringDamping);

        SceneDocument Build(params PhysicsJointSettings[] joints) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "joint-invalid",
            Name = "Joint Invalid",
            Nodes =
            [
                new SceneNode { Id = "anchor", Name = "Anchor", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings() },
                new SceneNode { Id = "bob", Name = "Bob", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Sphere, Radius = 0.25 }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic } },
            ],
            Physics = new PhysicsSettings { Joints = joints },
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        PhysicsJointSettings Joint(PhysicsJointKind kind = PhysicsJointKind.Distance, double? min = 0.5, double? max = 2, double[]? axis = null, string bodyB = "bob", string id = "j1") => new() { Id = id, Kind = kind, BodyA = "anchor", BodyB = bodyB, PointA = [0, 0, 0], PointB = [0, 0, 0], Axis = axis, Min = min, Max = max };

        var unknown = SceneValidator.Validate(Build(Joint(bodyB: "ghost")));
        Assert.Contains(unknown.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/bodyB");
        var sameBody = SceneValidator.Validate(Build(Joint(bodyB: "anchor")));
        Assert.Contains(sameBody.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/bodyB");
        var duplicate = SceneValidator.Validate(Build(Joint(), Joint(id: "j1")));
        Assert.Contains(duplicate.Diagnostics, item => item.Code == DiagnosticCodes.DuplicateId && item.Path == "/physics/joints/1/id");
        var badHinge = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Hinge, -4, 0.5, [0, 1, 0])));
        Assert.Contains(badHinge.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/min");
        var partialHinge = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Hinge, -0.5, null, [0, 1, 0])));
        Assert.Contains(partialHinge.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/max");
        var missingAxis = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Slider, -1, 1)));
        Assert.Contains(missingAxis.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/axis");
        var zeroAxis = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Hinge, null, null, [0, 0, 0])));
        Assert.Contains(zeroAxis.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/axis");
        var axisOnPoint = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Point, null, null, [0, 1, 0])));
        Assert.Contains(axisOnPoint.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/axis");
        var missingDistance = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Distance, 0.5, null)));
        Assert.Contains(missingDistance.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/max");
        var badSlider = SceneValidator.Validate(Build(Joint(PhysicsJointKind.Slider, 1, -1, [0, 1, 0])));
        Assert.Contains(badSlider.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/min");
        var partialSpring = SceneValidator.Validate(Build(Joint() is var partial ? WithSpring(partial, 3, null) : null!));
        Assert.Contains(partialSpring.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/springDamping");
        var badSpringFrequency = SceneValidator.Validate(Build(WithSpring(Joint(), 0, 0.5)));
        Assert.Contains(badSpringFrequency.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/springFrequency");
        var badSpringDamping = SceneValidator.Validate(Build(WithSpring(Joint(), 3, 10.5)));
        Assert.Contains(badSpringDamping.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/springDamping");
        var springOnHinge = SceneValidator.Validate(Build(WithSpring(Joint(PhysicsJointKind.Hinge, -0.5, 0.5, [0, 1, 0]), 3, 0.5)));
        Assert.Contains(springOnHinge.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == "/physics/joints/0/springFrequency");
        static PhysicsJointSettings WithSpring(PhysicsJointSettings joint, double? frequency, double? damping) => new() { Id = joint.Id, Kind = joint.Kind, BodyA = joint.BodyA, BodyB = joint.BodyB, PointA = joint.PointA, PointB = joint.PointB, Axis = joint.Axis, Min = joint.Min, Max = joint.Max, SpringFrequency = frequency, SpringDamping = damping };
    }

    [Fact]
    public void SixDofJointRoundTripsCanonicallyAndValidates()
    {
        const string json = """{ "schemaVersion": 2, "id": "sixdof", "name": "Six DOF", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "static" } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "physicsBody": { "motion": "dynamic" } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axisX": [1, 0, 0], "axisY": [0, 0, 1], "linearLimits": [ { "mode": "limited", "min": -0.5, "max": 0.5 }, { "mode": "fixed" }, { "mode": "free" } ], "angularLimits": [ { "mode": "limited", "min": -0.25, "max": 0.25 }, { "mode": "fixed" }, { "mode": "free" } ] } ] }, "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        var joint = Assert.Single(scene.Physics!.Joints);
        Assert.Equal(PhysicsJointKind.SixDof, joint.Kind);
        Assert.Equal([1, 0, 0], joint.AxisX!);
        Assert.Equal([0, 0, 1], joint.AxisY!);
        Assert.Equal(PhysicsAxisMode.Limited, joint.LinearLimits![0].Mode);
        Assert.Equal(0.5, joint.LinearLimits![0].Max);
        Assert.Equal(PhysicsAxisMode.Fixed, joint.LinearLimits![1].Mode);
        Assert.Equal(PhysicsAxisMode.Free, joint.LinearLimits![2].Mode);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalJoint = JsonNode.Parse(canonical)!["physics"]!["joints"]![0]!;
        Assert.Equal("sixdof", canonicalJoint["kind"]!.GetValue<string>());
        Assert.Equal("[1,0,0]", canonicalJoint["axisX"]!.ToJsonString());
        Assert.Equal("[0,0,1]", canonicalJoint["axisY"]!.ToJsonString());
        Assert.Equal("[{\"mode\":\"limited\",\"min\":-0.5,\"max\":0.5},{\"mode\":\"fixed\"},{\"mode\":\"free\"}]", canonicalJoint["linearLimits"]!.ToJsonString());
        Assert.Equal("[{\"mode\":\"limited\",\"min\":-0.25,\"max\":0.25},{\"mode\":\"fixed\"},{\"mode\":\"free\"}]", canonicalJoint["angularLimits"]!.ToJsonString());
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(PhysicsJointKind.SixDof, roundTrip.Physics!.Joints[0].Kind);
        Assert.Equal(3, roundTrip.Physics!.Joints[0].AngularLimits!.Count);
        Assert.Equal(PhysicsAxisMode.Limited, roundTrip.Physics!.Joints[0].AngularLimits![0].Mode);

        const string defaultsJson = """{ "schemaVersion": 2, "id": "sixdof-defaults", "name": "Six DOF Defaults", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "static" } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "physicsBody": { "motion": "dynamic" } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "linearLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ], "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ] } ] }, "materials": [], "environment": {} }""";
        var defaultsScene = SceneJsonSerializer.Deserialize(defaultsJson);
        var defaultsCanonical = JsonNode.Parse(SceneJsonSerializer.Serialize(defaultsScene))!["physics"]!["joints"]![0]!;
        Assert.Equal("[1,0,0]", defaultsCanonical["axisX"]!.ToJsonString());
        Assert.Equal("[0,1,0]", defaultsCanonical["axisY"]!.ToJsonString());

        SceneDocument Build(PhysicsJointSettings joint) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "sixdof-invalid",
            Name = "Six DOF Invalid",
            Nodes =
            [
                new SceneNode { Id = "anchor", Name = "Anchor", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings() },
                new SceneNode { Id = "bob", Name = "Bob", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Sphere, Radius = 0.25 }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic } },
            ],
            Physics = new PhysicsSettings { Joints = [joint] },
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        static PhysicsAxisLimit Limit(PhysicsAxisMode mode, double? min = null, double? max = null) => new() { Mode = mode, Min = min, Max = max };
        PhysicsJointSettings Joint(PhysicsJointKind kind = PhysicsJointKind.SixDof, double[]? axisX = null, double[]? axisY = null, PhysicsAxisLimit[]? linear = null, PhysicsAxisLimit[]? angular = null) => new()
        {
            Id = "dof-1",
            Kind = kind,
            BodyA = "anchor",
            BodyB = "bob",
            PointA = [0, 0, 0],
            PointB = [0, 0, 0],
            AxisX = axisX,
            AxisY = axisY,
            LinearLimits = linear ?? [Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)],
            AngularLimits = angular ?? [Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)],
        };
        static bool Has(IReadOnlyList<SceneDiagnostic> diagnostics, string code, string path) => diagnostics.Any(item => item.Code == code && item.Path == path);

        var missingAngularDiagnostics = SceneValidator.Validate(Build(WithAngular(Joint(), null))).Diagnostics;
        Assert.True(Has(missingAngularDiagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/angularLimits"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(angular: [Limit(PhysicsAxisMode.Limited, -4, 0.2), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/angularLimits/0/min"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(linear: [Limit(PhysicsAxisMode.Limited, -1, null), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/linearLimits/0/max"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(linear: [Limit(PhysicsAxisMode.Free, 0, null), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/linearLimits/0/min"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(linear: [Limit(PhysicsAxisMode.Limited, 2, 1), Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/linearLimits/0/max"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(linear: [Limit(PhysicsAxisMode.Fixed), Limit(PhysicsAxisMode.Fixed)]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/linearLimits"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(axisX: [1, 0, 0], axisY: [2, 0, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisY"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(axisX: [1, 0, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisY"));
        Assert.True(Has(SceneValidator.Validate(Build(Joint(kind: PhysicsJointKind.Distance, axisX: [1, 0, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisX"));

        static PhysicsJointSettings WithAngular(PhysicsJointSettings joint, PhysicsAxisLimit[]? angular) => new()
        {
            Id = joint.Id, Kind = joint.Kind, BodyA = joint.BodyA, BodyB = joint.BodyB, PointA = joint.PointA, PointB = joint.PointB,
            AxisX = joint.AxisX, AxisY = joint.AxisY, LinearLimits = joint.LinearLimits, AngularLimits = angular,
        };

        const string baseJson = """{ "schemaVersion": 2, "id": "sixdof-null", "name": "Null", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axisX": null, "linearLimits": [ { "mode": null }, { "mode": "fixed" }, { "mode": "fixed" } ], "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ] } ] }, "materials": [], "environment": {} }""";
        var nullException = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(baseJson));
        Assert.True(Has(nullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/joints/0/axisX"));
        Assert.True(Has(nullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/joints/0/linearLimits/0/mode"));
    }

    [Fact]
    public void CollisionMatrixAndLayerRoundTripValidate()
    {
        var matrix = Enumerable.Repeat(4294967295L, 32).ToArray();
        matrix[0] = 4294967293L;
        matrix[1] = 4294967294L;
        matrix[2] = 4294967291L;
        var matrixJson = "[" + string.Join(",", matrix) + "]";
        var json = $$"""{ "schemaVersion": 2, "id": "collision-layers", "name": "Collision Layers", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "dynamic", "collisionLayer": 2 } } ], "physics": { "collisionMatrix": {{matrixJson}} }, "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        Assert.Equal(32, scene.Physics!.CollisionMatrix!.Count);
        Assert.Equal(4294967293L, scene.Physics!.CollisionMatrix![0]);
        Assert.Equal(2, scene.Nodes[0].PhysicsBody!.CollisionLayer);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalRoot = JsonNode.Parse(canonical)!;
        Assert.Equal(32, canonicalRoot["physics"]!["collisionMatrix"]!.AsArray().Count);
        Assert.Equal(4294967293L, canonicalRoot["physics"]!["collisionMatrix"]![0]!.GetValue<long>());
        Assert.Equal(2, canonicalRoot["nodes"]![0]!["physicsBody"]!["collisionLayer"]!.GetValue<int>());
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(4294967294L, roundTrip.Physics!.CollisionMatrix![1]);
        Assert.Equal(2, roundTrip.Nodes[0].PhysicsBody!.CollisionLayer);

        var built = new SceneBuilder("collision-builder", "Collision Builder")
            .Node("crate", "Crate", NodeKind.Mesh, node => node.Box().PhysicsBody(PhysicsMotionKind.Dynamic, 0.5, 0, 0.05, 0.05, 4))
            .Physics(physics => physics.CollisionMatrix(matrix))
            .Build();
        Assert.Equal(4, built.Nodes[0].PhysicsBody!.CollisionLayer);
        Assert.Equal(32, built.Physics!.CollisionMatrix!.Count);

        SceneDocument Build(IReadOnlyList<long>? masks, int layer = 0) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "collision-invalid",
            Name = "Collision Invalid",
            Nodes = [new SceneNode { Id = "crate", Name = "Crate", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, CollisionLayer = layer } }],
            Physics = new PhysicsSettings { CollisionMatrix = masks },
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        static bool Has(IReadOnlyList<SceneDiagnostic> diagnostics, string code, string path) => diagnostics.Any(item => item.Code == code && item.Path == path);

        Assert.True(Has(SceneValidator.Validate(Build(matrix.Take(31).ToArray())).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/collisionMatrix"));
        var asymmetric = Enumerable.Repeat(4294967295L, 32).ToArray();
        asymmetric[0] = 4294967293L;
        Assert.True(Has(SceneValidator.Validate(Build(asymmetric)).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/collisionMatrix/0"));
        var outOfRange = Enumerable.Repeat(4294967295L, 32).ToArray();
        outOfRange[5] = 4294967296L;
        Assert.True(Has(SceneValidator.Validate(Build(outOfRange)).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/collisionMatrix/5"));
        Assert.True(Has(SceneValidator.Validate(Build(null, 32)).Diagnostics, DiagnosticCodes.InvalidPhysics, "/nodes/0/physicsBody/collisionLayer"));
        Assert.True(Has(SceneValidator.Validate(Build(null, -1)).Diagnostics, DiagnosticCodes.InvalidPhysics, "/nodes/0/physicsBody/collisionLayer"));

        const string nullJson = """{ "schemaVersion": 2, "id": "collision-null", "name": "Collision Null", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "dynamic", "collisionLayer": null } } ], "physics": { "collisionMatrix": [ null ] }, "materials": [], "environment": {} }""";
        var nullException = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(nullJson));
        Assert.True(Has(nullException.Diagnostics, DiagnosticCodes.JsonStructure, "/nodes/0/physicsBody/collisionLayer"));
        Assert.True(Has(nullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/collisionMatrix/0"));
    }

    [Fact]
    public void SixDofPerBodyFramesAndSpringRoundTripValidate()
    {
        const string json = """{ "schemaVersion": 2, "id": "sixdof-frames", "name": "Six DOF Frames", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "static" } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "physicsBody": { "motion": "dynamic" } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axisX": [1, 0, 0], "axisY": [0, 1, 0], "axisX2": [0, 1, 0], "axisY2": [0, 0, 1], "linearLimits": [ { "mode": "free" }, { "mode": "limited", "min": -0.5, "max": 0.5 }, { "mode": "fixed" } ], "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ], "springFrequency": 4, "springDamping": 0.8 } ] }, "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        var joint = Assert.Single(scene.Physics!.Joints);
        Assert.Equal([0, 1, 0], joint.AxisX2!);
        Assert.Equal([0, 0, 1], joint.AxisY2!);
        Assert.Equal(4, joint.SpringFrequency);
        Assert.Equal(0.8, joint.SpringDamping);

        var canonicalJoint = JsonNode.Parse(SceneJsonSerializer.Serialize(scene))!["physics"]!["joints"]![0]!;
        Assert.Equal("[0,1,0]", canonicalJoint["axisX2"]!.ToJsonString());
        Assert.Equal("[0,0,1]", canonicalJoint["axisY2"]!.ToJsonString());
        Assert.Equal(4, canonicalJoint["springFrequency"]!.GetValue<double>());
        Assert.Equal(0.8, canonicalJoint["springDamping"]!.GetValue<double>());
        var roundTrip = SceneJsonSerializer.Deserialize(SceneJsonSerializer.Serialize(scene));
        Assert.Equal([0, 1, 0], roundTrip.Physics!.Joints[0].AxisX2!);
        Assert.Equal(4, roundTrip.Physics!.Joints[0].SpringFrequency);

        const string defaultsJson = """{ "schemaVersion": 2, "id": "sixdof-frames-defaults", "name": "Six DOF Frames Defaults", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "physicsBody": { "motion": "static" } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "physicsBody": { "motion": "dynamic" } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axisX": [0, 1, 0], "axisY": [0, 0, 1], "linearLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ], "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ] } ] }, "materials": [], "environment": {} }""";
        var defaultsCanonical = JsonNode.Parse(SceneJsonSerializer.Serialize(SceneJsonSerializer.Deserialize(defaultsJson)))!["physics"]!["joints"]![0]!;
        Assert.Equal("[0,1,0]", defaultsCanonical["axisX2"]!.ToJsonString());
        Assert.Equal("[0,0,1]", defaultsCanonical["axisY2"]!.ToJsonString());
        Assert.Null(defaultsCanonical["springFrequency"]);

        SceneDocument Build(PhysicsJointSettings joint) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "sixdof-frames-invalid",
            Name = "Six DOF Frames Invalid",
            Nodes =
            [
                new SceneNode { Id = "anchor", Name = "Anchor", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] }, PhysicsBody = new PhysicsBodySettings() },
                new SceneNode { Id = "bob", Name = "Bob", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Sphere, Radius = 0.25 }, PhysicsBody = new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic } },
            ],
            Physics = new PhysicsSettings { Joints = [joint] },
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        static PhysicsJointSettings Make(PhysicsJointKind kind = PhysicsJointKind.SixDof, double[]? axisX2 = null, double[]? axisY2 = null, double? springFrequency = null, double? springDamping = null) => new()
        {
            Id = "dof-1", Kind = kind, BodyA = "anchor", BodyB = "bob", PointA = [0, 0, 0], PointB = [0, 0, 0],
            AxisX2 = axisX2, AxisY2 = axisY2, SpringFrequency = springFrequency, SpringDamping = springDamping,
            LinearLimits = [new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }, new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }, new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }],
            AngularLimits = [new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }, new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }, new PhysicsAxisLimit { Mode = PhysicsAxisMode.Fixed }],
        };
        static bool Has(IReadOnlyList<SceneDiagnostic> diagnostics, string code, string path) => diagnostics.Any(item => item.Code == code && item.Path == path);

        Assert.True(Has(SceneValidator.Validate(Build(Make(axisX2: [0, 1, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisY2"));
        Assert.True(Has(SceneValidator.Validate(Build(Make(axisX2: [1, 0, 0], axisY2: [2, 0, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisY2"));
        Assert.True(Has(SceneValidator.Validate(Build(Make(springFrequency: 4))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/springDamping"));
        Assert.True(Has(SceneValidator.Validate(Build(Make(springFrequency: 0, springDamping: 0.5))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/springFrequency"));
        Assert.True(Has(SceneValidator.Validate(Build(Make(springFrequency: 4, springDamping: 10.5))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/springDamping"));
        Assert.True(Has(SceneValidator.Validate(Build(Make(PhysicsJointKind.Distance, axisX2: [0, 1, 0]))).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/joints/0/axisX2"));

        const string nullJson = """{ "schemaVersion": 2, "id": "sixdof-frames-null", "name": "Null", "nodes": [ { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } }, { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 } } ], "physics": { "joints": [ { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axisX2": null, "axisY2": [0, 0, 1], "linearLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ], "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ] } ] }, "materials": [], "environment": {} }""";
        var nullException = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(nullJson));
        Assert.True(Has(nullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/joints/0/axisX2"));
    }

    [Fact]
    public void SolverSettingsRoundTripCanonicallyAndValidate()
    {
        const string json = """{ "schemaVersion": 2, "id": "solver-settings", "name": "Solver Settings", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } } ], "physics": { "solver": { "velocitySteps": 16, "positionSteps": 4, "baumgarte": 0.15, "speculativeContactDistance": 0.03, "penetrationSlop": 0.01, "minVelocityForRestitution": 0.5, "timeBeforeSleep": 0.25, "pointVelocitySleepThreshold": 0.05 } }, "materials": [], "environment": {} }""";
        var scene = SceneJsonSerializer.Deserialize(json);
        var solver = Assert.IsType<PhysicsSolverSettings>(scene.Physics!.Solver);
        Assert.Equal(16, solver.VelocitySteps);
        Assert.Equal(4, solver.PositionSteps);
        Assert.Equal(0.15, solver.Baumgarte);
        Assert.Equal(0.03, solver.SpeculativeContactDistance);
        Assert.Equal(0.01, solver.PenetrationSlop);
        Assert.Equal(0.5, solver.MinVelocityForRestitution);
        Assert.Equal(0.25, solver.TimeBeforeSleep);
        Assert.Equal(0.05, solver.PointVelocitySleepThreshold);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalSolver = JsonNode.Parse(canonical)!["physics"]!["solver"]!.ToJsonString();
        Assert.Equal("{\"velocitySteps\":16,\"positionSteps\":4,\"baumgarte\":0.15,\"speculativeContactDistance\":0.03,\"penetrationSlop\":0.01,\"minVelocityForRestitution\":0.5,\"timeBeforeSleep\":0.25,\"pointVelocitySleepThreshold\":0.05}", canonicalSolver);
        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        Assert.Equal(16, roundTrip.Physics!.Solver!.VelocitySteps);
        Assert.Equal(0.05, roundTrip.Physics!.Solver!.PointVelocitySleepThreshold);

        const string defaultsJson = """{ "schemaVersion": 2, "id": "solver-defaults", "name": "Solver Defaults", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } } ], "physics": { "solver": {} }, "materials": [], "environment": {} }""";
        var defaultsScene = SceneJsonSerializer.Deserialize(defaultsJson);
        Assert.Equal("{\"velocitySteps\":10,\"positionSteps\":2,\"baumgarte\":0.2,\"speculativeContactDistance\":0.02,\"penetrationSlop\":0.02,\"minVelocityForRestitution\":1,\"timeBeforeSleep\":0.5,\"pointVelocitySleepThreshold\":0.03}", JsonNode.Parse(SceneJsonSerializer.Serialize(defaultsScene))!["physics"]!["solver"]!.ToJsonString());

        var built = new SceneBuilder("solver-builder", "Solver Builder")
            .Node("crate", "Crate", NodeKind.Mesh, node => node.Box())
            .Physics(physics => physics.Solver(new PhysicsSolverSettings { VelocitySteps = 12 }))
            .Build();
        Assert.Equal(12, built.Physics!.Solver!.VelocitySteps);
        Assert.Equal(2, built.Physics!.Solver!.PositionSteps);

        SceneDocument Build(PhysicsSolverSettings value) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "solver-invalid",
            Name = "Solver Invalid",
            Nodes = [new SceneNode { Id = "crate", Name = "Crate", Kind = NodeKind.Mesh, Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] } }],
            Physics = new PhysicsSettings { Solver = value },
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        static bool Has(IReadOnlyList<SceneDiagnostic> diagnostics, string code, string path) => diagnostics.Any(item => item.Code == code && item.Path == path);

        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { VelocitySteps = 0 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/velocitySteps"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { VelocitySteps = 65 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/velocitySteps"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { PositionSteps = 33 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/positionSteps"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { Baumgarte = 1.2 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/baumgarte"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { SpeculativeContactDistance = -0.1 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/speculativeContactDistance"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { PenetrationSlop = 2 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/penetrationSlop"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { MinVelocityForRestitution = 101 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/minVelocityForRestitution"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { TimeBeforeSleep = 61 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/timeBeforeSleep"));
        Assert.True(Has(SceneValidator.Validate(Build(new PhysicsSolverSettings { PointVelocitySleepThreshold = -1 })).Diagnostics, DiagnosticCodes.InvalidPhysics, "/physics/solver/pointVelocitySleepThreshold"));

        const string solverNullJson = """{ "schemaVersion": 2, "id": "solver-null", "name": "Solver Null", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } } ], "physics": { "solver": null }, "materials": [], "environment": {} }""";
        var solverNullException = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(solverNullJson));
        Assert.True(Has(solverNullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/solver"));
        const string fieldNullJson = """{ "schemaVersion": 2, "id": "solver-field-null", "name": "Solver Field Null", "nodes": [ { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] } } ], "physics": { "solver": { "velocitySteps": null } }, "materials": [], "environment": {} }""";
        var fieldNullException = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize(fieldNullJson));
        Assert.True(Has(fieldNullException.Diagnostics, DiagnosticCodes.JsonStructure, "/physics/solver/velocitySteps"));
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


    [Fact]
    public void ExplicitCollisionShapesRoundTripCanonically()
    {
        const string json = """
        {
          "schemaVersion": 2, "id": "explicit-shapes", "name": "Explicit Shapes",
          "nodes": [
            { "id": "hull", "name": "Hull", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 },
              "physicsBody": { "motion": "dynamic", "shape": "convex", "params": [], "points": [0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5] } },
            { "id": "floor", "name": "Floor", "kind": "mesh", "geometry": { "kind": "box", "size": [1,1,1] },
              "physicsBody": { "motion": "static", "shape": "trimesh", "vertices": [-5,0,-5,-5,0,5,5,0,5,5,0,-5], "indices": [0,1,2,0,2,3] } },
            { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 },
              "physicsBody": { "motion": "dynamic", "shape": "box", "params": [1,0.5,0.25] } }
          ],
          "materials": [], "environment": {}
        }
        """;
        var scene = SceneJsonSerializer.Deserialize(json);
        var hull = scene.Nodes.Single(node => node.Id == "hull").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Convex, hull.Shape);
        Assert.Empty(hull.Params!);
        Assert.Equal([0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5], hull.Points!);
        var floor = scene.Nodes.Single(node => node.Id == "floor").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Trimesh, floor.Shape);
        Assert.Null(floor.Params);
        Assert.Equal([-5, 0, -5, -5, 0, 5, 5, 0, 5, 5, 0, -5], floor.Vertices!);
        Assert.Equal([0, 1, 2, 0, 2, 3], floor.Indices!);
        var crate = scene.Nodes.Single(node => node.Id == "crate").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Box, crate.Shape);
        Assert.Equal([1, 0.5, 0.25], crate.Params!);

        var canonical = SceneJsonSerializer.Serialize(scene);
        var canonicalNodes = JsonNode.Parse(canonical)!["nodes"]!.AsArray()
            .ToDictionary(node => node!["id"]!.GetValue<string>(), node => node!["physicsBody"]!);
        Assert.Equal("convex", canonicalNodes["hull"]["shape"]!.GetValue<string>());
        Assert.Null(canonicalNodes["hull"]["params"]);
        Assert.Equal("[0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5]", canonicalNodes["hull"]["points"]!.ToJsonString());
        Assert.Equal("trimesh", canonicalNodes["floor"]["shape"]!.GetValue<string>());
        Assert.Null(canonicalNodes["floor"]["params"]);
        Assert.Equal("[-5,0,-5,-5,0,5,5,0,5,5,0,-5]", canonicalNodes["floor"]["vertices"]!.ToJsonString());
        Assert.Equal("[0,1,2,0,2,3]", canonicalNodes["floor"]["indices"]!.ToJsonString());
        Assert.Equal("box", canonicalNodes["crate"]["shape"]!.GetValue<string>());
        Assert.Equal("[1,0.5,0.25]", canonicalNodes["crate"]["params"]!.ToJsonString());

        var roundTrip = SceneJsonSerializer.Deserialize(canonical);
        var hullRoundTrip = roundTrip.Nodes.Single(node => node.Id == "hull").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Convex, hullRoundTrip.Shape);
        Assert.Equal(hull.Points!, hullRoundTrip.Points!);
        var floorRoundTrip = roundTrip.Nodes.Single(node => node.Id == "floor").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Trimesh, floorRoundTrip.Shape);
        Assert.Equal(floor.Vertices!, floorRoundTrip.Vertices!);
        Assert.Equal(floor.Indices!, floorRoundTrip.Indices!);
        var crateRoundTrip = roundTrip.Nodes.Single(node => node.Id == "crate").PhysicsBody!;
        Assert.Equal(PhysicsBodyShapeKind.Box, crateRoundTrip.Shape);
        Assert.Equal(crate.Params!, crateRoundTrip.Params!);
    }

    [Fact]
    public void InvalidExplicitCollisionShapesAreRejected()
    {
        SceneDocument Build(PhysicsBodySettings body) => new()
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "explicit-invalid",
            Name = "Explicit Invalid",
            Nodes = [new SceneNode
            {
                Id = "crate",
                Name = "Crate",
                Kind = NodeKind.Mesh,
                Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] },
                PhysicsBody = body,
            }],
            Materials = [],
            Environment = new EnvironmentSettings(),
        };
        void Rejects(PhysicsBodySettings body, string path)
        {
            var result = SceneValidator.Validate(Build(body));
            Assert.False(result.IsValid);
            Assert.Contains(result.Diagnostics, item => item.Code == DiagnosticCodes.InvalidPhysics && item.Path == path);
        }

        Rejects(new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, Params = [1, 1, 1] }, "/nodes/0/physicsBody/shape");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Box }, "/nodes/0/physicsBody/params");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Box, Params = [1, 1] }, "/nodes/0/physicsBody/params");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Box, Params = [1, 0, -1] }, "/nodes/0/physicsBody/params/2");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Box, Params = [1, 1, 1], Points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Sphere, Params = [0] }, "/nodes/0/physicsBody/params/0");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Sphere, Params = [0.5], Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0] }, "/nodes/0/physicsBody/vertices");
        Rejects(new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, Shape = PhysicsBodyShapeKind.Plane }, "/nodes/0/physicsBody/motion");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Plane, Trigger = true }, "/nodes/0/physicsBody/trigger");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Plane, Params = [1] }, "/nodes/0/physicsBody/params");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Points = [0, 0, 0, 1, 0, 0, 0, 1, 0] }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Points = Enumerable.Repeat(0.0, 11).ToArray() }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Points = Enumerable.Repeat(0.0, 257 * 3).ToArray() }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Points = [double.NaN, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }, "/nodes/0/physicsBody/points/0");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Params = [1], Points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }, "/nodes/0/physicsBody/params");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Convex, Points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0] }, "/nodes/0/physicsBody/vertices");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Motion = PhysicsMotionKind.Static }, "/nodes/0/physicsBody/vertices");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0] }, "/nodes/0/physicsBody/indices");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0], Indices = [0, 1, 0] }, "/nodes/0/physicsBody/vertices");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1] }, "/nodes/0/physicsBody/indices");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 1] }, "/nodes/0/physicsBody/indices/0");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 3] }, "/nodes/0/physicsBody/indices/2");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [-1, 1, 2] }, "/nodes/0/physicsBody/indices/0");
        Rejects(new PhysicsBodySettings { Motion = PhysicsMotionKind.Dynamic, Shape = PhysicsBodyShapeKind.Trimesh, Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 2] }, "/nodes/0/physicsBody/motion");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Params = [1], Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 2] }, "/nodes/0/physicsBody/params");
        Rejects(new PhysicsBodySettings { Shape = PhysicsBodyShapeKind.Trimesh, Points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], Vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 2] }, "/nodes/0/physicsBody/points");
        Rejects(new PhysicsBodySettings { Shape = (PhysicsBodyShapeKind)99 }, "/nodes/0/physicsBody/shape");
    }
}
