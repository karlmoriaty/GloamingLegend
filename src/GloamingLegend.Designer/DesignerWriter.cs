// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Designer;

public static partial class DesignerWriter
{
    private const string HashPrefix = "// GLOAMINGLEGEND-HASH: ";
    private const int SnapshotLimit = 50;

    public static DesignerWriteResult Write(
        string scenePath,
        SceneDocument document,
        DesignerWriterOptions? options = null)
    {
        options ??= new DesignerWriterOptions();
        var fullScenePath = Path.GetFullPath(scenePath);
        var designerPath = Path.ChangeExtension(fullScenePath, ".designer.cs");
        var sceneSource = File.ReadAllText(fullScenePath);
        var className = ClassNameRegex().Match(sceneSource) is { Success: true } classMatch
            ? classMatch.Groups[1].Value
            : throw new DesignerWriteException("GL3003", "The scene class declaration was not found.");
        var namespaceName = NamespaceRegex().Match(sceneSource) is { Success: true } namespaceMatch
            ? namespaceMatch.Groups[1].Value
            : null;
        if (!sceneSource.Contains("partial void ComposeDesigner", StringComparison.Ordinal)
            || !sceneSource.Contains("partial class", StringComparison.Ordinal))
        {
            throw new DesignerWriteException("GL3003",
                "The scene does not expose a partial ComposeDesigner(SceneBuilder) template.");
        }

        var existingText = File.Exists(designerPath) ? File.ReadAllText(designerPath) : null;
        string? snapshotPath = null;
        IReadOnlySet<string> designerNodeIds;
        if (existingText is null)
        {
            if (!options.AllowCreate)
            {
                throw new DesignerWriteException("GL3003",
                    $"Designer file '{designerPath}' does not exist; enable create only for migration.");
            }
            designerNodeIds = document.Nodes.Select(node => node.Id).ToHashSet(StringComparer.Ordinal);
        }
        else
        {
            var split = SplitHeader(existingText);
            if (split is null)
            {
                throw new DesignerWriteException("GL3001",
                    $"Designer file '{designerPath}' has no GLOAMINGLEGEND-HASH header.");
            }
            var actual = ComputeHash(split.Value.Body);
            if (!string.Equals(actual, split.Value.Hash, StringComparison.OrdinalIgnoreCase))
            {
                throw new DesignerWriteException("GL3001",
                    $"Designer file '{designerPath}' hash mismatch; refusing to overwrite.");
            }
            designerNodeIds = NodeIdRegex().Matches(existingText)
                .Select(match => match.Groups[1].Value)
                .ToHashSet(StringComparer.Ordinal);
            snapshotPath = CreateSnapshot(designerPath, split.Value.Hash, options.SnapshotDirectory);
        }

        var body = DesignerCodeGenerator.GenerateBody(document, designerNodeIds, className, namespaceName);
        var hash = ComputeHash(body);
        var content = HashPrefix + hash + "\n" + body;
        WriteAtomically(designerPath, content);
        return new DesignerWriteResult(
            designerPath,
            hash,
            snapshotPath,
            document.Nodes.Count(node => designerNodeIds.Contains(node.Id)),
            document.Materials.Count(material => document.Nodes.Any(node =>
                designerNodeIds.Contains(node.Id) && string.Equals(node.MaterialId, material.Id, StringComparison.Ordinal))));
    }

    private static (string Hash, string Body)? SplitHeader(string text)
    {
        var newline = text.IndexOf('\n');
        if (newline < 0) return null;
        var header = text[..newline].TrimEnd('\r');
        if (!header.StartsWith(HashPrefix, StringComparison.Ordinal)) return null;
        return (header[HashPrefix.Length..].Trim(), text[(newline + 1)..]);
    }

    private static string ComputeHash(string body)
    {
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
    }

    private static string CreateSnapshot(string designerPath, string oldHash, string? snapshotDirectory)
    {
        var root = snapshotDirectory ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "GloamingLegend", "snapshots", Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(designerPath)));
        try
        {
            Directory.CreateDirectory(root);
            var stamp = DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff", System.Globalization.CultureInfo.InvariantCulture);
            var path = Path.Combine(root, $"{stamp}-{oldHash}.designer.cs");
            var suffix = 0;
            while (File.Exists(path))
            {
                suffix++;
                path = Path.Combine(root, $"{stamp}-{oldHash}-{suffix}.designer.cs");
            }
            File.Copy(designerPath, path, overwrite: false);
            PruneSnapshots(root);
            return path;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            throw new DesignerWriteException("GL3002", $"Designer snapshot failed: {exception.Message}", exception);
        }
    }

    private static void PruneSnapshots(string directory)
    {
        foreach (var file in Directory.GetFiles(directory, "*.designer.cs")
                     .OrderByDescending(File.GetLastWriteTimeUtc)
                     .Skip(SnapshotLimit))
        {
            File.Delete(file);
        }
    }

    private static void WriteAtomically(string path, string content)
    {
        var directory = Path.GetDirectoryName(path)!;
        Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temporary, content, new UTF8Encoding(false));
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            throw new DesignerWriteException("GL3002", $"Designer write failed: {exception.Message}", exception);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    [GeneratedRegex(@"class\s+([A-Za-z_][A-Za-z0-9_]*)", RegexOptions.CultureInvariant)]
    private static partial Regex ClassNameRegex();

    [GeneratedRegex(@"namespace\s+([A-Za-z0-9_.]+)", RegexOptions.CultureInvariant)]
    private static partial Regex NamespaceRegex();

    [GeneratedRegex(@"\.Node\(\s*""([^""]+)""", RegexOptions.CultureInvariant)]
    private static partial Regex NodeIdRegex();
}