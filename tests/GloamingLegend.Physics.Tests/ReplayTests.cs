// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Physics.Tests;

public sealed class ReplayTests
{
    private const string SampleReplay = """
    {
      "version": 1,
      "fixedDeltaSeconds": 0.016666668,
      "steps": 180,
      "gravity": { "x": 0, "y": -9.81, "z": 0 },
      "bodies": [
        { "shape": "plane", "motion": "static", "params": [], "position": { "x": 0, "y": 0, "z": 0 } },
        { "shape": "sphere", "motion": "dynamic", "params": [0.5], "position": { "x": 0, "y": 2, "z": 0 }, "friction": 0.5, "restitution": 0.1 },
        { "shape": "box", "motion": "kinematic", "params": [0.5, 0.5, 0.5], "position": { "x": 8, "y": 3, "z": 0 } }
      ],
      "commands": [
        { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 0.25, "y": 0, "z": 0 } },
        { "step": 30, "kind": "applyImpulse", "body": 1, "value": { "x": 0.1, "y": 0, "z": 0 } },
        { "step": 60, "kind": "moveKinematic", "body": 2, "value": { "x": 8, "y": 3, "z": 1 }, "rotation": { "x": 0, "y": 0, "z": 0, "w": 1 } },
        { "step": 90, "kind": "removeBody", "body": 2 },
        { "step": 120, "kind": "setGravity", "value": { "x": 0, "y": -5, "z": 0 } }
      ]
    }
    """;

    [Fact]
    public void CanonicalJsonRoundTripsAndIsStable()
    {
        var definition = ReplayJson.Parse(SampleReplay);
        Assert.Equal(3, definition.Bodies.Count);
        Assert.Equal(5, definition.Commands.Count);
        Assert.Equal(PhysicsShapeKind.Plane, definition.Bodies[0].Shape);
        Assert.Equal(PhysicsMotionType.Dynamic, definition.Bodies[1].Motion);
        Assert.Equal(ReplayCommandKind.MoveKinematic, definition.Commands[2].Kind);
        var canonical = ReplayJson.Write(definition);
        var again = ReplayJson.Write(ReplayJson.Parse(canonical));
        Assert.Equal(canonical, again);
        Assert.DoesNotContain("\n", canonical, StringComparison.Ordinal);
        Assert.Contains("\"shape\":\"sphere\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"kind\":\"setGravity\"", canonical, StringComparison.Ordinal);
    }

    [Fact]
    public void ReplayRunsDeterministicallyAndAppliesEveryCommand()
    {
        var definition = ReplayJson.Parse(SampleReplay);
        var first = ReplayRunner.Run(definition);
        var second = ReplayRunner.Run(definition);
        Assert.Equal(first.StateHash, second.StateHash);
        Assert.Equal(64, first.StateHash.Length);
        Assert.Equal(180, first.Steps);
        Assert.Equal(5, first.CommandsApplied);
        Assert.False(first.Deterministic);

        var sphere = first.FinalBodies[1];
        Assert.False(sphere.Removed);
        Assert.InRange(sphere.Position.Y, 0.4f, 0.65f);
        Assert.True(sphere.Position.X > 0.15f, $"initial velocity/impulse should move the sphere along +X, got {sphere.Position.X}");
        var kinematic = first.FinalBodies[2];
        Assert.True(kinematic.Removed);
        Assert.InRange(kinematic.Position.X, 7.95f, 8.05f);

        var verified = ReplayRunner.RunVerified(definition);
        Assert.True(verified.Deterministic);
        Assert.Equal(first.StateHash, verified.StateHash);
        var json = ReplayJson.WriteResult(verified);
        Assert.Contains("\"deterministic\":true", json, StringComparison.Ordinal);
        Assert.Contains("\"removed\":true", json, StringComparison.Ordinal);
    }

