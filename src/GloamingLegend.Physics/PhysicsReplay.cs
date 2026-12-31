// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace GloamingLegend.Physics;

public enum ReplayCommandKind
{
    SetVelocity,
    ApplyImpulse,
    SetAngularVelocity,
    ApplyTorque,
    MoveKinematic,
    SetGravity,
    RemoveBody,
    AddDistanceConstraint,
    AddPointConstraint,
    AddHingeConstraint,
    AddSliderConstraint,
    AddSixDofConstraint,
}

public sealed record ReplayBody(
    PhysicsShapeKind Shape,
    PhysicsMotionType Motion,
    IReadOnlyList<float> Parameters,
    Vec3 Position,
    Quat Rotation,
    float Friction = 0.5f,
    float Restitution = 0f,
    float LinearDamping = 0.05f,
    float AngularDamping = 0.05f,
    int CollisionLayer = 0,
    bool Trigger = false,
    IReadOnlyList<float>? Points = null,
    IReadOnlyList<float>? Vertices = null,
    IReadOnlyList<int>? Indices = null);

public sealed record ReplayCommand(
    int Step,
    ReplayCommandKind Kind,
    int BodyIndex,
    Vec3 Value,
    Quat Rotation = default,
    int SecondBodyIndex = -1,
    Vec3 SecondPoint = default,
    float MinDistance = 0f,
    float MaxDistance = 0f,
    Vec3 Axis = default,
    float LimitMin = float.NaN,
    float LimitMax = float.NaN,
    float SpringFrequency = 0f,
    float SpringDamping = 0f,
    Vec3 AxisX = default,
    Vec3 AxisY = default,
    SixDofLimit[]? LinearLimits = null,
    SixDofLimit[]? AngularLimits = null,
    Vec3 AxisX2 = default,
    Vec3 AxisY2 = default);

public sealed class ReplayDefinition
{
    public const int CurrentVersion = 1;
    public const int MaxSteps = 100_000;

    public int Version { get; set; } = CurrentVersion;

    public float FixedDeltaSeconds { get; set; } = PhysicsWorld.DefaultFixedDeltaSeconds;

    public int Steps { get; set; }

        public Vec3 Gravity { get; set; } = new(0f, -9.81f, 0f);

    /// <summary>Optional symmetric 32x32 collision matrix; entry [a] bit b set means layers a and b may collide. Null means all pairs collide.</summary>
    public long[]? CollisionMatrix { get; set; }

    /// <summary>Optional Jolt solver/sleep settings; null keeps Jolt defaults.</summary>
    public PhysicsSolverSettings? Solver { get; set; }

    public List<ReplayBody> Bodies { get; } = [];

    public List<ReplayCommand> Commands { get; } = [];
}

public sealed record ReplayBodyState(int Index, Vec3 Position, Quat Rotation, Vec3 LinearVelocity, bool Active, bool Removed);

public sealed record ReplayTriggerEvent(int Step, int BodyA, int BodyB, PhysicsTriggerEventKind Kind);

public sealed record ReplayContactEvent(
    int Step,
    PhysicsContactEventKind Kind,
    int BodyA,
    int BodyB,
    Vec3 Point,
    Vec3 Normal,
    float Penetration,
    Vec3 LinearImpulse);

public sealed class ReplayResult
{
    public int Steps { get; init; }

    public int CommandsApplied { get; init; }

    public bool Deterministic { get; init; }

    public string StateHash { get; init; } = string.Empty;

    public IReadOnlyList<ReplayBodyState> FinalBodies { get; init; } = [];

    public IReadOnlyList<ReplayTriggerEvent> TriggerEvents { get; init; } = [];

    public IReadOnlyList<ReplayContactEvent> ContactEvents { get; init; } = [];
}

/// <summary>Runs a deterministic fixed-step Jolt replay twice and compares the resulting state hashes.</summary>
public static class ReplayRunner
{
    public static ReplayResult RunVerified(ReplayDefinition definition)
    {
        var first = Run(definition);
        var second = Run(definition);
        if (!string.Equals(first.StateHash, second.StateHash, StringComparison.Ordinal))
        {
            throw new PhysicsException("PHY2001", $"Replay is not deterministic: {first.StateHash} != {second.StateHash}.");
        }
        if (!first.TriggerEvents.SequenceEqual(second.TriggerEvents))
        {
            throw new PhysicsException("PHY2001", "Replay trigger events are not deterministic.");
        }
        if (!first.ContactEvents.SequenceEqual(second.ContactEvents))
        {
            throw new PhysicsException("PHY2001", "Replay contact events are not deterministic.");
        }
        return new ReplayResult
        {
            Steps = first.Steps,
            CommandsApplied = first.CommandsApplied,
            Deterministic = true,
            StateHash = first.StateHash,
            FinalBodies = first.FinalBodies,
            TriggerEvents = first.TriggerEvents,
            ContactEvents = first.ContactEvents,
        };
    }

    public static ReplayResult Run(ReplayDefinition definition)
    {
        Validate(definition);
        using var world = new PhysicsWorld(definition.Gravity);
        if (definition.Solver is { } solver)
        {
            world.SetSolverSettings(solver);
        }
        ApplyCollisionMatrix(world, definition.CollisionMatrix);
        var bodyIds = new List<int>(definition.Bodies.Count);
        var bodyIndexById = new Dictionary<int, int>(definition.Bodies.Count);
        var triggerEvents = new List<ReplayTriggerEvent>();
        var contactEvents = new List<ReplayContactEvent>();
        var removed = new bool[definition.Bodies.Count];
        var states = new ReplayBodyState[definition.Bodies.Count];
        try
        {
            for (var index = 0; index < definition.Bodies.Count; index += 1)
            {
                var body = definition.Bodies[index];
                var bodyId = AddBody(world, body);
                bodyIds.Add(bodyId);
                bodyIndexById[bodyId] = index;
                states[index] = ReadState(world, bodyId, index)!;
            }

            var commands = definition.Commands
                .GroupBy(command => command.Step)
                .ToDictionary(group => group.Key, group => group.ToArray());
            var applied = 0;
            for (var step = 0; step < definition.Steps; step += 1)
            {
                if (commands.TryGetValue(step, out var due))
                {
                    foreach (var command in due)
                    {
                        Apply(world, bodyIds, removed, states, command);
                        applied += 1;
                    }
                }
                world.Step(definition.FixedDeltaSeconds);
                foreach (var triggerEvent in world.DrainTriggerEvents())
                {
                    if (bodyIndexById.TryGetValue(triggerEvent.BodyA, out var indexA) && bodyIndexById.TryGetValue(triggerEvent.BodyB, out var indexB))
                    {
                        triggerEvents.Add(new ReplayTriggerEvent(step, indexA, indexB, triggerEvent.Kind));
                    }
                }
                foreach (var contactEvent in world.DrainContactEvents())
                {
                    if (bodyIndexById.TryGetValue(contactEvent.BodyA, out var indexA) && bodyIndexById.TryGetValue(contactEvent.BodyB, out var indexB))
                    {
                        contactEvents.Add(new ReplayContactEvent(step, contactEvent.Kind, indexA, indexB, contactEvent.Point, contactEvent.Normal, contactEvent.Penetration, contactEvent.LinearImpulse));
                    }
                }
                for (var index = 0; index < bodyIds.Count; index += 1)
                {
                    if (!removed[index] && states[index] is not null)
                    {
                        states[index] = ReadState(world, bodyIds[index], index)!;
                    }
                }
            }
            return new ReplayResult
            {
                Steps = definition.Steps,
                CommandsApplied = applied,
                Deterministic = false,
                StateHash = ComputeStateHash(definition, bodyIds.Count, states),
                FinalBodies = states!,
                TriggerEvents = triggerEvents,
                ContactEvents = contactEvents,
            };
        }
        catch (PhysicsException)
        {
            throw;
        }
        catch (Exception exception) when (exception is not ObjectDisposedException)
        {
            throw new PhysicsException("PHY1001", $"Replay failed: {exception.Message}");
        }
    }

