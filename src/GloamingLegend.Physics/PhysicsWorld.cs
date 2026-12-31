// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Physics;

public enum PhysicsShapeKind
{
    Box = 0,
    Sphere = 1,
    Capsule = 2,
    Plane = 3,
    ConvexHull = 4,
    Trimesh = 5,
}

public enum PhysicsMotionType
{
    Static = 0,
    Dynamic = 1,
    Kinematic = 2,
}

[Flags]
public enum RayLayerMask : uint
{
    None = 0,
    Static = 1u << 0,
    Moving = 1u << 1,
    All = Static | Moving,
}

public readonly record struct Vec3(float X, float Y, float Z)
{
    public static Vec3 Zero => new(0f, 0f, 0f);
}

public readonly record struct Quat(float X, float Y, float Z, float W)
{
    public static Quat Identity => new(0f, 0f, 0f, 1f);
}

public readonly record struct PhysicsTransform(Vec3 Position, Quat Rotation);

public readonly record struct RayHit(float Distance, int BodyId);

public enum SixDofAxisMode
{
    Fixed = 0,
    Free = 1,
    Limited = 2,
}

public readonly record struct SixDofLimit(SixDofAxisMode Mode, float Min = 0f, float Max = 0f);

public enum PhysicsTriggerEventKind
{
    Enter,
    Exit,
    Stay,
}

public readonly record struct PhysicsTriggerEvent(PhysicsTriggerEventKind Kind, int BodyA, int BodyB);

public enum PhysicsContactEventKind
{
    Enter,
    Stay,
    Exit,
    Solved,
}

/// <summary>
/// Non-sensor contact lifecycle event from the most recent step. Exit events carry only body ids; other kinds include
/// manifold contact data (friction point/normal/linear impulse for Solved) and penetration depth.
/// </summary>
public readonly record struct PhysicsContactEvent(
    PhysicsContactEventKind Kind,
    int BodyA,
    int BodyB,
    Vec3 Point,
    Vec3 Normal,
    float Penetration,
    Vec3 LinearImpulse);

public sealed record PhysicsSolverSettings
{
    public int VelocitySteps { get; init; } = 10;
    public int PositionSteps { get; init; } = 2;
    public float Baumgarte { get; init; } = 0.2f;
    public float SpeculativeContactDistance { get; init; } = 0.02f;
    public float PenetrationSlop { get; init; } = 0.02f;
    public float MinVelocityForRestitution { get; init; } = 1f;
    public float TimeBeforeSleep { get; init; } = 0.5f;
    public float PointVelocitySleepThreshold { get; init; } = 0.03f;
}

public sealed class PhysicsException : Exception
{
    public PhysicsException(string code, string message) : base(message)
    {
        Code = code;
    }

    public string Code { get; }
}

/// <summary>
/// Deterministic fixed-step clock: accumulates frame time and yields whole 60 Hz steps plus an interpolation alpha.
/// Pure managed so it can be unit tested without the native Jolt library.
/// </summary>
public sealed class FixedStepClock
{
    private double _accumulator;

    public FixedStepClock(float fixedDeltaSeconds = PhysicsWorld.DefaultFixedDeltaSeconds, int maxStepsPerAdvance = 8)
    {
        if (!float.IsFinite(fixedDeltaSeconds) || fixedDeltaSeconds <= 0f || fixedDeltaSeconds > 0.25f)
        {
            throw new ArgumentOutOfRangeException(nameof(fixedDeltaSeconds), "Fixed delta must be finite and within (0, 0.25].");
        }
        if (maxStepsPerAdvance < 1 || maxStepsPerAdvance > 240)
        {
            throw new ArgumentOutOfRangeException(nameof(maxStepsPerAdvance), "Max steps per advance must be within 1..240.");
        }
        FixedDeltaSeconds = fixedDeltaSeconds;
        MaxStepsPerAdvance = maxStepsPerAdvance;
    }

    public float FixedDeltaSeconds { get; }

    public int MaxStepsPerAdvance { get; }

    /// <summary>Remaining unsimulated time expressed as a fraction of one fixed step (0..1).</summary>
    public float InterpolationAlpha => (float)Math.Clamp(_accumulator / FixedDeltaSeconds, 0d, 1d);

    public double PendingSeconds => _accumulator;

    /// <summary>Adds frame time and consumes up to <see cref="MaxStepsPerAdvance"/> fixed steps. Excess time is dropped.</summary>
    public int Advance(double frameSeconds)
    {
        if (!double.IsFinite(frameSeconds) || frameSeconds < 0d || frameSeconds > 1.0)
        {
            throw new ArgumentOutOfRangeException(nameof(frameSeconds), "Frame seconds must be finite and within [0, 1].");
        }
        _accumulator += frameSeconds;
        var steps = 0;
        while (_accumulator + 1e-12 >= FixedDeltaSeconds && steps < MaxStepsPerAdvance)
        {
            _accumulator = Math.Max(0d, _accumulator - FixedDeltaSeconds);
            steps += 1;
        }
        if (_accumulator >= FixedDeltaSeconds)
        {
            // Drop the backlog so a stalled frame can never cause a spiral of death.
            _accumulator %= FixedDeltaSeconds;
        }
        return steps;
    }

