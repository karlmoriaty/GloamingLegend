// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor;

public sealed record InspectorField(string Id, string Label, string Value, bool ReadOnly);

public sealed record InspectorSection(string Title, IReadOnlyList<InspectorField> Fields);

public static class InspectorModelBuilder
{
    public static IReadOnlyList<InspectorSection> Build(SceneDocument document, SceneNode node, bool? effectiveOpaque = null)
    {
        var readOnly = effectiveOpaque ?? node.Opaque;
        var sections = new List<InspectorSection>
        {
            new("对象", [
                new InspectorField("name", "名称", node.Name, readOnly),
                new InspectorField("kind", "类型", node.Kind.ToString().ToLowerInvariant(), true),
                new InspectorField("id", "id", node.Id, true),
            ]),
            new("变换", [
                new InspectorField("translation", "位置", Format(node.Transform.Translation), readOnly),
                new InspectorField("rotation", "旋转", Format(node.Transform.Rotation), readOnly),
                new InspectorField("scale", "缩放", Format(node.Transform.Scale), readOnly),
            ]),
        };

        if (node.Geometry is not null)
        {
            sections.Add(new InspectorSection("几何", [
                new InspectorField("geometry.kind", "类型", node.Geometry.Kind.ToString().ToLowerInvariant(), true),
                new InspectorField("geometry.source", "来源", node.Geometry.Uri ?? node.Geometry.Node ?? "程序化", true),
            ]));
        }

        if (node.MaterialId is not null)
        {
            var material = document.Materials.FirstOrDefault(item =>
                string.Equals(item.Id, node.MaterialId, StringComparison.Ordinal));
            if (material is not null)
            {
                sections.Add(new InspectorSection("材质", [
                    new InspectorField("material.id", "材质", material.Name, true),
                    new InspectorField("material.baseColor", "基础色", Format(material.BaseColor), readOnly),
                    new InspectorField("material.metallic", "金属度", Number(material.Metallic), readOnly),
                    new InspectorField("material.roughness", "粗糙度", Number(material.Roughness), readOnly),
                    new InspectorField("material.emissive", "自发光", Format(material.Emissive), readOnly),
                    new InspectorField("material.doubleSided", "双面", material.DoubleSided ? "true" : "false", readOnly),
                    new InspectorField("material.alphaMode", "透明模式", material.AlphaMode.ToString().ToLowerInvariant(), readOnly),
                    new InspectorField("material.alphaCutoff", "透明度阈值", material.AlphaCutoff is { } cutoff ? Number(cutoff) : "", readOnly),
                ]));
            }
        }

        if (node.PhysicsBody is { } physicsBody)
        {
            sections.Add(new InspectorSection("物理", [
                new InspectorField("physics.motion", "运动类型", physicsBody.Motion.ToString().ToLowerInvariant(), readOnly),
                new InspectorField("physics.friction", "摩擦", Number(physicsBody.Friction), readOnly),
                new InspectorField("physics.restitution", "弹性", Number(physicsBody.Restitution), readOnly),
                new InspectorField("physics.linearDamping", "线性阻尼", Number(physicsBody.LinearDamping), readOnly),
                new InspectorField("physics.angularDamping", "角阻尼", Number(physicsBody.AngularDamping), readOnly),
                new InspectorField("physics.collisionLayer", "碰撞层", physicsBody.CollisionLayer.ToString(CultureInfo.InvariantCulture), readOnly),
                new InspectorField("physics.trigger", "触发器", physicsBody.Trigger ? "true" : "false", readOnly),
            ]));
        }

        if (node.Tags.Count > 0)
        {
            sections.Add(new InspectorSection("元数据", [
                new InspectorField("tags", "tags", string.Join(", ", node.Tags), true),
            ]));
        }

        if (readOnly)
        {
            sections = sections
                .Select(section => new InspectorSection(section.Title,
                    section.Fields.Select(field => field with { ReadOnly = true }).ToList()))
                .ToList();
        }

        return sections;
    }

    private static string Format(IReadOnlyList<double> values)
    {
        return string.Join(", ", values.Select(Number));
    }

    private static string Number(double value)
    {
        return value.ToString("0.###", CultureInfo.InvariantCulture);
    }
}