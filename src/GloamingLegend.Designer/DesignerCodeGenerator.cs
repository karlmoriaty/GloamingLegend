// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using GloamingLegend.SceneModel;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace GloamingLegend.Designer;

internal static class DesignerCodeGenerator
{
    internal static string GenerateBody(
        SceneDocument document,
        IReadOnlySet<string> nodeIds,
        string className,
        string? namespaceName)
    {
        var text = new StringBuilder();
        text.AppendLine("using System;");
        text.AppendLine("using GloamingLegend.SceneModel;");
        text.AppendLine();
        if (!string.IsNullOrWhiteSpace(namespaceName))
        {
            text.AppendLine($"namespace {namespaceName};");
            text.AppendLine();
        }
        text.AppendLine($"public partial class {className}");
        text.AppendLine("{");
        text.AppendLine("    partial void ComposeDesigner(SceneBuilder builder)");
        text.AppendLine("    {");

        foreach (var material in document.Materials)
        {
            if (!IsMaterialUsed(document, material.Id, nodeIds)) continue;
            AppendMaterial(text, material);
        }
        foreach (var node in document.Nodes)
        {
            if (!nodeIds.Contains(node.Id)) continue;
            AppendNode(text, node);
        }

        text.AppendLine("    }");
        text.AppendLine("}");
        text.AppendLine();

        var root = CSharpSyntaxTree.ParseText(text.ToString()).GetRoot()
            .NormalizeWhitespace(indentation: "    ", eol: "\n");
        var normalized = root.ToFullString();
        return normalized.EndsWith('\n') ? normalized : normalized + "\n";
    }

    private static bool IsMaterialUsed(SceneDocument document, string materialId, IReadOnlySet<string> nodeIds)
    {
        return document.Nodes.Any(node => nodeIds.Contains(node.Id)
            && string.Equals(node.MaterialId, materialId, StringComparison.Ordinal));
    }

    private static void AppendMaterial(StringBuilder text, Material material)
    {
        var calls = new List<string>();
        if (!SameNumbers(material.BaseColor, [1, 1, 1, 1])) calls.Add($"BaseColor({Numbers(material.BaseColor)})");
        if (material.Metallic != 0) calls.Add($"Metallic({Number(material.Metallic)})");
        if (material.Roughness != 1) calls.Add($"Roughness({Number(material.Roughness)})");
        if (!SameNumbers(material.Emissive, [0, 0, 0])) calls.Add($"Emissive({Numbers(material.Emissive)})");
        if (material.DoubleSided) calls.Add("DoubleSided()");
        if (material.AlphaMode != AlphaMode.Opaque) calls.Add($"AlphaMode(AlphaMode.{material.AlphaMode})");
        if (material.AlphaCutoff is { } cutoff) calls.Add($"AlphaCutoff({Number(cutoff)})");

        var head = $"        builder.Material({Literal(material.Id)}, {Literal(material.Name)}";
        if (calls.Count == 0)
        {
            text.AppendLine(head + ");");
            return;
        }
        text.AppendLine(head + ", material => material");
        foreach (var call in calls) text.AppendLine($"            .{call}");
        text.AppendLine("        );");
    }

    private static void AppendNode(StringBuilder text, SceneNode node)
    {
        var calls = new List<string>();
        if (node.ParentId is not null) calls.Add($"Parent({Literal(node.ParentId)})");
        if (!IsDefaultTransform(node.Transform))
        {
            calls.Add(
                "Transform(new Transform { "
                + $"Translation = new[] {{ {Numbers(node.Transform.Translation)} }}, "
                + $"Rotation = new[] {{ {Numbers(node.Transform.Rotation)} }}, "
                + $"Scale = new[] {{ {Numbers(node.Transform.Scale)} }} }})");
        }
        if (node.Geometry is { } geometry) calls.Add(Geometry(geometry));
        if (node.MaterialId is not null) calls.Add($"Material({Literal(node.MaterialId)})");
        if (node.Opaque) calls.Add("Opaque()");
        if (node.Tags.Count > 0) calls.Add($"Tags({string.Join(", ", node.Tags.Select(Literal))})");
        foreach (var anchor in node.Anchors) calls.Add(Anchor(anchor));
        foreach (var slot in node.Slots) calls.Add($"Slot({Literal(slot.Name)}, {Literal(slot.TargetNodeId)})");
        if (node.Light is { } light) calls.Add(Light(light));
        if (node.Camera is { } camera) calls.Add(Camera(camera));

        var head = $"        builder.Node({Literal(node.Id)}, {Literal(node.Name)}, NodeKind.{node.Kind}";
        if (calls.Count == 0)
        {
            text.AppendLine(head + ");");
            return;
        }
        text.AppendLine(head + ", node => node");
        foreach (var call in calls) text.AppendLine($"            .{call}");
        text.AppendLine("        );");
    }

