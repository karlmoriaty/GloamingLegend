// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GloamingLegend.Cli;

internal static class IntegrationsCli
{
    private static readonly HashSet<string> AllowedTypes = new(StringComparer.Ordinal)
    {
        "blender-addon", "external-mcp", "asset-source", "runtime-package",
    };

    private static readonly string[] RequiredFields =
    {
        "id", "name", "type", "sourceUrl", "license", "installTarget", "network",
    };

    internal static int Run(string[] args, TextWriter output, TextWriter error)
    {
        var command = args.Length == 0 ? "list" : args[0];
        if (command is not ("list" or "show" or "verify"))
        {
            throw new ArgumentException($"Unknown integrations command '{command}'; expected list|show|verify.");
        }
        string? catalogPath = null;
        string? id = null;
        var json = false;
        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--json":
                    json = true;
                    break;
                case "--catalog":
                    if (++index >= args.Length) throw new ArgumentException("--catalog requires a value.");
                    catalogPath = args[index];
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (id is not null) throw new ArgumentException("integrations accepts at most one integration id.");
                    id = args[index];
                    break;
            }
        }

        var path = catalogPath ?? FindDefaultCatalog();
        if (path is null) throw new ArgumentException("integrations/catalog.json was not found.");
        var catalog = Load(path);
        return command switch
        {
            "list" => List(catalog, json, output),
            "show" => Show(catalog, id, json, output),
            "verify" => Verify(catalog, path, output, error),
            _ => 2,
        };
    }

    internal static string? FindDefaultCatalog()
    {
        foreach (var start in new[] { Environment.CurrentDirectory, AppContext.BaseDirectory })
        {
            var directory = new DirectoryInfo(Path.GetFullPath(start));
            while (directory is not null)
            {
                var candidate = Path.Combine(directory.FullName, "integrations", "catalog.json");
                if (File.Exists(candidate)) return candidate;
                directory = directory.Parent;
            }
        }
        return null;
    }

    private static JsonObject Load(string path)
    {
        var node = JsonNode.Parse(File.ReadAllText(path)) as JsonObject
            ?? throw new ArgumentException("Integration catalog root must be a JSON object.");
        if (node["integrations"] is not JsonArray)
        {
            throw new ArgumentException("Integration catalog requires an 'integrations' array.");
        }
        return node;
    }

    private static int List(JsonObject catalog, bool json, TextWriter output)
    {
        if (json)
        {
            output.WriteLine(catalog.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            return 0;
        }
        foreach (var entry in Entries(catalog))
        {
            var bundled = entry["bundled"]?.GetValue<bool>() == true ? "yes" : "no";
            output.WriteLine($"{Text(entry, "id")}  {Text(entry, "type")}  {Text(entry, "license")}  bundled={bundled}  {Text(entry, "name")}");
        }
        return 0;
    }

    private static int Show(JsonObject catalog, string? id, bool json, TextWriter output)
    {
        if (string.IsNullOrWhiteSpace(id)) throw new ArgumentException("integrations show requires an integration id.");
        var entry = Entries(catalog).FirstOrDefault(item => string.Equals(Text(item, "id"), id, StringComparison.Ordinal))
            ?? throw new ArgumentException($"Unknown integration '{id}'.");
        if (json)
        {
            output.WriteLine(entry.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            return 0;
        }
        output.WriteLine($"Integration: {Text(entry, "id")}");
        output.WriteLine($"Name: {Text(entry, "name")}");
        output.WriteLine($"Type: {Text(entry, "type")}");
        output.WriteLine($"Source: {Text(entry, "sourceUrl")}");
        output.WriteLine($"Pinned commit: {Text(entry, "pinnedCommit", "—")}");
        output.WriteLine($"Pinned version: {Text(entry, "pinnedVersion", "—")}");
        output.WriteLine($"License: {Text(entry, "license")}");
        output.WriteLine($"Install target: {Text(entry, "installTarget")}");
        output.WriteLine($"Bundled: {(entry["bundled"]?.GetValue<bool>() == true ? "yes" : "no")}");
        output.WriteLine($"Network: {Text(entry, "network")}");
        output.WriteLine($"Recipe: {Text(entry, "recipe", "—")}");
        return 0;
    }

    private static int Verify(JsonObject catalog, string path, TextWriter output, TextWriter error)
    {
        var errors = new List<string>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var entries = Entries(catalog);
        foreach (var entry in entries)
        {
            var id = Text(entry, "id");
            var label = string.IsNullOrWhiteSpace(id) ? "(missing id)" : id;
            foreach (var field in RequiredFields)
            {
                if (string.IsNullOrWhiteSpace(Text(entry, field)))
                {
                    errors.Add($"{label}: missing required string field '{field}'.");
                }
            }
            if (!string.IsNullOrWhiteSpace(id))
            {
                if (!IsStableId(id)) errors.Add($"{label}: id must match lowercase stable-id format.");
                if (!ids.Add(id)) errors.Add($"{label}: duplicate integration id.");
            }
            var type = Text(entry, "type");
            if (!string.IsNullOrWhiteSpace(type) && !AllowedTypes.Contains(type))
            {
                errors.Add($"{label}: unsupported type '{type}'.");
            }
            var sourceUrl = Text(entry, "sourceUrl");
            if (!string.IsNullOrWhiteSpace(sourceUrl)
                && (!Uri.TryCreate(sourceUrl, UriKind.Absolute, out var uri) || (uri.Scheme != "https" && uri.Scheme != "http")))
            {
                errors.Add($"{label}: sourceUrl must be an absolute http(s) URL.");
            }
            var license = Text(entry, "license");
            var bundled = entry["bundled"] is JsonValue bundledValue
                && bundledValue.TryGetValue<bool>(out var flag)
                && flag;
            if (bundled && license.Contains("GPL", StringComparison.OrdinalIgnoreCase))
            {
                errors.Add($"{label}: GPL-licensed tools must not be bundled.");
            }
            if (bundled && type == "asset-source")
            {
                errors.Add($"{label}: asset sources must not be bundled.");
            }
            if (type is "blender-addon" or "external-mcp"
                && string.IsNullOrWhiteSpace(Text(entry, "pinnedCommit"))
                && string.IsNullOrWhiteSpace(Text(entry, "pinnedVersion")))
            {
                errors.Add($"{label}: tool entries require pinnedCommit or pinnedVersion.");
            }
        }
        if (errors.Count > 0)
        {
            foreach (var item in errors) error.WriteLine($"INVALID: {item}");
            error.WriteLine($"Integration catalog invalid: {errors.Count} violation(s) in {path}.");
            return 1;
        }
        output.WriteLine($"Integrations verified: {entries.Count} entries ({path}).");
        return 0;
    }

    private static List<JsonObject> Entries(JsonObject catalog)
    {
        return (catalog["integrations"] as JsonArray ?? [])
            .OfType<JsonObject>()
            .ToList();
    }

    private static string Text(JsonObject entry, string field, string fallback = "")
    {
        return entry[field] is JsonValue value && value.TryGetValue<string>(out var text) ? text : fallback;
    }

    private static bool IsStableId(string value)
    {
        return value.Length is > 0 and <= 64
            && value[0] is >= 'a' and <= 'z'
            && value[^1] != '-'
            && !value.Contains("--", StringComparison.Ordinal)
            && value.All(static character => character is >= 'a' and <= 'z' or >= '0' and <= '9' or '-');
    }
}
