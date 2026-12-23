// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Physics.Tests;

public sealed class CollisionLayerTests
{
    private const float Dt = 1f / 60f;
    private static readonly Vec3 EarthGravity = new(0f, -9.81f, 0f);

    [Fact]
    public void DisabledCollisionGroupLetsLayeredBoxFallThroughFloorWhileDefaultRests()
    {
        using var worldOff = new PhysicsWorld(EarthGravity);
        worldOff.SetCollisionGroup(0, 1, collide: false);
        worldOff.AddBox(new Vec3(5f, 0.5f, 5f), PhysicsMotionType.Static, new Vec3(0f, -0.5f, 0f), collisionLayer: 0);
        var fallingCrate = worldOff.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f), collisionLayer: 1);
        for (var step = 0; step < 120; step += 1)
        {
            worldOff.Step(Dt);
        }
        var fellThrough = worldOff.GetTransform(fallingCrate)!.Value.Position.Y;
        Assert.True(fellThrough < -5f, $"crate on disabled layer pair should fall through the floor, actual y={fellThrough}");

        using var worldOn = new PhysicsWorld(EarthGravity);
        worldOn.AddBox(new Vec3(5f, 0.5f, 5f), PhysicsMotionType.Static, new Vec3(0f, -0.5f, 0f), collisionLayer: 0);
        var restingCrate = worldOn.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f), collisionLayer: 1);
        for (var step = 0; step < 120; step += 1)
        {
            worldOn.Step(Dt);
        }
        var rested = worldOn.GetTransform(restingCrate)!.Value.Position.Y;
        Assert.InRange(rested, 0.45f, 0.55f);

        worldOff.ResetCollisionGroups();
        using var worldReset = new PhysicsWorld(EarthGravity);
        worldReset.SetCollisionGroup(0, 1, collide: false);
        worldReset.ResetCollisionGroups();
        worldReset.AddBox(new Vec3(5f, 0.5f, 5f), PhysicsMotionType.Static, new Vec3(0f, -0.5f, 0f), collisionLayer: 0);
        var resetCrate = worldReset.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f), collisionLayer: 1);
        for (var step = 0; step < 120; step += 1)
        {
            worldReset.Step(Dt);
        }
        Assert.InRange(worldReset.GetTransform(resetCrate)!.Value.Position.Y, 0.45f, 0.55f);
    }
}
