// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;
using GloamingLegend.Editor.Commands;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Workbench;

internal static class WorkbenchCommandFactory
{
    public static IEditorCommand Create(SceneDocument document, string command, JsonElement args)
    {
        if (args.ValueKind != JsonValueKind.Object)
        {
            throw Invalid("args 必须是对象。");
        }

        return command switch
        {
            "renameNode" => new RenameNodeCommand(RequireString(args, "nodeId"), RequireString(args, "name")),
            "setNodeTransform" => new SetNodeTransformCommand(
                RequireString(args, "nodeId"),
                RequireNumbers(args, "translation", 3),
                RequireNumbers(args, "rotation", 4),
                RequireNumbers(args, "scale", 3)),
            "setMaterialProperty" => CreateMaterialProperty(args),
            "setLightProperty" => CreateLightProperty(args),
            "setCameraProperty" => CreateCameraProperty(args),
            "setEnvironment" => CreateEnvironment(document, args),
            "setPhysics" => CreatePhysics(document, args),
            "setPhysicsSolver" => CreatePhysicsSolver(document, args),
            "setPhysicsCollisionMatrix" => CreatePhysicsCollisionMatrix(document, args),
            "setPhysicsJoints" => CreatePhysicsJoints(document, args),
            "setPhysicsBody" => CreatePhysicsBody(document, args),
            "applyLightingPreset" => new ApplyLightingPresetCommand(RequireString(args, "preset")),
            "addNode" => CreateAddNode(args),
            "deleteNode" => new DeleteNodeCommand(RequireString(args, "nodeId")),
            "duplicateNode" => new DuplicateNodeCommand(RequireString(args, "nodeId"), RequireString(args, "newId")),
            "moveAnimationKeyframe" => new MoveAnimationKeyframeCommand(
                RequireString(args, "clipId"),
                RequireInt(RequireProperty(args, "trackIndex"), "trackIndex"),
                RequireInt(RequireProperty(args, "keyframeIndex"), "keyframeIndex"),
                RequireDouble(RequireProperty(args, "newTime"), "newTime")),
            "setAnimationClipRange" => new SetAnimationClipRangeCommand(
                RequireString(args, "clipId"),
                RequireDouble(RequireProperty(args, "start"), "start"),
                RequireDouble(RequireProperty(args, "end"), "end")),
            _ => throw new WorkbenchBridgeException(WorkbenchErrorCodes.UnknownCommand, $"未知命令 '{command}'。"),
        };
    }

    private static IEditorCommand CreateMaterialProperty(JsonElement args)
    {
        var materialId = RequireString(args, "materialId");
        var property = ParseEnum<MaterialProperty>(RequireString(args, "property"), "property");
        var value = RequireValue(args);
        object? parsed = property switch
        {
            MaterialProperty.BaseColor => RequireNumbers(value, 4, "value"),
            MaterialProperty.Metallic => RequireDouble(value, "value"),
            MaterialProperty.Roughness => RequireDouble(value, "value"),
            MaterialProperty.Emissive => RequireNumbers(value, 3, "value"),
            MaterialProperty.DoubleSided => RequireBool(value, "value"),
            MaterialProperty.AlphaMode => ParseEnum<AlphaMode>(RequireText(value, "value"), "value"),
            MaterialProperty.AlphaCutoff => value.ValueKind == JsonValueKind.Null ? null : RequireDouble(value, "value"),
            MaterialProperty.EmissiveStrength or MaterialProperty.Clearcoat or MaterialProperty.ClearcoatRoughness =>
                RequireDouble(value, "value"),
            _ => throw Invalid($"不支持的材质属性 '{property}'。"),
        };
        return new SetMaterialPropertyCommand(materialId, property, parsed);
    }

    private static IEditorCommand CreateLightProperty(JsonElement args)
    {
        var nodeId = RequireString(args, "nodeId");
        var property = ParseEnum<LightProperty>(RequireString(args, "property"), "property");
        var value = RequireValue(args);
        object? parsed = property switch
        {
            LightProperty.Kind => ParseEnum<LightKind>(RequireText(value, "value"), "value"),
            LightProperty.Color => RequireNumbers(value, 3, "value"),
            LightProperty.Intensity => RequireDouble(value, "value"),
            LightProperty.Range or LightProperty.InnerConeAngle or LightProperty.OuterConeAngle =>
                value.ValueKind == JsonValueKind.Null ? null : RequireDouble(value, "value"),
            _ => throw Invalid($"不支持的灯光属性 '{property}'。"),
        };
        return new SetLightPropertyCommand(nodeId, property, parsed);
    }

