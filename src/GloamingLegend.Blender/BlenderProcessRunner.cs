// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;

namespace GloamingLegend.Blender;

public sealed record BlenderProcessOutcome(bool TimedOut, int ExitCode, string StdOut, string StdErr);

public interface IBlenderProcessRunner
{
    BlenderProcessOutcome Run(string executable, IReadOnlyList<string> arguments, int timeoutMs,
        CancellationToken cancellationToken = default);
}

public sealed class SystemBlenderProcessRunner : IBlenderProcessRunner
{
    public BlenderProcessOutcome Run(string executable, IReadOnlyList<string> arguments, int timeoutMs,
        CancellationToken cancellationToken = default)
    {
        var startInfo = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        foreach (var argument in arguments) startInfo.ArgumentList.Add(argument);
        // Always isolate Blender's user profile inside the project (.blender-profile) instead of the global Blender profile.
        foreach (var pair in BlenderProfile.BuildEnvironment(BlenderProfile.ResolveRoot()))
        {
            startInfo.Environment[pair.Key] = pair.Value;
        }
        using var process = Process.Start(startInfo)
            ?? throw new InvalidOperationException($"Blender process '{executable}' could not start.");
        var stdoutTask = process.StandardOutput.ReadToEndAsync();
        var stderrTask = process.StandardError.ReadToEndAsync();
        using var registration = cancellationToken.Register(() => Kill(process));
        if (!process.WaitForExit(timeoutMs))
        {
            Kill(process);
            process.WaitForExit(5000);
            if (cancellationToken.IsCancellationRequested)
            {
                throw new OperationCanceledException(cancellationToken);
            }
            return new BlenderProcessOutcome(true, -1, ReadBestEffort(stdoutTask), ReadBestEffort(stderrTask));
        }
        if (cancellationToken.IsCancellationRequested)
        {
            throw new OperationCanceledException(cancellationToken);
        }
        return new BlenderProcessOutcome(false, process.ExitCode, stdoutTask.GetAwaiter().GetResult(),
            stderrTask.GetAwaiter().GetResult());
    }

    private static void Kill(Process process)
    {
        try
        {
            process.Kill(entireProcessTree: true);
        }
        catch (InvalidOperationException)
        {
            // Process exited between cancellation and kill.
        }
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