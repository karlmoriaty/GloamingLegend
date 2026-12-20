// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;

namespace GloamingLegend.Editor;

public sealed record EditorLayoutSettings
{
    public double WindowWidth { get; init; } = 1600;
    public double WindowHeight { get; init; } = 1000;
    public double LeftWidth { get; init; } = 280;
    public double RightWidth { get; init; } = 320;
    public double BottomHeight { get; init; } = 260;
    public bool LeftCollapsed { get; init; }
    public bool RightCollapsed { get; init; }
    public bool BottomCollapsed { get; init; }
    public string ActiveRail { get; init; } = "scene";

    public static string DefaultPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GloamingLegend",
        "editor-layout.json");

    public static EditorLayoutSettings Load(string? path = null)
    {
        path ??= DefaultPath;
        try
        {
            if (!File.Exists(path)) return new EditorLayoutSettings();
            var json = File.ReadAllText(path);
            return JsonSerializer.Deserialize<EditorLayoutSettings>(json, SerializerOptions) ?? new EditorLayoutSettings();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return new EditorLayoutSettings();
        }
    }

    public void Save(string? path = null)
    {
        path ??= DefaultPath;
        var directory = Path.GetDirectoryName(Path.GetFullPath(path));
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temporary, JsonSerializer.Serialize(this, SerializerOptions));
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };
}