    private static IEditorCommand CreateCameraProperty(JsonElement args)
    {
        var nodeId = RequireString(args, "nodeId");
        var property = ParseEnum<CameraProperty>(RequireString(args, "property"), "property");
        var value = RequireValue(args);
        object? parsed = property switch
        {
            CameraProperty.Kind => ParseEnum<CameraKind>(RequireText(value, "value"), "value"),
            CameraProperty.AspectRatio or CameraProperty.Yfov or CameraProperty.Znear or CameraProperty.Zfar or CameraProperty.Xmag or CameraProperty.Ymag =>
                value.ValueKind == JsonValueKind.Null ? null : RequireDouble(value, "value"),
            _ => throw Invalid($"不支持的相机属性 '{property}'。"),
        };
        return new SetCameraPropertyCommand(nodeId, property, parsed);
    }

    private static IEditorCommand CreateEnvironment(SceneDocument document, JsonElement args)
    {
        var next = SceneCloner.Clone(document.Environment);
        if (args.TryGetProperty("backgroundColor", out var backgroundColor))
        {
            next.BackgroundColor = RequireNumbers(backgroundColor, 3, "backgroundColor");
        }
        if (args.TryGetProperty("ambientColor", out var ambientColor))
        {
            next.AmbientColor = RequireNumbers(ambientColor, 3, "ambientColor");
        }
        if (args.TryGetProperty("ambientIntensity", out var ambientIntensity))
        {
            next.AmbientIntensity = RequireDouble(ambientIntensity, "ambientIntensity");
        }
        if (args.TryGetProperty("exposure", out var exposure))
        {
            next.Exposure = RequireDouble(exposure, "exposure");
        }
        if (args.TryGetProperty("toneMapping", out var toneMapping))
        {
            next.ToneMapping = ParseEnum<ToneMappingKind>(RequireText(toneMapping, "toneMapping"), "toneMapping");
        }
        if (args.TryGetProperty("preset", out var preset))
        {
            next.Preset = RequireString(args, "preset");
        }
        if (args.TryGetProperty("hdri", out var hdri))
        {
            next.Hdri = hdri.ValueKind == JsonValueKind.Null ? null : RequireText(hdri, "hdri");
        }
        if (args.TryGetProperty("environmentIntensity", out var environmentIntensity))
        {
            next.EnvironmentIntensity = RequireDouble(environmentIntensity, "environmentIntensity");
        }
        if (args.TryGetProperty("rotationY", out var rotationY))
        {
            next.RotationY = RequireDouble(rotationY, "rotationY");
        }
        if (args.TryGetProperty("post", out var postElement))
        {
            next.Post = ApplyPostPatch(SceneCloner.ClonePost(next.Post), postElement);
        }
        return new SetEnvironmentCommand(next);
    }

    private static IEditorCommand CreatePhysics(SceneDocument document, JsonElement args)
    {
        var enabled = document.Physics is not null;
        if (args.TryGetProperty("enabled", out var enabledElement))
        {
            enabled = RequireBool(enabledElement, "enabled");
        }
        if (!enabled)
        {
            return new SetPhysicsCommand(null);
        }
        var next = document.Physics is null ? new PhysicsSettings() : SceneCloner.ClonePhysics(document.Physics);
        if (args.TryGetProperty("gravity", out var gravity))
        {
            next.Gravity = RequireNumbers(gravity, 3, "gravity");
        }
        if (args.TryGetProperty("fixedDeltaSeconds", out var fixedDelta))
        {
            next.FixedDeltaSeconds = RequireDouble(fixedDelta, "fixedDeltaSeconds");
        }
        return new SetPhysicsCommand(next);
    }

