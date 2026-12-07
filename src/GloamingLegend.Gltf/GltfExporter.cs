// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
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
    public static byte[] Export(SceneDocument scene)
    {
        SceneValidator.Validate(scene).ThrowIfInvalid();
        var unsupported = scene.Nodes.FirstOrDefault(node => node.Geometry?.Kind == GeometryKind.External);
        if (unsupported is not null)
        {
            throw new SceneValidationException([new SceneDiagnostic(
                DiagnosticCodes.UnsupportedCapability,
                DiagnosticSeverity.Error,
                "External geometry export is not implemented in M1-A.",
                $"/nodes/{scene.Nodes.ToList().IndexOf(unsupported)}/geometry")]);
        }

        var model = ExportModel(scene);
        var settings = new WriteSettings
        {
            JsonIndented = false,
            MergeBuffers = true,
        };
        return model.WriteGLB(settings).ToArray();
    }

    public static ModelRoot ExportModel(SceneDocument scene)
    {
        SceneValidator.Validate(scene).ThrowIfInvalid();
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
                if (sourceNode.Geometry.Kind == GeometryKind.External)
                {
                    throw new SceneValidationException([new SceneDiagnostic(
                        DiagnosticCodes.UnsupportedCapability,
                        DiagnosticSeverity.Error,
                        "External geometry export is not implemented in M1-A.",
                        null)]);
                }
                var material = CreateMaterial(sourceNode.MaterialId is null
                    ? null
                    : scene.Materials.Single(item => item.Id == sourceNode.MaterialId));
                var meshBuilder = PrimitiveGeometry.Create(sourceNode.Id, sourceNode.Geometry, material);
                targetNode.WithMesh(model.CreateMesh(meshBuilder));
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
        return model;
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
        builder.Extras = new JsonObject
        {
            ["gloamingLegend"] = new JsonObject
            {
                ["id"] = material.Id,
                ["name"] = material.Name,
            },
        };
        return builder;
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
        return new JsonObject
        {
            ["gloamingLegend"] = new JsonObject
            {
                ["schemaVersion"] = scene.SchemaVersion,
                ["sceneId"] = scene.Id,
                ["environment"] = new JsonObject
                {
                    ["backgroundColor"] = NumberArray(scene.Environment.BackgroundColor),
                    ["ambientColor"] = NumberArray(scene.Environment.AmbientColor),
                    ["ambientIntensity"] = scene.Environment.AmbientIntensity,
                },
            },
        };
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

        return new JsonObject
        {
            ["gloamingLegend"] = new JsonObject
            {
                ["id"] = node.Id,
                ["parentId"] = node.ParentId,
                ["tags"] = new JsonArray(node.Tags.OrderBy(static item => item, StringComparer.Ordinal)
                    .Select(static item => (JsonNode)item).ToArray()),
                ["opaque"] = node.Opaque,
                ["anchors"] = anchors,
                ["slots"] = slots,
            },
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
}