    public void Reset()
    {
        _accumulator = 0d;
    }
}

/// <summary>Managed handle for a Jolt Physics world (single-threaded, deterministic stepping).</summary>
public sealed class PhysicsWorld : IDisposable
{
    public const float DefaultFixedDeltaSeconds = 1f / 60f;
    private const int MaxShapeParams = 3;
    private const int MaxConvexHullPoints = 256;

    private IntPtr _handle;

    public PhysicsWorld(Vec3 gravity)
    {
        if (!PhysicsNative.IsAvailable)
        {
            throw new PhysicsException("PHY1000", PhysicsNative.DescribeMissing());
        }
        if (!IsFinite(gravity))
        {
            throw new PhysicsException("PHY1002", "Gravity must be finite.");
        }
        _handle = PhysicsNative.gj_world_create(gravity.X, gravity.Y, gravity.Z);
        if (_handle == IntPtr.Zero)
        {
            throw new PhysicsException("PHY1001", $"Jolt world creation failed: {PhysicsNative.LastError()}");
        }
    }

    public static bool IsNativeAvailable => PhysicsNative.IsAvailable;

    public int BodyCount => _handle == IntPtr.Zero ? 0 : checked((int)PhysicsNative.gj_world_body_count(_handle));

    public int ConstraintCount => _handle == IntPtr.Zero ? 0 : checked((int)PhysicsNative.gj_world_constraint_count(_handle));

    public bool IsDisposed => _handle == IntPtr.Zero;

    public void SetGravity(Vec3 gravity)
    {
        var handle = RequireHandle();
        if (!IsFinite(gravity))
        {
            throw new PhysicsException("PHY1002", "Gravity must be finite.");
        }
        PhysicsNative.gj_world_set_gravity(handle, gravity.X, gravity.Y, gravity.Z);
    }

    public void Step(float deltaSeconds = DefaultFixedDeltaSeconds)
    {
        var handle = RequireHandle();
        if (!float.IsFinite(deltaSeconds) || deltaSeconds <= 0f || deltaSeconds > 0.25f)
        {
            throw new PhysicsException("PHY1002", "Step delta must be finite and within (0, 0.25].");
        }
        PhysicsNative.gj_world_step(handle, deltaSeconds);
    }

        public int AddBox(Vec3 halfExtents, PhysicsMotionType motion, Vec3 position, Quat rotation = default, float friction = 0.5f, float restitution = 0f, int collisionLayer = 0, bool trigger = false)
        {
            if (!(halfExtents.X > 0f) || !(halfExtents.Y > 0f) || !(halfExtents.Z > 0f) || !IsFinite(halfExtents))
            {
                throw new PhysicsException("PHY1002", "Box half extents must be positive and finite.");
            }
            return AddBody(PhysicsShapeKind.Box, [halfExtents.X, halfExtents.Y, halfExtents.Z], motion, position, rotation, friction, restitution, collisionLayer, trigger);
        }

        public int AddSphere(float radius, PhysicsMotionType motion, Vec3 position, float friction = 0.5f, float restitution = 0f, int collisionLayer = 0, bool trigger = false)
        {
            if (!(radius > 0f) || !float.IsFinite(radius))
            {
                throw new PhysicsException("PHY1002", "Sphere radius must be positive and finite.");
            }
            return AddBody(PhysicsShapeKind.Sphere, [radius, 0f, 0f], motion, position, Quat.Identity, friction, restitution, collisionLayer, trigger);
        }

        public int AddCapsule(float radius, float cylinderHalfHeight, PhysicsMotionType motion, Vec3 position, Quat rotation = default, float friction = 0.5f, float restitution = 0f, int collisionLayer = 0, bool trigger = false)
        {
            if (!(radius > 0f) || !(cylinderHalfHeight > 0f) || !float.IsFinite(radius) || !float.IsFinite(cylinderHalfHeight))
            {
                throw new PhysicsException("PHY1002", "Capsule radius and cylinder half height must be positive and finite.");
            }
            return AddBody(PhysicsShapeKind.Capsule, [radius, cylinderHalfHeight, 0f], motion, position, rotation, friction, restitution, collisionLayer, trigger);
        }

        /// <summary>Adds an infinite static ground plane at the given height (normal +Y).</summary>
        public int AddGround(float height = 0f, int collisionLayer = 0)
        {
            if (!float.IsFinite(height))
            {
                throw new PhysicsException("PHY1002", "Ground height must be finite.");
            }
            return AddBody(PhysicsShapeKind.Plane, [0f, 0f, 0f], PhysicsMotionType.Static, new Vec3(0f, height, 0f), Quat.Identity, 0.5f, 0f, collisionLayer, false);
        }