    private static IEditorCommand CreatePhysicsSolver(SceneDocument document, JsonElement args)
    {
        var existing = document.Physics?.Solver;
        var enabled = existing is not null;
        if (args.TryGetProperty("enabled", out var enabledElement))
        {
            enabled = RequireBool(enabledElement, "enabled");
        }
        if (document.Physics is null)
        {
            throw new InvalidOperationException("Physics settings are not enabled.");
        }
        if (!enabled)
        {
            return new SetPhysicsSolverCommand(null);
        }
        var next = existing is null ? new PhysicsSolverSettings() : SceneCloner.ClonePhysicsSolver(existing);
        if (args.TryGetProperty("velocitySteps", out var velocitySteps))
        {
            next.VelocitySteps = RequireInt(velocitySteps, "velocitySteps");
        }
        if (args.TryGetProperty("positionSteps", out var positionSteps))
        {
            next.PositionSteps = RequireInt(positionSteps, "positionSteps");
        }
        if (args.TryGetProperty("baumgarte", out var baumgarte))
        {
            next.Baumgarte = RequireDouble(baumgarte, "baumgarte");
        }
        if (args.TryGetProperty("speculativeContactDistance", out var speculativeContactDistance))
        {
            next.SpeculativeContactDistance = RequireDouble(speculativeContactDistance, "speculativeContactDistance");
        }
        if (args.TryGetProperty("penetrationSlop", out var penetrationSlop))
        {
            next.PenetrationSlop = RequireDouble(penetrationSlop, "penetrationSlop");
        }
        if (args.TryGetProperty("minVelocityForRestitution", out var minVelocityForRestitution))
        {
            next.MinVelocityForRestitution = RequireDouble(minVelocityForRestitution, "minVelocityForRestitution");
        }
        if (args.TryGetProperty("timeBeforeSleep", out var timeBeforeSleep))
        {
            next.TimeBeforeSleep = RequireDouble(timeBeforeSleep, "timeBeforeSleep");
        }
        if (args.TryGetProperty("pointVelocitySleepThreshold", out var pointVelocitySleepThreshold))
        {
            next.PointVelocitySleepThreshold = RequireDouble(pointVelocitySleepThreshold, "pointVelocitySleepThreshold");
        }
        return new SetPhysicsSolverCommand(next);
    }

    private static IEditorCommand CreatePhysicsCollisionMatrix(SceneDocument document, JsonElement args)
    {
        var existing = document.Physics?.CollisionMatrix;
        var enabled = existing is not null;
        if (args.TryGetProperty("enabled", out var enabledElement))
        {
            enabled = RequireBool(enabledElement, "enabled");
        }
        if (document.Physics is null)
        {
            throw new InvalidOperationException("Physics settings are not enabled.");
        }
        if (!enabled)
        {
            return new SetPhysicsCollisionMatrixCommand(null);
        }
        var next = existing is null
            ? Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray()
            : existing.ToArray();
        if (args.TryGetProperty("matrix", out var matrix))
        {
            next = RequireLongs(matrix, 32, "matrix");
        }
        return new SetPhysicsCollisionMatrixCommand(next);
    }

    private static IEditorCommand CreatePhysicsJoints(SceneDocument document, JsonElement args)
    {
        if (document.Physics is null)
        {
            throw new InvalidOperationException("Physics settings are not enabled.");
        }
        var jointsElement = RequireProperty(args, "joints");
        if (jointsElement.ValueKind != JsonValueKind.Array)
        {
            throw Invalid("字段 'joints' 必须是数组。");
        }
        var joints = new List<PhysicsJointSettings>();
        var index = 0;
        foreach (var item in jointsElement.EnumerateArray())
        {
            joints.Add(ParsePhysicsJoint(item, $"joints[{index}]"));
            index++;
        }
        return new SetPhysicsJointsCommand(joints);
    }

