using System.Diagnostics;
using System.Text;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.Watch.Tests;

public sealed class WatcherErrorTests
{
    [Fact]
    public async Task WatcherErrorEmitsGL2301AndRebuildsThenCancellationReturnsZero()
    {
        using var directory = new WatchTempDirectory();
        var inputPath = Path.Combine(directory.FullName, "scene.json");
        var outputPath = Path.Combine(directory.FullName, "scene.glb");
        File.WriteAllText(inputPath, """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Watcher Error",
              "nodes": [{ "id": "room", "name": "Room", "kind": "group" }],
              "materials": [],
              "environment": {}
            }
            """);
        var watcher = new ControlledFileSystemWatcher(directory.FullName, Path.GetFileName(inputPath));
        using var standardOutput = new SynchronizedTextWriter();
        using var standardError = new SynchronizedTextWriter();
        using var cancellation = new CancellationTokenSource();
        var options = new WatchOptions
        {
            Input = inputPath,
            Output = outputPath,
            CacheDirectory = Path.Combine(directory.FullName, "cache"),
            TimeoutSeconds = 30,
            DebounceMilliseconds = 50,
        };
        var factoryCalls = 0;
        var runTask = Task.Run(() => WatchRunner.Run(options, standardOutput, standardError,
            cancellation.Token, (watcherDirectory, filter) =>
            {
                Assert.Equal(directory.FullName, watcherDirectory);
                Assert.Equal(Path.GetFileName(inputPath), filter);
                factoryCalls++;
                return watcher;
            }));

        int exitCode;
        try
        {
            await WaitForOutputAsync(runTask, standardOutput, standardError, "Build #1 succeeded:");
            Assert.True(File.Exists(outputPath));
            Assert.True(new FileInfo(outputPath).Length > 0);

            watcher.RaiseError(new IOException("Controlled watcher error"));
            await WaitForOutputAsync(runTask, standardOutput, standardError, "Build #2 succeeded:");
        }
        finally
        {
            cancellation.Cancel();
            exitCode = await runTask.WaitAsync(TimeSpan.FromSeconds(10));
        }

        Assert.Equal(0, exitCode);
        Assert.Equal(1, factoryCalls);
        Assert.Contains("GL2301", standardError.ToString(), StringComparison.Ordinal);
        Assert.Contains("Build #1 succeeded:", standardOutput.ToString(), StringComparison.Ordinal);
        Assert.Contains("Build #2 succeeded:", standardOutput.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("Build #3", standardOutput.ToString(), StringComparison.Ordinal);
    }

    private static async Task WaitForOutputAsync(
        Task<int> runTask,
        SynchronizedTextWriter output,
        SynchronizedTextWriter error,
        string marker)
    {
        var stopwatch = Stopwatch.StartNew();
        while (stopwatch.Elapsed < TimeSpan.FromSeconds(30))
        {
            if (output.ToString().Contains(marker, StringComparison.Ordinal)) return;
            if (runTask.IsCompleted)
            {
                var exitCode = await runTask;
                throw new InvalidOperationException(
                    $"WatchRunner exited with {exitCode} before '{marker}'.\n"
                    + $"stdout:\n{output}\nstderr:\n{error}");
            }
            await Task.Delay(25);
        }
        throw new InvalidOperationException(
            $"Timed out waiting for '{marker}'.\nstdout:\n{output}\nstderr:\n{error}");
    }
}

internal sealed class ControlledFileSystemWatcher : FileSystemWatcher
{
    internal ControlledFileSystemWatcher(string path, string filter)
        : base(path, filter)
    {
    }

    internal void RaiseError(Exception exception)
    {
        OnError(new ErrorEventArgs(exception));
    }
}

internal sealed class SynchronizedTextWriter : TextWriter
{
    private readonly object _sync = new();
    private readonly StringWriter _writer = new();

    public override Encoding Encoding => Encoding.UTF8;

    public override void Write(char value)
    {
        lock (_sync) _writer.Write(value);
    }

    public override void Write(string? value)
    {
        lock (_sync) _writer.Write(value);
    }

    public override void WriteLine()
    {
        lock (_sync) _writer.WriteLine();
    }

    public override void WriteLine(string? value)
    {
        lock (_sync) _writer.WriteLine(value);
    }

    public override string ToString()
    {
        lock (_sync) return _writer.ToString();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _writer.Dispose();
        base.Dispose(disposing);
    }
}