    private static int AddBody(PhysicsWorld world, ReplayBody body)
    {
        var parameters = body.Parameters;
        var bodyId = (body.Shape, body.Motion) switch
        {
            (PhysicsShapeKind.Plane, PhysicsMotionType.Static) => world.AddGround(body.Position.Y, body.CollisionLayer),
            (PhysicsShapeKind.Box, _) => world.AddBox(new Vec3(parameters[0], parameters[1], parameters[2]), body.Motion, body.Position, body.Rotation, body.Friction, body.Restitution, body.CollisionLayer, body.Trigger),
            (PhysicsShapeKind.Sphere, _) => world.AddSphere(parameters[0], body.Motion, body.Position, body.Friction, body.Restitution, body.CollisionLayer, body.Trigger),
            (PhysicsShapeKind.Capsule, _) => world.AddCapsule(parameters[0], parameters[1], body.Motion, body.Position, body.Rotation, body.Friction, body.Restitution, body.CollisionLayer, body.Trigger),
            (PhysicsShapeKind.ConvexHull, _) => world.AddConvexHull(ToVec3List(body.Points ?? []), body.Motion, body.Position, body.Rotation, body.Friction, body.Restitution, body.CollisionLayer, body.Trigger),
            (PhysicsShapeKind.Trimesh, PhysicsMotionType.Static) => world.AddTrimesh(ToVec3List(body.Vertices ?? []), body.Indices ?? [], body.Position, body.Rotation, body.Friction, body.Restitution, body.CollisionLayer, body.Trigger),
            _ => throw new PhysicsException("PHY2002", body.Shape == PhysicsShapeKind.Trimesh ? "Trimesh bodies must use static motion." : "Plane bodies must use static motion."),
        };
        if (body.Motion != PhysicsMotionType.Static)
        {
            world.SetDamping(bodyId, body.LinearDamping, body.AngularDamping);
        }
        return bodyId;
    }

    private static List<Vec3> ToVec3List(IReadOnlyList<float> values)
    {
        var result = new List<Vec3>(values.Count / 3);
        for (var index = 0; index + 2 < values.Count; index += 3)
        {
            result.Add(new Vec3(values[index], values[index + 1], values[index + 2]));
        }
        return result;
    }

    private static void ApplyCollisionMatrix(PhysicsWorld world, long[]? matrix)
    {
        if (matrix is null)
        {
            return;
        }
        world.ResetCollisionGroups();
        for (var layerA = 0; layerA < 32; layerA++)
        {
            for (var layerB = layerA; layerB < 32; layerB++)
            {
                world.SetCollisionGroup(layerA, layerB, ((matrix[layerA] >> layerB) & 1L) != 0);
            }
        }
    }

