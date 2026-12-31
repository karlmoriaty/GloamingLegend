// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Buffers.Binary;
using System.Numerics;
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using SharpGLTF.Materials;
using SharpGLTF.Schema2;
using SharpGLTF.Transforms;
using ModelMaterial = GloamingLegend.SceneModel.Material;
using MaterialBuilder = SharpGLTF.Materials.MaterialBuilder;
using AlphaMode = GloamingLegend.SceneModel.AlphaMode;

namespace GloamingLegend.Gltf;

public static class GltfExporter
{
    public static byte[] Export(SceneDocument scene, string? sourceDirectory = null,
        Func<string, string?>? assetResolver = null)
    {
        return ExportWithDiagnostics(scene, sourceDirectory, assetResolver).Glb;
    }

    public static GltfExportResult ExportWithDiagnostics(SceneDocument scene, string? sourceDirectory = null,
        Func<string, string?>? assetResolver = null)
    {
        SceneValidator.Validate(scene, sourceDirectory).ThrowIfInvalid();
        var model = ExportModel(scene, sourceDirectory, assetResolver);
        var settings = new WriteSettings
        {
            JsonIndented = false,
            MergeBuffers = true,
        };
        var bytes = model.WriteGLB(settings).ToArray();
        return new GltfExportResult(bytes, CollectExtensionWarnings(bytes, scene, sourceDirectory, assetResolver));
    }

    public static ModelRoot ExportModel(SceneDocument scene, string? sourceDirectory = null,
        Func<string, string?>? assetResolver = null)
    {
        SceneValidator.Validate(scene, sourceDirectory).ThrowIfInvalid();
        var model = ModelRoot.CreateModel();

        var targetScene = model.UseScene(scene.Name);
        model.DefaultScene = targetScene;
        targetScene.Extras = CreateSceneExtras(scene);

        var exportedNodes = new Dictionary<string, Node>(StringComparer.Ordinal);
        foreach (var sourceNode in scene.Nodes)
        {
            var targetNode = sourceNode.ParentId is null
                ? targetScene.CreateNode(sourceNode.Name)
                : exportedNodes[sourceNode.ParentId].CreateNode(sourceNode.Name);
            exportedNodes.Add(sourceNode.Id, targetNode);
            targetNode.LocalTransform = CreateTransform(sourceNode.Transform);
            targetNode.Extras = CreateNodeExtras(sourceNode);

            if (sourceNode.Geometry is not null)
            {
                var material = sourceNode.MaterialId is null
                    ? null
                    : CreateMaterial(scene.Materials.Single(item => item.Id == sourceNode.MaterialId));
                if (sourceNode.Geometry.Kind == GeometryKind.External)
                {
                    var externalMesh = ExternalGeometry.Create(sourceNode, material, sourceDirectory, assetResolver);
                    var importedNode = targetNode.CreateNode(sourceNode.Id + "-external");
                    importedNode.LocalMatrix = externalMesh.WorldMatrix;
                    importedNode.WithMesh(model.CreateMesh(externalMesh.Mesh));
                }
                else
                {
                    var meshBuilder = PrimitiveGeometry.Create(sourceNode.Id, sourceNode.Geometry,
                        material ?? CreateMaterial(null));
                    targetNode.WithMesh(model.CreateMesh(meshBuilder));
                }
            }

            if (sourceNode.Light is not null)
            {
                targetNode.PunctualLight = CreateLight(model, sourceNode);
            }

            if (sourceNode.Camera is not null)
            {
                targetNode.Camera = CreateCamera(model, sourceNode);
            }
        }
        ExportAnimations(model, scene, exportedNodes);
        return model;
    }

