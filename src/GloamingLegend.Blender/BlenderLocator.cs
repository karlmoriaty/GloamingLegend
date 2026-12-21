// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Blender;

public static class BlenderLocator
{
    public const int MinimumMajorVersion = 4;

    public static string ManagedRoot(string? overrideRoot = null)
    {
        if (!string.IsNullOrWhiteSpace(overrideRoot)) return Path.GetFullPath(overrideRoot);
        var configured = Environment.GetEnvironmentVariable("GLOAMING_BLENDER_HOME");
        if (!string.IsNullOrWhiteSpace(configured)) return Path.GetFullPath(configured);
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "GloamingLegend",
            "blender");
    }

    public static IReadOnlyList<string> FindManaged(string? managedRoot = null)
    {
        var root = ManagedRoot(managedRoot);
        if (!Directory.Exists(root)) return [];
        var executables = new List<string>();
        foreach (var versionDirectory in Directory.GetDirectories(root)
                     .OrderByDescending(static item => item, StringComparer.OrdinalIgnoreCase))
        {
            var executable = FindManagedExecutable(versionDirectory);
            if (executable is not null) executables.Add(executable);
        }
        return executables;
    }

    public static string? FindManagedExecutable(string versionDirectory)
    {
        if (!Directory.Exists(versionDirectory)) return null;
        var direct = Path.Combine(versionDirectory, "blender.exe");
        if (File.Exists(direct)) return Path.GetFullPath(direct);
        foreach (var child in Directory.GetDirectories(versionDirectory).OrderBy(static item => item, StringComparer.OrdinalIgnoreCase))
        {
            var nested = Path.Combine(child, "blender.exe");
            if (File.Exists(nested)) return Path.GetFullPath(nested);
        }
        return null;
    }

    public static string? Find(string? managedRoot = null)
    {
        var configured = Environment.GetEnvironmentVariable("GLOAMING_BLENDER");
        if (!string.IsNullOrWhiteSpace(configured) && File.Exists(configured)) return Path.GetFullPath(configured);

        var managed = FindManaged(managedRoot);
        if (managed.Count > 0) return managed[0];

        var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var directory in path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            foreach (var name in new[] { "blender.exe", "blender" })
            {
                var candidate = Path.Combine(directory.Trim().Trim('"'), name);
                if (File.Exists(candidate)) return Path.GetFullPath(candidate);
            }
        }

        if (!OperatingSystem.IsWindows()) return null;
        var root = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Blender Foundation");
        if (!Directory.Exists(root)) return null;
        foreach (var directory in Directory.GetDirectories(root, "Blender *")
                     .OrderByDescending(static item => item, StringComparer.OrdinalIgnoreCase))
        {
            var candidate = Path.Combine(directory, "blender.exe");
            if (File.Exists(candidate)) return Path.GetFullPath(candidate);
        }
        return null;
    }

    public static string? FindWorker(string startDirectory)
    {
        var directory = new DirectoryInfo(Path.GetFullPath(startDirectory));
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "tools", "blender-worker.py");
            if (File.Exists(candidate)) return candidate;
            directory = directory.Parent;
        }
        return null;
    }

    public static string? ReadVersion(string executable, IBlenderProcessRunner? processRunner = null)
    {
        var runner = processRunner ?? new SystemBlenderProcessRunner();
        BlenderProcessOutcome outcome;
        try
        {
            outcome = runner.Run(executable, ["--version"], 30_000);
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return null;
        }
        if (outcome.TimedOut || outcome.ExitCode != 0) return null;
        var line = outcome.StdOut.Split('\n')
            .Select(static item => item.Trim())
            .FirstOrDefault(static item => item.StartsWith("Blender ", StringComparison.Ordinal));
        return line?["Blender ".Length..].Trim();
    }

    public static bool IsSupported(string? version)
    {
        if (version is null) return false;
        var token = version.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        return token is not null
            && Version.TryParse(token, out var parsed)
            && parsed.Major >= MinimumMajorVersion;
    }
}