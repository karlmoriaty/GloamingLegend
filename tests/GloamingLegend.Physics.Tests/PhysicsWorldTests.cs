// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Physics.Tests;

public sealed class PhysicsWorldTests
{
    private const float Dt = 1f / 60f;
    private static readonly Vec3 EarthGravity = new(0f, -9.81f, 0f);

    [Fact]
    public void NativeLibraryIsAvailable()
    {
        Assert.True(PhysicsWorld.IsNativeAvailable, "Jolt native library must be built before running M13 tests (tools/build-jolt-native.ps1).");
        using var world = new PhysicsWorld(EarthGravity);
        Assert.Equal(0, world.BodyCount);
    }

    [Fact]
    public void SphereFallsUnderGravityAndRestsOnGroundPlane()
    {
        using var world = new PhysicsWorld(EarthGravity);
        var ground = world.AddGround();
        var sphere = world.AddSphere(0.5f, PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f), friction: 0.6f, restitution: 0.1f);
        Assert.Equal(2, world.BodyCount);

        var initial = world.GetTransform(sphere)!.Value;
        Assert.InRange(initial.Position.Y, 1.999f, 2.001f);
        world.Step(Dt);
        Assert.True(world.GetTransform(sphere)!.Value.Position.Y < 2.0f, "gravity did not pull the sphere down");