    private static void ExportAnimations(ModelRoot model, SceneDocument scene,
        IReadOnlyDictionary<string, Node> exportedNodes)
    {
        foreach (var clip in scene.Animations)
        {
            var animation = model.CreateAnimation(clip.Name);
            foreach (var track in clip.Tracks)
            {
                if (!exportedNodes.TryGetValue(track.NodeId, out var node)) continue;
                switch (track.Property)
                {
                    case AnimationProperty.Translation:
                        animation.CreateTranslationChannel(node,
                            track.Keyframes.ToDictionary(keyframe => (float)keyframe.Time,
                                keyframe => ToVector3(keyframe.Value)), true);
                        break;
                    case AnimationProperty.Rotation:
                        animation.CreateRotationChannel(node,
                            track.Keyframes.ToDictionary(keyframe => (float)keyframe.Time,
                                keyframe => ToQuaternion(keyframe.Value)), true);
                        break;
                    case AnimationProperty.Scale:
                        animation.CreateScaleChannel(node,
                            track.Keyframes.ToDictionary(keyframe => (float)keyframe.Time,
                                keyframe => ToVector3(keyframe.Value)), true);
                        break;
                }
            }
        }
    }

    private static AffineTransform CreateTransform(Transform transform)
    {
        return new AffineTransform(
            ToVector3(transform.Scale),
            ToQuaternion(transform.Rotation),
            ToVector3(transform.Translation));
    }

    private static MaterialBuilder CreateMaterial(ModelMaterial? material)
    {
        if (material is null)
        {
            return new MaterialBuilder("__gloaming_default")
                .WithMetallicRoughnessShader()
                .WithBaseColor(Vector4.One)
                .WithMetallicRoughness(0, 1);
        }

        var builder = new MaterialBuilder(material.Id)
            .WithMetallicRoughnessShader()
            .WithBaseColor(ToVector4(material.BaseColor))
            .WithMetallicRoughness((float)material.Metallic, (float)material.Roughness)
            .WithDoubleSide(material.DoubleSided)
            .WithAlpha(material.AlphaMode switch
            {
                AlphaMode.Opaque => SharpGLTF.Materials.AlphaMode.OPAQUE,
                AlphaMode.Mask => SharpGLTF.Materials.AlphaMode.MASK,
                AlphaMode.Blend => SharpGLTF.Materials.AlphaMode.BLEND,
                _ => throw new InvalidOperationException("Unknown alpha mode."),
            }, (float)(material.AlphaCutoff ?? 0.5));
        if (material.Emissive.Any(static value => value != 0))
        {
            builder.WithEmissive(ToVector3(material.Emissive));
        }
        var legend = new JsonObject
        {
            ["id"] = material.Id,
            ["name"] = material.Name,
        };
        if (material.EmissiveStrength != 1) legend["emissiveStrength"] = material.EmissiveStrength;
        if (material.Clearcoat != 0) legend["clearcoat"] = material.Clearcoat;
        if (material.ClearcoatRoughness != 0) legend["clearcoatRoughness"] = material.ClearcoatRoughness;
        if (material.Textures is { } textures)
        {
            var textureExtras = new JsonObject();
            AddTextureRef(textureExtras, "baseColor", textures.BaseColor);
            AddTextureRef(textureExtras, "normal", textures.Normal);
            AddTextureRef(textureExtras, "metallicRoughness", textures.MetallicRoughness);
            AddTextureRef(textureExtras, "occlusion", textures.Occlusion);
            AddTextureRef(textureExtras, "emissive", textures.Emissive);
            if (textureExtras.Count > 0) legend["textures"] = textureExtras;
        }
        builder.Extras = new JsonObject
        {
            ["gloamingLegend"] = legend,
        };
        return builder;
    }

    private static void AddTextureRef(JsonObject target, string slot, TextureRef? reference)
    {
        if (reference is null) return;
        var entry = new JsonObject
        {
            ["assetId"] = reference.AssetId,
        };
        if (reference.UvSet != 0) entry["uvSet"] = reference.UvSet;
        target[slot] = entry;
    }