        /// <summary>Adds a convex hull body built from 4..256 finite points in body-local space.</summary>
        public int AddConvexHull(IReadOnlyList<Vec3> points, PhysicsMotionType motion, Vec3 position, Quat rotation = default, float friction = 0.5f, float restitution = 0f, int collisionLayer = 0, bool trigger = false)
        {
            if (points is null)
            {
                throw new PhysicsException("PHY1002", "Convex hull points are required.");
            }
            if (points.Count < 4 || points.Count > MaxConvexHullPoints)
            {
                throw new PhysicsException("PHY1002", $"Convex hull requires between 4 and {MaxConvexHullPoints} points.");
            }
            var flatPoints = new float[points.Count * 3];
            for (var index = 0; index < points.Count; index++)
            {
                var point = points[index];
                if (!IsFinite(point))
                {
                    throw new PhysicsException("PHY1002", "Convex hull points must be finite.");
                }
                flatPoints[index * 3] = point.X;
                flatPoints[index * 3 + 1] = point.Y;
                flatPoints[index * 3 + 2] = point.Z;
            }
            var (handle, positionArray, rotationArray) = PrepareBody(position, rotation, friction, restitution, collisionLayer);
            var bodyId = PhysicsNative.gj_world_add_convex_hull_body(handle, flatPoints, points.Count, (int)motion, positionArray, rotationArray, friction, restitution, collisionLayer, trigger ? 1 : 0);
            return RequireCreatedBody(bodyId);
        }

        /// <summary>Adds a static triangle mesh body from indexed triangles in body-local space.</summary>
        public int AddTrimesh(IReadOnlyList<Vec3> vertices, IReadOnlyList<int> indices, Vec3 position, Quat rotation = default, float friction = 0.5f, float restitution = 0f, int collisionLayer = 0, bool trigger = false)
        {
            if (vertices is null || vertices.Count < 3)
            {
                throw new PhysicsException("PHY1002", "Trimesh requires at least 3 vertices.");
            }
            var flatVertices = new float[vertices.Count * 3];
            for (var index = 0; index < vertices.Count; index++)
            {
                var vertex = vertices[index];
                if (!IsFinite(vertex))
                {
                    throw new PhysicsException("PHY1002", "Trimesh vertices must be finite.");
                }
                flatVertices[index * 3] = vertex.X;
                flatVertices[index * 3 + 1] = vertex.Y;
                flatVertices[index * 3 + 2] = vertex.Z;
            }
            if (indices is null || indices.Count < 3 || indices.Count % 3 != 0)
            {
                throw new PhysicsException("PHY1002", "Trimesh indices must contain a positive multiple of 3 entries.");
            }
            for (var triangle = 0; triangle < indices.Count; triangle += 3)
            {
                var i0 = indices[triangle];
                var i1 = indices[triangle + 1];
                var i2 = indices[triangle + 2];
                if (i0 < 0 || i0 >= vertices.Count || i1 < 0 || i1 >= vertices.Count || i2 < 0 || i2 >= vertices.Count)
                {
                    throw new PhysicsException("PHY1002", "Trimesh index out of range.");
                }
                if (i0 == i1 || i1 == i2 || i0 == i2)
                {
                    throw new PhysicsException("PHY1002", "Trimesh triangle indices must be distinct.");
                }
            }
            var flatIndices = new int[indices.Count];
            for (var index = 0; index < indices.Count; index++)
            {
                flatIndices[index] = indices[index];
            }
            var (handle, positionArray, rotationArray) = PrepareBody(position, rotation, friction, restitution, collisionLayer);
            var bodyId = PhysicsNative.gj_world_add_mesh_body(handle, flatVertices, vertices.Count, flatIndices, flatIndices.Length, (int)PhysicsMotionType.Static, positionArray, rotationArray, friction, restitution, collisionLayer, trigger ? 1 : 0);
            return RequireCreatedBody(bodyId);
        }

        /// <summary>
        /// Returns and clears trigger enter/stay/exit events recorded during the most recent Step. Only contacts involving a
        /// sensor (trigger) body are reported; BodyA/BodyB are sorted and are raw body ids.
        /// </summary>
        public IReadOnlyList<PhysicsTriggerEvent> DrainTriggerEvents(int maxEvents = 256)
        {
            var handle = RequireHandle();
            if (maxEvents <= 0)
            {
                return [];
            }
            var types = new int[maxEvents];
            var bodyA = new int[maxEvents];
            var bodyB = new int[maxEvents];
            var count = PhysicsNative.gj_world_get_trigger_events(handle, types, bodyA, bodyB, maxEvents);
            var result = new List<PhysicsTriggerEvent>(count);
            for (var index = 0; index < count; index++)
            {
                var kind = types[index] switch
                {
                    0 => PhysicsTriggerEventKind.Enter,
                    2 => PhysicsTriggerEventKind.Stay,
                    _ => PhysicsTriggerEventKind.Exit,
                };
                result.Add(new PhysicsTriggerEvent(kind, bodyA[index], bodyB[index]));
            }
            return result;
        }

