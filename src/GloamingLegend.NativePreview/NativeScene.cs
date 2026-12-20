// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Numerics;

namespace GloamingLegend.NativePreview;

public sealed class NativeScene
{
    public List<NativeMesh> Meshes { get; } = [];
    public List<NativeLight> Lights { get; } = [];
    public NativeCamera Camera { get; set; } = NativeCamera.Default;
    public int TriangleCount => Meshes.Sum(mesh => mesh.Indices.Length / 3);
    public int VertexCount => Meshes.Sum(mesh => mesh.Positions.Length / 3);
}

public sealed class NativeMesh
{
    public string Name { get; init; } = "mesh";
    public float[] Positions { get; init; } = [];
    public float[] Normals { get; init; } = [];
    public uint[] Indices { get; init; } = [];
    public Vector4 BaseColor { get; init; } = Vector4.One;
    public Vector3 Emissive { get; init; } = Vector3.Zero;
    public float Metallic { get; init; }
    public float Roughness { get; init; } = 1;
    public bool DoubleSided { get; init; }
}

public enum NativeLightKind
{
    Directional,
    Point,
    Spot,
}

public sealed class NativeLight
{
    public NativeLightKind Kind { get; init; } = NativeLightKind.Directional;
    public Vector3 Position { get; init; }
    public Vector3 Direction { get; init; } = -Vector3.UnitY;
    public Vector3 Color { get; init; } = Vector3.One;
    public float Intensity { get; init; } = 1;
    public float Range { get; init; } = 10;
    public float InnerCone { get; init; }
    public float OuterCone { get; init; }
}

public sealed class NativeCamera
{
    public static NativeCamera Default => new()
    {
        Position = new Vector3(4.2f, 3.2f, 5.8f),
        Target = new Vector3(0, 1.2f, 0),
        FieldOfViewDegrees = 55,
    };

    public Vector3 Position { get; set; }
    public Vector3 Target { get; set; }
    public Vector3 Up { get; set; } = Vector3.UnitY;
    public float FieldOfViewDegrees { get; set; } = 55;
    public bool Orthographic { get; set; }
    public float OrthoHeight { get; set; } = 4;
}