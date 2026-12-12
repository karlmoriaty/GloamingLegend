// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using SharpGLTF.Geometry;
using SharpGLTF.Geometry.VertexTypes;
using SharpGLTF.Schema2;
using MaterialBuilder = SharpGLTF.Materials.MaterialBuilder;

namespace GloamingLegend.Gltf;

internal sealed record ExternalMesh(
    MeshBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty> Mesh,
    System.Numerics.Matrix4x4 WorldMatrix);

internal static class ExternalGeometry
{
    internal static ExternalMesh Create(
        SceneNode node, MaterialBuilder? overrideMaterial, string? sourceDirectory,
        Func<string, string?>? assetResolver = null)
    {
        var geometry = node.Geometry!;
        string sourcePath;
        if (!string.IsNullOrWhiteSpace(geometry.AssetId))
        {
            var resolved = assetResolver?.Invoke(geometry.AssetId);
            if (string.IsNullOrWhiteSpace(resolved) || !File.Exists(resolved))
            {
                throw MissingAsset(geometry.AssetId);
            }
            sourcePath = Path.GetFullPath(resolved);
        }
        else
        {
            if (sourceDirectory is null)
            {
                throw Invalid("External geometry requires the scene source directory.");
            }
            if (string.IsNullOrWhiteSpace(geometry.Uri))
            {
                throw Invalid("External geometry URI is missing.");
            }
            var basePath = Path.GetFullPath(sourceDirectory);
            sourcePath = Path.GetFullPath(Path.Combine(basePath,
                geometry.Uri.Replace('/', Path.DirectorySeparatorChar)));
            if (!sourcePath.StartsWith(basePath.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar,
                    StringComparison.OrdinalIgnoreCase) || !File.Exists(sourcePath))
            {
                throw Invalid($"External geometry file '{geometry.Uri}' was not found.");
            }
        }

        ModelRoot external;
        try
        {
            external = ModelRoot.Load(sourcePath);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException and not StackOverflowException)
        {
            throw Invalid($"External geometry '{geometry.Uri}' could not be read: {exception.Message}");
        }

        var externalScene = external.DefaultScene
            ?? throw Invalid($"External geometry '{geometry.Uri}' has no default scene.");
        var allNodes = Traverse(externalScene.VisualChildren).ToArray();
        Node sourceNode;
        if (geometry.Node is not null)
        {
            var matches = allNodes.Where(item => string.Equals(item.Name, geometry.Node, StringComparison.Ordinal)).ToArray();
            if (matches.Length != 1)
            {
                throw Invalid($"External node '{geometry.Node}' was found {matches.Length} times.");
            }
            sourceNode = matches[0];
        }
        else
        {
            sourceNode = allNodes.FirstOrDefault(item => item.Mesh is not null)
                ?? throw Invalid($"External geometry '{geometry.Uri}' has no mesh node.");
        }

        var mesh = sourceNode.Mesh
            ?? throw Invalid($"External node '{sourceNode.Name}' has no mesh.");
        if (sourceNode.Skin is not null || sourceNode.IsTransformAnimated || mesh.MorphWeights.Count > 0)
        {
            throw Invalid($"External node '{sourceNode.Name}' uses skin, morph or transform animation.");
        }
        foreach (var primitive in mesh.Primitives)
        {
            if (primitive.DrawPrimitiveType != PrimitiveType.TRIANGLES || primitive.MorphTargetsCount > 0)
            {
                throw Invalid($"External node '{sourceNode.Name}' contains a non-static triangle primitive.");
            }
            var unsupported = primitive.VertexAccessors.Keys
                .Where(key => key is not "POSITION" and not "NORMAL" and not "TEXCOORD_0")
                .ToArray();
            if (unsupported.Length > 0)
            {
                throw Invalid($"External node '{sourceNode.Name}' has unsupported vertex attributes: "
                    + string.Join(", ", unsupported));
            }
        }

        var builder = new MeshBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty>(node.Id);
        var sourceBuilder = mesh.ToMeshBuilder();
        if (overrideMaterial is null)
        {
            builder.AddMesh(sourceBuilder,
                material => material,
                source => VertexBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty>.CreateFrom(source));
        }
        else
        {
            builder.AddMesh(sourceBuilder,
                _ => overrideMaterial,
                source => VertexBuilder<VertexPositionNormal, VertexTexture1, VertexEmpty>.CreateFrom(source));
        }
        return new ExternalMesh(builder, sourceNode.WorldMatrix);
    }

    private static IEnumerable<Node> Traverse(IEnumerable<Node> nodes)
    {
        foreach (var node in nodes)
        {
            yield return node;
            foreach (var child in Traverse(node.VisualChildren))
            {
                yield return child;
            }
        }
    }

    private static SceneValidationException Invalid(string message)
    {
        return new SceneValidationException([new SceneDiagnostic(
            DiagnosticCodes.ExternalGeometryError, DiagnosticSeverity.Error, message, null)]);
    }

    private static SceneValidationException MissingAsset(string assetId)
    {
        return new SceneValidationException([new SceneDiagnostic(
            DiagnosticCodes.AssetReferenceMissing, DiagnosticSeverity.Error,
            $"Asset '{assetId}' was not found in the asset library.", null)]);
    }
}