        /// <summary>
        /// Returns and clears non-sensor contact events recorded during the most recent Step. Enter/Stay/Solved events carry
        /// manifold contact points, normals, penetration depths and solver impulses; Exit events carry only body ids.
        /// </summary>
        public IReadOnlyList<PhysicsContactEvent> DrainContactEvents(int maxEvents = 256)
        {
            var handle = RequireHandle();
            if (maxEvents <= 0)
            {
                return [];
            }
            var types = new int[maxEvents];
            var bodyA = new int[maxEvents];
            var bodyB = new int[maxEvents];
            var points = new float[maxEvents * 3];
            var normals = new float[maxEvents * 3];
            var penetrations = new float[maxEvents];
            var impulses = new float[maxEvents * 3];
            var count = PhysicsNative.gj_world_get_contact_events(handle, types, bodyA, bodyB, points, normals, penetrations, impulses, maxEvents);
            var result = new List<PhysicsContactEvent>(count);
            for (var index = 0; index < count; index++)
            {
                var kind = types[index] switch
                {
                    0 => PhysicsContactEventKind.Enter,
                    1 => PhysicsContactEventKind.Stay,
                    2 => PhysicsContactEventKind.Exit,
                    _ => PhysicsContactEventKind.Solved,
                };
                var pointOffset = index * 3;
                result.Add(new PhysicsContactEvent(
                    kind,
                    bodyA[index],
                    bodyB[index],
                    new Vec3(points[pointOffset], points[pointOffset + 1], points[pointOffset + 2]),
                    new Vec3(normals[pointOffset], normals[pointOffset + 1], normals[pointOffset + 2]),
                    penetrations[index],
                    new Vec3(impulses[pointOffset], impulses[pointOffset + 1], impulses[pointOffset + 2])));
            }
            return result;
        }

        /// <summary>Applies Jolt solver and sleep thresholds (iteration counts, Baumgarte, speculative contact distance, penetration slop, restitution threshold, sleep timing).</summary>
        public void SetSolverSettings(PhysicsSolverSettings settings)
        {
            var handle = RequireHandle();
            if (settings is null)
            {
                throw new PhysicsException("PHY1002", "Solver settings are required.");
            }
            if (settings.VelocitySteps < 1 || settings.VelocitySteps > 64 || settings.PositionSteps < 0 || settings.PositionSteps > 32)
            {
                throw new PhysicsException("PHY1002", "Solver steps must satisfy 1 <= velocitySteps <= 64 and 0 <= positionSteps <= 32.");
            }
            if (!float.IsFinite(settings.Baumgarte) || settings.Baumgarte < 0f || settings.Baumgarte > 1f
                || !float.IsFinite(settings.SpeculativeContactDistance) || settings.SpeculativeContactDistance < 0f || settings.SpeculativeContactDistance > 1f
                || !float.IsFinite(settings.PenetrationSlop) || settings.PenetrationSlop < 0f || settings.PenetrationSlop > 1f
                || !float.IsFinite(settings.MinVelocityForRestitution) || settings.MinVelocityForRestitution < 0f || settings.MinVelocityForRestitution > 100f
                || !float.IsFinite(settings.TimeBeforeSleep) || settings.TimeBeforeSleep < 0f || settings.TimeBeforeSleep > 60f
                || !float.IsFinite(settings.PointVelocitySleepThreshold) || settings.PointVelocitySleepThreshold < 0f || settings.PointVelocitySleepThreshold > 10f)
            {
                throw new PhysicsException("PHY1002", "Solver parameter out of range.");
            }
            if (PhysicsNative.gj_world_set_solver_settings(
                handle,
                settings.VelocitySteps,
                settings.PositionSteps,
                settings.Baumgarte,
                settings.SpeculativeContactDistance,
                settings.PenetrationSlop,
                settings.MinVelocityForRestitution,
                settings.TimeBeforeSleep,
                settings.PointVelocitySleepThreshold) != 1)
            {
                throw new PhysicsException("PHY1001", $"Jolt solver settings update failed: {PhysicsNative.LastError()}");
            }
        }

        /// <summary>Resets the 32x32 collision layer matrix so every pair collides (default).</summary>
        public void ResetCollisionGroups()
        {
            var handle = RequireHandle();
            if (PhysicsNative.gj_world_reset_collision_groups(handle) != 1)
            {
                throw new PhysicsException("PHY1001", $"Jolt collision group reset failed: {PhysicsNative.LastError()}");
            }
        }

        /// <summary>
        /// Allows or disables collisions between two collision layers (0..31). Both layers must allow each other for a pair to collide.
        /// </summary>
        public void SetCollisionGroup(int layerA, int layerB, bool collide)
        {
            var handle = RequireHandle();
            if (layerA < 0 || layerA > 31 || layerB < 0 || layerB > 31)
            {
                throw new PhysicsException("PHY1002", "Collision layers must be within 0..31.");
            }
            if (PhysicsNative.gj_world_set_collision_group(handle, layerA, layerB, collide ? 1 : 0) != 1)
            {
                throw new PhysicsException("PHY1001", $"Jolt collision group update failed: {PhysicsNative.LastError()}");
            }
        }

        private int AddBody(PhysicsShapeKind shape, float[] shapeParams, PhysicsMotionType motion, Vec3 position, Quat rotation, float friction, float restitution, int collisionLayer, bool trigger)
        {
            var (handle, positionArray, rotationArray) = PrepareBody(position, rotation, friction, restitution, collisionLayer);
            var padded = new float[MaxShapeParams];
            Array.Copy(shapeParams, padded, Math.Min(shapeParams.Length, MaxShapeParams));
            var bodyId = PhysicsNative.gj_world_add_body(handle, (int)shape, padded, (int)motion, positionArray, rotationArray, friction, restitution, collisionLayer, trigger ? 1 : 0);
            return RequireCreatedBody(bodyId);
        }

