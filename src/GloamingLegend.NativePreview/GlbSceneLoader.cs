// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Numerics;
using SharpGLTF.Schema2;

namespace GloamingLegend.NativePreview;

public static class GlbSceneLoader
{
    public static NativeScene Load(string glbPath)
    {
        var model = ModelRoot.Load(glbPath);
        var scene = new NativeScene();
        var foundCamera = false;
        foreach (var node in model.LogicalNodes)
        {
            if (!foundCamera && node.Camera is { } camera)
            {
                var position = node.WorldMatrix.Translation;
                var direction = Vector3.Normalize(Vector3.TransformNormal(-Vector3.UnitZ, node.WorldMatrix));
                scene.Camera = camera.Settings switch
                {
                    CameraPerspective perspective => new NativeCamera
                    {
                        Position = position,
                        Target = position + direction * 5,
                        FieldOfViewDegrees = perspective.VerticalFOV * 180 / MathF.PI,
                    },
                    CameraOrthographic orthographic => new NativeCamera
                    {
                        Position = position,
                        Target = position + direction * 5,
                        Orthographic = true,
                        OrthoHeight = Math.Max(orthographic.YMag * 2, 0.1f),
                    },
                    _ => scene.Camera,
                };
                foundCamera = true;
            }
            if (node.Mesh is null) continue;
            var world = node.WorldMatrix;
            foreach (var primitive in node.Mesh.Primitives)
            {
                var positions = primitive.GetVertexAccessor("POSITION")?.AsVector3Array();
                if (positions is null || positions.Count == 0) continue;
                var normals = primitive.GetVertexAccessor("NORMAL")?.AsVector3Array();
                var transformed = positions.Select(position => Vector3.Transform(position, world)).ToArray();
                var transformedNormals = normals is null || normals.Count != positions.Count
                    ? Enumerable.Repeat(Vector3.UnitY, transformed.Length).ToArray()
                    : normals.Select(normal => Vector3.Normalize(Vector3.TransformNormal(normal, world))).ToArray();
                var indices = primitive.GetTriangleIndices()
                    .SelectMany(triangle => new[] { (uint)triangle.A, (uint)triangle.B, (uint)triangle.C })
                    .ToArray();
                if (indices.Length == 0) continue;
                scene.Meshes.Add(new NativeMesh
                {
                    Name = node.Name ?? node.Mesh.Name ?? "mesh",
                    Positions = transformed.SelectMany(value => new[] { value.X, value.Y, value.Z }).ToArray(),
                    Normals = transformedNormals.SelectMany(value => new[] { value.X, value.Y, value.Z }).ToArray(),
                    Indices = indices,
                    BaseColor = ReadBaseColor(primitive),
                    Roughness = ReadRoughness(primitive),
                    Metallic = ReadMetallic(primitive),
                    Emissive = ReadEmissive(primitive),
                    DoubleSided = primitive.Material?.DoubleSided ?? false,
                });
            }
        }
        foreach (var node in model.LogicalNodes)
        {
            if (node.PunctualLight is not { } punctual) continue;
            scene.Lights.Add(new NativeLight
            {
                Kind = punctual.LightType switch
                {
                    PunctualLightType.Directional => NativeLightKind.Directional,
                    PunctualLightType.Point => NativeLightKind.Point,
                    PunctualLightType.Spot => NativeLightKind.Spot,
                    _ => NativeLightKind.Directional,
                },
                Position = node.WorldMatrix.Translation,
                Direction = Vector3.Normalize(Vector3.TransformNormal(-Vector3.UnitZ, node.WorldMatrix)),
                Color = punctual.Color,
                Intensity = punctual.Intensity,
                Range = punctual.Range,
                InnerCone = punctual.InnerConeAngle,
                OuterCone = punctual.OuterConeAngle,
            });
        }
        if (scene.Lights.Count == 0)
        {
            scene.Lights.Add(new NativeLight
            {
                Kind = NativeLightKind.Directional,
                Direction = Vector3.Normalize(new Vector3(-0.4f, -1f, -0.3f)),
                Color = new Vector3(1f, 0.94f, 0.84f),
                Intensity = 1.15f,
            });
        }
        if (!foundCamera) scene.Camera = FitDefaultCamera(scene);
        return scene;
    }

    private static NativeCamera FitDefaultCamera(NativeScene scene)
    {
        var positions = scene.Meshes.SelectMany(mesh => Enumerable.Range(0, mesh.Positions.Length / 3)
            .Select(index => new Vector3(mesh.Positions[index * 3], mesh.Positions[index * 3 + 1], mesh.Positions[index * 3 + 2])))
            .ToArray();
        if (positions.Length == 0) return NativeCamera.Default;
        var min = positions.Aggregate(Vector3.Min);
        var max = positions.Aggregate(Vector3.Max);
        var center = (min + max) * 0.5f;
        var size = (max - min).Length();
        return new NativeCamera
        {
            Target = center,
            Position = center + new Vector3(size * 0.5f, size * 0.35f, size * 0.8f),
            FieldOfViewDegrees = 55,
        };
    }

    private static Vector4 ReadBaseColor(MeshPrimitive primitive)
    {
        return ReadParameter(primitive, "BaseColor") is Vector4 value ? value : Vector4.One;
    }

    private static float ReadRoughness(MeshPrimitive primitive)
    {
        return ReadParameter(primitive, "Roughness") is float value ? value : 1;
    }

    private static float ReadMetallic(MeshPrimitive primitive)
    {
        return ReadParameter(primitive, "Metallic") is float value ? value : 0;
    }

    private static Vector3 ReadEmissive(MeshPrimitive primitive)
    {
        return ReadParameter(primitive, "Emissive") switch
        {
            Vector3 value => value,
            Vector4 value => new Vector3(value.X, value.Y, value.Z),
            _ => Vector3.Zero,
        };
    }

    private static object? ReadParameter(MeshPrimitive primitive, string channelName)
    {
        var channel = primitive.Material?.FindChannel(channelName);
        return channel?.Parameters.FirstOrDefault()?.Value;
    }
}