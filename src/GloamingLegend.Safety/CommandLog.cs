// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace GloamingLegend.Safety;

public sealed record CommandLogEntry(
    long Sequence,
    DateTimeOffset Timestamp,
    string CommandId,
    string Title,
    string BeforeHash,
    string AfterHash);

public sealed class CommandLog
{
    private const int MaxEntries = 1000;
    private readonly object _gate = new();

    public CommandLog(string? path = null)
    {
        Path = System.IO.Path.GetFullPath(path ?? DefaultPath);
    }

    public string Path { get; }

    public static string DefaultPath => System.IO.Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GloamingLegend",
        "command-log.jsonl");

    public CommandLogEntry Append(string commandId, string title, string beforeHash, string afterHash)
    {
        lock (_gate)
        {
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path)!);
            var next = (ReadAll().LastOrDefault()?.Sequence ?? 0) + 1;
            var entry = new CommandLogEntry(next, DateTimeOffset.UtcNow, commandId, title, beforeHash, afterHash);
            File.AppendAllText(Path, ToJson(entry) + "\n", new UTF8Encoding(false));
            TrimIfNeeded();
            return entry;
        }
    }

    public IReadOnlyList<CommandLogEntry> List(int limit = 200)
    {
        lock (_gate)
        {
            return ReadAll().TakeLast(Math.Max(1, limit)).ToList();
        }
    }

    private IReadOnlyList<CommandLogEntry> ReadAll()
    {
        if (!File.Exists(Path)) return [];
        var entries = new List<CommandLogEntry>();
        foreach (var line in File.ReadLines(Path))
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            try
            {
                using var document = JsonDocument.Parse(line);
                var root = document.RootElement;
                entries.Add(new CommandLogEntry(
                    root.GetProperty("seq").GetInt64(),
                    root.GetProperty("time").GetDateTimeOffset(),
                    root.GetProperty("commandId").GetString() ?? string.Empty,
                    root.GetProperty("title").GetString() ?? string.Empty,
                    root.GetProperty("beforeHash").GetString() ?? string.Empty,
                    root.GetProperty("afterHash").GetString() ?? string.Empty));
            }
            catch (Exception exception) when (exception is JsonException or KeyNotFoundException or InvalidOperationException)
            {
                // Ignore a malformed trailing line; the log remains append-safe.
            }
        }
        return entries;
    }

    private void TrimIfNeeded()
    {
        var entries = ReadAll();
        if (entries.Count <= MaxEntries) return;
        var kept = entries.TakeLast(MaxEntries).Select(ToJson);
        var temporary = Path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(temporary, string.Join("\n", kept) + "\n", new UTF8Encoding(false));
        if (File.Exists(Path)) File.Replace(temporary, Path, null);
        else File.Move(temporary, Path);
    }

    private static string ToJson(CommandLogEntry entry)
    {
        return "{"
            + $"\"seq\":{entry.Sequence.ToString(CultureInfo.InvariantCulture)},"
            + $"\"time\":\"{entry.Timestamp:O}\","
            + $"\"commandId\":\"{Escape(entry.CommandId)}\","
            + $"\"title\":\"{Escape(entry.Title)}\","
            + $"\"beforeHash\":\"{entry.BeforeHash}\","
            + $"\"afterHash\":\"{entry.AfterHash}\""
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