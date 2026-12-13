// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;

namespace GloamingLegend.Blender;

public sealed record BlenderProcessOutcome(bool TimedOut, int ExitCode, string StdOut, string StdErr);

public interface IBlenderProcessRunner
{
    BlenderProcessOutcome Run(string executable, IReadOnlyList<string> arguments, int timeoutMs);
}

public sealed class SystemBlenderProcessRunner : IBlenderProcessRunner
{
    public BlenderProcessOutcome Run(string executable, IReadOnlyList<string> arguments, int timeoutMs)
    {
        var startInfo = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        foreach (var argument in arguments) startInfo.ArgumentList.Add(argument);
        using var process = Process.Start(startInfo)
            ?? throw new InvalidOperationException($"Blender process '{executable}' could not start.");
        var stdoutTask = process.StandardOutput.ReadToEndAsync();
        var stderrTask = process.StandardError.ReadToEndAsync();
        if (!process.WaitForExit(timeoutMs))
        {
            try
            {
                process.Kill(entireProcessTree: true);
            }
            catch (InvalidOperationException)
            {
                // Process exited between timeout and kill.
            }
            process.WaitForExit(5000);
            return new BlenderProcessOutcome(true, -1, ReadBestEffort(stdoutTask), ReadBestEffort(stderrTask));
        }
        return new BlenderProcessOutcome(false, process.ExitCode, stdoutTask.GetAwaiter().GetResult(),
            stderrTask.GetAwaiter().GetResult());
    }

    private static string ReadBestEffort(Task<string> task)
    {
        try
        {
            return task.Wait(1000) ? task.Result : string.Empty;
        }
        catch (AggregateException)
        {
            return string.Empty;
        }
    }
}