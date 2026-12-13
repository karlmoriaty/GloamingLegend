// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Blender;

public static class BlenderLocator
{
    public const int MinimumMajorVersion = 4;

    public static string? Find()
    {
        var configured = Environment.GetEnvironmentVariable("GLOAMING_BLENDER");
        if (!string.IsNullOrWhiteSpace(configured) && File.Exists(configured)) return Path.GetFullPath(configured);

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