        private (IntPtr Handle, float[] Position, float[] Rotation) PrepareBody(Vec3 position, Quat rotation, float friction, float restitution, int collisionLayer)
        {
            var handle = RequireHandle();
            if (!IsFinite(position))
            {
                throw new PhysicsException("PHY1002", "Body position must be finite.");
            }
            if (!float.IsFinite(friction) || friction < 0f || !float.IsFinite(restitution) || restitution < 0f || restitution > 1f)
            {
                throw new PhysicsException("PHY1002", "Friction must be >= 0 and restitution within [0, 1].");
            }
            if (collisionLayer < 0 || collisionLayer > 31)
            {
                throw new PhysicsException("PHY1002", "Collision layer must be within 0..31.");
            }
            if (!IsFinite(rotation))
            {
                throw new PhysicsException("PHY1002", "Body rotation must be finite.");
            }
            float[] rotationArray = IsIdentity(rotation) ? [0f, 0f, 0f, 1f] : [rotation.X, rotation.Y, rotation.Z, rotation.W];
            return (handle, [position.X, position.Y, position.Z], rotationArray);
        }

        private static int RequireCreatedBody(int bodyId)
        {
            if (bodyId < 0)
            {
                throw new PhysicsException("PHY1001", $"Jolt body creation failed: {PhysicsNative.LastError()}");
            }
            return bodyId;
        }

