// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Assets;

public sealed record AssetVariant(
    string Name,
    string Profile,
    string RelativePath,
    string Sha256,
    long Size,
    DateTimeOffset CreatedAt);

public sealed record AssetRecord(
    string Id,
    string Name,
    string Kind,
    string RelativePath,
    string Sha256,
    long Size,
    DateTimeOffset ImportedAt,
    IReadOnlyList<AssetVariant>? Variants = null);

public sealed class AssetException : Exception
{
    public AssetException(string code, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        Code = code;
    }

    public string Code { get; }
}

public sealed class AssetLibrary
{
    private const string ManifestName = "assets.json";

    public AssetLibrary(string rootDirectory)
    {
        RootDirectory = Path.GetFullPath(rootDirectory);
        ManifestPath = Path.Combine(RootDirectory, ManifestName);
        GlbDirectory = Path.Combine(RootDirectory, "glb");
    }

    public string RootDirectory { get; }
    public string ManifestPath { get; }
    public string GlbDirectory { get; }

    public static string? FindRoot(string startDirectory)
    {
        var directory = new DirectoryInfo(Path.GetFullPath(startDirectory));
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "assets", "library");
            if (File.Exists(Path.Combine(candidate, ManifestName)) || Directory.Exists(candidate))
            {
                return candidate;
            }
            directory = directory.Parent;
        }
        return null;
    }

    public static Func<string, string?> CreateResolver(string? rootDirectory)
    {
        if (rootDirectory is null) return _ => null;
        var library = new AssetLibrary(rootDirectory);
        return library.ResolvePath;
    }

    public IReadOnlyList<AssetRecord> Load()
    {
        if (!File.Exists(ManifestPath)) return [];
        using var document = JsonDocument.Parse(File.ReadAllText(ManifestPath));
        var root = document.RootElement;
        if (!root.TryGetProperty("assets", out var assets)) return [];
        return assets.EnumerateArray().Select(ReadRecord).ToList();
    }

    public AssetRecord? Find(string assetId)
    {
        return Load().FirstOrDefault(record =>
            string.Equals(record.Id, assetId, StringComparison.OrdinalIgnoreCase));
    }

    public string? ResolvePath(string assetId)
    {
        var record = Find(assetId);
        if (record is null) return null;
        var path = Path.Combine(RootDirectory, record.RelativePath.Replace('/', Path.DirectorySeparatorChar));
        return File.Exists(path) ? path : null;
    }

    public string? ResolveVariantPath(string assetId, string profile)
    {
        var record = Find(assetId);
        var variant = record?.Variants?.FirstOrDefault(item =>
            string.Equals(item.Profile, profile, StringComparison.OrdinalIgnoreCase));
        if (variant is null) return null;
        var path = Path.Combine(RootDirectory, variant.RelativePath.Replace('/', Path.DirectorySeparatorChar));
        return File.Exists(path) ? path : null;
    }

    public AssetRecord RegisterVariant(string assetId, string profile, string sourcePath)
    {
        var records = Load().ToDictionary(record => record.Id, StringComparer.OrdinalIgnoreCase);
        if (!records.TryGetValue(assetId, out var record))
        {
            throw new AssetException("GL6001", $"Asset '{assetId}' was not found.");
        }
        var fullSource = Path.GetFullPath(sourcePath);
        var bytes = File.ReadAllBytes(fullSource);
        var relativePath = $"glb/{assetId}/variants/{profile}.glb";
        var destination = Path.Combine(RootDirectory, relativePath.Replace('/', Path.DirectorySeparatorChar));
        WriteAtomically(destination, bytes);
        var variants = (record.Variants ?? []).Where(item =>
            !string.Equals(item.Profile, profile, StringComparison.OrdinalIgnoreCase)).ToList();
        var variant = new AssetVariant(profile, profile, relativePath, Sha256(bytes), bytes.LongLength,
            DateTimeOffset.UtcNow);
        variants.Add(variant);
        records[assetId] = record with { Variants = variants };
        Save(records.Values);
        return records[assetId];
    }

    public static string? FindRepositoryTool(string startDirectory, string fileName = "asset-optimize.mjs")
    {
        var directory = new DirectoryInfo(Path.GetFullPath(startDirectory));
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "tools", fileName);
            if (File.Exists(candidate)) return candidate;
            directory = directory.Parent;
        }
        return null;
    }

    public IReadOnlyList<AssetRecord> Import(IEnumerable<string> sourcePaths)
    {
        var records = Load().ToDictionary(record => record.Id, StringComparer.OrdinalIgnoreCase);
        var imported = new List<AssetRecord>();
        foreach (var source in sourcePaths.Select(Path.GetFullPath))
        {
            if (!File.Exists(source)) throw new AssetException("GL6002", $"Asset '{source}' was not found.");
            var extension = Path.GetExtension(source).ToLowerInvariant();
            if (extension is not (".glb" or ".gltf"))
            {
                throw new AssetException("GL6002", $"Unsupported asset format '{extension}'; import GLB or self-contained glTF.");
            }
            ValidateGltf(source, extension);
            var name = Path.GetFileName(source);
            var id = CreateGuid(name);
            var relativePath = $"glb/{id}/{name}";
            var destination = Path.Combine(RootDirectory, relativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(destination) && !records.ContainsKey(id))
            {
                throw new AssetException("GL6003", $"Asset destination '{relativePath}' exists without a manifest record.");
            }
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            var bytes = File.ReadAllBytes(source);
            var hash = Sha256(bytes);
            if (records.TryGetValue(id, out var existing)
                && string.Equals(existing.Sha256, hash, StringComparison.OrdinalIgnoreCase)
                && File.Exists(destination))
            {
                imported.Add(existing);
                continue;
            }
            WriteAtomically(destination, bytes);
            var record = new AssetRecord(id, Path.GetFileNameWithoutExtension(name), extension[1..],
                relativePath.Replace('\\', '/'), hash, bytes.LongLength, DateTimeOffset.UtcNow,
                records.TryGetValue(id, out var previous) ? previous.Variants : null);
            records[id] = record;
            imported.Add(record);
        }
        Save(records.Values);
        return imported;
    }

    /// <summary>
    /// Imports 3D Gaussian Splatting assets (.ply or .spz) into the library under splat/{id}/{name}.
    /// PLY files must start with the 'ply' magic line; SPZ files must be gzip-compressed with an 'NGSP' header.
    /// </summary>
    public IReadOnlyList<AssetRecord> ImportSplats(IEnumerable<string> sourcePaths)
    {
        var records = Load().ToDictionary(record => record.Id, StringComparer.OrdinalIgnoreCase);
        var imported = new List<AssetRecord>();
        foreach (var source in sourcePaths.Select(Path.GetFullPath))
        {
            if (!File.Exists(source)) throw new AssetException("GL6002", $"Asset '{source}' was not found.");
            var extension = Path.GetExtension(source).ToLowerInvariant();
            if (extension is not (".ply" or ".spz"))
            {
                throw new AssetException("GL6002", $"Unsupported splat format '{extension}'; import PLY or SPZ.");
            }
            var bytes = File.ReadAllBytes(source);
            ValidateSplat(bytes, extension, source);
            var name = Path.GetFileName(source);
            var id = CreateGuid(name);
            var relativePath = $"splat/{id}/{name}";
            var destination = Path.Combine(RootDirectory, relativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(destination) && !records.ContainsKey(id))
            {
                throw new AssetException("GL6003", $"Asset destination '{relativePath}' exists without a manifest record.");
            }
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            var hash = Sha256(bytes);
            if (records.TryGetValue(id, out var existing)
                && string.Equals(existing.Sha256, hash, StringComparison.OrdinalIgnoreCase)
                && File.Exists(destination))
            {
                imported.Add(existing);
                continue;
            }
            WriteAtomically(destination, bytes);
            var record = new AssetRecord(id, Path.GetFileNameWithoutExtension(name), extension[1..],
                relativePath.Replace('\\', '/'), hash, bytes.LongLength, DateTimeOffset.UtcNow,
                records.TryGetValue(id, out var previous) ? previous.Variants : null);
            records[id] = record;
            imported.Add(record);
        }
        Save(records.Values);
        return imported;
    }

    private static void ValidateSplat(byte[] bytes, string extension, string source)
    {
        if (extension == ".ply")
        {
            if (bytes.Length < 3 || bytes[0] != (byte)'p' || bytes[1] != (byte)'l' || bytes[2] != (byte)'y')
            {
                throw new AssetException("GL6002", $"Splat PLY '{Path.GetFileName(source)}' is missing the 'ply' header.");
            }
            return;
        }
        var header = new byte[4];
        try
        {
            using var compressed = new MemoryStream(bytes, writable: false);
            using var gzip = new GZipStream(compressed, CompressionMode.Decompress);
            gzip.ReadExactly(header, 0, header.Length);
        }
        catch (Exception exception) when (exception is InvalidDataException or EndOfStreamException)
        {
            throw new AssetException("GL6002", $"Splat SPZ '{Path.GetFileName(source)}' is not a valid gzip stream with a 16-byte header.", exception);
        }
        if (header[0] != (byte)'N' || header[1] != (byte)'G' || header[2] != (byte)'S' || header[3] != (byte)'P')
        {
            throw new AssetException("GL6002", $"Splat SPZ '{Path.GetFileName(source)}' has an unexpected magic; expected NGSP.");
        }
    }

    public IReadOnlyList<string> Verify(SceneDocument scene)
    {
        var records = Load().ToDictionary(record => record.Id, StringComparer.OrdinalIgnoreCase);
        var issues = new List<string>();
        foreach (var node in scene.Nodes)
        {
            if (node.Geometry is not { Kind: GeometryKind.External } geometry) continue;
            if (string.IsNullOrWhiteSpace(geometry.AssetId)) continue;
            if (!records.TryGetValue(geometry.AssetId, out var record) || ResolvePath(record.Id) is null)
            {
                issues.Add($"GL6001: node '{node.Id}' references missing asset '{geometry.AssetId}'.");
            }
        }
        return issues;
    }

    private void Save(IEnumerable<AssetRecord> records)
    {
        var sorted = records.OrderBy(record => record.Id, StringComparer.Ordinal).ToList();
        var text = new StringBuilder();
        text.AppendLine("{");
        text.AppendLine("  \"version\": 1,");
        text.AppendLine("  \"assets\": [");
        for (var index = 0; index < sorted.Count; index++)
        {
            var record = sorted[index];
            text.Append("    {");
            text.Append($"\"id\":\"{Escape(record.Id)}\",");
            text.Append($"\"name\":\"{Escape(record.Name)}\",");
            text.Append($"\"kind\":\"{Escape(record.Kind)}\",");
            text.Append($"\"path\":\"{Escape(record.RelativePath)}\",");
            text.Append($"\"sha256\":\"{record.Sha256}\",");
            text.Append($"\"size\":{record.Size},");
            text.Append($"\"importedAt\":\"{record.ImportedAt:O}\"");
            var variants = record.Variants ?? [];
            if (variants.Count > 0)
            {
                text.Append(",\"variants\":[");
                for (var variantIndex = 0; variantIndex < variants.Count; variantIndex++)
                {
                    var variant = variants[variantIndex];
                    text.Append("{");
                    text.Append($"\"name\":\"{Escape(variant.Name)}\",");
                    text.Append($"\"profile\":\"{Escape(variant.Profile)}\",");
                    text.Append($"\"path\":\"{Escape(variant.RelativePath)}\",");
                    text.Append($"\"sha256\":\"{variant.Sha256}\",");
                    text.Append($"\"size\":{variant.Size},");
                    text.Append($"\"createdAt\":\"{variant.CreatedAt:O}\"");
                    text.Append(variantIndex == variants.Count - 1 ? "}" : "},");
                }
                text.Append("]");
            }
            text.Append(index == sorted.Count - 1 ? "}\n" : "},\n");
        }
        text.AppendLine("  ]");
        text.AppendLine("}");
        WriteAtomically(ManifestPath, Encoding.UTF8.GetBytes(text.ToString()));
    }

    private static AssetRecord ReadRecord(JsonElement element)
    {
        IReadOnlyList<AssetVariant>? variants = null;
        if (element.TryGetProperty("variants", out var variantArray))
        {
            variants = variantArray.EnumerateArray().Select(variant => new AssetVariant(
                variant.GetProperty("name").GetString() ?? string.Empty,
                variant.GetProperty("profile").GetString() ?? string.Empty,
                variant.GetProperty("path").GetString() ?? string.Empty,
                variant.GetProperty("sha256").GetString() ?? string.Empty,
                variant.GetProperty("size").GetInt64(),
                variant.GetProperty("createdAt").GetDateTimeOffset())).ToList();
        }
        return new AssetRecord(
            element.GetProperty("id").GetString() ?? string.Empty,
            element.GetProperty("name").GetString() ?? string.Empty,
            element.GetProperty("kind").GetString() ?? "glb",
            element.GetProperty("path").GetString() ?? string.Empty,
            element.GetProperty("sha256").GetString() ?? string.Empty,
            element.GetProperty("size").GetInt64(),
            element.GetProperty("importedAt").GetDateTimeOffset(),
            variants);
    }

    private static void ValidateGltf(string path, string extension)
    {
        if (extension != ".gltf") return;
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        foreach (var section in new[] { "buffers", "images" })
        {
            if (!document.RootElement.TryGetProperty(section, out var items)) continue;
            foreach (var item in items.EnumerateArray())
            {
                if (item.TryGetProperty("uri", out var uri)
                    && uri.GetString() is { } value
                    && !value.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                {
                    throw new AssetException("GL6002", $"glTF '{path}' has external {section} URI '{value}'.");
                }
            }
        }
    }

    private static string CreateGuid(string fileName)
    {
        var hash = SHA1.HashData(Encoding.UTF8.GetBytes("gloaming-assets:" + fileName.ToLowerInvariant()));
        var bytes = new byte[16];
        Array.Copy(hash, bytes, bytes.Length);
        bytes[6] = (byte)((bytes[6] & 0x0F) | 0x50);
        bytes[8] = (byte)((bytes[8] & 0x3F) | 0x80);
        return new Guid(bytes).ToString("D");
    }

    private static string Sha256(byte[] bytes) =>
        Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static void WriteAtomically(string path, byte[] bytes)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, bytes);
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static string Escape(string value)
    {
        return value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal);
    }
}