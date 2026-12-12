using GloamingLegend.Assets;
using GloamingLegend.Gltf;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Assets.Tests;

public sealed class AssetLibraryTests
{
    [Fact]
    public void ImportHundredAssetsWithoutConflictAndIdempotent()
    {
        using var directory = new TempDirectory();
        var glb = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var inputs = new List<string>();
        for (var index = 0; index < 100; index++)
        {
            var path = Path.Combine(directory.FullName, $"asset-{index:000}.glb");
            File.WriteAllBytes(path, glb);
            inputs.Add(path);
        }
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var imported = library.Import(inputs);
        Assert.Equal(100, imported.Count);
        Assert.Equal(100, library.Load().Count);
        var manifestBytes = File.ReadAllBytes(library.ManifestPath);

        library.Import(inputs);
        Assert.Equal(manifestBytes, File.ReadAllBytes(library.ManifestPath));
        Assert.Equal(100, library.Load().Count);
    }

    [Fact]
    public void MissingAssetReferenceIsReported()
    {
        using var directory = new TempDirectory();
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var scene = new SceneBuilder("missing", "Missing")
            .Node("prop", "Prop", NodeKind.Mesh, node => node
                .External("missing.glb")
                .AssetId("00000000-0000-0000-0000-000000000000"))
            .Build();

        var issues = library.Verify(scene);
        var issue = Assert.Single(issues);
        Assert.Contains("GL6001", issue, StringComparison.Ordinal);
    }

    [Fact]
    public void ImportedAssetResolvesForExporter()
    {
        using var directory = new TempDirectory();
        var asset = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var source = Path.Combine(directory.FullName, "chair.glb");
        File.WriteAllBytes(source, asset);
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var record = Assert.Single(library.Import([source]));

        var scene = new SceneBuilder("scene", "Scene")
            .Node("chair", "Chair", NodeKind.Mesh, node => node
                .External("chair.glb")
                .AssetId(record.Id))
            .Build();
        var bytes = GltfExporter.Export(scene, directory.FullName, library.ResolvePath);
        Assert.NotEmpty(bytes);
    }

    [Fact]
    public void GltfWithExternalBufferIsRejected()
    {
        using var directory = new TempDirectory();
        var path = Path.Combine(directory.FullName, "bad.gltf");
        File.WriteAllText(path, """
            {"asset":{"version":"2.0"},"buffers":[{"uri":"buffer.bin","byteLength":1}]}
            """);
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var exception = Assert.Throws<AssetException>(() => library.Import([path]));
        Assert.Equal("GL6002", exception.Code);
    }

    [Fact]
    public void OptimizeProducesMeshoptVariant()
    {
        using var directory = new TempDirectory();
        var source = Path.Combine(directory.FullName, "opt.glb");
        File.WriteAllBytes(source, GltfExporter.Export(new SceneBuilder("opt", "Opt")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build()));
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var asset = Assert.Single(library.Import([source]));
        var tool = AssetLibrary.FindRepositoryTool(AppContext.BaseDirectory);
        Assert.NotNull(tool);

        var result = AssetOptimizer.Optimize(library, asset.Id, "web", false, tool!);
        Assert.False(result.Skipped, result.Error);
        var variantPath = library.ResolveVariantPath(asset.Id, "web");
        Assert.NotNull(variantPath);
        Assert.True(new FileInfo(variantPath).Length > 0);
        Assert.Contains("web", Assert.Single(result.Record!.Variants!).Profile);
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-assets-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}