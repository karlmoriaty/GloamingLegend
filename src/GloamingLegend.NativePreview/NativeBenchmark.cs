// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Numerics;

namespace GloamingLegend.NativePreview;

public static class NativeBenchmark
{
    public static NativeScene Create(int triangles = 200_000)
    {
        var side = 2;
        while (2 * (side - 1) * (side - 1) < triangles) side++;
        var vertices = new float[side * side * 3];
        var normals = new float[side * side * 3];
        var indices = new uint[(side - 1) * (side - 1) * 6];
        var spacing = 0.05f;
        var origin = -side * spacing * 0.5f;
        for (var z = 0; z < side; z++)
        {
            for (var x = 0; x < side; x++)
            {
                var index = (z * side + x) * 3;
                vertices[index] = origin + x * spacing;
                vertices[index + 1] = 0;
                vertices[index + 2] = origin + z * spacing;
                normals[index] = 0;
                normals[index + 1] = 1;
                normals[index + 2] = 0;
            }
        }
        var offset = 0;
        for (var z = 0; z < side - 1; z++)
        {
            for (var x = 0; x < side - 1; x++)
            {
                var top = (uint)(z * side + x);
                var bottom = (uint)((z + 1) * side + x);
                indices[offset++] = top;
                indices[offset++] = bottom;
                indices[offset++] = top + 1;
                indices[offset++] = top + 1;
                indices[offset++] = bottom;
                indices[offset++] = bottom + 1;
            }
        }
        var scene = new NativeScene();
        scene.Meshes.Add(new NativeMesh
        {
            Name = "benchmark-grid",
            Positions = vertices,
            Normals = normals,
            Indices = indices,
            BaseColor = new Vector4(0.62f, 0.56f, 0.48f, 1),
            Roughness = 0.75f,
        });
        scene.Lights.Add(new NativeLight
        {
            Direction = Vector3.Normalize(new Vector3(-0.4f, -1f, -0.3f)),
            Color = Vector3.One,
            Intensity = 1,
        });
        var size = side * spacing;
        scene.Camera = new NativeCamera
        {
            Target = Vector3.Zero,
            Position = new Vector3(size * 0.4f, size * 0.55f, size * 0.8f),
        };
        return scene;
    }
}