    private static PunctualLight CreateLight(ModelRoot model, SceneNode node)
    {
        var source = node.Light!;
        var light = model.CreatePunctualLight(node.Id, source.Kind switch
        {
            LightKind.Directional => PunctualLightType.Directional,
            LightKind.Point => PunctualLightType.Point,
            LightKind.Spot => PunctualLightType.Spot,
            _ => throw new InvalidOperationException("Unknown light kind."),
        });
        light.Color = ToVector3(source.Color);
        light.Intensity = (float)source.Intensity;
        if (source.Range is { } range) light.Range = (float)range;
        if (source.Kind == LightKind.Spot)
        {
            light.SetSpotCone(
                (float)(source.InnerConeAngle ?? 0),
                (float)(source.OuterConeAngle ?? Math.PI / 4));
        }
        return light;
    }

    private static Camera CreateCamera(ModelRoot model, SceneNode node)
    {
        var source = node.Camera!;
        var camera = model.CreateCamera(node.Id);
        if (source.Kind == CameraKind.Perspective)
        {
            camera.SetPerspectiveMode(
                source.AspectRatio is { } aspect ? (float)aspect : null,
                (float)(source.Yfov ?? Math.PI / 4),
                (float)(source.Znear ?? 0.01),
                source.Zfar is { } zfar ? (float)zfar : float.PositiveInfinity);
        }
        else
        {
            camera.SetOrthographicMode(
                (float)(source.Xmag ?? 1),
                (float)(source.Ymag ?? 1),
                (float)(source.Znear ?? 0),
                (float)(source.Zfar ?? 1000));
        }
        return camera;
    }

    private static JsonObject CreateSceneExtras(SceneDocument scene)
    {
        var legend = new JsonObject
        {
            ["schemaVersion"] = scene.SchemaVersion,
            ["sceneId"] = scene.Id,
            ["environment"] = CreateEnvironmentExtras(scene.Environment),
        };
        if (scene.Assets.Count > 0)
        {
            var assets = new JsonArray();
            foreach (var asset in scene.Assets.OrderBy(static item => item.Id, StringComparer.Ordinal))
            {
                var entry = new JsonObject
                {
                    ["id"] = asset.Id,
                    ["kind"] = asset.Kind.ToString().ToLowerInvariant(),
                    ["uri"] = asset.Uri,
                    ["format"] = asset.Format.ToString().ToLowerInvariant(),
                };
                if (asset.GaussianCount is { } gaussianCount) entry["gaussianCount"] = gaussianCount;
                if (asset.ShDegree is { } shDegree) entry["shDegree"] = shDegree;
                if (asset.RuntimeBytes is { } runtimeBytes) entry["runtimeBytes"] = runtimeBytes;
                // Cast to JsonNode so the non-generic JsonArray.Add(JsonNode) overload is used (Native AOT safe).
                assets.Add((JsonNode)entry);
            }
            legend["assets"] = assets;
        }
        if (scene.Physics is { } physics)
        {
            legend["physics"] = CreatePhysicsExtras(physics);
        }
        return new JsonObject { ["gloamingLegend"] = legend };
    }