    private static string Geometry(GeometryRef geometry)
    {
        return geometry.Kind switch
        {
            GeometryKind.Box => $"Box({Numbers(geometry.Size ?? [1, 1, 1])})",
            GeometryKind.Plane => $"Plane({Numbers(geometry.Size ?? [1, 1])})",
            GeometryKind.Sphere => $"Sphere({Number(geometry.Radius ?? 0.5)}, {geometry.Segments ?? 32})",
            GeometryKind.External => $"External({Literal(geometry.Uri ?? string.Empty)}"
                + (geometry.Node is null ? ")" : $", {Literal(geometry.Node)})"),
            _ => throw new DesignerWriteException("GL3003", $"Unknown geometry kind '{geometry.Kind}'."),
        };
    }

    private static string Anchor(Anchor anchor)
    {
        var values = anchor.Translation;
        var value = $"Anchor({Literal(anchor.Name)}, new System.Numerics.Vector3("
            + $"{Float(values[0])}, {Float(values[1])}, {Float(values[2])})";
        if (SameNumbers(anchor.Rotation, [0, 0, 0, 1])) return value + ")";
        return value + ", new System.Numerics.Quaternion("
            + $"{Float(anchor.Rotation[0])}, {Float(anchor.Rotation[1])}, {Float(anchor.Rotation[2])}, {Float(anchor.Rotation[3])}))";
    }

    private static string Light(LightSettings light)
    {
        var calls = new List<string> { $"{light.Kind}()" };
        if (!SameNumbers(light.Color, [1, 1, 1])) calls.Add($"Color({Numbers(light.Color)})");
        if (light.Intensity != 1) calls.Add($"Intensity({Number(light.Intensity)})");
        if (light.Range is { } range) calls.Add($"Range({Number(range)})");
        if (light.InnerConeAngle is { } inner && light.OuterConeAngle is { } outer)
        {
            calls.Add($"Cones({Number(inner)}, {Number(outer)})");
        }
        return $"Light(light => light.{string.Join(".", calls)})";
    }

    private static string Camera(CameraSettings camera)
    {
        if (camera.Kind == CameraKind.Perspective)
        {
            var arguments = new List<string>
            {
                Number(camera.Yfov ?? Math.PI / 4),
                Number(camera.Znear ?? 0.01),
            };
            if (camera.Zfar is not null || camera.AspectRatio is not null)
            {
                arguments.Add(camera.Zfar is { } zfar ? Number(zfar) : "null");
            }
            if (camera.AspectRatio is { } aspect) arguments.Add(Number(aspect));
            return $"PerspectiveCamera({string.Join(", ", arguments)})";
        }
        return $"OrthographicCamera({Number(camera.Xmag ?? 1)}, {Number(camera.Ymag ?? 1)}, "
            + $"{Number(camera.Znear ?? 0)}, {Number(camera.Zfar ?? 1000)})";
    }

    private static bool IsDefaultTransform(Transform transform)
    {
        return SameNumbers(transform.Translation, [0, 0, 0])
            && SameNumbers(transform.Rotation, [0, 0, 0, 1])
            && SameNumbers(transform.Scale, [1, 1, 1]);
    }

    private static bool SameNumbers(IReadOnlyList<double> values, IReadOnlyList<double> expected)
    {
        return values.Count == expected.Count && values.SequenceEqual(expected);
    }

    private static string Numbers(IReadOnlyList<double> values)
    {
        return string.Join(", ", values.Select(Number));
    }

    private static string Number(double value)
    {
        return value.ToString("R", CultureInfo.InvariantCulture) + "d";
    }

    private static string Float(double value)
    {
        return value.ToString("R", CultureInfo.InvariantCulture) + "f";
    }

    private static string Literal(string value)
    {
        var escaped = value
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal)
            .Replace("\r", "\\r", StringComparison.Ordinal)
            .Replace("\n", "\\n", StringComparison.Ordinal);
        return $"\"{escaped}\"";
    }
}