    private static void Apply(PhysicsWorld world, List<int> bodyIds, bool[] removed, ReplayBodyState[] states, ReplayCommand command)
    {
        if (command.Kind == ReplayCommandKind.SetGravity)
        {
            if (!IsFinite(command.Value))
            {
                throw new PhysicsException("PHY2002", "setGravity requires a finite value.");
            }
            world.SetGravity(command.Value);
            return;
        }
        if (command.BodyIndex < 0 || command.BodyIndex >= bodyIds.Count)
        {
            throw new PhysicsException("PHY2002", $"Command step {command.Step} references body {command.BodyIndex}, which does not exist.");
        }
        if (removed[command.BodyIndex])
        {
            throw new PhysicsException("PHY2002", $"Command step {command.Step} targets body {command.BodyIndex}, which was already removed.");
        }
        if (command.Kind is ReplayCommandKind.AddDistanceConstraint or ReplayCommandKind.AddPointConstraint or ReplayCommandKind.AddHingeConstraint or ReplayCommandKind.AddSliderConstraint or ReplayCommandKind.AddSixDofConstraint)
        {
            if (command.SecondBodyIndex < 0 || command.SecondBodyIndex >= bodyIds.Count || command.SecondBodyIndex == command.BodyIndex)
            {
                throw new PhysicsException("PHY2002", $"Command step {command.Step} references invalid second body {command.SecondBodyIndex}.");
            }
            if (removed[command.SecondBodyIndex])
            {
                throw new PhysicsException("PHY2002", $"Command step {command.Step} targets body {command.SecondBodyIndex}, which was already removed.");
            }
            if (command.Kind == ReplayCommandKind.AddDistanceConstraint)
            {
                if (command.SpringFrequency > 0f)
            {
                world.AddDistanceConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.MinDistance, command.MaxDistance, command.SpringFrequency, command.SpringDamping);
            }
            else
            {
                world.AddDistanceConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.MinDistance, command.MaxDistance);
            }
            }
            else if (command.Kind == ReplayCommandKind.AddPointConstraint)
            {
                world.AddPointConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint);
            }
            else if (command.Kind == ReplayCommandKind.AddHingeConstraint)
            {
                if (float.IsNaN(command.LimitMin))
                {
                    world.AddHingeConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.Axis);
                }
                else
                {
                    world.AddHingeConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.Axis, command.LimitMin, command.LimitMax);
                }
            }
            else if (command.Kind == ReplayCommandKind.AddSliderConstraint)
            {
                if (float.IsNaN(command.LimitMin))
                {
                    world.AddSliderConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.Axis);
                }
                else
                {
                    world.AddSliderConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.Axis, command.LimitMin, command.LimitMax);
                }
            }
            else
            {
                if (command.LinearLimits is null || command.AngularLimits is null)
                {
                    throw new PhysicsException("PHY2002", "addSixDofConstraint requires linearLimits and angularLimits.");
                }
                var axisX2 = command.AxisX2 == default ? command.AxisX : command.AxisX2;
                var axisY2 = command.AxisY2 == default ? command.AxisY : command.AxisY2;
                world.AddSixDofConstraint(bodyIds[command.BodyIndex], bodyIds[command.SecondBodyIndex], command.Value, command.SecondPoint, command.AxisX, command.AxisY, command.LinearLimits, command.AngularLimits, axisX2, axisY2, command.SpringFrequency, command.SpringDamping);
            }
            return;
        }
        var bodyId = bodyIds[command.BodyIndex];
        var applied = command.Kind switch
        {
            ReplayCommandKind.SetVelocity => world.SetLinearVelocity(bodyId, command.Value),
            ReplayCommandKind.ApplyImpulse => world.ApplyImpulse(bodyId, command.Value),
            ReplayCommandKind.SetAngularVelocity => world.SetAngularVelocity(bodyId, command.Value),
            ReplayCommandKind.ApplyTorque => world.ApplyTorque(bodyId, command.Value),
            ReplayCommandKind.MoveKinematic => world.MoveKinematic(bodyId, command.Value, IsIdentity(command.Rotation) ? Quat.Identity : command.Rotation),
            ReplayCommandKind.RemoveBody => world.TryRemoveBody(bodyId),
            _ => false,
        };
        if (!applied)
        {
            throw new PhysicsException("PHY2002", $"Command {command.Kind} at step {command.Step} could not be applied to body {command.BodyIndex}.");
        }
        if (command.Kind == ReplayCommandKind.RemoveBody)
        {
            removed[command.BodyIndex] = true;
            states[command.BodyIndex] = states[command.BodyIndex] with { Removed = true };
        }
    }

    private static ReplayBodyState? ReadState(PhysicsWorld world, int bodyId, int index)
    {
        var transform = world.GetTransform(bodyId);
        var velocity = world.GetLinearVelocity(bodyId);
        if (transform is null || velocity is null)
        {
            return null;
        }
        return new ReplayBodyState(index, transform.Value.Position, transform.Value.Rotation, velocity.Value, world.IsActive(bodyId), false);
    }

    private static void Validate(ReplayDefinition definition)
    {
        if (definition.Version != ReplayDefinition.CurrentVersion)
        {
            throw new PhysicsException("PHY2002", $"Unsupported replay version {definition.Version}; expected {ReplayDefinition.CurrentVersion}.");
        }
        if (!float.IsFinite(definition.FixedDeltaSeconds) || definition.FixedDeltaSeconds <= 0f || definition.FixedDeltaSeconds > 0.25f)
        {
            throw new PhysicsException("PHY2002", "Replay fixedDeltaSeconds must be finite and within (0, 0.25].");
        }
        if (definition.Steps < 0 || definition.Steps > ReplayDefinition.MaxSteps)
        {
            throw new PhysicsException("PHY2002", $"Replay steps must be within 0..{ReplayDefinition.MaxSteps}.");
        }
        if (definition.Bodies.Count == 0)
        {
            throw new PhysicsException("PHY2002", "Replay requires at least one body.");
        }
        if (!IsFinite(definition.Gravity))
        {
            throw new PhysicsException("PHY2002", "Replay gravity must be finite.");
        }
        foreach (var command in definition.Commands)
        {
            if (command.Step < 0 || command.Step >= Math.Max(1, definition.Steps))
            {
                throw new PhysicsException("PHY2002", $"Command step {command.Step} is outside 0..{Math.Max(1, definition.Steps) - 1}.");
            }
        }
    }

    internal static string ComputeStateHash(ReplayDefinition definition, int bodyCount, ReplayBodyState[] states)
    {
        var builder = new StringBuilder();
        builder.Append("v").Append(ReplayDefinition.CurrentVersion).Append(";steps=").Append(definition.Steps.ToString(CultureInfo.InvariantCulture))
            .Append(";dt=").Append(definition.FixedDeltaSeconds.ToString("R", CultureInfo.InvariantCulture)).Append('\n');
        for (var index = 0; index < bodyCount; index += 1)
        {
            var state = states[index];
            builder.Append(index.ToString(CultureInfo.InvariantCulture)).Append('|')
                .Append(Format(state.Position)).Append('|').Append(Format(state.Rotation)).Append('|').Append(Format(state.LinearVelocity)).Append('|')
                .Append(state.Active ? '1' : '0').Append(state.Removed ? '1' : '0').Append('\n');
        }
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(builder.ToString()));
        return Convert.ToHexStringLower(hash);
    }

    private static string Format(Vec3 value) => string.Create(CultureInfo.InvariantCulture, $"{value.X:R},{value.Y:R},{value.Z:R}");

    private static string Format(Quat value) => string.Create(CultureInfo.InvariantCulture, $"{value.X:R},{value.Y:R},{value.Z:R},{value.W:R}");

    private static bool IsIdentity(Quat value) => value == default || value == Quat.Identity;

    internal static bool IsFinite(Vec3 value) => float.IsFinite(value.X) && float.IsFinite(value.Y) && float.IsFinite(value.Z);
}

