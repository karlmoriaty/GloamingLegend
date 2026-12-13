// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.Text.Json;

namespace GloamingLegend.Assets;

public sealed record AssetTextureInfo(
    int Index,
    string Name,
    string MimeType,
    int Width,
    int Height,
    long Bytes,
    string Sha256,
    IReadOnlyList<string> Slots);

public sealed record AssetTextureWarning(string Code, string Message, int Texture);

public sealed record AssetDuplicateGroup(string Sha256, IReadOnlyList<int> Textures, int Count, long ReclaimableBytes);

public sealed record AssetTextureReport(
    int MaxSize,
    IReadOnlyList<AssetTextureInfo> Textures,
    IReadOnlyList<AssetDuplicateGroup> DuplicateGroups,
    IReadOnlyList<AssetTextureWarning> Warnings,
    int Count,
    long TotalBytes,
    long UniqueBytes,
    int WarningCount);

public sealed record AssetTextureInspectResult(
    bool Skipped,
    string? Error,
    AssetTextureReport? Report,
    string? RawJson);

public static class AssetTextureInspector
{
    public static AssetTextureInspectResult Inspect(
        AssetLibrary library,
        string assetId,
        string nodeToolPath,
        int maxSize = 4096)
    {
        var source = library.ResolvePath(assetId);
        if (source is null)
        {
            throw new AssetException("GL6001", $"Asset '{assetId}' was not found.");
        }
        var reportPath = Path.Combine(Path.GetTempPath(), $"gloaming-textures-{Guid.NewGuid():N}.json");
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
        startInfo.ArgumentList.Add("--max-size");
        startInfo.ArgumentList.Add(maxSize.ToString(System.Globalization.CultureInfo.InvariantCulture));
        startInfo.ArgumentList.Add("--report");
        startInfo.ArgumentList.Add(reportPath);

        try
        {
            using var process = Process.Start(startInfo);
            if (process is null) return Skipped("node process could not start");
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
                return Skipped("asset-textures timeout");
            }
            if (process.ExitCode != 0 || !File.Exists(reportPath))
            {
                var message = string.IsNullOrWhiteSpace(stderr) ? stdout.Trim() : stderr.Trim();
                return Skipped(message.Length == 0 ? "asset-textures failed" : message);
            }
            var rawJson = File.ReadAllText(reportPath);
            return new AssetTextureInspectResult(false, null, ParseReport(rawJson), rawJson);
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return Skipped(exception.Message);
        }
        finally
        {
            try
            {
                if (File.Exists(reportPath)) File.Delete(reportPath);
            }
            catch (IOException)
            {
                // Best-effort temp cleanup.
            }
        }
    }

    private static AssetTextureReport ParseReport(string rawJson)
    {
        using var document = JsonDocument.Parse(rawJson);
        var root = document.RootElement;
        var textures = root.GetProperty("textures").EnumerateArray().Select(texture => new AssetTextureInfo(
            texture.GetProperty("index").GetInt32(),
            texture.GetProperty("name").GetString() ?? string.Empty,
            texture.GetProperty("mimeType").GetString() ?? string.Empty,
            texture.GetProperty("width").GetInt32(),
            texture.GetProperty("height").GetInt32(),
            texture.GetProperty("bytes").GetInt64(),
            texture.GetProperty("sha256").GetString() ?? string.Empty,
            texture.GetProperty("slots").EnumerateArray().Select(slot => slot.GetString() ?? string.Empty).ToArray()))
            .ToArray();
        var groups = root.GetProperty("duplicateGroups").EnumerateArray().Select(group => new AssetDuplicateGroup(
            group.GetProperty("sha256").GetString() ?? string.Empty,
            group.GetProperty("textures").EnumerateArray().Select(item => item.GetInt32()).ToArray(),
            group.GetProperty("count").GetInt32(),
            group.GetProperty("reclaimableBytes").GetInt64()))
            .ToArray();
        var warnings = root.GetProperty("warnings").EnumerateArray().Select(warning => new AssetTextureWarning(
            warning.GetProperty("code").GetString() ?? string.Empty,
            warning.GetProperty("message").GetString() ?? string.Empty,
            warning.GetProperty("texture").GetInt32()))
            .ToArray();
        var summary = root.GetProperty("summary");
        return new AssetTextureReport(
            root.GetProperty("maxSize").GetInt32(),
            textures,
            groups,
            warnings,
            summary.GetProperty("count").GetInt32(),
            summary.GetProperty("totalBytes").GetInt64(),
            summary.GetProperty("uniqueBytes").GetInt64(),
            summary.GetProperty("warningCount").GetInt32());
    }

    private static AssetTextureInspectResult Skipped(string error) => new(true, error, null, null);
}