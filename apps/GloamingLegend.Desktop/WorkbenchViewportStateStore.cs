// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Text;
using System.Text.Json;

namespace GloamingLegend.Desktop;

public static class WorkbenchViewportStateStore
{
    public static string PathFor(string scenePath)
    {
        var full = Path.GetFullPath(scenePath);
        return Path.Combine(
            Path.GetDirectoryName(full)!,
            ".gloaming",
            "viewport",
            Path.GetFileNameWithoutExtension(full) + ".bookmarks.json");
    }

    public static string? Load(string scenePath)
    {
        var path = PathFor(scenePath);
        return File.Exists(path) ? File.ReadAllText(path) : null;
    }

    public static void Save(string scenePath, string json)
    {
        using var document = JsonDocument.Parse(json);
        if (document.RootElement.ValueKind != JsonValueKind.Object)
        {
            throw new ArgumentException("Viewport state must be a JSON object.", nameof(json));
        }
        var path = PathFor(scenePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporary = path + ".tmp-" + Guid.NewGuid().ToString("N");
        try
        {
            File.WriteAllText(temporary, json, new UTF8Encoding(false));
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }
}
