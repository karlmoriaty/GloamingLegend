// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using SharpGLTF.Schema2;
using Xunit;

namespace GloamingLegend.Gltf.Tests;

public sealed class ExternalGeometryTests
{
    private static string TempDirectory()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-external-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "assets"));
        return directory;
    }

    private static string WriteExternalAsset(string directory)
    {
        var asset = new SceneBuilder("asset", "External Asset")
            .Material("source-material", "Source material", material => material
                .BaseColor(0.3, 0.2, 0.1, 1)
                .Metallic(0.4)
                .Roughness(0.5))
            .Node("asset-box", "Asset Box", NodeKind.Mesh, node => node
                .Position(0, 1, 0)
                .Box(2, 1, 3)
                .Material("source-material"))
            .Build();
        var path = Path.Combine(directory, "assets", "source.glb");
        File.WriteAllBytes(path, GltfExporter.Export(asset));
        return path;
    }

    private static SceneDocument SceneWithExternal(string? nodeName, bool overrideMaterial)
    {
        var builder = new SceneBuilder("external-main", "External Main")
            .Material("override", "Override", material => material
                .BaseColor(0.8, 0.1, 0.1, 1)
                .Roughness(0.2))
            .Node("imported", "Imported", NodeKind.Mesh, node =>
            {
                node.External("assets/source.glb", nodeName).Position(0, 2, 0);
                if (overrideMaterial) node.Material("override");
            });
        return builder.Build();
    }

    [Fact]
    public void ExternalGlbNodeIsMergedWithTransformAndMaterialOverride()
    {
        var directory = TempDirectory();
        try
        {
            WriteExternalAsset(directory);
            var bytes = GltfExporter.Export(SceneWithExternal("Asset Box", overrideMaterial: true), directory);
            var output = Path.Combine(directory, "result.glb");
            File.WriteAllBytes(output, bytes);
            var model = ModelRoot.Load(output);
            var target = model.LogicalNodes.Single(node => node.Name == "Imported");
            var imported = target.VisualChildren.Single();
            Assert.NotNull(imported.Mesh);
            Assert.Single(imported.Mesh.Primitives);
            Assert.Equal("override", imported.Mesh.Primitives[0].Material.Name);
            Assert.Equal(3f, imported.WorldMatrix.Translation.Y, 3);
            Assert.Equal(12, imported.Mesh.Primitives[0].GetTriangleIndices().Count());
            Assert.Equal(bytes, GltfExporter.Export(SceneWithExternal("Asset Box", overrideMaterial: true), directory));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void ExternalWithoutNodeUsesFirstMeshAndKeepsSourceMaterial()
    {
        var directory = TempDirectory();
        try
        {
            WriteExternalAsset(directory);
            var output = Path.Combine(directory, "result.glb");
            File.WriteAllBytes(output, GltfExporter.Export(SceneWithExternal(nodeName: null, overrideMaterial: false), directory));
            var imported = ModelRoot.Load(output).LogicalNodes.Single(node => node.Name == "Imported").VisualChildren.Single();
            Assert.Equal("source-material", imported.Mesh.Primitives[0].Material.Name);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void MissingExternalNodeAndSourceDirectoryReturnGL2102()
    {
        var directory = TempDirectory();
        try
        {
            WriteExternalAsset(directory);
            var missing = Assert.Throws<SceneValidationException>(() =>
                GltfExporter.Export(SceneWithExternal("missing-node", overrideMaterial: false), directory));
            Assert.Contains(missing.Diagnostics, item => item.Code == "GL2102");

            var noDirectory = Assert.Throws<SceneValidationException>(() =>
                GltfExporter.Export(SceneWithExternal("Asset Box", overrideMaterial: false)));
            Assert.Contains(noDirectory.Diagnostics, item => item.Code == "GL2102");
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }
}