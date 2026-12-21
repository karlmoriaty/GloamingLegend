// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Blender;

/// <summary>
/// Keeps Blender user scripts/config/extensions inside a project-local profile so managed runs never mutate the global Blender profile.
/// </summary>
public static class BlenderProfile
{
    public static readonly IReadOnlyList<string> Subdirectories = ["scripts", "config", "extensions", "datafiles"];

    public static string ResolveRoot(string? projectDirectory = null, string? overrideDirectory = null)
    {
        if (!string.IsNullOrWhiteSpace(overrideDirectory)) return Path.GetFullPath(overrideDirectory);
        var configured = Environment.GetEnvironmentVariable("GLOAMING_BLENDER_PROFILE");
        if (!string.IsNullOrWhiteSpace(configured)) return Path.GetFullPath(configured);
        return Path.Combine(Path.GetFullPath(projectDirectory ?? Environment.CurrentDirectory), ".blender-profile");
    }

    public static IReadOnlyDictionary<string, string> BuildEnvironment(string profileRoot)
    {
        var root = Path.GetFullPath(profileRoot);
        return new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["BLENDER_USER_SCRIPTS"] = Path.Combine(root, "scripts"),
            ["BLENDER_USER_CONFIG"] = Path.Combine(root, "config"),
            ["BLENDER_USER_EXTENSIONS"] = Path.Combine(root, "extensions"),
            ["BLENDER_USER_DATAFILES"] = Path.Combine(root, "datafiles"),
        };
    }

    public static void EnsureDirectories(string profileRoot)
    {
        var root = Path.GetFullPath(profileRoot);
        foreach (var subdirectory in Subdirectories)
        {
            Directory.CreateDirectory(Path.Combine(root, subdirectory));
        }
    }
}
