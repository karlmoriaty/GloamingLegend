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
