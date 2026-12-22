// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Physics.Tests;

public sealed class ConstraintTests
{
    private const float Dt = 1f / 60f;

    [Fact]
    public void DistanceConstraintLimitsSeparationAndReleasesAfterRemoval()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var left = world.AddSphere(0.25f, PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f));
        var right = world.AddSphere(0.25f, PhysicsMotionType.Dynamic, new Vec3(2f, 2f, 0f));
        Assert.Equal(0, world.ConstraintCount);

        var constraint = world.AddDistanceConstraint(left, right, new Vec3(0f, 2f, 0f), new Vec3(2f, 2f, 0f), 0f, 2f);
        Assert.Equal(1, world.ConstraintCount);
        Assert.True(world.SetLinearVelocity(left, new Vec3(-2f, 0f, 0f)));
        Assert.True(world.SetLinearVelocity(right, new Vec3(2f, 0f, 0f)));
        for (var step = 0; step < 60; step += 1)
        {
            world.Step(Dt);
        }
        var constrainedDistance = Distance(world, left, right);
        Assert.InRange(constrainedDistance, 1.85f, 2.15f);

        // Pushing outward again cannot stretch the rope beyond its 2 m limit.
        Assert.True(world.SetLinearVelocity(left, new Vec3(-2f, 0f, 0f)));
        Assert.True(world.SetLinearVelocity(right, new Vec3(2f, 0f, 0f)));
        for (var step = 0; step < 20; step += 1)
        {
            world.Step(Dt);
        }
        Assert.InRange(Distance(world, left, right), 1.85f, 2.15f);

        Assert.True(world.TryRemoveConstraint(constraint));
        Assert.Equal(0, world.ConstraintCount);
        Assert.False(world.TryRemoveConstraint(constraint));
        Assert.True(world.SetLinearVelocity(left, new Vec3(-2f, 0f, 0f)));
        Assert.True(world.SetLinearVelocity(right, new Vec3(2f, 0f, 0f)));
        for (var step = 0; step < 30; step += 1)
        {
            world.Step(Dt);
        }
        Assert.True(Distance(world, left, right) > 2.4f, "bodies should separate freely after the constraint is removed");
    }

    [Fact]
    public void RemovingABodyAlsoDropsItsConstraints()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var first = world.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 1f, 0f));
        var second = world.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(1.5f, 1f, 0f));
        var constraint = world.AddDistanceConstraint(first, second, new Vec3(0f, 1f, 0f), new Vec3(1.5f, 1f, 0f), 0f, 1.5f);
        Assert.Equal(1, world.ConstraintCount);
        Assert.True(world.TryRemoveBody(second));
        Assert.Equal(0, world.ConstraintCount);
        Assert.False(world.TryRemoveConstraint(constraint));
        Assert.Equal(1, world.BodyCount);
    }

    [Fact]
    public void PointConstraintKeepsAPendulumPinnedAndReleasesAfterRemoval()
    {
        using var world = new PhysicsWorld(new Vec3(0f, -9.81f, 0f));
        var anchor = world.AddBox(new Vec3(0.2f, 0.2f, 0.2f), PhysicsMotionType.Static, new Vec3(0f, 3f, 0f));
        var bob = world.AddSphere(0.2f, PhysicsMotionType.Dynamic, new Vec3(1f, 3f, 0f));
        var pivot = new Vec3(0f, 3f, 0f);
        var constraint = world.AddPointConstraint(anchor, bob, pivot, pivot);
        Assert.Equal(1, world.ConstraintCount);
        for (var step = 0; step < 120; step += 1)
        {
            world.Step(Dt);
        }
        var position = world.GetTransform(bob)!.Value.Position;
        Assert.True(position.Y < 2.7f, $"pendulum bob should swing down, y={position.Y}");
        var radius = MathF.Sqrt(position.X * position.X + (position.Y - 3f) * (position.Y - 3f) + position.Z * position.Z);
        Assert.InRange(radius, 0.85f, 1.15f);

        Assert.True(world.TryRemoveConstraint(constraint));
        for (var step = 0; step < 30; step += 1)
        {
            world.Step(Dt);
        }
        var released = world.GetTransform(bob)!.Value.Position;
        var releasedRadius = MathF.Sqrt(released.X * released.X + (released.Y - 3f) * (released.Y - 3f) + released.Z * released.Z);
        Assert.True(releasedRadius > 1.2f, $"bob should fall away after release, radius={releasedRadius}");
        Assert.True(released.Y < position.Y, "released bob should keep falling");
    }

    [Fact]
    public void HingeConstraintSwingsADoorAroundTheVerticalAxis()
    {
        using var world = new PhysicsWorld(new Vec3(0f, -9.81f, 0f));
        var anchor = world.AddBox(new Vec3(0.1f, 0.1f, 0.1f), PhysicsMotionType.Static, new Vec3(-0.25f, 0f, 0f));
        var door = world.AddBox(new Vec3(0.5f, 0.5f, 0.05f), PhysicsMotionType.Dynamic, new Vec3(0.5f, 0f, 0f));
        var constraint = world.AddHingeConstraint(anchor, door, Vec3.Zero, Vec3.Zero, new Vec3(0f, 0f, 1f));
        Assert.Equal(1, world.ConstraintCount);
        for (var step = 0; step < 30; step += 1)
        {
            world.Step(Dt);
        }
        var transform = world.GetTransform(door)!.Value;
        var radius = MathF.Sqrt(transform.Position.X * transform.Position.X + transform.Position.Y * transform.Position.Y);
        Assert.InRange(radius, 0.42f, 0.58f);
        Assert.InRange(transform.Position.Z, -0.05f, 0.05f);
        Assert.True(transform.Position.Y < -0.2f, $"door should swing down around the hinge, y={transform.Position.Y}");
        Assert.True(MathF.Abs(transform.Rotation.Z) > 0.1f, $"door rotation should change around Z, qz={transform.Rotation.Z}");
        Assert.True(world.TryRemoveConstraint(constraint));
        Assert.Equal(0, world.ConstraintCount);
    }

    [Fact]
    public void SliderConstraintAllowsMotionOnlyAlongItsAxisAndReleasesAfterRemoval()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var anchor = world.AddBox(new Vec3(0.1f, 0.1f, 0.1f), PhysicsMotionType.Static, new Vec3(0f, 0f, -0.6f));
        var carriage = world.AddBox(new Vec3(0.2f, 0.2f, 0.2f), PhysicsMotionType.Dynamic, Vec3.Zero);
        var constraint = world.AddSliderConstraint(anchor, carriage, new Vec3(0f, 0f, -0.3f), new Vec3(0f, 0f, -0.3f), new Vec3(1f, 0f, 0f));
        Assert.Equal(1, world.ConstraintCount);
        Assert.True(world.SetLinearVelocity(carriage, new Vec3(1f, 0f, 5f)));
        for (var step = 0; step < 60; step += 1)
        {
            world.Step(Dt);
        }
        var position = world.GetTransform(carriage)!.Value.Position;
        Assert.InRange(position.X, 0.85f, 1.15f);
        Assert.InRange(position.Y, -0.03f, 0.03f);
        Assert.InRange(position.Z, -0.03f, 0.03f);

        Assert.True(world.TryRemoveConstraint(constraint));
        Assert.Equal(0, world.ConstraintCount);
        Assert.True(world.SetLinearVelocity(carriage, new Vec3(0f, 0f, 2f)));
        for (var step = 0; step < 20; step += 1)
        {
            world.Step(Dt);
        }
        var released = world.GetTransform(carriage)!.Value.Position;
        Assert.True(released.Z > 0.4f, $"carriage should move off-axis after release, z={released.Z}");
    }

    [Fact]
    public void LimitedHingeStopsTheDoorAtItsAngularLimit()
    {
        using var world = new PhysicsWorld(new Vec3(0f, -9.81f, 0f));
        var anchor = world.AddBox(new Vec3(0.1f, 0.1f, 0.1f), PhysicsMotionType.Static, new Vec3(-0.25f, 0f, 0f));
        var door = world.AddBox(new Vec3(0.5f, 0.5f, 0.05f), PhysicsMotionType.Dynamic, new Vec3(0.5f, 0f, 0f));
        var constraint = world.AddHingeConstraint(anchor, door, Vec3.Zero, Vec3.Zero, new Vec3(0f, 0f, 1f), -0.3f, 0.3f);
        Assert.Equal(1, world.ConstraintCount);
        for (var step = 0; step < 60; step += 1)
        {
            world.Step(Dt);
        }
        var transform = world.GetTransform(door)!.Value;
        var radius = MathF.Sqrt(transform.Position.X * transform.Position.X + transform.Position.Y * transform.Position.Y);
        Assert.InRange(radius, 0.42f, 0.58f);
        Assert.InRange(transform.Position.Y, -0.24f, -0.06f);
        Assert.InRange(transform.Position.Z, -0.05f, 0.05f);
        Assert.InRange(MathF.Abs(transform.Rotation.Z), 0.08f, 0.24f);
        Assert.True(world.TryRemoveConstraint(constraint));
    }

    [Fact]
    public void LimitedSliderStopsTheCarriageAtItsTravelLimit()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var anchor = world.AddBox(new Vec3(0.1f, 0.1f, 0.1f), PhysicsMotionType.Static, new Vec3(0f, 0f, -0.6f));
        var carriage = world.AddBox(new Vec3(0.2f, 0.2f, 0.2f), PhysicsMotionType.Dynamic, Vec3.Zero);
        var constraint = world.AddSliderConstraint(anchor, carriage, new Vec3(0f, 0f, -0.3f), new Vec3(0f, 0f, -0.3f), new Vec3(1f, 0f, 0f), 0f, 0.5f);
        Assert.Equal(1, world.ConstraintCount);
        Assert.True(world.SetLinearVelocity(carriage, new Vec3(2f, 0f, 0f)));
        for (var step = 0; step < 60; step += 1)
        {
            world.Step(Dt);
        }
        var position = world.GetTransform(carriage)!.Value.Position;
        Assert.InRange(position.X, 0.4f, 0.6f);
        Assert.InRange(position.Y, -0.04f, 0.04f);
        Assert.InRange(position.Z, -0.04f, 0.04f);
        Assert.True(world.TryRemoveConstraint(constraint));
    }

    [Fact]
    public void InvalidConstraintInputsAreRejected()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var body = world.AddSphere(0.25f, PhysicsMotionType.Dynamic, new Vec3(0f, 1f, 0f));
        var other = world.AddSphere(0.25f, PhysicsMotionType.Dynamic, new Vec3(2f, 1f, 0f));
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddDistanceConstraint(body, body, Vec3.Zero, Vec3.Zero, 0f, 1f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddDistanceConstraint(body, other, Vec3.Zero, Vec3.Zero, 2f, 1f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddDistanceConstraint(body, other, Vec3.Zero, Vec3.Zero, -1f, 1f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddDistanceConstraint(body, other, new Vec3(float.NaN, 0f, 0f), Vec3.Zero, 0f, 1f)).Code);
        Assert.Equal("PHY1001", Assert.Throws<PhysicsException>(() => world.AddDistanceConstraint(body, 987654, Vec3.Zero, new Vec3(1f, 0f, 0f), 0f, 1f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddPointConstraint(body, body, Vec3.Zero, Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddPointConstraint(body, other, new Vec3(0f, float.NaN, 0f), Vec3.Zero)).Code);
        Assert.Equal("PHY1001", Assert.Throws<PhysicsException>(() => world.AddPointConstraint(body, 987654, Vec3.Zero, Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, body, Vec3.Zero, Vec3.Zero, new Vec3(0f, 1f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, other, Vec3.Zero, Vec3.Zero, Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(float.NaN, 1f, 0f))).Code);
        Assert.Equal("PHY1001", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, 987654, Vec3.Zero, Vec3.Zero, new Vec3(0f, 1f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, body, Vec3.Zero, Vec3.Zero, new Vec3(1f, 0f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, other, Vec3.Zero, Vec3.Zero, Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(0f, float.NaN, 0f))).Code);
        Assert.Equal("PHY1001", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, 987654, Vec3.Zero, Vec3.Zero, new Vec3(1f, 0f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(0f, 0f, 1f), 0.2f, 0.5f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddHingeConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(0f, 0f, 1f), -0.2f, 4f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(1f, 0f, 0f), 0.1f, 0.5f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddSliderConstraint(body, other, Vec3.Zero, Vec3.Zero, new Vec3(1f, 0f, 0f), -0.5f, -0.1f)).Code);
        Assert.False(world.TryRemoveConstraint(42));
        Assert.Equal(0, world.ConstraintCount);
    }

    private static float Distance(PhysicsWorld world, int first, int second)
    {
        var a = world.GetTransform(first)!.Value.Position;
        var b = world.GetTransform(second)!.Value.Position;
        var dx = b.X - a.X;
        var dy = b.Y - a.Y;
        var dz = b.Z - a.Z;
        return MathF.Sqrt(dx * dx + dy * dy + dz * dz);
    }
}
