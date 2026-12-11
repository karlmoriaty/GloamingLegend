// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace GloamingLegend.Safety;

public sealed record AuditFileEntry(string Path, string? BeforeHash, string? AfterHash);

public sealed record AuditEntry(
    string TaskId,
    DateTimeOffset Timestamp,
    string Action,
    string Result,
    IReadOnlyList<AuditFileEntry> Files);

public sealed class AuditLog
{
    private readonly object _gate = new();

    public AuditLog(string? path = null)
    {
        Path = System.IO.Path.GetFullPath(path ?? DefaultPath);
    }

    public string Path { get; }

    public static string DefaultPath => System.IO.Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GloamingLegend",
        "audit-log.jsonl");

    public AuditEntry Append(string taskId, string action, string result, IEnumerable<AuditFileEntry> files)
    {
        lock (_gate)
        {
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path)!);
            var entry = new AuditEntry(taskId, DateTimeOffset.UtcNow, action, result, files.ToList());
            File.AppendAllText(Path, ToJson(entry) + "\n", new UTF8Encoding(false));
            return entry;
        }
    }

    public IReadOnlyList<AuditEntry> List(int limit = 200)
    {
        lock (_gate)
        {
            if (!File.Exists(Path)) return [];
            var entries = new List<AuditEntry>();
            foreach (var line in File.ReadLines(Path))
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                try
                {
                    using var document = JsonDocument.Parse(line);
                    var root = document.RootElement;
                    var files = root.GetProperty("files").EnumerateArray()
                        .Select(file => new AuditFileEntry(
                            file.GetProperty("path").GetString() ?? string.Empty,
                            file.TryGetProperty("beforeHash", out var before) ? before.GetString() : null,
                            file.TryGetProperty("afterHash", out var after) ? after.GetString() : null))
                        .ToList();
                    entries.Add(new AuditEntry(
                        root.GetProperty("taskId").GetString() ?? string.Empty,
                        root.GetProperty("time").GetDateTimeOffset(),
                        root.GetProperty("action").GetString() ?? string.Empty,
                        root.GetProperty("result").GetString() ?? string.Empty,
                        files));
                }
                catch (Exception exception) when (exception is JsonException or KeyNotFoundException or InvalidOperationException)
                {
                    // Ignore malformed audit lines.
                }
            }
            return entries.TakeLast(Math.Max(1, limit)).ToList();
        }
    }

    private static string ToJson(AuditEntry entry)
    {
        var files = string.Join(",", entry.Files.Select(file =>
            "{"
            + $"\"path\":\"{Escape(file.Path)}\","
            + (file.BeforeHash is null ? string.Empty : $"\"beforeHash\":\"{Escape(file.BeforeHash)}\",")
            + (file.AfterHash is null ? string.Empty : $"\"afterHash\":\"{Escape(file.AfterHash)}\"")
            + "}"));
        return "{"
            + $"\"taskId\":\"{Escape(entry.TaskId)}\","
            + $"\"time\":\"{entry.Timestamp:O}\","
            + $"\"action\":\"{Escape(entry.Action)}\","
            + $"\"result\":\"{Escape(entry.Result)}\","
            + $"\"files\":[{files}]"
            + "}";
    }

    private static string Escape(string value)
    {
        return value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal)
            .Replace("\r", "\\r", StringComparison.Ordinal)
            .Replace("\n", "\\n", StringComparison.Ordinal);
    }
}