// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace GloamingLegend.Safety;

public enum SnapshotReason
{
    Manual,
    BeforeAiWrite,
    BeforeRestore,
    BeforeWrite,
}

public sealed record SnapshotFile(string Name, string Sha256, long Size);

public sealed record SnapshotManifest(
    string Id,
    string SceneId,
    string Reason,
    DateTimeOffset CreatedAt,
    IReadOnlyList<SnapshotFile> Files);

public sealed record SnapshotInfo(
    string Id,
    string DirectoryPath,
    string Reason,
    DateTimeOffset CreatedAt,
    IReadOnlyList<SnapshotFile> Files,
    bool IsLegacy = false)
{
    public long TotalBytes => Files.Sum(file => file.Size);
}

public sealed record SnapshotRestoreResult(
    SnapshotInfo Restored,
    SnapshotInfo? PreRestoreSnapshot,
    IReadOnlyList<string> Files);

public sealed class SnapshotException : Exception
{
    public SnapshotException(string code, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        Code = code;
    }

    public string Code { get; }
}

public sealed class SnapshotStore
{
    private const int AutoRetention = 50;

    public SnapshotStore(string scenePath, string? rootDirectory = null)
    {
        ScenePath = Path.GetFullPath(scenePath);
        SceneDirectory = Path.GetDirectoryName(ScenePath)!;
        SceneId = Path.GetFileNameWithoutExtension(ScenePath);
        RootDirectory = Path.GetFullPath(rootDirectory ?? DefaultRoot);
    }

    public string ScenePath { get; }
    public string SceneId { get; }
    public string RootDirectory { get; }
    private string SceneDirectory { get; }

