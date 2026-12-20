using System.Diagnostics;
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
    public void OptimizeRegistersVariant()
    {
        if (!NodeAvailable()) return;
        using var directory = new TempDirectory();
        var tools = Path.Combine(directory.FullName, "tools");
        Directory.CreateDirectory(tools);
        File.WriteAllText(Path.Combine(tools, "asset-optimize.mjs"), """
            import { copyFileSync, mkdirSync } from "node:fs";
            import { dirname } from "node:path";
            const args = process.argv.slice(2);
            const output = args[args.indexOf("--output") + 1];
            mkdirSync(dirname(output), { recursive: true });
            copyFileSync(args[args.indexOf("--input") + 1], output);
            console.log(JSON.stringify({ profile: "web", ratio: 1 }));
            """);

        var source = Path.Combine(directory.FullName, "opt.glb");
        File.WriteAllBytes(source, GltfExporter.Export(new SceneBuilder("opt", "Opt")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build()));
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var asset = Assert.Single(library.Import([source]));
        var tool = AssetLibrary.FindRepositoryTool(library.RootDirectory);
        Assert.NotNull(tool);

        var result = AssetOptimizer.Optimize(library, asset.Id, "web", false, tool!);
        Assert.False(result.Skipped, result.Error);
        var variantPath = library.ResolveVariantPath(asset.Id, "web");
        Assert.NotNull(variantPath);
        Assert.True(new FileInfo(variantPath).Length > 0);
        Assert.Contains("web", Assert.Single(result.Record!.Variants!).Profile);
    }

    [Fact]
    public void TextureInspectorParsesReport()
    {
        if (!NodeAvailable()) return;
        using var directory = new TempDirectory();
        var tools = Path.Combine(directory.FullName, "tools");
        Directory.CreateDirectory(tools);
        File.WriteAllText(Path.Combine(tools, "asset-textures.mjs"), """
            import { writeFileSync } from "node:fs";
            const args = process.argv.slice(2);
            const report = args[args.indexOf("--report") + 1];
            writeFileSync(report, JSON.stringify({
              input: "x",
              maxSize: 4096,
              textures: [{ index: 0, name: "t", mimeType: "image/png", width: 4096, height: 4096, bytes: 100, sha256: "ab", slots: ["baseColorTexture"] }],
              duplicateGroups: [],
              warnings: [{ code: "GL8001", message: "big", texture: 0 }],
              summary: { count: 1, totalBytes: 100, uniqueBytes: 100, duplicateGroups: 0, warningCount: 1 }
            }) + "\n");
            """);

        var source = Path.Combine(directory.FullName, "textured.glb");
        File.WriteAllBytes(source, GltfExporter.Export(new SceneBuilder("tex", "Tex")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build()));
        var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
        var asset = Assert.Single(library.Import([source]));
        var tool = AssetLibrary.FindRepositoryTool(library.RootDirectory, "asset-textures.mjs");
        Assert.NotNull(tool);

        var result = AssetTextureInspector.Inspect(library, asset.Id, tool!);
        Assert.False(result.Skipped, result.Error);
        var report = Assert.IsType<AssetTextureReport>(result.Report);
        Assert.Equal(1, report.Count);
        Assert.Equal(4096, Assert.Single(report.Textures).Width);
        Assert.Equal("GL8001", Assert.Single(report.Warnings).Code);
        Assert.NotNull(result.RawJson);
    }

    private static bool NodeAvailable()
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo("node", "--version")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
            });
            return process is not null && process.WaitForExit(5000) && process.ExitCode == 0;
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return false;
        }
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