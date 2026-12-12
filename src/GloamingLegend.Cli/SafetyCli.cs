// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Security.Cryptography;
using GloamingLegend.Assets;
using GloamingLegend.Gltf;
using GloamingLegend.Safety;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class SafetyCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("snapshot/audit/guard requires a subcommand.");
        return args[0] switch
        {
            "snapshot" => Snapshot(args.Skip(1).ToArray(), output),
            "audit" => Audit(args.Skip(1).ToArray(), output),
            "guard" => Guard(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown safety command '{args[0]}'."),
        };
    }

    private static int Snapshot(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("snapshot requires list|create|restore.");
        return args[0] switch
        {
            "list" => SnapshotList(args.Skip(1).ToArray(), output),
            "create" => SnapshotCreate(args.Skip(1).ToArray(), output),
            "restore" => SnapshotRestore(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown snapshot command '{args[0]}'."),
        };
    }

    private static int SnapshotList(string[] args, TextWriter output)
    {
        var (scenePath, root) = ParseSceneAndRoot(args);
        var store = new SnapshotStore(scenePath, root);
        var snapshots = store.List();
        if (snapshots.Count == 0)
        {
            output.WriteLine("No snapshots.");
            return 0;
        }
        foreach (var snapshot in snapshots)
        {
            output.WriteLine($"{snapshot.Id} | {snapshot.Reason} | {snapshot.TotalBytes} bytes | {snapshot.Files.Count} files | {snapshot.CreatedAt:O}");
        }
        return 0;
    }

    private static int SnapshotCreate(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? root = null;
        var reason = SnapshotReason.Manual;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--root":
                    root = RequireValue(args, ref index, "--root");
                    break;
                case "--reason":
                    reason = ParseReason(RequireValue(args, ref index, "--reason"));
                    break;
                default:
                    scenePath = TakeScene(args, ref index, scenePath);
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("snapshot create requires a scene file.");
        var snapshot = new SnapshotStore(scenePath, root).Create(reason);
        output.WriteLine($"Snapshot: {snapshot.Id}");
        output.WriteLine($"Path: {snapshot.DirectoryPath}");
        output.WriteLine($"Files: {snapshot.Files.Count}");
        return 0;
    }

    private static int SnapshotRestore(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? root = null;
        string? snapshotId = null;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--root":
                    root = RequireValue(args, ref index, "--root");
                    break;
                case "--snapshot":
                    snapshotId = RequireValue(args, ref index, "--snapshot");
                    break;
                default:
                    scenePath = TakeScene(args, ref index, scenePath);
                    break;
            }
        }
        if (scenePath is null || snapshotId is null)
        {
            throw new ArgumentException("snapshot restore requires a scene file and --snapshot <id>.");
        }
        var result = new SnapshotStore(scenePath, root).Restore(snapshotId);
        output.WriteLine($"Restored: {result.Restored.Id}");
        output.WriteLine($"Files: {string.Join(", ", result.Files)}");
        if (result.PreRestoreSnapshot is not null)
        {
            output.WriteLine($"Pre-restore snapshot: {result.PreRestoreSnapshot.Id}");
        }
        return 0;
    }

    private static int Audit(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("audit requires append|list.");
        return args[0] switch
        {
            "append" => AuditAppend(args.Skip(1).ToArray(), output),
            "list" => AuditList(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown audit command '{args[0]}'."),
        };
    }

    private static int AuditAppend(string[] args, TextWriter output)
    {
        string? task = null;
        string? action = "ai-write";
        string? result = "ok";
        string? file = null;
        string? beforeHash = null;
        string? afterHash = null;
        string? logPath = null;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--task":
                    task = RequireValue(args, ref index, "--task");
                    break;
                case "--action":
                    action = RequireValue(args, ref index, "--action");
                    break;
                case "--result":
                    result = RequireValue(args, ref index, "--result");
                    break;
                case "--file":
                    file = RequireValue(args, ref index, "--file");
                    break;
                case "--before-hash":
                    beforeHash = RequireValue(args, ref index, "--before-hash");
                    break;
                case "--after-hash":
                    afterHash = RequireValue(args, ref index, "--after-hash");
                    break;
                case "--log":
                    logPath = RequireValue(args, ref index, "--log");
                    break;
                default:
                    throw new ArgumentException($"Unknown option '{args[index]}'.");
            }
        }
        if (task is null || file is null) throw new ArgumentException("audit append requires --task and --file.");
        afterHash ??= File.Exists(file) ? ArtifactGuard.ComputeSha256(file) : null;
        var entry = new AuditLog(logPath).Append(task, action, result,
            [new AuditFileEntry(file, beforeHash, afterHash)]);
        output.WriteLine($"Audit: {entry.Timestamp:O} {entry.TaskId} {entry.Action} {entry.Result}");
        return 0;
    }

    private static int AuditList(string[] args, TextWriter output)
    {
        var limit = 200;
        string? logPath = null;
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--limit")
            {
                limit = int.Parse(RequireValue(args, ref index, "--limit"), CultureInfo.InvariantCulture);
            }
            else if (args[index] == "--log")
            {
                logPath = RequireValue(args, ref index, "--log");
            }
            else
            {
                throw new ArgumentException($"Unknown option '{args[index]}'.");
            }
        }
        foreach (var entry in new AuditLog(logPath).List(limit))
        {
            output.WriteLine($"{entry.Timestamp:O} | {entry.TaskId} | {entry.Action} | {entry.Result} | {entry.Files.Count} files");
        }
        return 0;
    }

    private static int Guard(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("guard requires verify|rebuild-check.");
        return args[0] switch
        {
            "verify" => GuardVerify(args.Skip(1).ToArray(), output),
            "rebuild-check" => GuardRebuildCheck(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown guard command '{args[0]}'."),
        };
    }

    private static int GuardVerify(string[] args, TextWriter output)
    {
        string? path = null;
        string? expected = null;
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--expected") expected = RequireValue(args, ref index, "--expected");
            else if (path is null) path = args[index];
            else throw new ArgumentException("guard verify accepts exactly one artifact path.");
        }
        if (path is null || expected is null) throw new ArgumentException("guard verify requires <path> --expected <sha256>.");
        ArtifactGuard.Verify(path, expected);
        output.WriteLine($"Verified: {path}");
        return 0;
    }

    private static int GuardRebuildCheck(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? expected = null;
        var cacheDirectory = GloamingCli.DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--expected-glb":
                    expected = RequireValue(args, ref index, "--expected-glb");
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, "--cache-dir");
                    break;
                case "--scene-timeout":
                    timeoutSeconds = int.Parse(RequireValue(args, ref index, "--scene-timeout"), CultureInfo.InvariantCulture);
                    break;
                default:
                    if (scenePath is not null) throw new ArgumentException("guard rebuild-check accepts exactly one scene file.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null || expected is null)
        {
            throw new ArgumentException("guard rebuild-check requires a scene file and --expected-glb <sha256>.");
        }
        var document = GloamingCli.LoadScene(scenePath, cacheDirectory, timeoutSeconds);
        var sourceDirectory = Path.GetDirectoryName(Path.GetFullPath(scenePath))!;
        var bytes = GltfExporter.Export(document, sourceDirectory,
            AssetLibrary.CreateResolver(AssetLibrary.FindRoot(sourceDirectory)));
        var actual = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        output.WriteLine($"Actual GLB SHA-256: {actual}");
        if (!string.Equals(actual, expected, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"Rebuild hash mismatch: {actual} != {expected}.");
        }
        output.WriteLine("Rebuild consistency: OK");
        return 0;
    }

    private static (string ScenePath, string? Root) ParseSceneAndRoot(string[] args)
    {
        string? scenePath = null;
        string? root = null;
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--root") root = RequireValue(args, ref index, "--root");
            else scenePath = TakeScene(args, ref index, scenePath);
        }
        if (scenePath is null) throw new ArgumentException("snapshot command requires a scene file.");
        return (scenePath, root);
    }

    private static string TakeScene(string[] args, ref int index, string? current)
    {
        if (args[index].StartsWith("-", StringComparison.Ordinal))
        {
            throw new ArgumentException($"Unknown option '{args[index]}'.");
        }
        if (current is not null) throw new ArgumentException("Expected exactly one scene file.");
        return args[index];
    }

    private static SnapshotReason ParseReason(string value)
    {
        return value switch
        {
            "manual" => SnapshotReason.Manual,
            "before-ai-write" => SnapshotReason.BeforeAiWrite,
            "before-restore" => SnapshotReason.BeforeRestore,
            "before-write" => SnapshotReason.BeforeWrite,
            _ => throw new ArgumentException($"Unknown snapshot reason '{value}'."),
        };
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (index + 1 >= args.Length) throw new ArgumentException($"Option '{option}' requires a value.");
        return args[++index];
    }
}