    public static string DefaultRoot => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GloamingLegend",
        "snapshots");

    public SnapshotInfo Create(SnapshotReason reason)
    {
        try
        {
            Directory.CreateDirectory(RootDirectory);
            var files = new List<SnapshotFile>();
            var sourceFiles = new List<(string Source, string Name)>
            {
                (ScenePath, Path.GetFileName(ScenePath)),
            };
            var designerPath = Path.ChangeExtension(ScenePath, ".designer.cs");
            if (File.Exists(designerPath))
            {
                sourceFiles.Add((designerPath, Path.GetFileName(designerPath)));
            }
            foreach (var (source, _) in sourceFiles)
            {
                if (!File.Exists(source)) continue;
                var bytes = File.ReadAllBytes(source);
                files.Add(new SnapshotFile(Path.GetFileName(source), Sha256(bytes), bytes.LongLength));
            }
            if (files.Count == 0) throw new SnapshotException("GL3103", "No scene files were found to snapshot.");
            var shortHash = Convert.ToHexString(SHA256.HashData(
                Encoding.UTF8.GetBytes(string.Join("|", files.Select(file => file.Sha256)))))[..8].ToLowerInvariant();
            var id = $"{DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff", CultureInfo.InvariantCulture)}-{ReasonSlug(reason)}-{shortHash}";
            var baseId = id;
            var suffix = 0;
            while (Directory.Exists(Path.Combine(RootDirectory, SceneId, id)))
            {
                suffix++;
                id = $"{baseId}-{suffix}";
            }
            var directory = Path.Combine(RootDirectory, SceneId, id);
            Directory.CreateDirectory(directory);
            foreach (var (source, _) in sourceFiles)
            {
                if (!File.Exists(source)) continue;
                File.Copy(source, Path.Combine(directory, Path.GetFileName(source)), overwrite: false);
            }
            var manifest = new SnapshotManifest(id, SceneId, reason.ToString(), DateTimeOffset.UtcNow, files);
            WriteManifest(Path.Combine(directory, "manifest.json"), manifest);
            PruneAutomatic();
            return new SnapshotInfo(id, directory, manifest.Reason, manifest.CreatedAt, files);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            throw new SnapshotException("GL3101", $"Snapshot create failed: {exception.Message}", exception);
        }
    }

    public IReadOnlyList<SnapshotInfo> List()
    {
        var sceneRoot = Path.Combine(RootDirectory, SceneId);
        if (!Directory.Exists(sceneRoot)) return [];
        var snapshots = new List<SnapshotInfo>();
        foreach (var directory in Directory.GetDirectories(sceneRoot))
        {
            var manifestPath = Path.Combine(directory, "manifest.json");
            if (!File.Exists(manifestPath)) continue;
            try
            {
                var manifest = ReadManifest(manifestPath);
                snapshots.Add(new SnapshotInfo(manifest.Id, directory, manifest.Reason,
                    manifest.CreatedAt, manifest.Files));
            }
            catch (Exception exception) when (exception is IOException or JsonException or InvalidOperationException)
            {
                // Ignore unreadable manifests; keep other snapshots usable.
            }
        }
        foreach (var legacy in Directory.GetFiles(sceneRoot, "*.designer.cs"))
        {
            try
            {
                var bytes = File.ReadAllBytes(legacy);
                snapshots.Add(new SnapshotInfo(
                    Path.GetFileNameWithoutExtension(legacy),
                    sceneRoot,
                    "LegacyManual",
                    File.GetLastWriteTimeUtc(legacy),
                    [new SnapshotFile(Path.GetFileName(legacy), Sha256(bytes), bytes.LongLength)],
                    IsLegacy: true));
            }
            catch (IOException)
            {
                // Skip unreadable legacy snapshots.
            }
        }
        return snapshots.OrderByDescending(snapshot => snapshot.CreatedAt).ToList();
    }

    public SnapshotInfo? Find(string snapshotId)
    {
        return List().FirstOrDefault(snapshot =>
            string.Equals(snapshot.Id, snapshotId, StringComparison.OrdinalIgnoreCase));
    }

    public SnapshotRestoreResult Restore(string snapshotId)
    {
        var snapshot = Find(snapshotId)
            ?? throw new SnapshotException("GL3103", $"Snapshot '{snapshotId}' was not found.");
        var preRestore = Create(SnapshotReason.BeforeRestore);
        try
        {
            foreach (var file in snapshot.Files)
            {
                var source = snapshot.IsLegacy
                    ? Path.Combine(snapshot.DirectoryPath, file.Name)
                    : Path.Combine(snapshot.DirectoryPath, file.Name);
                if (!File.Exists(source))
                {
                    throw new SnapshotException("GL3101", $"Snapshot file '{file.Name}' is missing.");
                }
                var target = snapshot.IsLegacy
                    ? Path.ChangeExtension(ScenePath, ".designer.cs")
                    : Path.Combine(SceneDirectory, file.Name);
                WriteAtomically(target, File.ReadAllBytes(source));
                var actual = Sha256(File.ReadAllBytes(target));
                if (!string.Equals(actual, file.Sha256, StringComparison.OrdinalIgnoreCase))
                {
                    throw new SnapshotException("GL3102", $"Restored file '{file.Name}' hash mismatch.");
                }
            }
            return new SnapshotRestoreResult(snapshot, preRestore, snapshot.Files.Select(file => file.Name).ToList());
        }
        catch (SnapshotException)
        {
            throw;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            throw new SnapshotException("GL3101", $"Snapshot restore failed: {exception.Message}", exception);
        }
    }

    private void PruneAutomatic()
    {
        var sceneRoot = Path.Combine(RootDirectory, SceneId);
        if (!Directory.Exists(sceneRoot)) return;
        var automatic = List()
            .Where(snapshot => !snapshot.IsLegacy
                && !string.Equals(snapshot.Reason, nameof(SnapshotReason.Manual), StringComparison.OrdinalIgnoreCase)
                && !string.Equals(snapshot.Reason, "LegacyManual", StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(snapshot => snapshot.CreatedAt)
            .Skip(AutoRetention)
            .ToList();
        foreach (var snapshot in automatic)
        {
            try
            {
                Directory.Delete(snapshot.DirectoryPath, recursive: true);
            }
            catch (IOException)
            {
                // A locked old snapshot will be retried on the next create.
            }
        }
    }

    private static string ReasonSlug(SnapshotReason reason)
    {
        return reason switch
        {
            SnapshotReason.Manual => "manual",
            SnapshotReason.BeforeAiWrite => "before-ai-write",
            SnapshotReason.BeforeRestore => "before-restore",
            SnapshotReason.BeforeWrite => "before-write",
            _ => "snapshot",
        };
    }

    private static void WriteManifest(string path, SnapshotManifest manifest)
    {
        var files = string.Join(",\n", manifest.Files.Select(file =>
            $"    {{ \"name\": \"{Escape(file.Name)}\", \"sha256\": \"{file.Sha256}\", \"size\": {file.Size} }}"));
        var json = "{\n"
            + $"  \"id\": \"{Escape(manifest.Id)}\",\n"
            + $"  \"sceneId\": \"{Escape(manifest.SceneId)}\",\n"
            + $"  \"reason\": \"{Escape(manifest.Reason)}\",\n"
            + $"  \"createdAt\": \"{manifest.CreatedAt:O}\",\n"
            + "  \"files\": [\n" + files + "\n  ]\n}\n";
        WriteAtomically(path, Encoding.UTF8.GetBytes(json));
    }

    private static SnapshotManifest ReadManifest(string path)
    {
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        var root = document.RootElement;
        var files = root.GetProperty("files").EnumerateArray()
            .Select(file => new SnapshotFile(
                file.GetProperty("name").GetString() ?? throw new InvalidOperationException("Missing name."),
                file.GetProperty("sha256").GetString() ?? throw new InvalidOperationException("Missing hash."),
                file.GetProperty("size").GetInt64()))
            .ToList();
        return new SnapshotManifest(
            root.GetProperty("id").GetString() ?? throw new InvalidOperationException("Missing id."),
            root.GetProperty("sceneId").GetString() ?? throw new InvalidOperationException("Missing sceneId."),
            root.GetProperty("reason").GetString() ?? throw new InvalidOperationException("Missing reason."),
            root.GetProperty("createdAt").GetDateTimeOffset(),
            files);
    }

    private static void WriteAtomically(string path, byte[] content)
    {
        var directory = Path.GetDirectoryName(Path.GetFullPath(path))!;
        Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, content);
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static string Sha256(byte[] bytes)
    {
        return Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    }

    private static string Escape(string value)
    {
        return value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal)
            .Replace("\r", "\\r", StringComparison.Ordinal)
            .Replace("\n", "\\n", StringComparison.Ordinal);
    }
}