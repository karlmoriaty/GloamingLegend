// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class MigrateCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? outputPath = null;
        string? backupPath = null;
        var inPlace = false;
        var json = false;
        var force = false;
        var forceBackup = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output":
                    outputPath = Next(args, ref index, "--output");
                    break;
                case "--backup":
                    backupPath = Next(args, ref index, "--backup");
                    break;
                case "--in-place":
                    inPlace = true;
                    break;
                case "--json":
                    json = true;
                    break;
                case "--force":
                    force = true;
                    break;
                case "--force-backup":
                    forceBackup = true;
                    break;
                default:
                    if (scenePath is not null) throw new ArgumentException("migrate accepts exactly one scene path.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("migrate requires a scene JSON path.");
        if (inPlace && outputPath is not null)
        {
            throw new ArgumentException("--in-place and --output are mutually exclusive.");
        }

        var source = Path.GetFullPath(scenePath);
        string original;
        try
        {
            original = File.ReadAllText(source);
        }
        catch (IOException exception)
        {
            output.WriteLine($"GL1004 {exception.Message}");
            return 1;
        }
        SceneDocument scene;
        int fromVersion;
        try
        {
            fromVersion = ReadVersion(original);
            scene = SceneJsonSerializer.Load(source);
        }
        catch (SceneValidationException exception)
        {
            WriteError(output, exception);
            return 1;
        }
        var canonical = SceneJsonSerializer.Serialize(scene);
        var toVersion = scene.SchemaVersion;
        var changed = fromVersion != toVersion;

        string target;
        string? backup = null;
        if (inPlace)
        {
            target = source;
            backup = backupPath is null ? source + ".bak" : Path.GetFullPath(backupPath);
            if (File.Exists(backup) && !forceBackup)
            {
                output.WriteLine($"REFUSED: backup '{backup}' already exists (use --force-backup).");
                return 1;
            }
            EnsureParent(backup);
            File.Copy(source, backup, overwrite: true);
        }
        else
        {
            target = outputPath is null
                ? Path.Combine(Path.GetDirectoryName(source)!,
                    Path.GetFileNameWithoutExtension(source) + ".migrated.json")
                : Path.GetFullPath(outputPath);
            if (File.Exists(target) && !force)
            {
                output.WriteLine($"REFUSED: '{target}' already exists (use --force).");
                return 1;
            }
            if (backupPath is not null)
            {
                backup = Path.GetFullPath(backupPath);
                if (File.Exists(backup) && !forceBackup)
                {
                    output.WriteLine($"REFUSED: backup '{backup}' already exists (use --force-backup).");
                    return 1;
                }
                EnsureParent(backup);
            File.Copy(source, backup, overwrite: true);
            }
        }

        EnsureParent(target);
        File.WriteAllText(target, canonical, new UTF8Encoding(false));
        if (json)
        {
            var payload = new JsonObject
            {
                ["fromVersion"] = fromVersion,
                ["toVersion"] = toVersion,
                ["changed"] = changed,
                ["output"] = target,
                ["backup"] = backup,
            };
            output.Write(payload.ToJsonString() + "\n");
        }
        else
        {
            output.WriteLine(changed ? $"Migrated: {fromVersion} -> {toVersion}" : "Up to date: schema version " + toVersion);
            output.WriteLine($"Output: {target}");
            if (backup is not null) output.WriteLine($"Backup: {backup}");
        }
        return 0;
    }

    private static void EnsureParent(string path)
    {
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
    }

    private static int ReadVersion(string text)
    {
        using var document = JsonDocument.Parse(text);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object)
        {
            throw new SceneValidationException(
            [
                new SceneDiagnostic(DiagnosticCodes.JsonStructure, DiagnosticSeverity.Error,
                    "Scene document must be a JSON object.", null),
            ]);
        }
        if (!root.TryGetProperty("schemaVersion", out var value)) return 0;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var version) || version < 0)
        {
            throw new SceneValidationException(
            [
                new SceneDiagnostic(DiagnosticCodes.SchemaVersion, DiagnosticSeverity.Error,
                    "schemaVersion must be a non-negative integer.", "/schemaVersion"),
            ]);
        }
        return version;
    }

    private static void WriteError(TextWriter output, SceneValidationException exception)
    {
        foreach (var diagnostic in exception.Diagnostics)
        {
            output.WriteLine($"{diagnostic.Code} {diagnostic.Message}");
        }
    }

    private static string Next(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }
}