        for (var step = 0; step < 300; step += 1)
        {
            world.Step(Dt);
        }
        var settled = world.GetTransform(sphere)!.Value;
        Assert.InRange(settled.Position.Y, 0.45f, 0.6f);
        Assert.InRange(settled.Position.X, -0.05f, 0.05f);
        Assert.InRange(settled.Position.Z, -0.05f, 0.05f);
        var velocity = world.GetLinearVelocity(sphere)!.Value;
        Assert.True(MathF.Abs(velocity.Y) < 0.1f, $"sphere should be at rest, velocity.y={velocity.Y}");
        Assert.NotNull(world.GetTransform(ground));
    }

    [Fact]
    public void IdenticalWorldsProduceIdenticalTransformsAndVelocities()
    {
        static (Vec3 Position, Quat Rotation, Vec3 Velocity) Run()
        {
            using var world = new PhysicsWorld(EarthGravity);
            world.AddGround();
            var box = world.AddBox(new Vec3(0.4f, 0.3f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0.2f, 1.6f, -0.1f));
            var sphere = world.AddSphere(0.35f, PhysicsMotionType.Dynamic, new Vec3(-1.1f, 2.4f, 0.4f), restitution: 0.4f);
            Assert.True(world.SetLinearVelocity(sphere, new Vec3(0.75f, 0f, -0.3f)));
            Assert.True(world.ApplyImpulse(box, new Vec3(0.6f, 0.2f, -0.4f)));
            for (var step = 0; step < 180; step += 1)
            {
                world.Step(Dt);
            }
            var boxTransform = world.GetTransform(box)!.Value;
            var sphereVelocity = world.GetLinearVelocity(sphere)!.Value;
            var sphereTransform = world.GetTransform(sphere)!.Value;
            return (new Vec3(boxTransform.Position.X, boxTransform.Position.Y, sphereTransform.Position.Z), boxTransform.Rotation, sphereVelocity);
        }

        var first = Run();
        var second = Run();
        Assert.Equal(first.Position, second.Position);
        Assert.Equal(first.Rotation, second.Rotation);
        Assert.Equal(first.Velocity, second.Velocity);
        Assert.NotEqual(Vec3.Zero, first.Velocity);
    }

    [Fact]
    public void StackedBoxesSettleWithoutTunneling()
    {
        using var world = new PhysicsWorld(EarthGravity);
        world.AddGround();
        var lower = world.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 0.5f, 0f));
        var upper = world.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Dynamic, new Vec3(0f, 1.5f, 0f));
        for (var step = 0; step < 300; step += 1)
        {
            world.Step(Dt);
        }
        var lowerY = world.GetTransform(lower)!.Value.Position.Y;
        var upperY = world.GetTransform(upper)!.Value.Position.Y;
        Assert.InRange(lowerY, 0.42f, 0.56f);
        Assert.InRange(upperY, 1.38f, 1.68f);
        Assert.True(upperY > lowerY + 0.8f, $"upper box tunneled: lower={lowerY}, upper={upperY}");
    }

    [Fact]
    public void RaycastReturnsClosestHitAndRespectsLayerMask()
    {
        using var world = new PhysicsWorld(EarthGravity);
        var ground = world.AddGround();
        var staticBox = world.AddBox(new Vec3(1f, 1f, 1f), PhysicsMotionType.Static, new Vec3(0f, 1f, 0f));
        var dynamicSphere = world.AddSphere(0.5f, PhysicsMotionType.Dynamic, new Vec3(4f, 1f, 0f));
        world.Step(Dt);

        var stackHit = world.CastRay(new Vec3(0f, 5f, 0f), new Vec3(0f, -1f, 0f), 20f, RayLayerMask.Static);
        Assert.NotNull(stackHit);
        Assert.InRange(stackHit!.Value.Distance, 2.95f, 3.05f);
        Assert.Equal(staticBox, stackHit.Value.BodyId);

        var sphereHit = world.CastRay(new Vec3(4f, 5f, 0f), new Vec3(0f, -1f, 0f), 20f, RayLayerMask.All);
        Assert.NotNull(sphereHit);
        Assert.Equal(dynamicSphere, sphereHit!.Value.BodyId);
        Assert.InRange(sphereHit.Value.Distance, 3.2f, 3.9f);

        var groundOnly = world.CastRay(new Vec3(4f, 5f, 0f), new Vec3(0f, -1f, 0f), 20f, RayLayerMask.Static);
        Assert.NotNull(groundOnly);
        Assert.Equal(ground, groundOnly!.Value.BodyId);
        Assert.InRange(groundOnly.Value.Distance, 4.95f, 5.05f);

        Assert.Null(world.CastRay(new Vec3(20f, 5f, 20f), new Vec3(0f, -1f, 0f), 2f, RayLayerMask.All));
        Assert.Null(world.CastRay(new Vec3(0f, 5f, 0f), new Vec3(0f, 1f, 0f), 10f, RayLayerMask.All));
        Assert.Null(world.CastRay(new Vec3(0f, 5f, 0f), new Vec3(0f, -1f, 0f), 10f, RayLayerMask.None));
    }

    [Fact]
    public void KinematicBodyMovesAndCanBeRemoved()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var kinematic = world.AddBox(new Vec3(0.5f, 0.5f, 0.5f), PhysicsMotionType.Kinematic, new Vec3(8f, 3f, 0f));
        var hit = world.CastRay(new Vec3(8f, 5f, 0f), new Vec3(0f, -1f, 0f), 10f, RayLayerMask.Moving);
        Assert.NotNull(hit);
        Assert.Equal(kinematic, hit!.Value.BodyId);
        Assert.InRange(hit.Value.Distance, 1.45f, 1.55f);

        Assert.True(world.SetLinearVelocity(kinematic, new Vec3(0f, 0f, 0f)));
        Assert.True(world.TryRemoveBody(kinematic));
        Assert.Equal(0, world.BodyCount);
        Assert.False(world.TryRemoveBody(kinematic));
        Assert.Null(world.GetTransform(kinematic));
        Assert.Null(world.CastRay(new Vec3(8f, 5f, 0f), new Vec3(0f, -1f, 0f), 10f, RayLayerMask.Moving));
    }

    [Fact]
    public void ZeroGravityKeepsBodyStillUntilGravityChanges()
    {
        using var world = new PhysicsWorld(Vec3.Zero);
        var sphere = world.AddSphere(0.25f, PhysicsMotionType.Dynamic, new Vec3(0f, 3f, 0f));
        for (var step = 0; step < 30; step += 1)
        {
            world.Step(Dt);
        }
        Assert.InRange(world.GetTransform(sphere)!.Value.Position.Y, 2.99f, 3.01f);
        world.SetGravity(EarthGravity);
        for (var step = 0; step < 30; step += 1)
        {
            world.Step(Dt);
        }
        Assert.True(world.GetTransform(sphere)!.Value.Position.Y < 2.99f, "gravity change should accelerate the sphere");
    }

    [Fact]
    public void ContactEventsReportManifoldDataAndExcludeSensors()
    {
        using var world = new PhysicsWorld(EarthGravity);
        var ground = world.AddGround();
        var sphere = world.AddSphere(0.5f, PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f));
        var contacts = new List<PhysicsContactEvent>();
        for (var step = 0; step < 120; step += 1)
        {
            world.Step(Dt);
            contacts.AddRange(world.DrainContactEvents());
        }
        Assert.NotEmpty(contacts);
        var enter = Assert.Single(contacts, item => item.Kind == PhysicsContactEventKind.Enter);
        Assert.Equal(ground, enter.BodyA);
        Assert.Equal(sphere, enter.BodyB);
        Assert.InRange(enter.Normal.Y, 0.9f, 1.01f);
        Assert.InRange(enter.Point.X, -0.2f, 0.2f);
        Assert.InRange(enter.Point.Z, -0.2f, 0.2f);
        Assert.InRange(enter.Point.Y, -0.2f, 0.2f);
        Assert.True(float.IsFinite(enter.Penetration));
        Assert.Contains(contacts, item => item.Kind == PhysicsContactEventKind.Stay);
        var solved = contacts.Where(item => item.Kind == PhysicsContactEventKind.Solved).ToArray();
        Assert.NotEmpty(solved);
        Assert.True(solved.Max(item => item.LinearImpulse.Y) > 1f, "landing impulse should be reported");
        Assert.All(solved, item =>
        {
            Assert.InRange(item.Point.Y, -0.2f, 0.2f);
            Assert.InRange(item.Normal.Y, 0.9f, 1.01f);
        });
        Assert.Empty(world.DrainContactEvents());

        using var sensorWorld = new PhysicsWorld(EarthGravity);
        var trigger = sensorWorld.AddBox(new Vec3(1f, 1f, 1f), PhysicsMotionType.Static, new Vec3(0f, 3f, 0f), trigger: true);
        var falling = sensorWorld.AddSphere(0.5f, PhysicsMotionType.Dynamic, new Vec3(0f, 6f, 0f));
        var triggers = new List<PhysicsTriggerEvent>();
        for (var step = 0; step < 90; step += 1)
        {
            sensorWorld.Step(Dt);
            triggers.AddRange(sensorWorld.DrainTriggerEvents());
            Assert.Empty(sensorWorld.DrainContactEvents());
        }
        Assert.NotEmpty(triggers);
        Assert.Contains(triggers, item => item.Kind == PhysicsTriggerEventKind.Enter && item.BodyA == trigger && item.BodyB == falling);
        Assert.Contains(triggers, item => item.Kind == PhysicsTriggerEventKind.Stay && item.BodyA == trigger && item.BodyB == falling);
        Assert.Contains(triggers, item => item.Kind == PhysicsTriggerEventKind.Exit && item.BodyA == trigger && item.BodyB == falling);
        Assert.True(triggers.FindIndex(item => item.Kind == PhysicsTriggerEventKind.Stay) > triggers.FindIndex(item => item.Kind == PhysicsTriggerEventKind.Enter));
        Assert.True(triggers.FindIndex(item => item.Kind == PhysicsTriggerEventKind.Exit) > triggers.FindIndex(item => item.Kind == PhysicsTriggerEventKind.Stay));
    }

    [Fact]
    public void ConvexHullFallsOntoStaticTrimesh()
    {
        using var world = new PhysicsWorld(EarthGravity);
        var floor = world.AddTrimesh(
            [new Vec3(-5f, 0f, -5f), new Vec3(-5f, 0f, 5f), new Vec3(5f, 0f, 5f), new Vec3(5f, 0f, -5f)],
            [0, 1, 2, 0, 2, 3],
            new Vec3(0f, 0f, 0f),
            friction: 0.8f);
        var hull = world.AddConvexHull(
            [new Vec3(0.5f, 0f, 0f), new Vec3(-0.5f, 0f, 0f), new Vec3(0f, 0.5f, 0f), new Vec3(0f, -0.5f, 0f), new Vec3(0f, 0f, 0.5f), new Vec3(0f, 0f, -0.5f)],
            PhysicsMotionType.Dynamic,
            new Vec3(0f, 2f, 0f),
            friction: 0.8f);
        Assert.Equal(2, world.BodyCount);
        var contacts = new List<PhysicsContactEvent>();
        for (var step = 0; step < 180; step += 1)
        {
            world.Step(Dt);
            contacts.AddRange(world.DrainContactEvents());
        }
        var position = world.GetTransform(hull)!.Value.Position;
        Assert.InRange(position.Y, 0.2f, 0.4f);
        Assert.InRange(position.X, -0.5f, 0.5f);
        Assert.InRange(position.Z, -0.5f, 0.5f);
        Assert.Contains(contacts, item => item.Kind == PhysicsContactEventKind.Solved && item.BodyA == floor && item.BodyB == hull && item.LinearImpulse.Y > 1f);
        var castHit = world.CastRay(new Vec3(position.X, 1f, position.Z), new Vec3(0f, -1f, 0f), 2f);
        Assert.True(castHit.HasValue);
        Assert.Equal(hull, castHit.Value.BodyId);
    }

    [Fact]
    public void InvalidInputsRaiseCodedPhysicsErrors()
    {
        using var world = new PhysicsWorld(EarthGravity);
        var zeroRadius = Assert.Throws<PhysicsException>(() => world.AddSphere(0f, PhysicsMotionType.Dynamic, Vec3.Zero));
        Assert.Equal("PHY1002", zeroRadius.Code);
        var nanGravity = Assert.Throws<PhysicsException>(() => new PhysicsWorld(new Vec3(0f, float.NaN, 0f)));
        Assert.Equal("PHY1002", nanGravity.Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.Step(0f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.Step(0.5f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddBox(new Vec3(0f, 1f, 1f), PhysicsMotionType.Dynamic, Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.CastRay(Vec3.Zero, Vec3.Zero, 1f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.CastRay(Vec3.Zero, new Vec3(0f, -1f, 0f), 0f)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddConvexHull([new Vec3(0f, 0f, 0f), new Vec3(1f, 0f, 0f), new Vec3(0f, 1f, 0f)], PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f))).Code);
        var tooManyPoints = new Vec3[257];
        Array.Fill(tooManyPoints, new Vec3(0f, 1f, 0f));
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddConvexHull(tooManyPoints, PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddConvexHull([new Vec3(0.5f, 0f, 0f), new Vec3(-0.5f, 0f, 0f), new Vec3(0f, 0.5f, 0f), new Vec3(0f, float.NaN, 0f)], PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f))).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddConvexHull([new Vec3(0.5f, 0f, 0f), new Vec3(-0.5f, 0f, 0f), new Vec3(0f, 0.5f, 0f), new Vec3(0f, -0.5f, 0f)], PhysicsMotionType.Dynamic, new Vec3(0f, 2f, 0f), friction: -1f)).Code);
        Vec3[] floorVertices = [new Vec3(-1f, 0f, -1f), new Vec3(-1f, 0f, 1f), new Vec3(1f, 0f, 1f), new Vec3(1f, 0f, -1f)];
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddTrimesh([new Vec3(0f, 0f, 0f), new Vec3(1f, 0f, 0f)], [0, 1, 2], Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddTrimesh(floorVertices, [0, 1, 4], Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddTrimesh(floorVertices, [0, 1, 1], Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddTrimesh(floorVertices, [0, 1, 2, 0], Vec3.Zero)).Code);
        Assert.Equal("PHY1002", Assert.Throws<PhysicsException>(() => world.AddTrimesh(floorVertices, [0, 1, 2], Vec3.Zero, collisionLayer: 32)).Code);
        Assert.False(world.SetLinearVelocity(123456, new Vec3(1f, 0f, 0f)));
        Assert.Null(world.GetTransform(123456));

        var disposed = new PhysicsWorld(EarthGravity);
        disposed.Dispose();
        disposed.Dispose();
        Assert.True(disposed.IsDisposed);
        Assert.Throws<ObjectDisposedException>(() => disposed.Step(Dt));
        Assert.Equal(0, disposed.BodyCount);
    }
}
