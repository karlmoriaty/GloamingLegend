// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class PhysicsCliTests
{
    private const string Replay = """
    {
      "version": 1,
      "fixedDeltaSeconds": 0.016666668,
      "steps": 120,
      "gravity": { "x": 0, "y": -9.81, "z": 0 },
      "bodies": [
        { "shape": "plane", "motion": "static", "params": [], "position": { "x": 0, "y": 0, "z": 0 } },
        { "shape": "sphere", "motion": "dynamic", "params": [0.5], "position": { "x": 0, "y": 2, "z": 0 } }
      ],
      "commands": [
        { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 0.5, "y": 0, "z": 0 } }
      ]
    }
    """;

    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    private static string TempFile(string name, string content)
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-physics-cli-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, name);
        File.WriteAllText(path, content);
        return path;
    }

    [Fact]
    public void SimulateReportsDeterministicHashAndWritesResultJson()
    {
        var input = TempFile("replay.json", Replay);
        var output = Path.Combine(Path.GetDirectoryName(input)!, "result.json");
        var run = RunCli("physics", "simulate", input, "--json", "--output", output);
        Assert.Equal(0, run.Exit);
        Assert.Equal(string.Empty, run.Stderr);
        var payload = JsonNode.Parse(run.Stdout)!;
        Assert.True(payload["deterministic"]!.GetValue<bool>());
        Assert.Equal(120, payload["steps"]!.GetValue<int>());
        Assert.Equal(1, payload["commandsApplied"]!.GetValue<int>());
        var hash = payload["stateHash"]!.GetValue<string>();
        Assert.Equal(64, hash.Length);
        Assert.Equal(2, payload["bodies"]!.AsArray().Count);
        Assert.Equal(run.Stdout.Trim(), File.ReadAllText(output).Trim());

        var summary = RunCli("physics", "simulate", input);
        Assert.Equal(0, summary.Exit);
        Assert.Contains("deterministic=true", summary.Stdout, StringComparison.Ordinal);
        Assert.Contains("steps=120", summary.Stdout, StringComparison.Ordinal);
        Assert.Contains($"stateHash={hash}", summary.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void SimulateRejectsBadReplaysAndMissingFiles()
    {
        var invalid = TempFile("bad.json", "{ \"version\": 1, \"steps\": 10, \"bodies\": [] }");
        var bad = RunCli("physics", "simulate", invalid);
        Assert.Equal(1, bad.Exit);
        Assert.Contains("PHY2002", bad.Stderr, StringComparison.Ordinal);

        var missing = RunCli("physics", "simulate", Path.Combine(Path.GetDirectoryName(invalid)!, "missing.json"));
        Assert.Equal(2, missing.Exit);
        Assert.Contains("GL2001", missing.Stderr, StringComparison.Ordinal);

        var unknown = RunCli("physics", "warp");
        Assert.Equal(2, unknown.Exit);
        Assert.Contains("Unknown physics command", unknown.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void SceneCommandReadsPhysicsSegmentAndFallsBackToDefaults()
    {
        var withPhysics = TempFile("physics.scene.json", """{"schemaVersion":2,"id":"physics-cli","name":"Physics CLI","nodes":[],"materials":[],"environment":{},"physics":{"gravity":[0,-3.71,0],"fixedDeltaSeconds":0.02}}""");
        var json = RunCli("physics", "scene", withPhysics, "--json");
        Assert.Equal(0, json.Exit);
        Assert.Equal(string.Empty, json.Stderr);
        var payload = JsonNode.Parse(json.Stdout)!;
        Assert.Equal("physics-cli", payload["scene"]!.GetValue<string>());
        Assert.True(payload["hasPhysics"]!.GetValue<bool>());
        Assert.Equal("[0,-3.71,0]", payload["gravity"]!.ToJsonString());
        Assert.Equal(0.02, payload["fixedDeltaSeconds"]!.GetValue<double>(), 6);

        var text = RunCli("physics", "scene", withPhysics);
        Assert.Equal(0, text.Exit);
        Assert.Contains("id=physics-cli", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("physics=declared", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("gravity=[0,-3.71,0]", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("fixedDeltaSeconds=0.02", text.Stdout, StringComparison.Ordinal);

        var without = TempFile("defaults.scene.json", """{"schemaVersion":2,"id":"no-physics","name":"No Physics","nodes":[],"materials":[],"environment":{}}""");
        var defaults = RunCli("physics", "scene", without, "--json");
        Assert.Equal(0, defaults.Exit);
        var defaultsPayload = JsonNode.Parse(defaults.Stdout)!;
        Assert.False(defaultsPayload["hasPhysics"]!.GetValue<bool>());
        Assert.Equal("[0,-9.81,0]", defaultsPayload["gravity"]!.ToJsonString());
        Assert.Equal(1.0 / 60.0, defaultsPayload["fixedDeltaSeconds"]!.GetValue<double>(), 10);

        var missing = RunCli("physics", "scene", Path.Combine(Path.GetDirectoryName(withPhysics)!, "missing.scene.json"));
        Assert.Equal(2, missing.Exit);
        Assert.Contains("GL2001", missing.Stderr, StringComparison.Ordinal);

        var invalid = TempFile("invalid.scene.json", """{"schemaVersion":2,"id":"bad-physics","name":"Bad Physics","nodes":[],"materials":[],"environment":{},"physics":{"gravity":[0,-9.81,0],"fixedDeltaSeconds":0.5}}""");
        var rejected = RunCli("physics", "scene", invalid);
        Assert.Equal(1, rejected.Exit);
        Assert.Contains("GL1702", rejected.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void SceneCommandEmitsReplayFromPhysicsTaggedNodes()
    {
        const string taggedScene = """
        {
          "schemaVersion": 2, "id": "physics-tagged", "name": "Physics Tagged",
          "nodes": [
            { "id": "ground", "name": "Ground", "kind": "mesh", "tags": ["physics:static"], "geometry": { "kind": "plane" } },
            { "id": "crate", "name": "Crate", "kind": "mesh", "tags": ["physics:dynamic"], "geometry": { "kind": "box", "size": [1, 2, 3] }, "transform": { "translation": [0, 5, 0] } },
            { "id": "ball", "name": "Ball", "kind": "mesh", "tags": ["physics:kinematic"], "geometry": { "kind": "sphere", "radius": 0.5 }, "transform": { "translation": [2, 3, 0] } }
          ],
          "materials": [], "environment": {},
          "physics": { "gravity": [0, -3.71, 0], "fixedDeltaSeconds": 0.02 }
        }
        """;
        var scenePath = TempFile("tagged.scene.json", taggedScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "emitted", "replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "30", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        var payload = JsonNode.Parse(emit.Stdout)!;
        Assert.True(payload["hasPhysics"]!.GetValue<bool>());
        Assert.Equal(3, payload["replayBodies"]!.GetValue<int>());
        Assert.Equal(30, payload["steps"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.Equal(30, definition.Steps);
        Assert.Equal(0.02f, definition.FixedDeltaSeconds);
        Assert.Equal(-3.71f, definition.Gravity.Y);
        Assert.Equal(3, definition.Bodies.Count);
        Assert.Equal(PhysicsShapeKind.Plane, definition.Bodies[0].Shape);
        Assert.Equal(PhysicsMotionType.Static, definition.Bodies[0].Motion);
        var crate = definition.Bodies[1];
        Assert.Equal(PhysicsShapeKind.Box, crate.Shape);
        Assert.Equal(PhysicsMotionType.Dynamic, crate.Motion);
        Assert.Equal([0.5f, 1f, 1.5f], crate.Parameters);
        Assert.Equal(5f, crate.Position.Y);
        var ball = definition.Bodies[2];
        Assert.Equal(PhysicsShapeKind.Sphere, ball.Shape);
        Assert.Equal(PhysicsMotionType.Kinematic, ball.Motion);
        Assert.Equal([0.5f], ball.Parameters);
        Assert.Equal(2f, ball.Position.X);

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.True(JsonNode.Parse(simulate.Stdout)!["deterministic"]!.GetValue<bool>());

        var noTags = TempFile("untagged.scene.json", """{"schemaVersion":2,"id":"untagged","name":"Untagged","nodes":[],"materials":[],"environment":{}}""");
        var rejected = RunCli("physics", "scene", noTags, "--emit-replay", Path.Combine(Path.GetDirectoryName(noTags)!, "none.json"));
        Assert.Equal(1, rejected.Exit);
        Assert.Contains("PHY2002", rejected.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void SceneCommandAccumulatesParentTranslationRotationAndScale()
    {
        const string hierarchyScene = """
        {
          "schemaVersion": 2, "id": "physics-hierarchy", "name": "Physics Hierarchy",
          "nodes": [
            { "id": "rig", "name": "Rig", "kind": "group", "transform": { "translation": [10, 0, 0], "rotation": [0, 0.70710678, 0, 0.70710678], "scale": [2, 1, 1] } },
            { "id": "orb", "name": "Orb", "kind": "mesh", "parentId": "rig", "tags": ["physics:dynamic"], "geometry": { "kind": "sphere", "radius": 0.25 }, "transform": { "translation": [1, 0, 2], "rotation": [0, 0, 1, 0] } }
          ],
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("hierarchy.scene.json", hierarchyScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "hierarchy-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath);
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        Assert.Contains("replayBodies=1", emit.Stdout, StringComparison.Ordinal);

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        var orb = Assert.Single(definition.Bodies);
        Assert.Equal(PhysicsShapeKind.Sphere, orb.Shape);
        Assert.Equal(PhysicsMotionType.Dynamic, orb.Motion);
        // Parent scale (2,1,1) -> (2,0,2); parent Y rotation 90deg -> (2,0,-2); parent translation (10,0,0) -> (12,0,-2).
        Assert.InRange(orb.Position.X, 11.999f, 12.001f);
        Assert.InRange(orb.Position.Y, -0.001f, 0.001f);
        Assert.InRange(orb.Position.Z, -2.001f, -1.999f);
        // World rotation = parent(Y 90deg) * child(Z 180deg) = 180deg about axis (1,0,1)/sqrt(2): (0.70710678, 0, 0.70710678, 0).
        Assert.InRange(MathF.Abs(orb.Rotation.X), 0.707f, 0.708f);
        Assert.InRange(MathF.Abs(orb.Rotation.Y), 0f, 0.001f);
        Assert.InRange(MathF.Abs(orb.Rotation.Z), 0.707f, 0.708f);
        Assert.InRange(MathF.Abs(orb.Rotation.W), 0f, 0.001f);
        Assert.Equal(1.0f / 60.0f, definition.FixedDeltaSeconds, 5);
    }

    [Fact]
    public void SceneCommandUsesPhysicsBodyComponentWithoutTags()
    {
        const string componentScene = """
        {
          "schemaVersion": 2, "id": "physics-component", "name": "Physics Component",
          "nodes": [
            { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [2, 2, 2] }, "transform": { "translation": [0, 4, 0] }, "physicsBody": { "motion": "dynamic", "friction": 0.3, "restitution": 0.8, "linearDamping": 0.25, "angularDamping": 0.5 } }
          ],
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("component.scene.json", componentScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "component-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        Assert.Equal(1, JsonNode.Parse(emit.Stdout)!["replayBodies"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        var crate = Assert.Single(definition.Bodies);
        Assert.Equal(PhysicsShapeKind.Box, crate.Shape);
        Assert.Equal(PhysicsMotionType.Dynamic, crate.Motion);
        Assert.Equal([1f, 1f, 1f], crate.Parameters);
        Assert.Equal(4f, crate.Position.Y);
        Assert.Equal(0.3f, crate.Friction);
        Assert.Equal(0.8f, crate.Restitution);
        Assert.Equal(0.25f, crate.LinearDamping);
        Assert.Equal(0.5f, crate.AngularDamping);
        var emittedBody = JsonNode.Parse(File.ReadAllText(replayPath))!["bodies"]![0]!;
        Assert.Equal(0.25f, emittedBody["linearDamping"]!.GetValue<float>());
        Assert.Equal(0.5f, emittedBody["angularDamping"]!.GetValue<float>());
    }

    [Fact]
    public void SceneCommandEmitsAndSimulatesPhysicsJoints()
    {
        const string jointScene = """
        {
          "schemaVersion": 2, "id": "physics-joints", "name": "Physics Joints",
          "nodes": [
            { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "transform": { "translation": [0, 2, 0] }, "physicsBody": { "motion": "static" } },
            { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "transform": { "translation": [0, 1.5, 0] }, "physicsBody": { "motion": "dynamic", "friction": 0.2, "restitution": 0.4 } }
          ],
          "physics": { "joints": [
            { "id": "hinge-1", "kind": "hinge", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "axis": [0, 1, 0], "min": -0.5, "max": 0.5 },
            { "id": "spider", "kind": "distance", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0], "min": 0.5, "max": 2, "springFrequency": 3, "springDamping": 0.7 }
          ] },
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("joints.scene.json", jointScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "joints-replay.json");
        var zero = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--json");
        Assert.Equal(1, zero.Exit);
        Assert.Contains("PHY2002", zero.Stderr, StringComparison.Ordinal);
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "5", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        Assert.Equal(2, JsonNode.Parse(emit.Stdout)!["replayBodies"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.Equal(2, definition.Commands.Count);
        var hinge = definition.Commands.Single(command => command.Kind == ReplayCommandKind.AddHingeConstraint);
        Assert.Equal(0, hinge.Step);
        Assert.Equal(0, hinge.BodyIndex);
        Assert.Equal(1, hinge.SecondBodyIndex);
        Assert.Equal(0f, hinge.Axis.X);
        Assert.Equal(1f, hinge.Axis.Y);
        Assert.Equal(0f, hinge.Axis.Z);
        Assert.Equal(-0.5f, hinge.LimitMin);
        Assert.Equal(0.5f, hinge.LimitMax);
        var distance = definition.Commands.Single(command => command.Kind == ReplayCommandKind.AddDistanceConstraint);
        Assert.Equal(0.5f, distance.MinDistance);
        Assert.Equal(2f, distance.MaxDistance);
        Assert.Equal(3f, distance.SpringFrequency);
        Assert.Equal(0.7f, distance.SpringDamping);
        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!;
        var emittedDistance = replayJson["commands"]!.AsArray().Single(item => item!["kind"]!.GetValue<string>() == "addDistanceConstraint")!;
        Assert.Equal(3f, emittedDistance["springFrequency"]!.GetValue<float>());
        Assert.Equal(0.7f, emittedDistance["springDamping"]!.GetValue<float>());

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.Equal(2, result["commandsApplied"]!.GetValue<int>());
        Assert.True(result["deterministic"]!.GetValue<bool>());
    }

    [Fact]
    public void ReplayAppliesAngularVelocityAndTorque()
    {
        const string angularReplay = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 30, "gravity": { "x": 0, "y": 0, "z": 0 },
          "bodies": [ { "shape": "box", "motion": "dynamic", "params": [0.5, 0.5, 0.5], "position": { "x": 0, "y": 2, "z": 0 } } ],
          "commands": [
            { "step": 0, "kind": "setAngularVelocity", "body": 0, "value": { "x": 0, "y": 2, "z": 0 } },
            { "step": 2, "kind": "applyTorque", "body": 0, "value": { "x": 0, "y": 0.5, "z": 0 } }
          ]
        }
        """;
        var replayPath = TempFile("angular.replay.json", angularReplay);
        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.Equal(2, result["commandsApplied"]!.GetValue<int>());
        Assert.True(result["deterministic"]!.GetValue<bool>());

        var roundTrip = ReplayJson.Parse(ReplayJson.Write(ReplayJson.Parse(angularReplay)));
        Assert.Equal(ReplayCommandKind.SetAngularVelocity, roundTrip.Commands[0].Kind);
        Assert.Equal(ReplayCommandKind.ApplyTorque, roundTrip.Commands[1].Kind);
        Assert.Equal(0.5f, roundTrip.Commands[1].Value.Y);
    }

    [Fact]
    public void SceneCommandEmitsAndSimulatesSixDofJoint()
    {
        const string sixDofScene = """
        {
          "schemaVersion": 2, "id": "physics-sixdof", "name": "Physics SixDOF",
          "nodes": [
            { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "transform": { "translation": [0, 3, 0] }, "physicsBody": { "motion": "static" } },
            { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "transform": { "translation": [0, 2.5, 0] }, "physicsBody": { "motion": "dynamic" } }
          ],
          "physics": { "joints": [
            { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0],
              "linearLimits": [ { "mode": "free" }, { "mode": "limited", "min": -0.5, "max": 0.5 }, { "mode": "fixed" } ],
              "angularLimits": [ { "mode": "limited", "min": -0.25, "max": 0.25 }, { "mode": "fixed" }, { "mode": "fixed" } ] }
          ] },
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("sixdof.scene.json", sixDofScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "sixdof-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "5", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        Assert.Equal(2, JsonNode.Parse(emit.Stdout)!["replayBodies"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        var dof = Assert.Single(definition.Commands);
        Assert.Equal(ReplayCommandKind.AddSixDofConstraint, dof.Kind);
        Assert.Equal(0, dof.BodyIndex);
        Assert.Equal(1, dof.SecondBodyIndex);
        Assert.Equal(1f, dof.AxisX.X);
        Assert.Equal(1f, dof.AxisY.Y);
        Assert.Equal(SixDofAxisMode.Free, dof.LinearLimits![0].Mode);
        Assert.Equal(SixDofAxisMode.Limited, dof.LinearLimits![1].Mode);
        Assert.Equal(-0.5f, dof.LinearLimits![1].Min);
        Assert.Equal(0.5f, dof.LinearLimits![1].Max);
        Assert.Equal(SixDofAxisMode.Fixed, dof.LinearLimits![2].Mode);
        Assert.Equal(SixDofAxisMode.Limited, dof.AngularLimits![0].Mode);
        Assert.Equal(-0.25f, dof.AngularLimits![0].Min);
        Assert.Equal(0.25f, dof.AngularLimits![0].Max);
        Assert.Equal(SixDofAxisMode.Fixed, dof.AngularLimits![1].Mode);

        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!["commands"]![0]!;
        Assert.Equal("addSixDofConstraint", replayJson["kind"]!.GetValue<string>());
        Assert.Equal("{\"mode\":\"free\"}", replayJson["linearLimits"]![0]!.ToJsonString());
        Assert.Equal("{\"mode\":\"limited\",\"min\":-0.25,\"max\":0.25}", replayJson["angularLimits"]![0]!.ToJsonString());

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.Equal(1, result["commandsApplied"]!.GetValue<int>());
        Assert.True(result["deterministic"]!.GetValue<bool>());
    }

    [Fact]
    public void SceneCommandEmitsCollisionMatrixAndLayers()
    {
        var matrix = Enumerable.Repeat(4294967295L, 32).ToArray();
        matrix[0] = 4294967293L;
        matrix[1] = 4294967294L;
        var matrixJson = "[" + string.Join(",", matrix) + "]";
        var layeredScene = $$"""
        {
          "schemaVersion": 2, "id": "collision-scene", "name": "Collision Scene",
          "nodes": [
            { "id": "floor", "name": "Floor", "kind": "mesh", "geometry": { "kind": "box", "size": [10, 1, 10] }, "transform": { "translation": [0, -0.5, 0] }, "physicsBody": { "motion": "static", "collisionLayer": 0 } },
            { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "transform": { "translation": [0, 2, 0] }, "physicsBody": { "motion": "dynamic", "collisionLayer": 1 } }
          ],
          "physics": { "collisionMatrix": {{matrixJson}} },
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("collision.scene.json", layeredScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "collision-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "10", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        Assert.Equal(2, JsonNode.Parse(emit.Stdout)!["replayBodies"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.NotNull(definition.CollisionMatrix);
        Assert.Equal(32, definition.CollisionMatrix!.Length);
        Assert.Equal(4294967293L, definition.CollisionMatrix[0]);
        Assert.Equal(4294967294L, definition.CollisionMatrix[1]);
        Assert.Equal(0, definition.Bodies[0].CollisionLayer);
        Assert.Equal(1, definition.Bodies[1].CollisionLayer);
        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!;
        Assert.Equal(4294967293L, replayJson["collisionMatrix"]![0]!.GetValue<long>());
        Assert.Equal(1, replayJson["bodies"]![1]!["collisionLayer"]!.GetValue<int>());

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.True(result["deterministic"]!.GetValue<bool>());
    }

    [Fact]
    public void SceneCommandEmitsTriggerAndSimulatesSensorEvents()
    {
        const string triggerScene = """
        {
          "schemaVersion": 2, "id": "trigger-scene", "name": "Trigger Scene",
          "nodes": [
            { "id": "sensor", "name": "Sensor", "kind": "mesh", "geometry": { "kind": "box", "size": [2, 2, 2] }, "transform": { "translation": [0, 3, 0] }, "physicsBody": { "motion": "static", "trigger": true } },
            { "id": "sphere", "name": "Sphere", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 }, "transform": { "translation": [0, 6, 0] }, "physicsBody": { "motion": "dynamic" } }
          ],
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("trigger.scene.json", triggerScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "trigger-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "90", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.True(definition.Bodies[0].Trigger);
        Assert.False(definition.Bodies[1].Trigger);
        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!;
        Assert.True(replayJson["bodies"]![0]!["trigger"]!.GetValue<bool>());
        Assert.Null(replayJson["bodies"]![1]!["trigger"]);

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.True(result["deterministic"]!.GetValue<bool>());
        var events = result["triggerEvents"]!.AsArray();
        Assert.Contains(events, item => item!["type"]!.GetValue<string>() == "enter" && item["bodyA"]!.GetValue<int>() == 0 && item["bodyB"]!.GetValue<int>() == 1);
        Assert.Contains(events, item => item!["type"]!.GetValue<string>() == "stay" && item["bodyA"]!.GetValue<int>() == 0 && item["bodyB"]!.GetValue<int>() == 1);
        Assert.Contains(events, item => item!["type"]!.GetValue<string>() == "exit" && item["bodyA"]!.GetValue<int>() == 0 && item["bodyB"]!.GetValue<int>() == 1);
    }

    [Fact]
    public void SceneCommandEmitsSolverSettingsAndSimulates()
    {
        const string solverScene = """
        {
          "schemaVersion": 2, "id": "solver-scene", "name": "Solver Scene",
          "nodes": [
            { "id": "ball", "name": "Ball", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.5 }, "transform": { "translation": [0, 2, 0] }, "physicsBody": { "motion": "dynamic" } }
          ],
          "physics": { "solver": { "velocitySteps": 16, "positionSteps": 4, "baumgarte": 0.15, "speculativeContactDistance": 0.03, "penetrationSlop": 0.01, "minVelocityForRestitution": 0.5, "timeBeforeSleep": 0.25, "pointVelocitySleepThreshold": 0.05 } },
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("solver.scene.json", solverScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "solver-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "10", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.NotNull(definition.Solver);
        Assert.Equal(16, definition.Solver!.VelocitySteps);
        Assert.Equal(4, definition.Solver!.PositionSteps);
        Assert.Equal(0.15f, definition.Solver!.Baumgarte);
        Assert.Equal(0.03f, definition.Solver!.SpeculativeContactDistance);
        Assert.Equal(0.01f, definition.Solver!.PenetrationSlop);
        Assert.Equal(0.5f, definition.Solver!.MinVelocityForRestitution);
        Assert.Equal(0.25f, definition.Solver!.TimeBeforeSleep);
        Assert.Equal(0.05f, definition.Solver!.PointVelocitySleepThreshold);
        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!;
        Assert.Equal(16, replayJson["solver"]!["velocitySteps"]!.GetValue<int>());
        Assert.Equal(0.15f, replayJson["solver"]!["baumgarte"]!.GetValue<float>());
        Assert.Equal(0.05f, replayJson["solver"]!["pointVelocitySleepThreshold"]!.GetValue<float>());

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.Equal(0, result["commandsApplied"]!.GetValue<int>());
        Assert.True(result["deterministic"]!.GetValue<bool>());
    }

    [Fact]
    public void SceneCommandEmitsSixDofFramesAndSpring()
    {
        const string sixDofScene = """
        {
          "schemaVersion": 2, "id": "sixdof-frames", "name": "Six DOF Frames",
          "nodes": [
            { "id": "anchor", "name": "Anchor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] }, "transform": { "translation": [0, 3, 0] }, "physicsBody": { "motion": "static" } },
            { "id": "bob", "name": "Bob", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 }, "transform": { "translation": [0, 2.5, 0] }, "physicsBody": { "motion": "dynamic" } }
          ],
          "physics": { "joints": [
            { "id": "dof-1", "kind": "sixdof", "bodyA": "anchor", "bodyB": "bob", "pointA": [0, 0, 0], "pointB": [0, 0, 0],
              "axisX": [1, 0, 0], "axisY": [0, 1, 0], "axisX2": [0, 1, 0], "axisY2": [0, 0, 1],
              "linearLimits": [ { "mode": "free" }, { "mode": "limited", "min": -0.5, "max": 0.5 }, { "mode": "fixed" } ],
              "angularLimits": [ { "mode": "fixed" }, { "mode": "fixed" }, { "mode": "fixed" } ],
              "springFrequency": 4, "springDamping": 0.8 }
          ] },
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("sixdof-frames.scene.json", sixDofScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "sixdof-frames-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "5", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        var dof = Assert.Single(definition.Commands);
        Assert.Equal(ReplayCommandKind.AddSixDofConstraint, dof.Kind);
        Assert.Equal(1f, dof.AxisX.X);
        Assert.Equal(1f, dof.AxisX2.Y);
        Assert.Equal(1f, dof.AxisY2.Z);
        Assert.Equal(4f, dof.SpringFrequency);
        Assert.Equal(0.8f, dof.SpringDamping);
        var replayJson = JsonNode.Parse(File.ReadAllText(replayPath))!["commands"]![0]!;
        Assert.Equal("{\"x\":0,\"y\":1,\"z\":0}", replayJson["axisX2"]!.ToJsonString());
        Assert.Equal("{\"x\":0,\"y\":0,\"z\":1}", replayJson["axisY2"]!.ToJsonString());
        Assert.Equal(4f, replayJson["springFrequency"]!.GetValue<float>());
        Assert.Equal(0.8f, replayJson["springDamping"]!.GetValue<float>());

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var result = JsonNode.Parse(simulate.Stdout)!;
        Assert.Equal(1, result["commandsApplied"]!.GetValue<int>());
        Assert.True(result["deterministic"]!.GetValue<bool>());
    }

    [Fact]
    public void SimulateSupportsConvexHullAndTrimeshReplay()
    {
        const string replay = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 180,
          "gravity": { "x": 0, "y": -9.81, "z": 0 },
          "bodies": [
            { "shape": "trimesh", "motion": "static", "params": [], "position": { "x": 0, "y": 0, "z": 0 }, "friction": 0.8,
              "vertices": [-5,0,-5, -5,0,5, 5,0,5, 5,0,-5], "indices": [0,1,2, 0,2,3] },
            { "shape": "convex", "motion": "dynamic", "params": [], "position": { "x": 0, "y": 2, "z": 0 }, "friction": 0.8,
              "points": [0.5,0,0, -0.5,0,0, 0,0.5,0, 0,-0.5,0, 0,0,0.5, 0,0,-0.5] }
          ]
        }
        """;
        var input = TempFile("convex-trimesh.json", replay);
        var run = RunCli("physics", "simulate", input, "--json");
        Assert.Equal(0, run.Exit);
        Assert.Equal(string.Empty, run.Stderr);
        var payload = JsonNode.Parse(run.Stdout)!;
        Assert.True(payload["deterministic"]!.GetValue<bool>());
        Assert.Equal(2, payload["bodies"]!.AsArray().Count);
        Assert.InRange(payload["bodies"]![1]!["position"]!["y"]!.GetValue<float>(), 0.2f, 0.4f);
        Assert.NotEmpty(payload["contactEvents"]!.AsArray());
    }

    [Fact]
    public void SceneCommandEmitsReplayFromExplicitConvexTrimeshShapes()
    {
        const string explicitScene = """
        {
          "schemaVersion": 2, "id": "explicit-shapes", "name": "Explicit Shapes",
          "nodes": [
            { "id": "floor", "name": "Floor", "kind": "mesh", "geometry": { "kind": "box", "size": [1, 1, 1] },
              "physicsBody": { "motion": "static", "shape": "trimesh", "vertices": [-5,0,-5,-5,0,5,5,0,5,5,0,-5], "indices": [0,1,2,0,2,3], "friction": 0.8 } },
            { "id": "hull", "name": "Hull", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 },
              "transform": { "translation": [0, 2, 0] },
              "physicsBody": { "motion": "dynamic", "shape": "convex", "params": [], "points": [0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5], "friction": 0.8 } },
            { "id": "crate", "name": "Crate", "kind": "mesh", "geometry": { "kind": "sphere", "radius": 0.25 },
              "transform": { "translation": [10, 0, 0] },
              "physicsBody": { "motion": "static", "shape": "box", "params": [2, 1, 0.5] } }
          ],
          "materials": [], "environment": {}
        }
        """;
        var scenePath = TempFile("explicit.scene.json", explicitScene);
        var replayPath = Path.Combine(Path.GetDirectoryName(scenePath)!, "explicit-replay.json");
        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "180", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        var payload = JsonNode.Parse(emit.Stdout)!;
        Assert.Equal(3, payload["replayBodies"]!.GetValue<int>());
        Assert.Equal(180, payload["steps"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.Equal(3, definition.Bodies.Count);
        var floor = definition.Bodies[0];
        Assert.Equal(PhysicsShapeKind.Trimesh, floor.Shape);
        Assert.Equal(PhysicsMotionType.Static, floor.Motion);
        Assert.Empty(floor.Parameters);
        Assert.Equal([-5f, 0f, -5f, -5f, 0f, 5f, 5f, 0f, 5f, 5f, 0f, -5f], floor.Vertices!);
        Assert.Equal([0, 1, 2, 0, 2, 3], floor.Indices!);
        Assert.Equal(0.8f, floor.Friction);
        var hull = definition.Bodies[1];
        Assert.Equal(PhysicsShapeKind.ConvexHull, hull.Shape);
        Assert.Equal(PhysicsMotionType.Dynamic, hull.Motion);
        Assert.Empty(hull.Parameters);
        Assert.Equal([0.5f, 0f, 0f, -0.5f, 0f, 0f, 0f, 0.5f, 0f, 0f, -0.5f, 0f, 0f, 0f, 0.5f, 0f, 0f, -0.5f], hull.Points!);
        Assert.Equal(2f, hull.Position.Y);
        var crate = definition.Bodies[2];
        Assert.Equal(PhysicsShapeKind.Box, crate.Shape);
        Assert.Equal([2f, 1f, 0.5f], crate.Parameters);

        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var simulated = JsonNode.Parse(simulate.Stdout)!;
        Assert.True(simulated["deterministic"]!.GetValue<bool>());
        Assert.InRange(simulated["bodies"]![1]!["position"]!["y"]!.GetValue<float>(), 0.2f, 0.4f);
        Assert.NotEmpty(simulated["contactEvents"]!.AsArray());
    }

    [Fact]
    public void HelpDocumentsThePhysicsReplayCommand()
    {
        var help = RunCli("physics", "help");
        Assert.Equal(0, help.Exit);
        Assert.Contains("gloaming physics simulate", help.Stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming physics scene", help.Stdout, StringComparison.Ordinal);
    }
}
