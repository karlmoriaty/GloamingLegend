// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using GloamingLegend.Physics;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class PhysicsCli
{
    internal static int Run(string[] args, TextWriter output, TextWriter error)
    {
        var command = args.Length == 0 ? "help" : args[0];
        if (command is "help" or "--help" or "-h")
        {
            WriteHelp(output);
            return 0;
        }
        if (command == "scene")
        {
            return RunScene(args, output, error);
        }
        if (command != "simulate")
        {
            throw new ArgumentException($"Unknown physics command '{command}'; expected simulate|scene.");
        }
        string? input = null;
        string? outputPath = null;
        var json = false;
        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--json":
                    json = true;
                    break;
                case "--input" or "-i":
                    if (++index >= args.Length) throw new ArgumentException("--input requires a value.");
                    input = args[index];
                    break;
                case "--output" or "-o":
                    if (++index >= args.Length) throw new ArgumentException("--output requires a value.");
                    outputPath = args[index];
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("physics simulate accepts a single replay path.");
                    input = args[index];
                    break;
            }
        }
        if (input is null)
        {
            throw new ArgumentException("physics simulate requires a replay JSON path.");
        }
        var fullInput = Path.GetFullPath(input);
        if (!File.Exists(fullInput))
        {
            throw new FileNotFoundException($"Replay file '{input}' was not found.", fullInput);
        }
        ReplayDefinition definition;
        ReplayResult result;
        try
        {
            definition = ReplayJson.Parse(File.ReadAllText(fullInput, Encoding.UTF8));
            result = ReplayRunner.RunVerified(definition);
        }
        catch (PhysicsException exception)
        {
            error.WriteLine(string.Create(CultureInfo.InvariantCulture, $"{exception.Code}: {exception.Message}"));
            return 1;
        }
        var payload = ReplayJson.WriteResult(result);
        if (outputPath is not null)
        {
            var fullOutput = Path.GetFullPath(outputPath);
            var directory = Path.GetDirectoryName(fullOutput);
            if (!string.IsNullOrEmpty(directory))
            {
                Directory.CreateDirectory(directory);
            }
            File.WriteAllText(fullOutput, payload + "\n", new UTF8Encoding(false));
        }
        if (json)
        {
            output.WriteLine(payload);
        }
        else
        {
            output.WriteLine(string.Create(
                CultureInfo.InvariantCulture,
                $"physics replay: ok deterministic={result.Deterministic.ToString().ToLowerInvariant()} steps={result.Steps} bodies={result.FinalBodies.Count} commands={result.CommandsApplied} stateHash={result.StateHash}"));
        }
        return 0;
    }

    private static int RunScene(string[] args, TextWriter output, TextWriter error)
    {
        string? input = null;
        string? emitReplay = null;
        var steps = 0;
        var json = false;
        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--json":
                    json = true;
                    break;
                case "--input" or "-i":
                    if (++index >= args.Length) throw new ArgumentException("--input requires a value.");
                    input = args[index];
                    break;
                case "--emit-replay":
                    if (++index >= args.Length) throw new ArgumentException("--emit-replay requires a value.");
                    emitReplay = args[index];
                    break;
                case "--steps":
                    if (++index >= args.Length || !int.TryParse(args[index], NumberStyles.None, CultureInfo.InvariantCulture, out steps) || steps < 0 || steps > ReplayDefinition.MaxSteps)
                    {
                        throw new ArgumentException($"--steps requires an integer within 0..{ReplayDefinition.MaxSteps}.");
                    }
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("physics scene accepts a single scene JSON path.");
                    input = args[index];
                    break;
            }
        }
        if (input is null)
        {
            throw new ArgumentException("physics scene requires a scene JSON path.");
        }
        var scene = SceneJsonSerializer.Load(input);
        var physics = scene.Physics;
        var declared = physics is not null;
        var gravity = physics?.Gravity ?? [0d, -9.81, 0d];
        var fixedDelta = physics?.FixedDeltaSeconds ?? 1.0 / 60.0;
        var replayBodies = -1;
        if (emitReplay is not null)
        {
            ReplayDefinition definition;
            try
            {
                definition = BuildSceneReplay(scene, steps);
            }
            catch (PhysicsException exception)
            {
                error.WriteLine(string.Create(CultureInfo.InvariantCulture, $"{exception.Code}: {exception.Message}"));
                return 1;
            }
            var fullOutput = Path.GetFullPath(emitReplay);
            var directory = Path.GetDirectoryName(fullOutput);
            if (!string.IsNullOrEmpty(directory))
            {
                Directory.CreateDirectory(directory);
            }
            File.WriteAllText(fullOutput, ReplayJson.Write(definition) + "\n", new UTF8Encoding(false));
            replayBodies = definition.Bodies.Count;
        }
        if (json)
        {
            var replayPart = replayBodies >= 0 ? string.Create(CultureInfo.InvariantCulture, $",\"replayBodies\":{replayBodies},\"steps\":{steps}") : string.Empty;
            output.WriteLine(string.Create(
                CultureInfo.InvariantCulture,
                $"{{\"scene\":\"{scene.Id}\",\"hasPhysics\":{(declared ? "true" : "false")},\"gravity\":[{gravity[0]:R},{gravity[1]:R},{gravity[2]:R}],\"fixedDeltaSeconds\":{fixedDelta:R}{replayPart}}}"));
        }
        else
        {
            var replayPart = replayBodies >= 0 ? string.Create(CultureInfo.InvariantCulture, $" replay={emitReplay} replayBodies={replayBodies} steps={steps}") : string.Empty;
            output.WriteLine(string.Create(
                CultureInfo.InvariantCulture,
                $"physics scene: id={scene.Id} physics={(declared ? "declared" : "defaults")} gravity=[{gravity[0]:0.###},{gravity[1]:0.###},{gravity[2]:0.###}] fixedDeltaSeconds={fixedDelta:0.######}{replayPart}"));
        }
        return 0;
    }

    private static ReplayDefinition BuildSceneReplay(SceneDocument scene, int steps)
    {
        var physics = scene.Physics;
        var gravity = physics?.Gravity ?? [0d, -9.81, 0d];
        var definition = new ReplayDefinition
        {
            Steps = steps,
            FixedDeltaSeconds = (float)(physics?.FixedDeltaSeconds ?? 1.0 / 60.0),
            Gravity = new Vec3((float)gravity[0], (float)gravity[1], (float)gravity[2]),
            CollisionMatrix = physics?.CollisionMatrix?.ToArray(),
            Solver = physics?.Solver is { } solverSettings
                ? new GloamingLegend.Physics.PhysicsSolverSettings
                {
                    VelocitySteps = solverSettings.VelocitySteps,
                    PositionSteps = solverSettings.PositionSteps,
                    Baumgarte = (float)solverSettings.Baumgarte,
                    SpeculativeContactDistance = (float)solverSettings.SpeculativeContactDistance,
                    PenetrationSlop = (float)solverSettings.PenetrationSlop,
                    MinVelocityForRestitution = (float)solverSettings.MinVelocityForRestitution,
                    TimeBeforeSleep = (float)solverSettings.TimeBeforeSleep,
                    PointVelocitySleepThreshold = (float)solverSettings.PointVelocitySleepThreshold,
                }
                : null,
        };
        var byId = new Dictionary<string, SceneNode>(StringComparer.Ordinal);
        foreach (var item in scene.Nodes)
        {
            byId[item.Id] = item;
        }
        var bodyIndexByNode = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var node in scene.Nodes)
        {
            PhysicsMotionType? motion = node.PhysicsBody is { } bodySettings
                ? bodySettings.Motion switch
                {
                    PhysicsMotionKind.Static => PhysicsMotionType.Static,
                    PhysicsMotionKind.Dynamic => PhysicsMotionType.Dynamic,
                    PhysicsMotionKind.Kinematic => PhysicsMotionType.Kinematic,
                    _ => null,
                }
                : node.Tags.Contains("physics:dynamic")
                    ? PhysicsMotionType.Dynamic
                    : node.Tags.Contains("physics:kinematic")
                        ? PhysicsMotionType.Kinematic
                        : node.Tags.Contains("physics:static") ? PhysicsMotionType.Static : null;
            if (motion is null)
            {
                continue;
            }
            PhysicsShapeKind shape;
            float[] parameters;
            float[]? points = null;
            float[]? vertices = null;
            int[]? indices = null;
            var explicitBody = node.PhysicsBody;
            if (explicitBody?.Shape is { } explicitShape)
            {
                switch (explicitShape)
                {
                    case PhysicsBodyShapeKind.Box:
                        shape = PhysicsShapeKind.Box;
                        parameters = ShapeParameters(explicitBody, 3, node.Id);
                        break;
                    case PhysicsBodyShapeKind.Sphere:
                        shape = PhysicsShapeKind.Sphere;
                        parameters = ShapeParameters(explicitBody, 1, node.Id);
                        break;
                    case PhysicsBodyShapeKind.Plane:
                        if (motion != PhysicsMotionType.Static)
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' uses an explicit plane shape, which only supports physics:static.");
                        }
                        if (explicitBody.Trigger)
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' uses an explicit plane shape, which cannot be a trigger.");
                        }
                        shape = PhysicsShapeKind.Plane;
                        parameters = [];
                        break;
                    case PhysicsBodyShapeKind.Convex:
                        shape = PhysicsShapeKind.ConvexHull;
                        parameters = [];
                        points = ShapeNumbers(explicitBody.Points, "points", node.Id);
                        break;
                    case PhysicsBodyShapeKind.Trimesh:
                        if (motion != PhysicsMotionType.Static)
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' uses an explicit trimesh shape, which only supports physics:static.");
                        }
                        if (explicitBody.Indices is not { Count: > 0 } indexValues)
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' explicit trimesh shape requires 'indices'.");
                        }
                        shape = PhysicsShapeKind.Trimesh;
                        parameters = [];
                        vertices = ShapeNumbers(explicitBody.Vertices, "vertices", node.Id);
                        indices = indexValues.ToArray();
                        break;
                    default:
                        throw new PhysicsException("PHY2002", $"Node '{node.Id}' has unknown explicit physics shape '{explicitShape}'.");
                }
            }
            else
            {
                if (node.Geometry is not { } geometry)
                {
                    throw new PhysicsException("PHY2002", $"Node '{node.Id}' is physics-tagged but has no geometry.");
                }
                switch (geometry.Kind)
                {
                    case GeometryKind.Box when geometry.Size is { Count: 3 } size && size[0] > 0 && size[1] > 0 && size[2] > 0:
                        shape = PhysicsShapeKind.Box;
                        parameters = [(float)(size[0] / 2.0), (float)(size[1] / 2.0), (float)(size[2] / 2.0)];
                        break;
                    case GeometryKind.Sphere when geometry.Radius is > 0:
                        shape = PhysicsShapeKind.Sphere;
                        parameters = [(float)geometry.Radius.Value];
                        break;
                    case GeometryKind.Plane:
                        if (motion != PhysicsMotionType.Static)
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' uses a plane geometry, which only supports physics:static.");
                        }
                        if (node.PhysicsBody is { Trigger: true })
                        {
                            throw new PhysicsException("PHY2002", $"Node '{node.Id}' uses a plane geometry, which cannot be a trigger.");
                        }
                        shape = PhysicsShapeKind.Plane;
                        parameters = [];
                        break;
                    default:
                        throw new PhysicsException("PHY2002", $"Node '{node.Id}' cannot be mapped to a physics shape (supported: box with size, sphere with radius, static plane, or explicit physicsBody.shape convex/trimesh).");
                }
            }
            var (position, orientation, _) = ResolveWorldTransform(node, byId, 0);
            var friction = node.PhysicsBody is { } frictionSource ? (float)frictionSource.Friction : 0.5f;
            var restitution = node.PhysicsBody is { } restitutionSource ? (float)restitutionSource.Restitution : 0f;
            var linearDamping = node.PhysicsBody is { } linearDampingSource ? (float)linearDampingSource.LinearDamping : 0.05f;
            var angularDamping = node.PhysicsBody is { } angularDampingSource ? (float)angularDampingSource.AngularDamping : 0.05f;
            var collisionLayer = node.PhysicsBody is { } collisionLayerSource ? collisionLayerSource.CollisionLayer : 0;
            var trigger = node.PhysicsBody is { Trigger: true };
            bodyIndexByNode[node.Id] = definition.Bodies.Count;
            definition.Bodies.Add(new ReplayBody(shape, motion.Value, parameters, position, orientation, friction, restitution, linearDamping, angularDamping, collisionLayer, trigger, points, vertices, indices));
        }
        if (definition.Bodies.Count == 0)
        {
            throw new PhysicsException("PHY2002", "Scene has no nodes tagged physics:static, physics:dynamic or physics:kinematic.");
        }
        if (physics is { Joints.Count: > 0 })
        {
            if (steps == 0)
            {
                throw new PhysicsException("PHY2002", "Physics joints require --steps greater than zero when emitting a replay.");
            }
            foreach (var joint in physics.Joints)
            {
                if (!bodyIndexByNode.TryGetValue(joint.BodyA, out var bodyA) || !bodyIndexByNode.TryGetValue(joint.BodyB, out var bodyB))
                {
                    throw new PhysicsException("PHY2002", $"Physics joint '{joint.Id}' references a node without a physics body.");
                }
                var pointA = ToVec3(joint.PointA);
                var pointB = ToVec3(joint.PointB);
                var axis = joint.Axis is null ? default : ToVec3(joint.Axis);
                var limitMin = joint.Min is { } min ? (float)min : float.NaN;
                var limitMax = joint.Max is { } max ? (float)max : float.NaN;
                definition.Commands.Add(joint.Kind switch
                {
                    PhysicsJointKind.Distance => new ReplayCommand(0, ReplayCommandKind.AddDistanceConstraint, bodyA, pointA, SecondBodyIndex: bodyB, SecondPoint: pointB, MinDistance: (float)joint.Min!.Value, MaxDistance: (float)joint.Max!.Value, SpringFrequency: joint.SpringFrequency is { } springFrequency ? (float)springFrequency : 0f, SpringDamping: joint.SpringDamping is { } springDamping ? (float)springDamping : 0f),
                    PhysicsJointKind.Point => new ReplayCommand(0, ReplayCommandKind.AddPointConstraint, bodyA, pointA, SecondBodyIndex: bodyB, SecondPoint: pointB),
                    PhysicsJointKind.Hinge => new ReplayCommand(0, ReplayCommandKind.AddHingeConstraint, bodyA, pointA, SecondBodyIndex: bodyB, SecondPoint: pointB, Axis: axis, LimitMin: limitMin, LimitMax: limitMax),
                    PhysicsJointKind.Slider => new ReplayCommand(0, ReplayCommandKind.AddSliderConstraint, bodyA, pointA, SecondBodyIndex: bodyB, SecondPoint: pointB, Axis: axis, LimitMin: limitMin, LimitMax: limitMax),
                    PhysicsJointKind.SixDof => new ReplayCommand(0, ReplayCommandKind.AddSixDofConstraint, bodyA, pointA, SecondBodyIndex: bodyB, SecondPoint: pointB, SpringFrequency: joint.SpringFrequency is { } sixSpringFrequency ? (float)sixSpringFrequency : 0f, SpringDamping: joint.SpringDamping is { } sixSpringDamping ? (float)sixSpringDamping : 0f, AxisX: joint.AxisX is null ? new Vec3(1f, 0f, 0f) : ToVec3(joint.AxisX), AxisY: joint.AxisY is null ? new Vec3(0f, 1f, 0f) : ToVec3(joint.AxisY), LinearLimits: ToSixDofLimits(joint.LinearLimits!), AngularLimits: ToSixDofLimits(joint.AngularLimits!), AxisX2: joint.AxisX2 is not null ? ToVec3(joint.AxisX2) : joint.AxisX is null ? new Vec3(1f, 0f, 0f) : ToVec3(joint.AxisX), AxisY2: joint.AxisY2 is not null ? ToVec3(joint.AxisY2) : joint.AxisY is null ? new Vec3(0f, 1f, 0f) : ToVec3(joint.AxisY)),
                    _ => throw new PhysicsException("PHY2002", $"Unknown physics joint kind '{joint.Kind}'."),
                });
            }
        }
        return definition;
    }

    private static float[] ShapeParameters(PhysicsBodySettings settings, int expected, string nodeId)
    {
        if (settings.Params is not { } values || values.Count != expected)
        {
            throw new PhysicsException("PHY2002", $"Node '{nodeId}' explicit physics shape requires {expected} params.");
        }
        return values.Select(static value => (float)value).ToArray();
    }

    private static float[] ShapeNumbers(IReadOnlyList<double>? values, string field, string nodeId)
    {
        if (values is not { Count: > 0 })
        {
            throw new PhysicsException("PHY2002", $"Node '{nodeId}' explicit physics shape requires '{field}'.");
        }
        return values.Select(static value => (float)value).ToArray();
    }

    /// <summary>
    /// Accumulates parent -> child translation, rotation and scale (TRS) along ParentId links so tagged bodies use world-space transforms.
    /// </summary>
    private static (Vec3 Translation, Quat Rotation, Vec3 Scale) ResolveWorldTransform(SceneNode node, IReadOnlyDictionary<string, SceneNode> byId, int depth)
    {
        if (depth > 64)
        {
            throw new PhysicsException("PHY2002", $"Node '{node.Id}' parent chain exceeds 64 levels (possible cycle).");
        }
        var localTranslation = ToVec3(node.Transform.Translation, 0f, 0f, 0f);
        var localRotation = ToQuat(node.Transform.Rotation);
        var localScale = ToVec3(node.Transform.Scale, 1f, 1f, 1f);
        if (!string.IsNullOrEmpty(node.ParentId) && byId.TryGetValue(node.ParentId, out var parent))
        {
            var (parentTranslation, parentRotation, parentScale) = ResolveWorldTransform(parent, byId, depth + 1);
            var scaled = new Vec3(localTranslation.X * parentScale.X, localTranslation.Y * parentScale.Y, localTranslation.Z * parentScale.Z);
            var rotated = RotateVector(parentRotation, scaled);
            return (
                new Vec3(parentTranslation.X + rotated.X, parentTranslation.Y + rotated.Y, parentTranslation.Z + rotated.Z),
                MultiplyQuaternions(parentRotation, localRotation),
                new Vec3(parentScale.X * localScale.X, parentScale.Y * localScale.Y, parentScale.Z * localScale.Z));
        }
        return (localTranslation, localRotation, localScale);
    }

        private static Vec3 ToVec3(IReadOnlyList<double> values) => new((float)values[0], (float)values[1], (float)values[2]);

        private static SixDofLimit[] ToSixDofLimits(IReadOnlyList<PhysicsAxisLimit> limits) => limits.Select(item => new SixDofLimit(
            item.Mode switch
            {
                PhysicsAxisMode.Fixed => SixDofAxisMode.Fixed,
                PhysicsAxisMode.Free => SixDofAxisMode.Free,
                PhysicsAxisMode.Limited => SixDofAxisMode.Limited,
                _ => throw new PhysicsException("PHY2002", $"Unknown physics axis mode '{item.Mode}'."),
            },
            item.Min is { } min ? (float)min : 0f,
            item.Max is { } max ? (float)max : 0f)).ToArray();

        private static Vec3 ToVec3(IReadOnlyList<double> values, float defaultX, float defaultY, float defaultZ)
    {
        return values.Count == 3
            ? new Vec3((float)values[0], (float)values[1], (float)values[2])
            : new Vec3(defaultX, defaultY, defaultZ);
    }

    private static Quat ToQuat(IReadOnlyList<double> values)
    {
        return values.Count == 4
            ? new Quat((float)values[0], (float)values[1], (float)values[2], (float)values[3])
            : Quat.Identity;
    }

    private static Quat MultiplyQuaternions(Quat a, Quat b)
    {
        return new Quat(
            a.W * b.X + a.X * b.W + a.Y * b.Z - a.Z * b.Y,
            a.W * b.Y - a.X * b.Z + a.Y * b.W + a.Z * b.X,
            a.W * b.Z + a.X * b.Y - a.Y * b.X + a.Z * b.W,
            a.W * b.W - a.X * b.X - a.Y * b.Y - a.Z * b.Z);
    }

    private static Vec3 RotateVector(Quat q, Vec3 v)
    {
        var tx = 2f * (q.Y * v.Z - q.Z * v.Y);
        var ty = 2f * (q.Z * v.X - q.X * v.Z);
        var tz = 2f * (q.X * v.Y - q.Y * v.X);
        return new Vec3(
            v.X + q.W * tx + (q.Y * tz - q.Z * ty),
            v.Y + q.W * ty + (q.Z * tx - q.X * tz),
            v.Z + q.W * tz + (q.X * ty - q.Y * tx));
    }

    private static void WriteHelp(TextWriter output)
    {
        output.WriteLine("Physics (M13):");
        output.WriteLine("  gloaming physics simulate <replay.json> [--json] [--output <result.json>]");
        output.WriteLine("  Runs the fixed-step Jolt replay twice and reports whether both runs produced the same SHA-256 state hash.");
        output.WriteLine("  gloaming physics scene <scene.json> [--json] [--emit-replay <replay.json>] [--steps <n>]");
        output.WriteLine("  Reads the scene's top-level physics segment (or reports defaults when absent) and can emit a replay from physics-tagged nodes.");
    }
}
