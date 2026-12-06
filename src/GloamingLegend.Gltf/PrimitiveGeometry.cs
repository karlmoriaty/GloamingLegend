using System.Numerics;
using GloamingLegend.SceneModel;
using SharpGLTF.Geometry;
using SharpGLTF.Geometry.VertexTypes;
using MaterialBuilder = SharpGLTF.Materials.MaterialBuilder;

namespace GloamingLegend.Gltf;

internal static class PrimitiveGeometry
{
    private static readonly Vector2[] QuadUv = [new(0, 1), new(1, 1), new(1, 0), new(0, 0)];

    internal static MeshBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty> Create(
        string name,
        GeometryRef geometry,
        MaterialBuilder material)
    {
        var mesh = new MeshBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty>(name);
        var primitive = mesh.UsePrimitive(material);
        switch (geometry.Kind)
        {
            case GeometryKind.Box:
                AddBox(primitive, geometry.Size ?? [1, 1, 1]);
                break;
            case GeometryKind.Plane:
                AddPlane(primitive, geometry.Size ?? [1, 1]);
                break;
            case GeometryKind.Sphere:
                AddSphere(primitive, geometry.Radius ?? 0.5, geometry.Segments ?? 32);
                break;
            default:
                throw new NotSupportedException("Only built-in geometry can be converted to a mesh.");
        }
        return mesh;
    }

    private static void AddBox(PrimitiveBuilder<MaterialBuilder, VertexPositionNormal, VertexTexture1, VertexEmpty> primitive,
        IReadOnlyList<double> size)
    {
        var x = (float)size[0] / 2;
        var y = (float)size[1] / 2;
        var z = (float)size[2] / 2;
        AddQuad(primitive, new(-x, -y, z), new(x, -y, z), new(x, y, z), new(-x, y, z), Vector3.UnitZ);
        AddQuad(primitive, new(x, -y, -z), new(-x, -y, -z), new(-x, y, -z), new(x, y, -z), -Vector3.UnitZ);
        AddQuad(primitive, new(x, -y, z), new(x, -y, -z), new(x, y, -z), new(x, y, z), Vector3.UnitX);
        AddQuad(primitive, new(-x, -y, -z), new(-x, -y, z), new(-x, y, z), new(-x, y, -z), -Vector3.UnitX);
        AddQuad(primitive, new(-x, y, z), new(x, y, z), new(x, y, -z), new(-x, y, -z), Vector3.UnitY);
        AddQuad(primitive, new(-x, -y, -z), new(x, -y, -z), new(x, -y, z), new(-x, -y, z), -Vector3.UnitY);
    }

    private static void AddPlane(PrimitiveBuilder<MaterialBuilder, VertexPositionNormal, VertexTexture1, VertexEmpty> primitive,
        IReadOnlyList<double> size)
    {
        var x = (float)size[0] / 2;
        var z = (float)size[1] / 2;
        AddQuad(primitive, new(-x, 0, z), new(x, 0, z), new(x, 0, -z), new(-x, 0, -z), Vector3.UnitY);
    }

    private static void AddQuad(
        PrimitiveBuilder<MaterialBuilder, VertexPositionNormal, VertexTexture1, VertexEmpty> primitive,
        Vector3 first,
        Vector3 second,
        Vector3 third,
        Vector3 fourth,
        Vector3 normal)
    {
        var vertices = new[]
        {
            Vertex(first, normal, QuadUv[0]),
            Vertex(second, normal, QuadUv[1]),
            Vertex(third, normal, QuadUv[2]),
            Vertex(fourth, normal, QuadUv[3]),
        };
        primitive.AddTriangle(vertices[0], vertices[1], vertices[2]);
        primitive.AddTriangle(vertices[0], vertices[2], vertices[3]);
    }

    private static void AddSphere(
        PrimitiveBuilder<MaterialBuilder, VertexPositionNormal, VertexTexture1, VertexEmpty> primitive,
        double radius,
        int segments)
    {
        var rings = Math.Max(2, segments / 2);
        for (var ring = 0; ring < rings; ring++)
        {
            for (var segment = 0; segment < segments; segment++)
            {
                var first = SphereVertex(radius, ring, rings, segment, segments);
                var second = SphereVertex(radius, ring + 1, rings, segment, segments);
                var third = SphereVertex(radius, ring, rings, segment + 1, segments);
                var fourth = SphereVertex(radius, ring + 1, rings, segment + 1, segments);
                if (ring > 0) primitive.AddTriangle(first, third, fourth);
                if (ring < rings - 1) primitive.AddTriangle(first, fourth, second);
            }
        }
    }

    private static VertexBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty> SphereVertex(
        double radius,
        int ring,
        int rings,
        int segment,
        int segments)
    {
        var theta = Math.PI * ring / rings;
        var phi = 2 * Math.PI * segment / segments;
        var position = new Vector3(
            (float)(radius * Math.Sin(theta) * Math.Cos(phi)),
            (float)(radius * Math.Cos(theta)),
            (float)(radius * Math.Sin(theta) * Math.Sin(phi)));
        var normal = Vector3.Normalize(position);
        var uv = new Vector2((float)segment / segments, (float)ring / rings);
        return Vertex(position, normal, uv);
    }

    private static VertexBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty> Vertex(
        Vector3 position,
        Vector3 normal,
        Vector2 uv)
    {
        return new VertexBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty>(
            new VertexPositionNormal(position, normal),
            new VertexTexture1(uv));
    }
}