    [Fact]
    public void CapsuleReplayAndZeroStepReplayWork()
    {
        var zero = new ReplayDefinition { Steps = 0 };
        zero.Bodies.Add(new ReplayBody(PhysicsShapeKind.Capsule, PhysicsMotionType.Dynamic, [0.3f, 0.6f], new Vec3(0f, 2f, 0f), new Quat(0f, 0f, 0.38268343f, 0.92387953f)));
        var result = ReplayRunner.RunVerified(zero);
        Assert.True(result.Deterministic);
        Assert.Equal(0, result.Steps);
        Assert.Equal(0, result.CommandsApplied);
        Assert.Single(result.FinalBodies);
        Assert.False(result.FinalBodies[0].Removed);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[]}")]
    [InlineData("{\"version\":1,\"steps\":-1,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":0,\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"cone\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":0,\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"plane\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":\"oops\",\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":0,\"y\":1,\"z\":0}}],\"commands\":[{\"step\":10,\"kind\":\"setVelocity\",\"body\":0,\"value\":{\"x\":1,\"y\":0,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":0,\"y\":1,\"z\":0}}],\"commands\":[{\"step\":0,\"kind\":\"explode\",\"body\":0,\"value\":{\"x\":1,\"y\":0,\"z\":0}}]}")]
    [InlineData("{\"version\":2,\"steps\":10,\"bodies\":[{\"shape\":\"sphere\",\"motion\":\"dynamic\",\"params\":[0.5],\"position\":{\"x\":0,\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"convex\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":1,\"z\":0},\"points\":[0,0,0,1,0,0,0,1,0]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"convex\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":1,\"z\":0},\"points\":[0,0,0,1,0,0,0,1,0,0,0]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"convex\",\"motion\":\"dynamic\",\"params\":[1],\"position\":{\"x\":0,\"y\":1,\"z\":0},\"points\":[0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5,0,0,0,0.5,0,0,-0.5]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"convex\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":1,\"z\":0}}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"dynamic\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1,1,0,1,1,0,-1],\"indices\":[0,1,2]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"static\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1],\"indices\":[0,1,2]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"static\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1,1,0,1,1,0,-1],\"indices\":[0,1,4]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"static\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1,1,0,1,1,0,-1],\"indices\":[0,1,1]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"static\",\"params\":[],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1,1,0,1,1,0,-1],\"indices\":[0,1]}]}")]
    [InlineData("{\"version\":1,\"steps\":10,\"bodies\":[{\"shape\":\"trimesh\",\"motion\":\"static\",\"params\":[1],\"position\":{\"x\":0,\"y\":0,\"z\":0},\"vertices\":[-1,0,-1,-1,0,1,1,0,1,1,0,-1],\"indices\":[0,1,2]}]}")]
    public void MalformedReplaysAreRejectedWithPHY2002(string json)
    {
        var error = Assert.Throws<PhysicsException>(() => ReplayJson.Parse(json));
        Assert.Equal("PHY2002", error.Code);
    }

    [Fact]
    public void RuntimeValidationRejectsBadCommandsAndNonFiniteGravity()
    {
        var definition = ReplayJson.Parse(SampleReplay);
        definition.Steps = 10;
        var invalid = Assert.Throws<PhysicsException>(() => ReplayRunner.Run(definition));
        Assert.Equal("PHY2002", invalid.Code);

        var badGravity = ReplayJson.Parse(SampleReplay);
        badGravity.Gravity = new Vec3(0f, float.NaN, 0f);
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayRunner.Run(badGravity)).Code);

        var removedTwice = ReplayJson.Parse(SampleReplay);
        removedTwice.Commands.Add(new ReplayCommand(95, ReplayCommandKind.ApplyImpulse, 2, new Vec3(1f, 0f, 0f)));
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayRunner.Run(removedTwice)).Code);
    }

    [Fact]
    public void ReplayCollectsContactEventsAndWritesThem()
    {
        const string colliding = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 90,
          "gravity": { "x": 0, "y": -9.81, "z": 0 },
          "bodies": [
            { "shape": "plane", "motion": "static", "params": [], "position": { "x": 0, "y": 0, "z": 0 } },
            { "shape": "sphere", "motion": "dynamic", "params": [0.5], "position": { "x": 0, "y": 2, "z": 0 } }
          ]
        }
        """;
        var result = ReplayRunner.RunVerified(ReplayJson.Parse(colliding));
        Assert.True(result.Deterministic);
        Assert.Empty(result.TriggerEvents);
        Assert.NotEmpty(result.ContactEvents);
        Assert.Contains(result.ContactEvents, item => item.Kind == PhysicsContactEventKind.Enter && item.BodyA == 0 && item.BodyB == 1);
        Assert.Contains(result.ContactEvents, item => item.Kind == PhysicsContactEventKind.Stay && item.BodyA == 0 && item.BodyB == 1);
        Assert.Contains(result.ContactEvents, item => item.Kind == PhysicsContactEventKind.Solved && item.LinearImpulse.Y > 1f);
        Assert.All(result.ContactEvents, item =>
        {
            Assert.InRange(item.Step, 0, 89);
            Assert.InRange(item.BodyA, 0, 1);
            Assert.InRange(item.BodyB, 0, 1);
            Assert.True(float.IsFinite(item.Penetration));
        });
        var json = ReplayJson.WriteResult(result);
        Assert.Contains("\"contactEvents\":[", json, StringComparison.Ordinal);
        Assert.Contains("\"type\":\"enter\"", json, StringComparison.Ordinal);
        Assert.Contains("\"type\":\"solved\"", json, StringComparison.Ordinal);
        Assert.Contains("\"linearImpulse\":{", json, StringComparison.Ordinal);
        Assert.Contains("\"triggerEvents\":[]", json, StringComparison.Ordinal);
    }

    [Fact]
    public void ReplayCanCreateDistanceAndPointConstraints()
    {
        const string rope = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 60,
          "gravity": { "x": 0, "y": 0, "z": 0 },
          "bodies": [
            { "shape": "sphere", "motion": "dynamic", "params": [0.25], "position": { "x": 0, "y": 2, "z": 0 } },
            { "shape": "sphere", "motion": "dynamic", "params": [0.25], "position": { "x": 2, "y": 2, "z": 0 } }
          ],
          "commands": [
            { "step": 0, "kind": "addDistanceConstraint", "body": 0, "bodyB": 1, "value": { "x": 0, "y": 2, "z": 0 }, "pointB": { "x": 2, "y": 2, "z": 0 }, "minDistance": 0, "maxDistance": 2 },
            { "step": 0, "kind": "setVelocity", "body": 0, "value": { "x": -2, "y": 0, "z": 0 } },
            { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 2, "y": 0, "z": 0 } }
          ]
        }
        """;
        var ropeDefinition = ReplayJson.Parse(rope);
        var canonical = ReplayJson.Write(ropeDefinition);
        Assert.Contains("\"kind\":\"addDistanceConstraint\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"bodyB\":1", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, ReplayJson.Write(ReplayJson.Parse(canonical)));
        var ropeResult = ReplayRunner.RunVerified(ropeDefinition);
        Assert.True(ropeResult.Deterministic);
        Assert.Equal(3, ropeResult.CommandsApplied);
        var left = ropeResult.FinalBodies[0].Position;
        var right = ropeResult.FinalBodies[1].Position;
        var distance = MathF.Sqrt((right.X - left.X) * (right.X - left.X) + (right.Y - left.Y) * (right.Y - left.Y) + (right.Z - left.Z) * (right.Z - left.Z));
        Assert.InRange(distance, 1.85f, 2.15f);

        const string pendulum = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 90,
          "gravity": { "x": 0, "y": -9.81, "z": 0 },
          "bodies": [
            { "shape": "box", "motion": "static", "params": [0.2, 0.2, 0.2], "position": { "x": 0, "y": 3, "z": 0 } },
            { "shape": "sphere", "motion": "dynamic", "params": [0.2], "position": { "x": 1, "y": 3, "z": 0 } }
          ],
          "commands": [
            { "step": 0, "kind": "addPointConstraint", "body": 0, "bodyB": 1, "value": { "x": 0, "y": 3, "z": 0 }, "pointB": { "x": 0, "y": 3, "z": 0 } }
          ]
        }
        """;
        var pendulumResult = ReplayRunner.RunVerified(ReplayJson.Parse(pendulum));
        Assert.True(pendulumResult.Deterministic);
        var bob = pendulumResult.FinalBodies[1].Position;
        Assert.True(bob.Y < 2.8f, $"bob should swing down, y={bob.Y}");
        var radius = MathF.Sqrt(bob.X * bob.X + (bob.Y - 3f) * (bob.Y - 3f) + bob.Z * bob.Z);
        Assert.InRange(radius, 0.85f, 1.15f);

        foreach (var invalid in new[]
        {
            rope.Replace("\"bodyB\": 1,", "\"bodyB\": 5,", StringComparison.Ordinal),
            rope.Replace(",\n            { \"step\": 0, \"kind\": \"setVelocity\", \"body\": 0, \"value\": { \"x\": -2, \"y\": 0, \"z\": 0 } },", ",", StringComparison.Ordinal).Replace("\"maxDistance\": 2", "\"maxDistance\": -1", StringComparison.Ordinal),
            rope.Replace(",\n            { \"step\": 0, \"kind\": \"setVelocity\", \"body\": 0, \"value\": { \"x\": -2, \"y\": 0, \"z\": 0 } },", ",", StringComparison.Ordinal).Replace(",\n            { \"step\": 0, \"kind\": \"setVelocity\", \"body\": 1, \"value\": { \"x\": 2, \"y\": 0, \"z\": 0 } }", "", StringComparison.Ordinal).Replace(", \"pointB\": { \"x\": 2, \"y\": 2, \"z\": 0 }", "", StringComparison.Ordinal),
        })
        {
            Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayJson.Parse(invalid)).Code);
        }
    }

    [Fact]
    public void ReplayCanCreateHingeConstraint()
    {
        const string hinge = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 30,
          "gravity": { "x": 0, "y": -9.81, "z": 0 },
          "bodies": [
            { "shape": "box", "motion": "static", "params": [0.1, 0.1, 0.1], "position": { "x": -0.25, "y": 0, "z": 0 } },
            { "shape": "box", "motion": "dynamic", "params": [0.5, 0.5, 0.05], "position": { "x": 0.5, "y": 0, "z": 0 } }
          ],
          "commands": [
            { "step": 0, "kind": "addHingeConstraint", "body": 0, "bodyB": 1, "value": { "x": 0, "y": 0, "z": 0 }, "pointB": { "x": 0, "y": 0, "z": 0 }, "axis": { "x": 0, "y": 0, "z": 1 } }
          ]
        }
        """;
        var definition = ReplayJson.Parse(hinge);
        var canonical = ReplayJson.Write(definition);
        Assert.Contains("\"kind\":\"addHingeConstraint\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"axis\":{\"x\":0,\"y\":0,\"z\":1}", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, ReplayJson.Write(ReplayJson.Parse(canonical)));
        var result = ReplayRunner.RunVerified(definition);
        Assert.True(result.Deterministic);
        var door = result.FinalBodies[1].Position;
        var radius = MathF.Sqrt(door.X * door.X + door.Y * door.Y);
        Assert.InRange(radius, 0.42f, 0.58f);
        Assert.True(door.Y < -0.2f, $"hinged door should swing down, y={door.Y}");
        Assert.InRange(door.Z, -0.05f, 0.05f);

        var zeroAxis = Assert.Throws<PhysicsException>(() => ReplayJson.Parse(hinge.Replace("\"axis\": { \"x\": 0, \"y\": 0, \"z\": 1 }", "\"axis\": { \"x\": 0, \"y\": 0, \"z\": 0 }", StringComparison.Ordinal)));
        Assert.Equal("PHY2002", zeroAxis.Code);
        var missingAxis = Assert.Throws<PhysicsException>(() => ReplayJson.Parse(hinge.Replace(", \"axis\": { \"x\": 0, \"y\": 0, \"z\": 1 }", "", StringComparison.Ordinal)));
        Assert.Equal("PHY2002", missingAxis.Code);
    }

    [Fact]
    public void ReplayCanCreateSliderConstraint()
    {
        const string slider = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 60,
          "gravity": { "x": 0, "y": 0, "z": 0 },
          "bodies": [
            { "shape": "box", "motion": "static", "params": [0.1, 0.1, 0.1], "position": { "x": 0, "y": 0, "z": -0.6 } },
            { "shape": "box", "motion": "dynamic", "params": [0.2, 0.2, 0.2], "position": { "x": 0, "y": 0, "z": 0 } }
          ],
          "commands": [
            { "step": 0, "kind": "addSliderConstraint", "body": 0, "bodyB": 1, "value": { "x": 0, "y": 0, "z": -0.3 }, "pointB": { "x": 0, "y": 0, "z": -0.3 }, "axis": { "x": 1, "y": 0, "z": 0 } },
            { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 1, "y": 0, "z": 5 } }
          ]
        }
        """;
        var definition = ReplayJson.Parse(slider);
        var canonical = ReplayJson.Write(definition);
        Assert.Contains("\"kind\":\"addSliderConstraint\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"axis\":{\"x\":1,\"y\":0,\"z\":0}", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, ReplayJson.Write(ReplayJson.Parse(canonical)));
        var result = ReplayRunner.RunVerified(definition);
        Assert.True(result.Deterministic);
        Assert.Equal(2, result.CommandsApplied);
        var carriage = result.FinalBodies[1].Position;
        Assert.InRange(carriage.X, 0.85f, 1.15f);
        Assert.InRange(carriage.Y, -0.05f, 0.05f);
        Assert.InRange(carriage.Z, -0.05f, 0.05f);

        var zeroAxis = Assert.Throws<PhysicsException>(() => ReplayJson.Parse(slider.Replace("\"axis\": { \"x\": 1, \"y\": 0, \"z\": 0 }", "\"axis\": { \"x\": 0, \"y\": 0, \"z\": 0 }", StringComparison.Ordinal)));
        Assert.Equal("PHY2002", zeroAxis.Code);
    }

    [Fact]
    public void ReplayHonorsHingeAndSliderLimitFields()
    {
        const string limitedSlider = """
        {
          "version": 1, "fixedDeltaSeconds": 0.016666668, "steps": 60,
          "gravity": { "x": 0, "y": 0, "z": 0 },
          "bodies": [
            { "shape": "box", "motion": "static", "params": [0.1, 0.1, 0.1], "position": { "x": 0, "y": 0, "z": -0.6 } },
            { "shape": "box", "motion": "dynamic", "params": [0.2, 0.2, 0.2], "position": { "x": 0, "y": 0, "z": 0 } }
          ],
          "commands": [
            { "step": 0, "kind": "addSliderConstraint", "body": 0, "bodyB": 1, "value": { "x": 0, "y": 0, "z": -0.3 }, "pointB": { "x": 0, "y": 0, "z": -0.3 }, "axis": { "x": 1, "y": 0, "z": 0 }, "limitMin": 0, "limitMax": 0.5 },
            { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 2, "y": 0, "z": 0 } }
          ]
        }
        """;
        var definition = ReplayJson.Parse(limitedSlider);
        var canonical = ReplayJson.Write(definition);
        Assert.Contains("\"limitMin\":0,\"limitMax\":0.5", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, ReplayJson.Write(ReplayJson.Parse(canonical)));
        var result = ReplayRunner.RunVerified(definition);
        Assert.True(result.Deterministic);
        var carriage = result.FinalBodies[1].Position;
        Assert.InRange(carriage.X, 0.4f, 0.6f);
        Assert.InRange(carriage.Y, -0.05f, 0.05f);
        Assert.InRange(carriage.Z, -0.05f, 0.05f);

        var missingMax = limitedSlider.Replace(", \"limitMax\": 0.5", "", StringComparison.Ordinal);
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayJson.Parse(missingMax)).Code);
        var positiveMin = limitedSlider.Replace("\"limitMin\": 0", "\"limitMin\": 0.1", StringComparison.Ordinal);
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayJson.Parse(positiveMin)).Code);
        var hingeOverPi = limitedSlider
            .Replace("addSliderConstraint", "addHingeConstraint", StringComparison.Ordinal)
            .Replace("\"limitMin\": 0, \"limitMax\": 0.5", "\"limitMin\": -0.2, \"limitMax\": 4", StringComparison.Ordinal);
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayJson.Parse(hingeOverPi)).Code);
    }

    [Fact]
    public void ConvexHullAndTrimeshReplaysRoundTripAndRunDeterministically()
    {
        const string shapes = """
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
        var definition = ReplayJson.Parse(shapes);
        Assert.Equal(PhysicsShapeKind.Trimesh, definition.Bodies[0].Shape);
        Assert.Equal(PhysicsShapeKind.ConvexHull, definition.Bodies[1].Shape);
        var canonical = ReplayJson.Write(definition);
        Assert.Contains("\"shape\":\"convex\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"points\":[0.5,0,0", canonical, StringComparison.Ordinal);
        Assert.Contains("\"shape\":\"trimesh\"", canonical, StringComparison.Ordinal);
        Assert.Contains("\"vertices\":[-5,0,-5", canonical, StringComparison.Ordinal);
        Assert.Contains("\"indices\":[0,1,2,0,2,3]", canonical, StringComparison.Ordinal);
        Assert.Equal(canonical, ReplayJson.Write(ReplayJson.Parse(canonical)));
        var result = ReplayRunner.RunVerified(definition);
        Assert.True(result.Deterministic);
        var hull = result.FinalBodies[1].Position;
        Assert.InRange(hull.Y, 0.2f, 0.4f);
        Assert.InRange(hull.X, -0.5f, 0.5f);
        Assert.InRange(hull.Z, -0.5f, 0.5f);
        Assert.Contains(result.ContactEvents, item => item.Kind == PhysicsContactEventKind.Solved && item.BodyA == 0 && item.BodyB == 1);

        var tooMany = shapes.Replace(
            "\"points\": [0.5,0,0, -0.5,0,0, 0,0.5,0, 0,-0.5,0, 0,0,0.5, 0,0,-0.5]",
            "\"points\": [" + string.Join(",", Enumerable.Repeat("0,0,0", 257)) + "]",
            StringComparison.Ordinal);
        Assert.Equal("PHY2002", Assert.Throws<PhysicsException>(() => ReplayJson.Parse(tooMany)).Code);
    }
}