    private static PhysicsJointSettings ParsePhysicsJoint(JsonElement element, string path)
    {
        if (element.ValueKind != JsonValueKind.Object)
        {
            throw Invalid($"字段 '{path}' 必须是对象。");
        }
        var joint = new PhysicsJointSettings
        {
            Id = RequireNestedString(element, "id", path),
            Kind = ParseEnum<PhysicsJointKind>(RequireNestedString(element, "kind", path), $"{path}.kind"),
            BodyA = RequireNestedString(element, "bodyA", path),
            BodyB = RequireNestedString(element, "bodyB", path),
            PointA = RequireNestedNumbers(element, "pointA", 3, path),
            PointB = RequireNestedNumbers(element, "pointB", 3, path),
            Min = OptionalDouble(element, "min", path),
            Max = OptionalDouble(element, "max", path),
            SpringFrequency = OptionalDouble(element, "springFrequency", path),
            SpringDamping = OptionalDouble(element, "springDamping", path),
            LinearLimits = OptionalAxisLimits(element, "linearLimits", path),
            AngularLimits = OptionalAxisLimits(element, "angularLimits", path),
        };
        if (element.TryGetProperty("axis", out var axis) && axis.ValueKind != JsonValueKind.Null)
        {
            joint.Axis = RequireNumbers(axis, 3, $"{path}.axis");
        }
        if (element.TryGetProperty("axisX", out var axisX) && axisX.ValueKind != JsonValueKind.Null)
        {
            joint.AxisX = RequireNumbers(axisX, 3, $"{path}.axisX");
        }
        if (element.TryGetProperty("axisY", out var axisY) && axisY.ValueKind != JsonValueKind.Null)
        {
            joint.AxisY = RequireNumbers(axisY, 3, $"{path}.axisY");
        }
        if (element.TryGetProperty("axisX2", out var axisX2) && axisX2.ValueKind != JsonValueKind.Null)
        {
            joint.AxisX2 = RequireNumbers(axisX2, 3, $"{path}.axisX2");
        }
        if (element.TryGetProperty("axisY2", out var axisY2) && axisY2.ValueKind != JsonValueKind.Null)
        {
            joint.AxisY2 = RequireNumbers(axisY2, 3, $"{path}.axisY2");
        }
        return joint;
    }

