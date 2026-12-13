// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;

namespace GloamingLegend.Assets;

public sealed record AssetOptimizeResult(
    bool Skipped,
    string? Error,
    AssetRecord? Record,
    AssetVariant? Variant,
    long BeforeBytes,
    long AfterBytes);

public static class AssetOptimizer
{
    public static AssetOptimizeResult Optimize(
        AssetLibrary library,
        string assetId,
        string profile,
        bool ktx2,
        string nodeToolPath,
        int? textureMax = null,
        string? textureFormat = null)
    {
        var source = library.ResolvePath(assetId);
        if (source is null)
        {
            throw new AssetException("GL6001", $"Asset '{assetId}' was not found.");
        }
        var before = new FileInfo(source).Length;
        var output = Path.Combine(library.RootDirectory, "glb", assetId, "variants", $"{profile}.glb");
        Directory.CreateDirectory(Path.GetDirectoryName(output)!);
        var startInfo = new ProcessStartInfo("node")
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        startInfo.ArgumentList.Add(nodeToolPath);
        startInfo.ArgumentList.Add("--input");
        startInfo.ArgumentList.Add(source);
        startInfo.ArgumentList.Add("--output");
        startInfo.ArgumentList.Add(output);
        startInfo.ArgumentList.Add("--profile");
        startInfo.ArgumentList.Add(profile);
        if (ktx2) startInfo.ArgumentList.Add("--ktx2");
        if (textureMax is { } max)
        {
            startInfo.ArgumentList.Add("--texture-max");
            startInfo.ArgumentList.Add(max.ToString(System.Globalization.CultureInfo.InvariantCulture));
        }
        if (textureFormat is not null)
        {
            startInfo.ArgumentList.Add("--texture-format");
            startInfo.ArgumentList.Add(textureFormat);
        }

        try
        {
            using var process = Process.Start(startInfo);
            if (process is null) return Skipped(before, "node process could not start");
            var stdout = process.StandardOutput.ReadToEnd();
            var stderr = process.StandardError.ReadToEnd();
            if (!process.WaitForExit(120_000))
            {
                try
                {
                    process.Kill(entireProcessTree: true);
                }
                catch (InvalidOperationException)
                {
                    // Process exited between timeout and kill.
                }
                return Skipped(before, "gltf-transform timeout");
            }
            if (process.ExitCode != 0 || !File.Exists(output))
            {
                var message = string.IsNullOrWhiteSpace(stderr) ? stdout.Trim() : stderr.Trim();
                return Skipped(before, message.Length == 0 ? "gltf-transform failed" : message);
            }
            var record = library.RegisterVariant(assetId, profile, output);
            var variant = record.Variants?.First(item =>
                string.Equals(item.Profile, profile, StringComparison.OrdinalIgnoreCase));
            return new AssetOptimizeResult(false, null, record, variant, before, new FileInfo(output).Length);
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return Skipped(before, exception.Message);
        }
    }

    private static AssetOptimizeResult Skipped(long before, string error) =>
        new(true, error, null, null, before, before);
}