        /// <summary>
        /// Creates a 6DOF constraint between two bodies using one shared world-space frame (X/Y axes, Z = X cross Y).
        /// Axis order is [translation X, Y, Z, rotation X, Y, Z]; fixed = locked at 0, free = unconstrained, limited = [Min, Max].
        /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
        /// </summary>
        public int AddSixDofConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 axisX, Vec3 axisY, IReadOnlyList<SixDofLimit> linearLimits, IReadOnlyList<SixDofLimit> angularLimits)
            => AddSixDofConstraint(bodyA, bodyB, worldPointA, worldPointB, axisX, axisY, linearLimits, angularLimits, axisX, axisY, 0f, 0f);

        /// <summary>
        /// Creates a 6DOF constraint with independent body A / body B world-space frames (X/Y axes, Z = X cross Y) and optional
        /// soft translation limits (frequency/damping, both 0 for hard limits).
        /// </summary>
        public int AddSixDofConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 axisX, Vec3 axisY, IReadOnlyList<SixDofLimit> linearLimits, IReadOnlyList<SixDofLimit> angularLimits, Vec3 axisX2, Vec3 axisY2, float springFrequency, float springDamping)
        {
            var handle = RequireHandle();
            if (bodyA == bodyB)
            {
                throw new PhysicsException("PHY1002", "SixDOF constraint requires two different bodies.");
            }
            if (!IsFinite(worldPointA) || !IsFinite(worldPointB) || !IsFinite(axisX) || !IsFinite(axisY) || !IsFinite(axisX2) || !IsFinite(axisY2))
            {
                throw new PhysicsException("PHY1002", "Constraint world points and frame axes must be finite.");
            }
            if (!IsValidFrame(axisX, axisY) || !IsValidFrame(axisX2, axisY2))
            {
                throw new PhysicsException("PHY1002", "SixDOF frame axes must be non-zero and non-collinear.");
            }
            if ((springFrequency != 0f || springDamping != 0f) && (!float.IsFinite(springFrequency) || springFrequency <= 0f || springFrequency > 100f || !float.IsFinite(springDamping) || springDamping < 0f || springDamping > 10f))
            {
                throw new PhysicsException("PHY1002", "SixDOF translation spring requires 0 < springFrequency <= 100 and 0 <= springDamping <= 10.");
            }
            if (linearLimits is null || angularLimits is null || linearLimits.Count != 3 || angularLimits.Count != 3)
            {
                throw new PhysicsException("PHY1002", "SixDOF constraint requires three linear limits and three angular limits.");
            }
            var modes = new int[6];
            var minLimits = new float[6];
            var maxLimits = new float[6];
            for (var index = 0; index < 6; index++)
            {
                var limit = index < 3 ? linearLimits[index] : angularLimits[index - 3];
                if (!Enum.IsDefined(limit.Mode))
                {
                    throw new PhysicsException("PHY1002", "SixDOF axis mode must be Fixed, Free or Limited.");
                }
                modes[index] = (int)limit.Mode;
                if (limit.Mode != SixDofAxisMode.Limited)
                {
                    continue;
                }
                if (!float.IsFinite(limit.Min) || !float.IsFinite(limit.Max) || limit.Min > limit.Max)
                {
                    throw new PhysicsException("PHY1002", "SixDOF limited axes require finite Min <= Max.");
                }
                if (index >= 3 && (limit.Min < -MathF.PI - 1e-4f || limit.Max > MathF.PI + 1e-4f))
                {
                    throw new PhysicsException("PHY1002", "SixDOF angular limits must be within [-pi, pi].");
                }
                minLimits[index] = limit.Min;
                maxLimits[index] = limit.Max;
            }
            var constraintId = PhysicsNative.gj_world_add_six_dof_constraint(
                handle,
                bodyA,
                bodyB,
                [worldPointA.X, worldPointA.Y, worldPointA.Z],
                [worldPointB.X, worldPointB.Y, worldPointB.Z],
                [axisX.X, axisX.Y, axisX.Z],
                [axisY.X, axisY.Y, axisY.Z],
                [axisX2.X, axisX2.Y, axisX2.Z],
                [axisY2.X, axisY2.Y, axisY2.Z],
                modes,
                minLimits,
                maxLimits,
                springFrequency,
                springDamping);
            if (constraintId < 1)
            {
                throw new PhysicsException("PHY1001", $"Jolt constraint creation failed: {PhysicsNative.LastError()}");
            }
            return constraintId;
        }

        public bool TryRemoveBody(int bodyId)
    {
        var handle = RequireHandle();
        return PhysicsNative.gj_world_remove_body(handle, bodyId) == 1;
    }

    public bool SetLinearVelocity(int bodyId, Vec3 velocity)
    {
        var handle = RequireHandle();
        if (!IsFinite(velocity))
        {
            throw new PhysicsException("PHY1002", "Velocity must be finite.");
        }
        return PhysicsNative.gj_world_set_linear_velocity(handle, bodyId, velocity.X, velocity.Y, velocity.Z) == 1;
    }

    public bool ApplyImpulse(int bodyId, Vec3 impulse)
    {
        var handle = RequireHandle();
        if (!IsFinite(impulse))
        {
            throw new PhysicsException("PHY1002", "Impulse must be finite.");
        }
        return PhysicsNative.gj_world_apply_impulse(handle, bodyId, impulse.X, impulse.Y, impulse.Z) == 1;
    }

        public bool SetAngularVelocity(int bodyId, Vec3 angularVelocity)
        {
            var handle = RequireHandle();
            if (!IsFinite(angularVelocity))
            {
                throw new PhysicsException("PHY1002", "Angular velocity must be finite.");
            }
            return PhysicsNative.gj_world_set_angular_velocity(handle, bodyId, angularVelocity.X, angularVelocity.Y, angularVelocity.Z) == 1;
        }

        public bool ApplyTorque(int bodyId, Vec3 torque)
        {
            var handle = RequireHandle();
            if (!IsFinite(torque))
            {
                throw new PhysicsException("PHY1002", "Torque must be finite.");
            }
            return PhysicsNative.gj_world_apply_torque(handle, bodyId, torque.X, torque.Y, torque.Z) == 1;
        }

        public bool SetDamping(int bodyId, float linearDamping, float angularDamping)
        {
            var handle = RequireHandle();
            if (!float.IsFinite(linearDamping) || !float.IsFinite(angularDamping) || linearDamping < 0f || angularDamping < 0f || linearDamping > 100f || angularDamping > 100f)
            {
                throw new PhysicsException("PHY1002", "Damping must be within 0 and 100.");
            }
            return PhysicsNative.gj_world_set_body_damping(handle, bodyId, linearDamping, angularDamping) == 1;
        }

        public PhysicsTransform? GetTransform(int bodyId)
    {
        var handle = RequireHandle();
        var position = new float[3];
        var rotation = new float[4];
        if (PhysicsNative.gj_world_get_transform(handle, bodyId, position, rotation) != 1)
        {
            return null;
        }
        return new PhysicsTransform(new Vec3(position[0], position[1], position[2]), new Quat(rotation[0], rotation[1], rotation[2], rotation[3]));
    }

    public Vec3? GetLinearVelocity(int bodyId)
    {
        var handle = RequireHandle();
        var velocity = new float[3];
        if (PhysicsNative.gj_world_get_linear_velocity(handle, bodyId, velocity) != 1)
        {
            return null;
        }
        return new Vec3(velocity[0], velocity[1], velocity[2]);
    }

    public bool IsActive(int bodyId)
    {
        var handle = RequireHandle();
        return PhysicsNative.gj_world_is_active(handle, bodyId) == 1;
    }

    public bool MoveKinematic(int bodyId, Vec3 position, Quat rotation)
    {
        var handle = RequireHandle();
        if (!IsFinite(position) || !IsFinite(rotation))
        {
            throw new PhysicsException("PHY1002", "Kinematic target must be finite.");
        }
        return PhysicsNative.gj_world_move_kinematic(handle, bodyId, [position.X, position.Y, position.Z], [rotation.X, rotation.Y, rotation.Z, rotation.W]) == 1;
    }

    /// <summary>
    /// Connects two bodies with a world-space distance constraint (rope): their world points are kept within [minDistance, maxDistance].
    /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
    /// </summary>
    public int AddDistanceConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, float minDistance, float maxDistance)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Distance constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB))
        {
            throw new PhysicsException("PHY1002", "Constraint world points must be finite.");
        }
        if (!float.IsFinite(minDistance) || !float.IsFinite(maxDistance) || minDistance < 0f || maxDistance < minDistance)
        {
            throw new PhysicsException("PHY1002", "Distance limits must satisfy 0 <= min <= max.");
        }
        var constraintId = PhysicsNative.gj_world_add_distance_constraint(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], minDistance, maxDistance);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

        /// <summary>
        /// Distance constraint whose min/max limits are softened by a frequency-and-damping spring (Jolt mLimitsSpringSettings).
        /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
        /// </summary>
        public int AddDistanceConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, float minDistance, float maxDistance, float springFrequency, float springDamping)
        {
            var handle = RequireHandle();
            if (bodyA == bodyB)
            {
                throw new PhysicsException("PHY1002", "Distance constraint requires two different bodies.");
            }
            if (!IsFinite(worldPointA) || !IsFinite(worldPointB))
            {
                throw new PhysicsException("PHY1002", "Constraint world points must be finite.");
            }
            if (!float.IsFinite(minDistance) || !float.IsFinite(maxDistance) || minDistance < 0f || maxDistance < minDistance)
            {
                throw new PhysicsException("PHY1002", "Distance limits must satisfy 0 <= min <= max.");
            }
            if (!float.IsFinite(springFrequency) || springFrequency <= 0f || springFrequency > 100f || !float.IsFinite(springDamping) || springDamping < 0f || springDamping > 10f)
            {
                throw new PhysicsException("PHY1002", "Distance spring requires 0 < springFrequency <= 100 and 0 <= springDamping <= 10.");
            }
            var constraintId = PhysicsNative.gj_world_add_distance_constraint_spring(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], minDistance, maxDistance, springFrequency, springDamping);
            if (constraintId < 1)
            {
                throw new PhysicsException("PHY1001", $"Jolt constraint creation failed: {PhysicsNative.LastError()}");
            }
            return constraintId;
        }

        /// <summary>
        /// Pins a world point of body A to a world point of body B (ball joint / point constraint, 3 degrees of freedom removed).
    /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
    /// </summary>
    public int AddPointConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Point constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB))
        {
            throw new PhysicsException("PHY1002", "Constraint world points must be finite.");
        }
        var constraintId = PhysicsNative.gj_world_add_point_constraint(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z]);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt point constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

    /// <summary>
    /// Hinges two bodies around a world-space axis through worldPointA/worldPointB (full rotation, no angle limits).
    /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
    /// </summary>
    public int AddHingeConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 worldAxis)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Hinge constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB) || !IsFinite(worldAxis))
        {
            throw new PhysicsException("PHY1002", "Hinge points and axis must be finite.");
        }
        var lengthSq = worldAxis.X * worldAxis.X + worldAxis.Y * worldAxis.Y + worldAxis.Z * worldAxis.Z;
        if (!(lengthSq > 1e-12f))
        {
            throw new PhysicsException("PHY1002", "Hinge axis must be non-zero.");
        }
        var constraintId = PhysicsNative.gj_world_add_hinge_constraint(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], [worldAxis.X, worldAxis.Y, worldAxis.Z]);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt hinge constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

    /// <summary>
    /// Constrains two bodies to slide along a world-space axis (prismatic joint, unlimited range, rotation locked).
    /// Returns a 1-based constraint id; the constraint is automatically dropped if either body is removed.
    /// </summary>
    public int AddSliderConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 worldAxis)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Slider constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB) || !IsFinite(worldAxis))
        {
            throw new PhysicsException("PHY1002", "Slider points and axis must be finite.");
        }
        var lengthSq = worldAxis.X * worldAxis.X + worldAxis.Y * worldAxis.Y + worldAxis.Z * worldAxis.Z;
        if (!(lengthSq > 1e-12f))
        {
            throw new PhysicsException("PHY1002", "Slider axis must be non-zero.");
        }
        var constraintId = PhysicsNative.gj_world_add_slider_constraint(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], [worldAxis.X, worldAxis.Y, worldAxis.Z]);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt slider constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

    /// <summary>
    /// Hinges two bodies around a world-space axis with angular limits in radians (Jolt requires -pi &lt;= minAngle &lt;= 0 &lt;= maxAngle &lt;= pi).
    /// </summary>
    public int AddHingeConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 worldAxis, float minAngle, float maxAngle)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Hinge constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB) || !IsFinite(worldAxis))
        {
            throw new PhysicsException("PHY1002", "Hinge points and axis must be finite.");
        }
        var lengthSq = worldAxis.X * worldAxis.X + worldAxis.Y * worldAxis.Y + worldAxis.Z * worldAxis.Z;
        if (!(lengthSq > 1e-12f))
        {
            throw new PhysicsException("PHY1002", "Hinge axis must be non-zero.");
        }
        if (!float.IsFinite(minAngle) || !float.IsFinite(maxAngle) || minAngle < -MathF.PI - 1e-4f || maxAngle > MathF.PI + 1e-4f || minAngle > 0f || maxAngle < 0f || minAngle > maxAngle)
        {
            throw new PhysicsException("PHY1002", "Hinge limits must satisfy -pi <= min <= 0 <= max <= pi.");
        }
        var constraintId = PhysicsNative.gj_world_add_hinge_constraint_limited(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], [worldAxis.X, worldAxis.Y, worldAxis.Z], minAngle, maxAngle);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt limited hinge constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

    /// <summary>
    /// Constrains two bodies to slide along a world-space axis with travel limits (Jolt requires minLimit &lt;= 0 &lt;= maxLimit).
    /// </summary>
    public int AddSliderConstraint(int bodyA, int bodyB, Vec3 worldPointA, Vec3 worldPointB, Vec3 worldAxis, float minLimit, float maxLimit)
    {
        var handle = RequireHandle();
        if (bodyA == bodyB)
        {
            throw new PhysicsException("PHY1002", "Slider constraint requires two different bodies.");
        }
        if (!IsFinite(worldPointA) || !IsFinite(worldPointB) || !IsFinite(worldAxis))
        {
            throw new PhysicsException("PHY1002", "Slider points and axis must be finite.");
        }
        var lengthSq = worldAxis.X * worldAxis.X + worldAxis.Y * worldAxis.Y + worldAxis.Z * worldAxis.Z;
        if (!(lengthSq > 1e-12f))
        {
            throw new PhysicsException("PHY1002", "Slider axis must be non-zero.");
        }
        if (!float.IsFinite(minLimit) || !float.IsFinite(maxLimit) || minLimit > 0f || maxLimit < 0f || minLimit > maxLimit)
        {
            throw new PhysicsException("PHY1002", "Slider limits must satisfy min <= 0 <= max.");
        }
        var constraintId = PhysicsNative.gj_world_add_slider_constraint_limited(handle, bodyA, bodyB, [worldPointA.X, worldPointA.Y, worldPointA.Z], [worldPointB.X, worldPointB.Y, worldPointB.Z], [worldAxis.X, worldAxis.Y, worldAxis.Z], minLimit, maxLimit);
        if (constraintId < 1)
        {
            throw new PhysicsException("PHY1001", $"Jolt limited slider constraint creation failed: {PhysicsNative.LastError()}");
        }
        return constraintId;
    }

    public bool TryRemoveConstraint(int constraintId)
    {
        var handle = RequireHandle();
        return PhysicsNative.gj_world_remove_constraint(handle, constraintId) == 1;
    }

    public RayHit? CastRay(Vec3 origin, Vec3 direction, float maxDistance, RayLayerMask layers = RayLayerMask.All)
    {
        var handle = RequireHandle();
        if (!IsFinite(origin) || !IsFinite(direction))
        {
            throw new PhysicsException("PHY1002", "Ray origin and direction must be finite.");
        }
        if (!float.IsFinite(maxDistance) || maxDistance <= 0f)
        {
            throw new PhysicsException("PHY1002", "Ray max distance must be positive and finite.");
        }
        if (direction.X == 0f && direction.Y == 0f && direction.Z == 0f)
        {
            throw new PhysicsException("PHY1002", "Ray direction must be non-zero.");
        }
        if (layers == RayLayerMask.None)
        {
            return null;
        }
            var hit = PhysicsNative.gj_world_cast_ray(handle, [origin.X, origin.Y, origin.Z], [direction.X, direction.Y, direction.Z], maxDistance, (uint)layers, out var distance, out var bodyId);
            return hit == 1 ? new RayHit(distance, bodyId) : null;
        }

        /// <summary>
        /// Casts a ray against bodies whose collisionLayer bit (0..31) is set in collisionLayerMask, regardless of motion type.
        /// </summary>
        public RayHit? CastRay(Vec3 origin, Vec3 direction, float maxDistance, uint collisionLayerMask)
        {
            var handle = RequireHandle();
            if (!IsFinite(origin) || !IsFinite(direction))
            {
                throw new PhysicsException("PHY1002", "Ray origin and direction must be finite.");
            }
            if (!float.IsFinite(maxDistance) || maxDistance <= 0f)
            {
                throw new PhysicsException("PHY1002", "Ray max distance must be positive and finite.");
            }
            if (direction.X == 0f && direction.Y == 0f && direction.Z == 0f)
            {
                throw new PhysicsException("PHY1002", "Ray direction must be non-zero.");
            }
            if (collisionLayerMask == 0u)
            {
                return null;
            }
            var hit = PhysicsNative.gj_world_cast_ray_layers(handle, [origin.X, origin.Y, origin.Z], [direction.X, direction.Y, direction.Z], maxDistance, collisionLayerMask, out var distance, out var bodyId);
            return hit == 1 ? new RayHit(distance, bodyId) : null;
        }

        public void Dispose()
    {
        if (_handle != IntPtr.Zero)
        {
            PhysicsNative.gj_world_destroy(_handle);
            _handle = IntPtr.Zero;
        }
    }

    private IntPtr RequireHandle()
    {
        if (_handle == IntPtr.Zero)
        {
            throw new ObjectDisposedException(nameof(PhysicsWorld));
        }
        return _handle;
    }

    private static bool IsIdentity(Quat value) => value == default || value == Quat.Identity;

        private static bool IsFinite(Vec3 value) => float.IsFinite(value.X) && float.IsFinite(value.Y) && float.IsFinite(value.Z);

        private static bool IsValidFrame(Vec3 axisX, Vec3 axisY)
        {
            var xLengthSquared = axisX.X * axisX.X + axisX.Y * axisX.Y + axisX.Z * axisX.Z;
            var yLengthSquared = axisY.X * axisY.X + axisY.Y * axisY.Y + axisY.Z * axisY.Z;
            var crossX = axisX.Y * axisY.Z - axisX.Z * axisY.Y;
            var crossY = axisX.Z * axisY.X - axisX.X * axisY.Z;
            var crossZ = axisX.X * axisY.Y - axisX.Y * axisY.X;
            return xLengthSquared >= 1e-12f && yLengthSquared >= 1e-12f && crossX * crossX + crossY * crossY + crossZ * crossZ >= 1e-12f;
        }

    private static bool IsFinite(Quat value) => float.IsFinite(value.X) && float.IsFinite(value.Y) && float.IsFinite(value.Z) && float.IsFinite(value.W);
}