    private static string RequireNestedString(JsonElement element, string name, string path)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String)
        {
            throw Invalid($"缺少字符串字段 '{path}.{name}'。");
        }
        var text = value.GetString();
        if (string.IsNullOrWhiteSpace(text))
        {
            throw Invalid($"字段 '{path}.{name}' 不能为空。");
        }
        return text;
    }

    private static double[] RequireNestedNumbers(JsonElement element, string name, int length, string path)
    {
        if (!element.TryGetProperty(name, out var value))
        {
            throw Invalid($"缺少字段 '{path}.{name}'。");
        }
        return RequireNumbers(value, length, $"{path}.{name}");
    }

    private static double? OptionalDouble(JsonElement element, string name, string path)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }
        return RequireDouble(value, $"{path}.{name}");
    }

    private static IReadOnlyList<PhysicsAxisLimit>? OptionalAxisLimits(JsonElement element, string name, string path)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }
        if (value.ValueKind != JsonValueKind.Array)
        {
            throw Invalid($"字段 '{path}.{name}' 必须是数组或 null。");
        }
        var limits = new List<PhysicsAxisLimit>();
        var index = 0;
        foreach (var item in value.EnumerateArray())
        {
            var itemPath = $"{path}.{name}[{index}]";
            if (item.ValueKind != JsonValueKind.Object)
            {
                throw Invalid($"字段 '{itemPath}' 必须是对象。");
            }
            limits.Add(new PhysicsAxisLimit
            {
                Mode = ParseEnum<PhysicsAxisMode>(RequireNestedString(item, "mode", itemPath), $"{itemPath}.mode"),
                Min = OptionalDouble(item, "min", itemPath),
                Max = OptionalDouble(item, "max", itemPath),
            });
            index++;
        }
        return limits.AsReadOnly();
    }

    private static IEditorCommand CreatePhysicsBody(SceneDocument document, JsonElement args)
    {
        var nodeId = RequireString(args, "nodeId");
        var existing = document.Nodes
            .FirstOrDefault(node => string.Equals(node.Id, nodeId, StringComparison.Ordinal))?
            .PhysicsBody;
        var enabled = existing is not null;
        if (args.TryGetProperty("enabled", out var enabledElement))
        {
            enabled = RequireBool(enabledElement, "enabled");
        }
        if (!enabled)
        {
            return new SetNodePhysicsBodyCommand(nodeId, null);
        }
        var next = existing is null ? new PhysicsBodySettings() : SceneCloner.ClonePhysicsBody(existing);
        if (args.TryGetProperty("motion", out var motion))
        {
            next.Motion = ParseEnum<PhysicsMotionKind>(RequireText(motion, "motion"), "motion");
        }
        if (args.TryGetProperty("friction", out var friction))
        {
            next.Friction = RequireDouble(friction, "friction");
        }
        if (args.TryGetProperty("restitution", out var restitution))
        {
            next.Restitution = RequireDouble(restitution, "restitution");
        }
        if (args.TryGetProperty("linearDamping", out var linearDamping))
        {
            next.LinearDamping = RequireDouble(linearDamping, "linearDamping");
        }
        if (args.TryGetProperty("angularDamping", out var angularDamping))
        {
            next.AngularDamping = RequireDouble(angularDamping, "angularDamping");
        }
        if (args.TryGetProperty("collisionLayer", out var collisionLayer))
        {
            next.CollisionLayer = RequireInt(collisionLayer, "collisionLayer");
        }
        if (args.TryGetProperty("trigger", out var trigger))
        {
            next.Trigger = RequireBool(trigger, "trigger");
        }
        if (args.TryGetProperty("shape", out var shape))
        {
            if (shape.ValueKind == JsonValueKind.Null)
            {
                next.Shape = null;
                next.Params = null;
                next.Points = null;
                next.Vertices = null;
                next.Indices = null;
            }
            else
            {
                next.Shape = ParseEnum<PhysicsBodyShapeKind>(RequireText(shape, "shape"), "shape");
                next.Params = null;
                next.Points = null;
                next.Vertices = null;
                next.Indices = null;
            }
        }
        if (args.TryGetProperty("params", out var shapeParams))
        {
            next.Params = OptionalNumberList(shapeParams, "params");
        }
        if (args.TryGetProperty("points", out var points))
        {
            next.Points = OptionalNumberList(points, "points");
        }
        if (args.TryGetProperty("vertices", out var vertices))
        {
            next.Vertices = OptionalNumberList(vertices, "vertices");
        }
        if (args.TryGetProperty("indices", out var indices))
        {
            next.Indices = OptionalIntList(indices, "indices");
        }
        return new SetNodePhysicsBodyCommand(nodeId, next);
    }

    private static PostSettings? ApplyPostPatch(PostSettings? current, JsonElement patch)
    {
        if (patch.ValueKind == JsonValueKind.Null) return null;
        if (patch.ValueKind != JsonValueKind.Object) throw Invalid("字段 'post' 必须是对象或 null。");
        var post = current ?? new PostSettings();
        if (patch.TryGetProperty("bloom", out var bloom))
        {
            if (bloom.ValueKind == JsonValueKind.Null) post.Bloom = null;
            else if (bloom.ValueKind == JsonValueKind.Object)
            {
                var next = post.Bloom ?? new BloomSettings();
                if (bloom.TryGetProperty("threshold", out var threshold)) next.Threshold = RequireDouble(threshold, "post.bloom.threshold");
                if (bloom.TryGetProperty("strength", out var strength)) next.Strength = RequireDouble(strength, "post.bloom.strength");
                if (bloom.TryGetProperty("radius", out var radius)) next.Radius = RequireDouble(radius, "post.bloom.radius");
                post.Bloom = next;
            }
            else throw Invalid("字段 'post.bloom' 必须是对象或 null。");
        }
        if (patch.TryGetProperty("ao", out var ao))
        {
            if (ao.ValueKind == JsonValueKind.Null) post.Ao = null;
            else if (ao.ValueKind == JsonValueKind.Object)
            {
                var next = post.Ao ?? new AmbientOcclusionSettings();
                if (ao.TryGetProperty("enabled", out var enabled)) next.Enabled = RequireBool(enabled, "post.ao.enabled");
                if (ao.TryGetProperty("radius", out var radius)) next.Radius = RequireDouble(radius, "post.ao.radius");
                if (ao.TryGetProperty("intensity", out var intensity)) next.Intensity = RequireDouble(intensity, "post.ao.intensity");
                post.Ao = next;
            }
            else throw Invalid("字段 'post.ao' 必须是对象或 null。");
        }
        if (patch.TryGetProperty("dof", out var dof))
        {
            if (dof.ValueKind == JsonValueKind.Null) post.Dof = null;
            else if (dof.ValueKind == JsonValueKind.Object)
            {
                var next = post.Dof ?? new DepthOfFieldSettings();
                if (dof.TryGetProperty("enabled", out var enabled)) next.Enabled = RequireBool(enabled, "post.dof.enabled");
                if (dof.TryGetProperty("focusDistance", out var focusDistance)) next.FocusDistance = RequireDouble(focusDistance, "post.dof.focusDistance");
                if (dof.TryGetProperty("aperture", out var aperture)) next.Aperture = RequireDouble(aperture, "post.dof.aperture");
                if (dof.TryGetProperty("focalLength", out var focalLength)) next.FocalLength = RequireDouble(focalLength, "post.dof.focalLength");
                post.Dof = next;
            }
            else throw Invalid("字段 'post.dof' 必须是对象或 null。");
        }
        if (patch.TryGetProperty("smaa", out var smaa)) post.Smaa = RequireBool(smaa, "post.smaa");
        if (patch.TryGetProperty("vignette", out var vignette)) post.Vignette = RequireDouble(vignette, "post.vignette");
        if (patch.TryGetProperty("grain", out var grain)) post.Grain = RequireDouble(grain, "post.grain");
        return post;
    }

    private static IEditorCommand CreateAddNode(JsonElement args)
    {
        if (!args.TryGetProperty("node", out var nodeElement) || nodeElement.ValueKind != JsonValueKind.Object)
        {
            throw Invalid("缺少对象字段 'node'。");
        }
        string? parentId = null;
        if (args.TryGetProperty("parentId", out var parentElement) && parentElement.ValueKind != JsonValueKind.Null)
        {
            parentId = RequireText(parentElement, "parentId");
        }
        return new AddNodeCommand(ParseNode(nodeElement), parentId);
    }

    private static SceneNode ParseNode(JsonElement input)
    {
        var node = new SceneNode
        {
            Id = RequireString(input, "id"),
            Name = RequireString(input, "name"),
            Kind = ParseEnum<NodeKind>(RequireString(input, "kind"), "kind"),
        };
        if (input.TryGetProperty("parentId", out var parentId) && parentId.ValueKind == JsonValueKind.String)
        {
            node.ParentId = parentId.GetString();
        }
        if (input.TryGetProperty("opaque", out var opaque))
        {
            node.Opaque = RequireBool(opaque, "opaque");
        }
        if (input.TryGetProperty("transform", out var transform) && transform.ValueKind == JsonValueKind.Object)
        {
            var next = new Transform();
            if (transform.TryGetProperty("translation", out var translation))
            {
                next.Translation = RequireNumbers(translation, 3, "transform.translation");
            }
            if (transform.TryGetProperty("rotation", out var rotation))
            {
                next.Rotation = RequireNumbers(rotation, 4, "transform.rotation");
            }
            if (transform.TryGetProperty("scale", out var scale))
            {
                next.Scale = RequireNumbers(scale, 3, "transform.scale");
            }
            node.Transform = next;
        }
        if (input.TryGetProperty("geometry", out var geometry) && geometry.ValueKind == JsonValueKind.Object)
        {
            node.Geometry = ParseGeometry(geometry);
        }
        if (input.TryGetProperty("light", out var light) && light.ValueKind == JsonValueKind.Object)
        {
            node.Light = ParseLight(light);
        }
        if (input.TryGetProperty("camera", out var camera) && camera.ValueKind == JsonValueKind.Object)
        {
            node.Camera = ParseCamera(camera);
        }
        if (input.TryGetProperty("materialId", out var materialId) && materialId.ValueKind == JsonValueKind.String)
        {
            node.MaterialId = materialId.GetString();
        }
        if (input.TryGetProperty("tags", out var tags) && tags.ValueKind == JsonValueKind.Array)
        {
            node.Tags = tags.EnumerateArray()
                .Select(item => item.ValueKind == JsonValueKind.String ? item.GetString()! : throw Invalid("tags 必须是字符串数组。"))
                .ToArray();
        }
        return node;
    }

    private static GeometryRef ParseGeometry(JsonElement input)
    {
        var kind = ParseEnum<GeometryKind>(RequireString(input, "kind"), "geometry.kind");
        var geometry = new GeometryRef { Kind = kind };
        if (input.TryGetProperty("size", out var size) && size.ValueKind != JsonValueKind.Null)
        {
            if (kind is not (GeometryKind.Box or GeometryKind.Plane))
            {
                throw Invalid("geometry.size 仅适用于 box / plane。");
            }
            geometry.Size = RequireNumbers(size, kind == GeometryKind.Box ? 3 : 2, "geometry.size");
        }
        if (input.TryGetProperty("radius", out var radius) && radius.ValueKind != JsonValueKind.Null)
        {
            geometry.Radius = RequireDouble(radius, "geometry.radius");
        }
        if (input.TryGetProperty("segments", out var segments) && segments.ValueKind != JsonValueKind.Null)
        {
            geometry.Segments = RequireInt(segments, "geometry.segments");
        }
        if (input.TryGetProperty("assetId", out var assetId) && assetId.ValueKind == JsonValueKind.String)
        {
            geometry.AssetId = assetId.GetString();
        }
        if (input.TryGetProperty("uri", out var uri) && uri.ValueKind == JsonValueKind.String)
        {
            geometry.Uri = uri.GetString();
        }
        if (input.TryGetProperty("node", out var node) && node.ValueKind == JsonValueKind.String)
        {
            geometry.Node = node.GetString();
        }
        return geometry;
    }

    private static LightSettings ParseLight(JsonElement input)
    {
        var light = new LightSettings { Kind = ParseEnum<LightKind>(RequireString(input, "kind"), "light.kind") };
        if (input.TryGetProperty("color", out var color))
        {
            light.Color = RequireNumbers(color, 3, "light.color");
        }
        if (input.TryGetProperty("intensity", out var intensity))
        {
            light.Intensity = RequireDouble(intensity, "light.intensity");
        }
        if (input.TryGetProperty("range", out var range) && range.ValueKind != JsonValueKind.Null)
        {
            light.Range = RequireDouble(range, "light.range");
        }
        if (input.TryGetProperty("innerConeAngle", out var innerCone) && innerCone.ValueKind != JsonValueKind.Null)
        {
            light.InnerConeAngle = RequireDouble(innerCone, "light.innerConeAngle");
        }
        if (input.TryGetProperty("outerConeAngle", out var outerCone) && outerCone.ValueKind != JsonValueKind.Null)
        {
            light.OuterConeAngle = RequireDouble(outerCone, "light.outerConeAngle");
        }
        return light;
    }

    private static CameraSettings ParseCamera(JsonElement input)
    {
        var camera = new CameraSettings { Kind = ParseEnum<CameraKind>(RequireString(input, "kind"), "camera.kind") };
        if (input.TryGetProperty("aspectRatio", out var aspectRatio) && aspectRatio.ValueKind != JsonValueKind.Null)
        {
            camera.AspectRatio = RequireDouble(aspectRatio, "camera.aspectRatio");
        }
        if (input.TryGetProperty("yfov", out var yfov) && yfov.ValueKind != JsonValueKind.Null)
        {
            camera.Yfov = RequireDouble(yfov, "camera.yfov");
        }
        if (input.TryGetProperty("znear", out var znear) && znear.ValueKind != JsonValueKind.Null)
        {
            camera.Znear = RequireDouble(znear, "camera.znear");
        }
        if (input.TryGetProperty("zfar", out var zfar) && zfar.ValueKind != JsonValueKind.Null)
        {
            camera.Zfar = RequireDouble(zfar, "camera.zfar");
        }
        if (input.TryGetProperty("xmag", out var xmag) && xmag.ValueKind != JsonValueKind.Null)
        {
            camera.Xmag = RequireDouble(xmag, "camera.xmag");
        }
        if (input.TryGetProperty("ymag", out var ymag) && ymag.ValueKind != JsonValueKind.Null)
        {
            camera.Ymag = RequireDouble(ymag, "camera.ymag");
        }
        return camera;
    }

    private static WorkbenchBridgeException Invalid(string message) => new(WorkbenchErrorCodes.InvalidArguments, message);

    private static JsonElement RequireValue(JsonElement args)
    {
        if (!args.TryGetProperty("value", out var value))
        {
            throw Invalid("缺少字段 'value'。");
        }
        return value;
    }

    private static JsonElement RequireProperty(JsonElement args, string name)
    {
        if (!args.TryGetProperty(name, out var value))
        {
            throw Invalid($"缺少字段 '{name}'。");
        }
        return value;
    }

    private static string RequireString(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String)
        {
            throw Invalid($"缺少字符串字段 '{name}'。");
        }
        var text = value.GetString();
        if (string.IsNullOrWhiteSpace(text))
        {
            throw Invalid($"字段 '{name}' 不能为空。");
        }
        return text;
    }

    private static string RequireText(JsonElement element, string field)
    {
        if (element.ValueKind != JsonValueKind.String)
        {
            throw Invalid($"字段 '{field}' 必须是字符串。");
        }
        var text = element.GetString();
        if (string.IsNullOrWhiteSpace(text))
        {
            throw Invalid($"字段 '{field}' 不能为空。");
        }
        return text;
    }

    private static double RequireDouble(JsonElement element, string field)
    {
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetDouble(out var value) || !double.IsFinite(value))
        {
            throw Invalid($"字段 '{field}' 必须是有限数字。");
        }
        return value;
    }

    private static int RequireInt(JsonElement element, string field)
    {
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt32(out var value))
        {
            throw Invalid($"字段 '{field}' 必须是整数。");
        }
        return value;
    }

    private static long RequireLong(JsonElement element, string field)
    {
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt64(out var value))
        {
            throw Invalid($"字段 '{field}' 必须是整数。");
        }
        return value;
    }

    private static long[] RequireLongs(JsonElement element, int length, string field)
    {
        if (element.ValueKind != JsonValueKind.Array || element.GetArrayLength() != length)
        {
            throw Invalid($"字段 '{field}' 必须是长度 {length} 的整数数组。");
        }
        var values = new long[length];
        var index = 0;
        foreach (var item in element.EnumerateArray())
        {
            values[index] = RequireLong(item, $"{field}[{index}]");
            index++;
        }
        return values;
    }

    private static bool RequireBool(JsonElement element, string field)
    {
        return element.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => throw Invalid($"字段 '{field}' 必须是布尔值。"),
        };
    }

    private static double[] RequireNumbers(JsonElement element, int length, string field)
    {
        if (element.ValueKind != JsonValueKind.Array || element.GetArrayLength() != length)
        {
            throw Invalid($"字段 '{field}' 必须是长度 {length} 的数字数组。");
        }
        var values = new double[length];
        var index = 0;
        foreach (var item in element.EnumerateArray())
        {
            values[index] = RequireDouble(item, $"{field}[{index}]");
            index++;
        }
        return values;
    }

    private static double[] RequireNumbers(JsonElement element, string name, int length)
    {
        if (!element.TryGetProperty(name, out var value))
        {
            throw Invalid($"缺少字段 '{name}'。");
        }
        return RequireNumbers(value, length, name);
    }

    private static List<double>? OptionalNumberList(JsonElement element, string field)
    {
        if (element.ValueKind == JsonValueKind.Null)
        {
            return null;
        }
        if (element.ValueKind != JsonValueKind.Array)
        {
            throw Invalid($"字段 '{field}' 必须是数字数组或 null。");
        }
        var values = new List<double>();
        var index = 0;
        foreach (var item in element.EnumerateArray())
        {
            values.Add(RequireDouble(item, $"{field}[{index}]"));
            index++;
        }
        return values;
    }

    private static List<int>? OptionalIntList(JsonElement element, string field)
    {
        if (element.ValueKind == JsonValueKind.Null)
        {
            return null;
        }
        if (element.ValueKind != JsonValueKind.Array)
        {
            throw Invalid($"字段 '{field}' 必须是整数数组或 null。");
        }
        var values = new List<int>();
        var index = 0;
        foreach (var item in element.EnumerateArray())
        {
            values.Add(RequireInt(item, $"{field}[{index}]"));
            index++;
        }
        return values;
    }

    private static TEnum ParseEnum<TEnum>(string text, string field)
        where TEnum : struct, Enum
    {
        if (!Enum.TryParse<TEnum>(text, ignoreCase: true, out var value) || !Enum.IsDefined(value))
        {
            throw Invalid($"字段 '{field}' 的取值 '{text}' 无效。");
        }
        return value;
    }
}
