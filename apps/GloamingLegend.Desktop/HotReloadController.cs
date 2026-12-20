// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.IO;

namespace GloamingLegend.Desktop;

public sealed class HotReloadController : IDisposable
{
    private readonly DesktopOptions _options;
    private Process? _process;
    private bool _disposed;

    public HotReloadController(DesktopOptions options)
    {
        _options = options;
    }

    public event Action<string>? BuildSucceeded;
    public event Action<string>? Diagnostic;
    public event Action<int>? Exited;

    public void Start()
    {
        if (_process is not null) throw new InvalidOperationException("Watch process is already running.");
        Directory.CreateDirectory(Path.GetDirectoryName(_options.OutputPath)!);

        var startInfo = new ProcessStartInfo
        {
            FileName = "dotnet",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(_options.ScenePath)!,
        };
        startInfo.ArgumentList.Add("exec");
        startInfo.ArgumentList.Add(_options.CliDllPath);
        startInfo.ArgumentList.Add("watch");
        startInfo.ArgumentList.Add(_options.ScenePath);
        startInfo.ArgumentList.Add("--output");
        startInfo.ArgumentList.Add(_options.OutputPath);
        startInfo.ArgumentList.Add("--model-output");
        startInfo.ArgumentList.Add(_options.ModelOutputPath);
        startInfo.ArgumentList.Add("--debounce-ms");
        startInfo.ArgumentList.Add("250");

        _process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        _process.OutputDataReceived += (_, eventArgs) =>
        {
            if (string.IsNullOrWhiteSpace(eventArgs.Data)) return;
            if (IsBuildSuccessLine(eventArgs.Data)) BuildSucceeded?.Invoke(eventArgs.Data);
            else Diagnostic?.Invoke(eventArgs.Data);
        };
        _process.ErrorDataReceived += (_, eventArgs) =>
        {
            if (!string.IsNullOrWhiteSpace(eventArgs.Data)) Diagnostic?.Invoke(eventArgs.Data);
        };
        _process.Exited += (_, _) =>
        {
            var code = _process?.ExitCode ?? -1;
            if (!_disposed) Exited?.Invoke(code);
        };
        if (!_process.Start())
        {
            throw new InvalidOperationException("Could not start the gloaming watch process.");
        }
        _process.BeginOutputReadLine();
        _process.BeginErrorReadLine();
    }

    public static bool IsBuildSuccessLine(string line)
    {
        return line.Contains("Build #", StringComparison.OrdinalIgnoreCase)
            && line.Contains("succeeded:", StringComparison.OrdinalIgnoreCase);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        var process = _process;
        _process = null;
        if (process is null) return;
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                process.WaitForExit(5000);
            }
        }
        catch (InvalidOperationException)
        {
            // Process exited between checks.
        }
        finally
        {
            process.Dispose();
        }
    }
}