    private static JsonObject CreatePhysicsExtras(PhysicsSettings physics)
    {
        var extras = new JsonObject
        {
            ["gravity"] = NumberArray(physics.Gravity),
            ["fixedDeltaSeconds"] = physics.FixedDeltaSeconds,
        };
        if (physics.CollisionMatrix is { } collisionMatrix)
        {
            extras["collisionMatrix"] = new JsonArray(collisionMatrix
                .Select(static mask => (JsonNode)JsonValue.Create(mask)).ToArray());
        }
        if (physics.Solver is { } solver)
        {
            extras["solver"] = new JsonObject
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
        if (physics.Joints.Count > 0)
        {
            var joints = new JsonArray();
            foreach (var joint in physics.Joints.OrderBy(static item => item.Id, StringComparer.Ordinal))
            {
                var entry = new JsonObject
                {
                    ["id"] = joint.Id,
                    ["kind"] = joint.Kind.ToString().ToLowerInvariant(),
                    ["bodyA"] = joint.BodyA,
                    ["bodyB"] = joint.BodyB,
                    ["pointA"] = NumberArray(joint.PointA),
                    ["pointB"] = NumberArray(joint.PointB),
                };
                if (joint.Axis is { } axis) entry["axis"] = NumberArray(axis);
                if (joint.Min is { } min) entry["min"] = min;
                if (joint.Max is { } max) entry["max"] = max;
                if (joint.SpringFrequency is { } springFrequency) entry["springFrequency"] = springFrequency;
                if (joint.SpringDamping is { } springDamping) entry["springDamping"] = springDamping;
                if (joint.Kind == PhysicsJointKind.SixDof)
                {
                    double[] axisX = joint.AxisX is null ? [1, 0, 0] : [.. joint.AxisX];
                    double[] axisY = joint.AxisY is null ? [0, 1, 0] : [.. joint.AxisY];
                    entry["axisX"] = NumberArray(axisX);
                    entry["axisY"] = NumberArray(axisY);
                    entry["axisX2"] = NumberArray(joint.AxisX2 ?? axisX);
                    entry["axisY2"] = NumberArray(joint.AxisY2 ?? axisY);
                    entry["linearLimits"] = CreateAxisLimitsExtras(joint.LinearLimits);
                    entry["angularLimits"] = CreateAxisLimitsExtras(joint.AngularLimits);
                }
                joints.Add((JsonNode)entry);
            }
            extras["joints"] = joints;
        }
        return extras;
    }

    private static JsonArray CreateAxisLimitsExtras(IReadOnlyList<PhysicsAxisLimit>? limits)
    {
        var array = new JsonArray();
        if (limits is null) return array;
        foreach (var limit in limits)
        {
            var entry = new JsonObject { ["mode"] = limit.Mode.ToString().ToLowerInvariant() };
            if (limit.Min is { } min) entry["min"] = min;
            if (limit.Max is { } max) entry["max"] = max;
            array.Add((JsonNode)entry);
        }
        return array;
    }

    private static JsonObject CreateEnvironmentExtras(EnvironmentSettings environment)
    {
        var extras = new JsonObject
        {
            ["backgroundColor"] = NumberArray(environment.BackgroundColor),
            ["ambientColor"] = NumberArray(environment.AmbientColor),
            ["ambientIntensity"] = environment.AmbientIntensity,
        };
        if (environment.ToneMapping != ToneMappingKind.Linear)
        {
            extras["toneMapping"] = environment.ToneMapping switch
            {
                ToneMappingKind.Aces => "aces",
                ToneMappingKind.AgX => "agx",
                ToneMappingKind.Reinhard => "reinhard",
                _ => "linear",
            };
        }
        if (Math.Abs(environment.Exposure - 1.0) > 1e-9)
        {
            extras["exposure"] = environment.Exposure;
        }
        if (!string.Equals(environment.Preset, "custom", StringComparison.OrdinalIgnoreCase))
        {
            extras["preset"] = environment.Preset;
        }
        if (environment.Hdri is not null) extras["hdri"] = environment.Hdri;
        if (Math.Abs(environment.EnvironmentIntensity - 1.0) > 1e-9)
        {
            extras["environmentIntensity"] = environment.EnvironmentIntensity;
        }
        if (Math.Abs(environment.RotationY) > 1e-9)
        {
            extras["rotationY"] = environment.RotationY;
        }
        if (environment.Post is { } post) extras["post"] = CreatePostExtras(post);
        return extras;
    }

    private static JsonObject CreatePostExtras(PostSettings post)
    {
        var extras = new JsonObject();
        if (post.Bloom is { } bloom)
        {
            extras["bloom"] = new JsonObject
            {
                ["threshold"] = bloom.Threshold,
                ["strength"] = bloom.Strength,
                ["radius"] = bloom.Radius,
            };
        }
        if (post.Ao is { } ao)
        {
            extras["ao"] = new JsonObject
            {
                ["enabled"] = ao.Enabled,
                ["radius"] = ao.Radius,
                ["intensity"] = ao.Intensity,
            };
        }
        if (post.Dof is { } dof)
        {
            extras["dof"] = new JsonObject
            {
                ["enabled"] = dof.Enabled,
                ["focusDistance"] = dof.FocusDistance,
                ["aperture"] = dof.Aperture,
                ["focalLength"] = dof.FocalLength,
            };
        }
        extras["smaa"] = post.Smaa;
        if (Math.Abs(post.Vignette) > 1e-9) extras["vignette"] = post.Vignette;
        if (Math.Abs(post.Grain) > 1e-9) extras["grain"] = post.Grain;
        return extras;
    }

    private static JsonObject CreateNodeExtras(SceneNode node)
    {
        var anchors = new JsonArray();
        foreach (var anchor in node.Anchors.OrderBy(static item => item.Name, StringComparer.Ordinal))
        {
            // Cast to JsonNode so the non-generic JsonArray.Add(JsonNode) overload is used;
            // the generic Add<T> overload requires dynamic code and breaks Native AOT.
            JsonObject entry = new()
            {
                ["name"] = anchor.Name,
                ["translation"] = NumberArray(anchor.Translation),
                ["rotation"] = NumberArray(anchor.Rotation),
            };
            anchors.Add((JsonNode)entry);
        }
        var slots = new JsonArray();
        foreach (var slot in node.Slots.OrderBy(static item => item.Name, StringComparer.Ordinal))
        {
            JsonObject entry = new()
            {
                ["name"] = slot.Name,
                ["targetNodeId"] = slot.TargetNodeId,
            };
            slots.Add((JsonNode)entry);
        }

        var legend = new JsonObject
        {
            ["id"] = node.Id,
            ["parentId"] = node.ParentId,
            ["tags"] = new JsonArray(node.Tags.OrderBy(static item => item, StringComparer.Ordinal)
                .Select(static item => (JsonNode)item).ToArray()),
            ["opaque"] = node.Opaque,
            ["anchors"] = anchors,
            ["slots"] = slots,
        };
        if (node.PhysicsBody is { } physicsBody)
        {
            var body = new JsonObject
            {
                ["motion"] = physicsBody.Motion.ToString().ToLowerInvariant(),
            };
            if (physicsBody.Friction != 0.5) body["friction"] = physicsBody.Friction;
            if (physicsBody.Restitution != 0) body["restitution"] = physicsBody.Restitution;
            if (physicsBody.LinearDamping != 0.05) body["linearDamping"] = physicsBody.LinearDamping;
            if (physicsBody.AngularDamping != 0.05) body["angularDamping"] = physicsBody.AngularDamping;
            if (physicsBody.CollisionLayer != 0) body["collisionLayer"] = physicsBody.CollisionLayer;
            if (physicsBody.Trigger) body["trigger"] = true;
            if (physicsBody.Shape is { } explicitShape)
            {
                body["shape"] = explicitShape.ToString().ToLowerInvariant();
                body["params"] = physicsBody.Params is { Count: > 0 } explicitParams ? NumberArray(explicitParams) : new JsonArray();
                if (physicsBody.Points is { Count: > 0 } points) body["points"] = NumberArray(points);
                if (physicsBody.Vertices is { Count: > 0 } vertices) body["vertices"] = NumberArray(vertices);
                if (physicsBody.Indices is { Count: > 0 } indices)
                {
                    body["indices"] = new JsonArray(indices.Select(static value => (JsonNode)JsonValue.Create(value)!).ToArray());
                }
            }
            else if (node.Geometry is { } geometry)
            {
                switch (geometry.Kind)
                {
                    case GeometryKind.Box when geometry.Size is { Count: 3 } size:
                        body["shape"] = "box";
                        body["params"] = NumberArray([size[0] / 2, size[1] / 2, size[2] / 2]);
                        break;
                    case GeometryKind.Sphere when geometry.Radius is { } radius:
                        body["shape"] = "sphere";
                        body["params"] = NumberArray([radius]);
                        break;
                    case GeometryKind.Plane:
                        body["shape"] = "plane";
                        body["params"] = new JsonArray();
                        break;
                }
            }
            legend["physicsBody"] = body;
        }

        return new JsonObject
        {
            ["gloamingLegend"] = legend,
        };
    }

    private static JsonArray NumberArray(IEnumerable<double> values)
    {
        return new JsonArray(values.Select(static value => (JsonNode)JsonValue.Create(value == 0 ? 0 : value)).ToArray());
    }

    private static Vector3 ToVector3(IReadOnlyList<double> value) => new((float)value[0], (float)value[1], (float)value[2]);
    private static Vector4 ToVector4(IReadOnlyList<double> value) =>
        new((float)value[0], (float)value[1], (float)value[2], (float)value[3]);
    private static Quaternion ToQuaternion(IReadOnlyList<double> value) =>
        new((float)value[0], (float)value[1], (float)value[2], (float)value[3]);

    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.Ordinal)
    {
        "KHR_lights_punctual",
        "KHR_materials_emissive_strength",
        "KHR_texture_transform",
    };