/// <summary>Canonical JSON reader/writer for physics replays (AOT-safe JsonNode based, no reflection serialization).</summary>
public static class ReplayJson
{
    public static ReplayDefinition Parse(string json)
    {
        JsonNode? root;
        try
        {
            root = JsonNode.Parse(json);
        }
        catch (Exception exception) when (exception is System.Text.Json.JsonException or ArgumentException)
        {
            throw new PhysicsException("PHY2002", $"Replay JSON is invalid: {exception.Message}");
        }
        var obj = root as JsonObject ?? throw new PhysicsException("PHY2002", "Replay root must be a JSON object.");
        var definition = new ReplayDefinition
        {
            Version = ReadInt(obj, "version", ReplayDefinition.CurrentVersion),
            FixedDeltaSeconds = ReadFloat(obj, "fixedDeltaSeconds", PhysicsWorld.DefaultFixedDeltaSeconds),
            Steps = ReadInt(obj, "steps", -1),
            Gravity = ReadVec3(obj["gravity"], "gravity", new Vec3(0f, -9.81f, 0f)),
        };
        if (definition.Version != ReplayDefinition.CurrentVersion)
        {
            throw new PhysicsException("PHY2002", $"Unsupported replay version {definition.Version}; expected {ReplayDefinition.CurrentVersion}.");
        }
        if (definition.Steps < 0)
        {
            throw new PhysicsException("PHY2002", "Replay JSON requires a non-negative integer 'steps'.");
        }
        if (obj["collisionMatrix"] is JsonNode matrixNode)
        {
            if (matrixNode is not JsonArray matrixArray || matrixArray.Count != 32)
            {
                throw new PhysicsException("PHY2002", "Replay 'collisionMatrix' must be an array of 32 unsigned 32-bit integers.");
            }
            var matrix = new long[32];
            for (var index = 0; index < 32; index++)
            {
                var text = matrixArray[index]?.ToJsonString();
                if (text is null || !long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var mask) || mask < 0 || mask > 0xFFFFFFFFL)
                {
                    throw new PhysicsException("PHY2002", $"Replay collisionMatrix[{index}] must be an unsigned 32-bit integer.");
                }
                matrix[index] = mask;
            }
            for (var layerA = 0; layerA < 32; layerA++)
            {
                for (var layerB = layerA + 1; layerB < 32; layerB++)
                {
                    if ((((matrix[layerA] >> layerB) & 1L) != 0) != (((matrix[layerB] >> layerA) & 1L) != 0))
                    {
                        throw new PhysicsException("PHY2002", $"Replay collisionMatrix must be symmetric (layers {layerA} and {layerB}).");
                    }
                }
            }
            definition.CollisionMatrix = matrix;
        }
        if (obj["solver"] is JsonNode solverNode)
        {
            if (solverNode is not JsonObject solver)
            {
                throw new PhysicsException("PHY2002", "Replay 'solver' must be an object.");
            }
            definition.Solver = ParseSolverSettings(solver);
        }
        if (obj["bodies"] is not JsonArray bodies || bodies.Count == 0)
        {
            throw new PhysicsException("PHY2002", "Replay JSON requires a non-empty 'bodies' array.");
        }
        foreach (var node in bodies)
        {
            var body = node as JsonObject ?? throw new PhysicsException("PHY2002", "Each replay body must be an object.");
            var shape = ParseShape(ReadString(body, "shape"));
            var motion = ParseMotion(ReadString(body, "motion"));
            var parameters = ReadFloatArray(body["params"], $"bodies[{definition.Bodies.Count}].params");
            var points = ReadFloatArray(body["points"], $"bodies[{definition.Bodies.Count}].points");
            var vertices = ReadFloatArray(body["vertices"], $"bodies[{definition.Bodies.Count}].vertices");
            var indices = ReadIntArray(body["indices"], $"bodies[{definition.Bodies.Count}].indices");
            ValidateShape(shape, motion, parameters, points, vertices, indices);
            var linearDamping = ReadFloat(body, "linearDamping", 0.05f);
            var angularDamping = ReadFloat(body, "angularDamping", 0.05f);
            if (!float.IsFinite(linearDamping) || !float.IsFinite(angularDamping) || linearDamping < 0f || angularDamping < 0f || linearDamping > 100f || angularDamping > 100f)
            {
                throw new PhysicsException("PHY2002", "Replay body damping must be within 0 and 100.");
            }
            var collisionLayer = ReadInt(body, "collisionLayer", 0);
            if (collisionLayer < 0 || collisionLayer > 31)
            {
                throw new PhysicsException("PHY2002", "Replay body collisionLayer must be within 0..31.");
            }
            var trigger = ReadBool(body, "trigger", false);
            if (trigger && shape == PhysicsShapeKind.Plane)
            {
                throw new PhysicsException("PHY2002", "Plane bodies cannot be triggers.");
            }
            definition.Bodies.Add(new ReplayBody(
                shape,
                motion,
                parameters,
                ReadVec3(body["position"], "position", null),
                ReadQuat(body["rotation"], Quat.Identity),
                ReadFloat(body, "friction", 0.5f),
                ReadFloat(body, "restitution", 0f),
                linearDamping,
                angularDamping,
                collisionLayer,
                trigger,
                shape == PhysicsShapeKind.ConvexHull ? points : null,
                shape == PhysicsShapeKind.Trimesh ? vertices : null,
                shape == PhysicsShapeKind.Trimesh ? indices : null));
        }
        if (obj["commands"] is JsonNode commandNode)
        {
            if (commandNode is not JsonArray commands)
            {
                throw new PhysicsException("PHY2002", "Replay 'commands' must be an array.");
            }
            foreach (var node in commands)
            {
                var command = node as JsonObject ?? throw new PhysicsException("PHY2002", "Each replay command must be an object.");
                var kind = ParseCommandKind(ReadString(command, "kind"));
                var step = ReadInt(command, "step", -1);
                var bodyIndex = kind == ReplayCommandKind.SetGravity ? -1 : ReadInt(command, "body", -1);
                if (kind != ReplayCommandKind.SetGravity && (bodyIndex < 0 || bodyIndex >= definition.Bodies.Count))
                {
                    throw new PhysicsException("PHY2002", $"Replay command body index {bodyIndex} is out of range.");
                }
                var isConstraint = kind is ReplayCommandKind.AddDistanceConstraint or ReplayCommandKind.AddPointConstraint or ReplayCommandKind.AddHingeConstraint or ReplayCommandKind.AddSliderConstraint or ReplayCommandKind.AddSixDofConstraint;
                var secondBodyIndex = isConstraint ? ReadInt(command, "bodyB", -1) : -1;
                if (isConstraint && (secondBodyIndex < 0 || secondBodyIndex >= definition.Bodies.Count || secondBodyIndex == bodyIndex))
                {
                    throw new PhysicsException("PHY2002", $"Replay command second body index {secondBodyIndex} is out of range.");
                }
                var value = kind == ReplayCommandKind.RemoveBody ? Vec3.Zero : ReadVec3(command["value"], "value", null);
                var secondPoint = isConstraint ? ReadVec3(command["pointB"], "pointB", null) : Vec3.Zero;
                var minDistance = kind == ReplayCommandKind.AddDistanceConstraint ? ReadFloat(command, "minDistance", float.NaN, "command") : 0f;
                var maxDistance = kind == ReplayCommandKind.AddDistanceConstraint ? ReadFloat(command, "maxDistance", float.NaN, "command") : 0f;
            if (kind == ReplayCommandKind.AddDistanceConstraint && (minDistance < 0f || maxDistance < minDistance))
            {
                throw new PhysicsException("PHY2002", "Replay addDistanceConstraint requires 0 <= minDistance <= maxDistance.");
            }
            var hasSpring = command.ContainsKey("springFrequency") || command.ContainsKey("springDamping");
            var springFrequency = 0f;
            var springDamping = 0f;
            if (hasSpring)
            {
                if (kind is not (ReplayCommandKind.AddDistanceConstraint or ReplayCommandKind.AddSixDofConstraint))
                {
                    throw new PhysicsException("PHY2002", $"Replay {CommandName(kind)} does not support springFrequency/springDamping.");
                }
                if (!command.ContainsKey("springFrequency") || !command.ContainsKey("springDamping"))
                {
                    throw new PhysicsException("PHY2002", $"Replay {CommandName(kind)} spring requires both springFrequency and springDamping.");
                }
                springFrequency = ReadFloat(command, "springFrequency", float.NaN, "command");
                springDamping = ReadFloat(command, "springDamping", float.NaN, "command");
                if (!(springFrequency > 0f && springFrequency <= 100f) || springDamping < 0f || springDamping > 10f)
                {
                    throw new PhysicsException("PHY2002", "Replay spring requires 0 < springFrequency <= 100 and 0 <= springDamping <= 10.");
                }
            }
            var isSixDof = kind == ReplayCommandKind.AddSixDofConstraint;
            if (isSixDof && (command.ContainsKey("axis") || command.ContainsKey("limitMin") || command.ContainsKey("limitMax")))
            {
                throw new PhysicsException("PHY2002", "Replay addSixDofConstraint uses axisX/axisY/linearLimits/angularLimits instead of axis/limitMin/limitMax.");
            }
            if (!isSixDof && (command.ContainsKey("axisX") || command.ContainsKey("axisY") || command.ContainsKey("axisX2") || command.ContainsKey("axisY2") || command.ContainsKey("linearLimits") || command.ContainsKey("angularLimits")))
            {
                throw new PhysicsException("PHY2002", $"Replay {CommandName(kind)} does not support axisX/axisY/axisX2/axisY2/linearLimits/angularLimits.");
            }
            var axisX = new Vec3(1f, 0f, 0f);
            var axisY = new Vec3(0f, 1f, 0f);
            var axisX2 = axisX;
            var axisY2 = axisY;
            SixDofLimit[]? linearLimits = null;
            SixDofLimit[]? angularLimits = null;
            if (isSixDof)
            {
                axisX = ReadVec3(command["axisX"], "axisX", new Vec3(1f, 0f, 0f));
                axisY = ReadVec3(command["axisY"], "axisY", new Vec3(0f, 1f, 0f));
                axisX2 = ReadVec3(command["axisX2"], "axisX2", axisX);
                axisY2 = ReadVec3(command["axisY2"], "axisY2", axisY);
                if (!IsValidFrame(axisX, axisY) || !IsValidFrame(axisX2, axisY2))
                {
                    throw new PhysicsException("PHY2002", "Replay addSixDofConstraint requires non-zero, non-collinear frame axes (axisX/axisY and axisX2/axisY2).");
                }
                linearLimits = ReadSixDofLimits(command, "linearLimits", angular: false);
                angularLimits = ReadSixDofLimits(command, "angularLimits", angular: true);
            }
            var usesAxis = kind is ReplayCommandKind.AddHingeConstraint or ReplayCommandKind.AddSliderConstraint;
            var axis = usesAxis ? ReadVec3(command["axis"], "axis", null) : Vec3.Zero;
                if (usesAxis && axis.X * axis.X + axis.Y * axis.Y + axis.Z * axis.Z < 1e-12f)
                {
                    throw new PhysicsException("PHY2002", $"Replay {CommandName(kind)} requires a non-zero axis.");
                }
                var limitMin = float.NaN;
                var limitMax = float.NaN;
                if (usesAxis && (command.ContainsKey("limitMin") || command.ContainsKey("limitMax")))
                {
                    limitMin = ReadFloat(command, "limitMin", float.NaN, "command");
                    limitMax = ReadFloat(command, "limitMax", float.NaN, "command");
                    var validLimits = kind == ReplayCommandKind.AddHingeConstraint
                        ? limitMin >= -MathF.PI - 1e-4f && limitMax <= MathF.PI + 1e-4f && limitMin <= 0f && limitMax >= 0f && limitMin <= limitMax
                        : limitMin <= 0f && limitMax >= 0f && limitMin <= limitMax;
                    if (!validLimits)
                    {
                        throw new PhysicsException("PHY2002", $"Replay {CommandName(kind)} has invalid limitMin/limitMax.");
                    }
                }
                definition.Commands.Add(new ReplayCommand(step, kind, bodyIndex, value, ReadQuat(command["rotation"], Quat.Identity), secondBodyIndex, secondPoint, minDistance, maxDistance, axis, limitMin, limitMax, springFrequency, springDamping, axisX, axisY, linearLimits, angularLimits, axisX2, axisY2));
            }
        }
        // Run validation through a zero-step-free dry check so malformed replays fail at parse time.
        if (definition.Steps > 0)
        {
            foreach (var command in definition.Commands)
            {
                if (command.Step < 0 || command.Step >= definition.Steps)
                {
                    throw new PhysicsException("PHY2002", $"Replay command step {command.Step} is outside 0..{definition.Steps - 1}.");
                }
            }
        }
        else if (definition.Commands.Count > 0)
        {
            throw new PhysicsException("PHY2002", "A zero-step replay cannot contain commands.");
        }
        return definition;
    }

    public static string Write(ReplayDefinition definition)
    {
        var bodies = new JsonArray();
        foreach (var body in definition.Bodies)
        {
            var parameters = new JsonArray();
            foreach (var value in body.Parameters)
            {
                parameters.Add((JsonNode)JsonValue.Create(value)!);
            }
        var item = new JsonObject
        {
            ["shape"] = ShapeName(body.Shape),
            ["motion"] = MotionName(body.Motion),
            ["params"] = parameters,
            ["position"] = WriteVec3(body.Position),
            ["rotation"] = WriteQuat(body.Rotation),
            ["friction"] = body.Friction,
            ["restitution"] = body.Restitution,
        };
        if (Math.Abs(body.LinearDamping - 0.05f) > 1e-6f) item["linearDamping"] = body.LinearDamping;
        if (Math.Abs(body.AngularDamping - 0.05f) > 1e-6f) item["angularDamping"] = body.AngularDamping;
        if (body.CollisionLayer != 0) item["collisionLayer"] = body.CollisionLayer;
        if (body.Trigger) item["trigger"] = true;
        if (body.Shape == PhysicsShapeKind.ConvexHull)
        {
            var points = new JsonArray();
            foreach (var value in body.Points ?? []) points.Add((JsonNode)JsonValue.Create(value)!);
            item["points"] = points;
        }
        if (body.Shape == PhysicsShapeKind.Trimesh)
        {
            var vertices = new JsonArray();
            foreach (var value in body.Vertices ?? []) vertices.Add((JsonNode)JsonValue.Create(value)!);
            var indices = new JsonArray();
            foreach (var value in body.Indices ?? []) indices.Add((JsonNode)JsonValue.Create(value)!);
            item["vertices"] = vertices;
            item["indices"] = indices;
        }
        bodies.Add((JsonNode)item);
        }
        var commands = new JsonArray();
        foreach (var command in definition.Commands)
        {
            var item = new JsonObject
            {
                ["step"] = command.Step,
                ["kind"] = CommandName(command.Kind),
            };
            if (command.Kind != ReplayCommandKind.SetGravity)
            {
                item["body"] = command.BodyIndex;
            }
            if (command.Kind != ReplayCommandKind.RemoveBody)
            {
                item["value"] = WriteVec3(command.Value);
            }
            if (command.Kind == ReplayCommandKind.MoveKinematic)
            {
                item["rotation"] = WriteQuat(IsIdentityQuat(command.Rotation) ? Quat.Identity : command.Rotation);
            }
        if (command.Kind is ReplayCommandKind.AddDistanceConstraint or ReplayCommandKind.AddPointConstraint or ReplayCommandKind.AddHingeConstraint or ReplayCommandKind.AddSliderConstraint or ReplayCommandKind.AddSixDofConstraint)
        {
            item["bodyB"] = command.SecondBodyIndex;
            item["pointB"] = WriteVec3(command.SecondPoint);
            if (command.Kind == ReplayCommandKind.AddSixDofConstraint)
            {
                if (command.LinearLimits is null || command.AngularLimits is null)
                {
                    throw new PhysicsException("PHY2002", "addSixDofConstraint requires linearLimits and angularLimits.");
                }
                item["axisX"] = WriteVec3(command.AxisX);
                item["axisY"] = WriteVec3(command.AxisY);
                item["axisX2"] = WriteVec3(command.AxisX2 == default ? command.AxisX : command.AxisX2);
                item["axisY2"] = WriteVec3(command.AxisY2 == default ? command.AxisY : command.AxisY2);
                item["linearLimits"] = WriteSixDofLimits(command.LinearLimits);
                item["angularLimits"] = WriteSixDofLimits(command.AngularLimits);
                if (command.SpringFrequency > 0f)
                {
                    item["springFrequency"] = command.SpringFrequency;
                    item["springDamping"] = command.SpringDamping;
                }
            }
            else if (command.Kind == ReplayCommandKind.AddDistanceConstraint)
                {
                item["minDistance"] = command.MinDistance;
                item["maxDistance"] = command.MaxDistance;
                if (command.SpringFrequency > 0f)
                {
                    item["springFrequency"] = command.SpringFrequency;
                    item["springDamping"] = command.SpringDamping;
                }
            }
                else if (command.Kind is ReplayCommandKind.AddHingeConstraint or ReplayCommandKind.AddSliderConstraint)
                {
                    item["axis"] = WriteVec3(command.Axis);
                    if (!float.IsNaN(command.LimitMin))
                    {
                        item["limitMin"] = command.LimitMin;
                        item["limitMax"] = command.LimitMax;
                    }
                }
            }
            commands.Add((JsonNode)item);
        }
        var root = new JsonObject
        {
            ["version"] = definition.Version,
            ["fixedDeltaSeconds"] = definition.FixedDeltaSeconds,
            ["steps"] = definition.Steps,
            ["gravity"] = WriteVec3(definition.Gravity),
            ["bodies"] = bodies,
            ["commands"] = commands,
        };
        if (definition.CollisionMatrix is { } matrix)
        {
            var matrixArray = new JsonArray();
            foreach (var mask in matrix) matrixArray.Add((JsonNode)JsonValue.Create(mask)!);
            root["collisionMatrix"] = matrixArray;
        }
        if (definition.Solver is { } solver)
        {
            root["solver"] = new JsonObject
            {
                ["velocitySteps"] = solver.VelocitySteps,
                ["positionSteps"] = solver.PositionSteps,
                ["baumgarte"] = solver.Baumgarte,
                ["speculativeContactDistance"] = solver.SpeculativeContactDistance,
                ["penetrationSlop"] = solver.PenetrationSlop,
                ["minVelocityForRestitution"] = solver.MinVelocityForRestitution,
                ["timeBeforeSleep"] = solver.TimeBeforeSleep,
                ["pointVelocitySleepThreshold"] = solver.PointVelocitySleepThreshold,
            };
        }
        return root.ToJsonString();
    }

    public static string WriteResult(ReplayResult result)
    {
        var bodies = new JsonArray();
        foreach (var body in result.FinalBodies)
        {
            bodies.Add((JsonNode)new JsonObject
            {
                ["index"] = body.Index,
                ["position"] = WriteVec3(body.Position),
                ["rotation"] = WriteQuat(body.Rotation),
                ["linearVelocity"] = WriteVec3(body.LinearVelocity),
                ["active"] = body.Active,
                ["removed"] = body.Removed,
            });
        }
        var triggerEvents = new JsonArray();
        foreach (var triggerEvent in result.TriggerEvents)
        {
            triggerEvents.Add((JsonNode)new JsonObject
            {
                ["step"] = triggerEvent.Step,
                ["type"] = triggerEvent.Kind switch
                {
                    PhysicsTriggerEventKind.Enter => "enter",
                    PhysicsTriggerEventKind.Stay => "stay",
                    _ => "exit",
                },
                ["bodyA"] = triggerEvent.BodyA,
                ["bodyB"] = triggerEvent.BodyB,
            });
        }
        var contactEvents = new JsonArray();
        foreach (var contactEvent in result.ContactEvents)
        {
            contactEvents.Add((JsonNode)new JsonObject
            {
                ["step"] = contactEvent.Step,
                ["type"] = ContactEventName(contactEvent.Kind),
                ["bodyA"] = contactEvent.BodyA,
                ["bodyB"] = contactEvent.BodyB,
                ["point"] = WriteVec3(contactEvent.Point),
                ["normal"] = WriteVec3(contactEvent.Normal),
                ["penetration"] = contactEvent.Penetration,
                ["linearImpulse"] = WriteVec3(contactEvent.LinearImpulse),
            });
        }
        var root = new JsonObject
        {
            ["steps"] = result.Steps,
            ["commandsApplied"] = result.CommandsApplied,
            ["deterministic"] = result.Deterministic,
            ["stateHash"] = result.StateHash,
            ["bodies"] = bodies,
            ["triggerEvents"] = triggerEvents,
            ["contactEvents"] = contactEvents,
        };
        return root.ToJsonString();
    }

    private static string ContactEventName(PhysicsContactEventKind value) => value switch
    {
        PhysicsContactEventKind.Enter => "enter",
        PhysicsContactEventKind.Stay => "stay",
        PhysicsContactEventKind.Exit => "exit",
        PhysicsContactEventKind.Solved => "solved",
        _ => throw new PhysicsException("PHY2002", $"Unknown contact event kind {value}."),
    };

    private static void ValidateShape(PhysicsShapeKind shape, PhysicsMotionType motion, float[] parameters, float[] points, float[] vertices, int[] indices)
    {
        var valid = shape switch
        {
            PhysicsShapeKind.Box => parameters.Length == 3 && parameters[0] > 0f && parameters[1] > 0f && parameters[2] > 0f,
            PhysicsShapeKind.Sphere => parameters.Length == 1 && parameters[0] > 0f,
            PhysicsShapeKind.Capsule => parameters.Length == 2 && parameters[0] > 0f && parameters[1] > 0f,
            PhysicsShapeKind.Plane => parameters.Length == 0 && motion == PhysicsMotionType.Static,
            PhysicsShapeKind.ConvexHull => parameters.Length == 0 && IsValidConvexHullPoints(points),
            PhysicsShapeKind.Trimesh => parameters.Length == 0 && motion == PhysicsMotionType.Static && IsValidMesh(vertices, indices),
            _ => false,
        };
        if (!valid)
        {
            var detail = shape switch
            {
                PhysicsShapeKind.Plane => "plane needs params [] and static motion",
                PhysicsShapeKind.ConvexHull => "convex needs params [] and 4..256 finite points",
                PhysicsShapeKind.Trimesh => "trimesh needs params [], static motion, finite vertices and valid triangle indices",
                _ => "shape parameters are invalid",
            };
            throw new PhysicsException("PHY2002", $"Replay body {shape}/{motion} is invalid: {detail}.");
        }
    }

    private static bool IsValidConvexHullPoints(float[] points)
    {
        if (points.Length % 3 != 0 || points.Length / 3 < 4 || points.Length / 3 > 256)
        {
            return false;
        }
        foreach (var value in points)
        {
            if (!float.IsFinite(value))
            {
                return false;
            }
        }
        return true;
    }

    private static bool IsValidMesh(float[] vertices, int[] indices)
    {
        if (vertices.Length < 9 || vertices.Length % 3 != 0)
        {
            return false;
        }
        foreach (var value in vertices)
        {
            if (!float.IsFinite(value))
            {
                return false;
            }
        }
        var vertexCount = vertices.Length / 3;
        if (indices.Length < 3 || indices.Length % 3 != 0)
        {
            return false;
        }
        for (var triangle = 0; triangle < indices.Length; triangle += 3)
        {
            var i0 = indices[triangle];
            var i1 = indices[triangle + 1];
            var i2 = indices[triangle + 2];
            if (i0 < 0 || i0 >= vertexCount || i1 < 0 || i1 >= vertexCount || i2 < 0 || i2 >= vertexCount || i0 == i1 || i1 == i2 || i0 == i2)
            {
                return false;
            }
        }
        return true;
    }

    private static JsonObject WriteVec3(Vec3 value) => new() { ["x"] = value.X, ["y"] = value.Y, ["z"] = value.Z };

    private static JsonObject WriteQuat(Quat value) => new() { ["x"] = value.X, ["y"] = value.Y, ["z"] = value.Z, ["w"] = value.W };

    private static Vec3 ReadVec3(JsonNode? node, string name, Vec3? fallback)
    {
        if (node is null)
        {
            return fallback ?? throw new PhysicsException("PHY2002", $"Replay field '{name}' is required.");
        }
        if (node is not JsonObject obj)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be an object with x, y, z.");
        }
        return new Vec3(ReadFloat(obj, "x", float.NaN, name), ReadFloat(obj, "y", float.NaN, name), ReadFloat(obj, "z", float.NaN, name));
    }

    private static Quat ReadQuat(JsonNode? node, Quat fallback)
    {
        if (node is null)
        {
            return fallback;
        }
        if (node is not JsonObject obj)
        {
            throw new PhysicsException("PHY2002", "Replay rotation must be an object with x, y, z, w.");
        }
        return new Quat(ReadFloat(obj, "x", float.NaN, "rotation"), ReadFloat(obj, "y", float.NaN, "rotation"), ReadFloat(obj, "z", float.NaN, "rotation"), ReadFloat(obj, "w", float.NaN, "rotation"));
    }

    private static float[] ReadFloatArray(JsonNode? node, string name)
    {
        if (node is null)
        {
            return [];
        }
        if (node is not JsonArray array)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be an array of numbers.");
        }
        var values = new float[array.Count];
        for (var index = 0; index < array.Count; index += 1)
        {
            values[index] = ConvertFloat(array[index], name);
        }
        return values;
    }

    private static int[] ReadIntArray(JsonNode? node, string name)
    {
        if (node is null)
        {
            return [];
        }
        if (node is not JsonArray array)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be an array of integers.");
        }
        var values = new int[array.Count];
        for (var index = 0; index < array.Count; index += 1)
        {
            var item = array[index];
            if (item is null)
            {
                throw new PhysicsException("PHY2002", $"Replay field '{name}' must contain integers.");
            }
            try
            {
                values[index] = item.GetValue<int>();
            }
            catch (Exception exception) when (exception is InvalidOperationException or FormatException)
            {
                throw new PhysicsException("PHY2002", $"Replay field '{name}' must contain integers.");
            }
        }
        return values;
    }

    private static int ReadInt(JsonObject obj, string name, int fallback)
    {
        if (!obj.TryGetPropertyValue(name, out var node) || node is null)
        {
            return fallback;
        }
        try
        {
            return node.GetValue<int>();
        }
        catch (Exception exception) when (exception is InvalidOperationException or FormatException)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be an integer.");
        }
    }

    private static float ReadFloat(JsonObject obj, string name, float fallback, string? prefix = null)
    {
        if (!obj.TryGetPropertyValue(name, out var node) || node is null)
        {
            if (float.IsNaN(fallback) && prefix is not null)
            {
                throw new PhysicsException("PHY2002", $"Replay field '{prefix}.{name}' is required.");
            }
            return fallback;
        }
        return ConvertFloat(node, prefix is null ? name : $"{prefix}.{name}");
    }

    private static float ConvertFloat(JsonNode? node, string name)
    {
        if (node is null)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be a number.");
        }
        try
        {
            var value = node.GetValue<float>();
            if (!float.IsFinite(value))
            {
                throw new PhysicsException("PHY2002", $"Replay field '{name}' must be finite.");
            }
            return value;
        }
        catch (Exception exception) when (exception is InvalidOperationException or FormatException)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be a number.");
        }
    }

    private static string ReadString(JsonObject obj, string name)
    {
        if (!obj.TryGetPropertyValue(name, out var node) || node is null)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' is required.");
        }
        try
        {
            return node.GetValue<string>();
        }
        catch (Exception exception) when (exception is InvalidOperationException or FormatException)
        {
            throw new PhysicsException("PHY2002", $"Replay field '{name}' must be a string.");
        }
    }

    private static PhysicsShapeKind ParseShape(string value) => value switch
    {
        "box" => PhysicsShapeKind.Box,
        "sphere" => PhysicsShapeKind.Sphere,
        "capsule" => PhysicsShapeKind.Capsule,
        "plane" => PhysicsShapeKind.Plane,
        "convex" => PhysicsShapeKind.ConvexHull,
        "trimesh" => PhysicsShapeKind.Trimesh,
        _ => throw new PhysicsException("PHY2002", $"Unknown replay shape '{value}'."),
    };

    private static PhysicsMotionType ParseMotion(string value) => value switch
    {
        "static" => PhysicsMotionType.Static,
        "dynamic" => PhysicsMotionType.Dynamic,
        "kinematic" => PhysicsMotionType.Kinematic,
        _ => throw new PhysicsException("PHY2002", $"Unknown replay motion '{value}'."),
    };

    private static ReplayCommandKind ParseCommandKind(string value) => value switch
    {
        "setVelocity" => ReplayCommandKind.SetVelocity,
        "applyImpulse" => ReplayCommandKind.ApplyImpulse,
        "setAngularVelocity" => ReplayCommandKind.SetAngularVelocity,
        "applyTorque" => ReplayCommandKind.ApplyTorque,
        "moveKinematic" => ReplayCommandKind.MoveKinematic,
        "setGravity" => ReplayCommandKind.SetGravity,
        "removeBody" => ReplayCommandKind.RemoveBody,
        "addDistanceConstraint" => ReplayCommandKind.AddDistanceConstraint,
        "addPointConstraint" => ReplayCommandKind.AddPointConstraint,
        "addHingeConstraint" => ReplayCommandKind.AddHingeConstraint,
        "addSliderConstraint" => ReplayCommandKind.AddSliderConstraint,
        "addSixDofConstraint" => ReplayCommandKind.AddSixDofConstraint,
        _ => throw new PhysicsException("PHY2002", $"Unknown replay command '{value}'."),
    };

    private static string ShapeName(PhysicsShapeKind value) => value switch
    {
        PhysicsShapeKind.Box => "box",
        PhysicsShapeKind.Sphere => "sphere",
        PhysicsShapeKind.Capsule => "capsule",
        PhysicsShapeKind.Plane => "plane",
        PhysicsShapeKind.ConvexHull => "convex",
        PhysicsShapeKind.Trimesh => "trimesh",
        _ => throw new PhysicsException("PHY2002", $"Unknown shape {value}."),
    };

    private static string MotionName(PhysicsMotionType value) => value switch
    {
        PhysicsMotionType.Static => "static",
        PhysicsMotionType.Dynamic => "dynamic",
        PhysicsMotionType.Kinematic => "kinematic",
        _ => throw new PhysicsException("PHY2002", $"Unknown motion {value}."),
    };

    private static string CommandName(ReplayCommandKind value) => value switch
    {
        ReplayCommandKind.SetVelocity => "setVelocity",
        ReplayCommandKind.ApplyImpulse => "applyImpulse",
        ReplayCommandKind.SetAngularVelocity => "setAngularVelocity",
        ReplayCommandKind.ApplyTorque => "applyTorque",
        ReplayCommandKind.MoveKinematic => "moveKinematic",
        ReplayCommandKind.SetGravity => "setGravity",
        ReplayCommandKind.RemoveBody => "removeBody",
        ReplayCommandKind.AddDistanceConstraint => "addDistanceConstraint",
        ReplayCommandKind.AddPointConstraint => "addPointConstraint",
        ReplayCommandKind.AddHingeConstraint => "addHingeConstraint",
        ReplayCommandKind.AddSliderConstraint => "addSliderConstraint",
        ReplayCommandKind.AddSixDofConstraint => "addSixDofConstraint",
        _ => throw new PhysicsException("PHY2002", $"Unknown command {value}."),
    };

    private static PhysicsSolverSettings ParseSolverSettings(JsonObject solver)
    {
        var settings = new PhysicsSolverSettings
        {
            VelocitySteps = ReadInt(solver, "velocitySteps", 10),
            PositionSteps = ReadInt(solver, "positionSteps", 2),
            Baumgarte = ReadFloat(solver, "baumgarte", 0.2f),
            SpeculativeContactDistance = ReadFloat(solver, "speculativeContactDistance", 0.02f),
            PenetrationSlop = ReadFloat(solver, "penetrationSlop", 0.02f),
            MinVelocityForRestitution = ReadFloat(solver, "minVelocityForRestitution", 1f),
            TimeBeforeSleep = ReadFloat(solver, "timeBeforeSleep", 0.5f),
            PointVelocitySleepThreshold = ReadFloat(solver, "pointVelocitySleepThreshold", 0.03f),
        };
        var validSteps = settings.VelocitySteps is >= 1 and <= 64 && settings.PositionSteps is >= 0 and <= 32;
        var validFloats = settings.Baumgarte is >= 0f and <= 1f
            && settings.SpeculativeContactDistance is >= 0f and <= 1f
            && settings.PenetrationSlop is >= 0f and <= 1f
            && settings.MinVelocityForRestitution is >= 0f and <= 100f
            && settings.TimeBeforeSleep is >= 0f and <= 60f
            && settings.PointVelocitySleepThreshold is >= 0f and <= 10f;
        if (!validSteps || !validFloats)
        {
            throw new PhysicsException("PHY2002", "Replay 'solver' settings are out of range.");
        }
        return settings;
    }

    private static bool IsValidFrame(Vec3 axisX, Vec3 axisY)
    {
        var xLengthSquared = axisX.X * axisX.X + axisX.Y * axisX.Y + axisX.Z * axisX.Z;
        var yLengthSquared = axisY.X * axisY.X + axisY.Y * axisY.Y + axisY.Z * axisY.Z;
        var crossX = axisX.Y * axisY.Z - axisX.Z * axisY.Y;
        var crossY = axisX.Z * axisY.X - axisX.X * axisY.Z;
        var crossZ = axisX.X * axisY.Y - axisX.Y * axisY.X;
        return xLengthSquared >= 1e-12f && yLengthSquared >= 1e-12f && crossX * crossX + crossY * crossY + crossZ * crossZ >= 1e-12f;
    }

    private static bool ReadBool(JsonObject obj, string name, bool fallback)
    {
        if (!obj.TryGetPropertyValue(name, out var node) || node is null)
        {
            return fallback;
        }
        if (node is JsonValue value && value.TryGetValue<bool>(out var result))
        {
            return result;
        }
        throw new PhysicsException("PHY2002", $"Replay field '{name}' must be a boolean.");
    }

    private static SixDofLimit[] ReadSixDofLimits(JsonObject command, string name, bool angular)
    {
        if (command[name] is not JsonArray array || array.Count != 3)
        {
            throw new PhysicsException("PHY2002", $"Replay addSixDofConstraint requires a three-element '{name}' array.");
        }
        var result = new SixDofLimit[3];
        for (var index = 0; index < 3; index++)
        {
            var item = array[index] as JsonObject ?? throw new PhysicsException("PHY2002", $"Replay '{name}[{index}]' must be an object.");
            var mode = ParseSixDofMode(ReadString(item, "mode"));
            if (mode == SixDofAxisMode.Limited)
            {
                var min = ReadFloat(item, "min", float.NaN, "axis limit");
                var max = ReadFloat(item, "max", float.NaN, "axis limit");
                if (!float.IsFinite(min) || !float.IsFinite(max) || min > max)
                {
                    throw new PhysicsException("PHY2002", $"Replay '{name}[{index}]' limited mode requires finite min <= max.");
                }
                if (angular && (min < -MathF.PI - 1e-4f || max > MathF.PI + 1e-4f))
                {
                    throw new PhysicsException("PHY2002", $"Replay '{name}[{index}]' angular limits must be within [-pi, pi].");
                }
                result[index] = new SixDofLimit(mode, min, max);
            }
            else
            {
                if (item.ContainsKey("min") || item.ContainsKey("max"))
                {
                    throw new PhysicsException("PHY2002", $"Replay '{name}[{index}]' only accepts min/max when mode is 'limited'.");
                }
                result[index] = new SixDofLimit(mode);
            }
        }
        return result;
    }

    private static SixDofAxisMode ParseSixDofMode(string value) => value switch
    {
        "fixed" => SixDofAxisMode.Fixed,
        "free" => SixDofAxisMode.Free,
        "limited" => SixDofAxisMode.Limited,
        _ => throw new PhysicsException("PHY2002", $"Unknown 6DOF axis mode '{value}'."),
    };

    private static JsonArray WriteSixDofLimits(SixDofLimit[] limits)
    {
        var array = new JsonArray();
        foreach (var limit in limits)
        {
            var item = new JsonObject
            {
                ["mode"] = limit.Mode switch
                {
                    SixDofAxisMode.Fixed => "fixed",
                    SixDofAxisMode.Free => "free",
                    SixDofAxisMode.Limited => "limited",
                    _ => throw new PhysicsException("PHY2002", $"Unknown 6DOF axis mode '{limit.Mode}'."),
                },
            };
            if (limit.Mode == SixDofAxisMode.Limited)
            {
                item["min"] = limit.Min;
                item["max"] = limit.Max;
            }
            array.Add((JsonNode)item);
        }
        return array;
    }

    private static bool IsIdentityQuat(Quat value) => value == default || value == Quat.Identity;
}
