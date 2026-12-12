// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using GloamingLegend.Assets;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class AssetsCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("asset requires import|list|verify|optimize.");
        return args[0] switch
        {
            "import" => Import(args.Skip(1).ToArray(), output),
            "list" => List(args.Skip(1).ToArray(), output),
            "verify" => Verify(args.Skip(1).ToArray(), output),
            "optimize" => Optimize(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown asset command '{args[0]}'."),
        };
    }

    private static int Import(string[] args, TextWriter output)
    {
        var files = new List<string>();
        string? libraryRoot = null;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--library":
                    libraryRoot = RequireValue(args, ref index, "--library");
                    break;
                case "--json":
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    files.Add(args[index]);
                    break;
            }
        }
        if (files.Count == 0) throw new ArgumentException("asset import requires at least one GLB/glTF file.");
        libraryRoot ??= AssetLibrary.FindRoot(Environment.CurrentDirectory)
            ?? Path.Combine(Environment.CurrentDirectory, "assets", "library");
        var library = new AssetLibrary(libraryRoot);
        var imported = library.Import(files);
        output.WriteLine($"Imported: {imported.Count}");
        foreach (var asset in imported)
        {
            output.WriteLine($"{asset.Id}  {asset.Name}  {asset.Size} bytes  {asset.RelativePath}");
        }
        output.WriteLine($"Library: {library.RootDirectory}");
        return 0;
    }

    private static int List(string[] args, TextWriter output)
    {
        string? libraryRoot = null;
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--library") libraryRoot = RequireValue(args, ref index, "--library");
            else throw new ArgumentException($"Unknown option '{args[index]}'.");
        }
        libraryRoot ??= AssetLibrary.FindRoot(Environment.CurrentDirectory)
            ?? throw new AssetException("GL6003", "Asset library was not found.");
        var library = new AssetLibrary(libraryRoot);
        foreach (var asset in library.Load())
        {
            output.WriteLine($"{asset.Id}  {asset.Name}  {asset.Kind}  {asset.Size} bytes  {asset.RelativePath}");
        }
        return 0;
    }

    private static int Verify(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? libraryRoot = null;
        var cacheDirectory = GloamingCli.DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--library":
                    libraryRoot = RequireValue(args, ref index, "--library");
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, "--cache-dir");
                    break;
                case "--scene-timeout":
                    timeoutSeconds = int.Parse(RequireValue(args, ref index, "--scene-timeout"),
                        CultureInfo.InvariantCulture);
                    break;
                default:
                    if (scenePath is not null) throw new ArgumentException("asset verify accepts exactly one scene file.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("asset verify requires a scene file.");
        var scene = GloamingCli.LoadScene(scenePath, cacheDirectory, timeoutSeconds);
        libraryRoot ??= AssetLibrary.FindRoot(Path.GetDirectoryName(Path.GetFullPath(scenePath))!)
            ?? throw new AssetException("GL6003", "Asset library was not found.");
        var issues = new AssetLibrary(libraryRoot).Verify(scene);
        foreach (var issue in issues) output.WriteLine(issue);
        if (issues.Count > 0) return 1;
        output.WriteLine($"Asset references OK: {scene.Nodes.Count(node => node.Geometry?.AssetId is not null)} asset references.");
        return 0;
    }

    private static int Optimize(string[] args, TextWriter output)
    {
        string? target = null;
        string? libraryRoot = null;
        var profile = "web";
        var ktx2 = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--library":
                    libraryRoot = RequireValue(args, ref index, "--library");
                    break;
                case "--profile":
                    profile = RequireValue(args, ref index, "--profile");
                    break;
                case "--ktx2":
                    ktx2 = true;
                    break;
                default:
                    if (target is not null) throw new ArgumentException("asset optimize accepts exactly one target.");
                    target = args[index];
                    break;
            }
        }
        if (target is null) throw new ArgumentException("asset optimize requires an asset id or GLB file.");
        libraryRoot ??= AssetLibrary.FindRoot(Environment.CurrentDirectory)
            ?? Path.Combine(Environment.CurrentDirectory, "assets", "library");
        var library = new AssetLibrary(libraryRoot);
        var assetId = File.Exists(target) ? library.Import([target])[0].Id : target;
        var tool = AssetLibrary.FindRepositoryTool(library.RootDirectory);
        if (tool is null)
        {
            output.WriteLine("SKIPPED: tools/asset-optimize.mjs was not found.");
            return 0;
        }
        var result = AssetOptimizer.Optimize(library, assetId, profile, ktx2, tool);
        if (result.Skipped)
        {
            output.WriteLine($"SKIPPED: {result.Error}");
            return 0;
        }
        output.WriteLine($"Optimized: {assetId} profile={profile}");
        output.WriteLine($"Bytes: {result.BeforeBytes} -> {result.AfterBytes}");
        output.WriteLine($"Variant: {result.Variant?.RelativePath}");
        return 0;
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }
}