    private static JsonObject? ReadGlbJson(byte[] glb)
    {
        if (glb.Length < 20) return null;
        if (BinaryPrimitives.ReadUInt32LittleEndian(glb) != 0x46546C67u) return null;
        var offset = 12;
        while (offset + 8 <= glb.Length)
        {
            var length = (int)BinaryPrimitives.ReadUInt32LittleEndian(glb.AsSpan(offset));
            var type = BinaryPrimitives.ReadUInt32LittleEndian(glb.AsSpan(offset + 4));
            if (type == 0x4E4F534Au && offset + 8 + length <= glb.Length)
            {
                return JsonNode.Parse(glb.AsSpan(offset + 8, length)) as JsonObject;
            }
            offset += 8 + length;
        }
        return null;
    }

    private static IReadOnlyList<SceneDiagnostic> CollectExtensionWarnings(byte[] glb,
        SceneDocument scene, string? sourceDirectory, Func<string, string?>? assetResolver)
    {
        var names = new SortedSet<string>(StringComparer.Ordinal);
        AddExtensionNames(ReadGlbJson(glb), names);
        foreach (var path in ExternalAssetPaths(scene, sourceDirectory, assetResolver))
        {
            AddExtensionNames(ReadGlbJson(File.ReadAllBytes(path)), names);
        }
        return names
            .Where(name => !AllowedExtensions.Contains(name))
            .Select(name => new SceneDiagnostic(
                DiagnosticCodes.ExtensionNotAllowed,
                DiagnosticSeverity.Warning,
                $"Extension '{name}' is outside the allowed glTF extension list and may not render in three.js.",
                "extensionsUsed"))
            .ToArray();
    }

    private static void AddExtensionNames(JsonObject? root, ISet<string> names)
    {
        if (root is null) return;
        foreach (var key in new[] { "extensionsUsed", "extensionsRequired" })
        {
            if (root[key] is not JsonArray array) continue;
            foreach (var item in array)
            {
                if (item?.GetValue<string>() is { } name) names.Add(name);
            }
        }
    }

    private static IEnumerable<string> ExternalAssetPaths(SceneDocument scene, string? sourceDirectory,
        Func<string, string?>? assetResolver)
    {
        foreach (var node in scene.Nodes)
        {
            var geometry = node.Geometry;
            if (geometry is null || geometry.Kind != GeometryKind.External) continue;
            string? path = null;
            if (geometry.AssetId is not null && assetResolver is not null)
            {
                path = assetResolver(geometry.AssetId);
            }
            else if (geometry.Uri is not null && sourceDirectory is not null)
            {
                path = Path.GetFullPath(Path.Combine(sourceDirectory,
                    geometry.Uri.Replace('/', Path.DirectorySeparatorChar)));
            }
            if (path is not null && File.Exists(path)) yield return path;
        }
    }
}

public sealed record GltfExportResult(byte[] Glb, IReadOnlyList<SceneDiagnostic> Warnings);