using System.Diagnostics;
using System.Text;
using GloamingLegend.Cli;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Watch.Tests;

public sealed class WatchModelOutputTests
{
    [Fact]
    public async Task WatchWritesCanonicalModelAlongsideGlb()
    {
        using var directory = new WatchTempDirectory();
        var inputPath = Path.Combine(directory.FullName, "scene.json");
        var outputPath = Path.Combine(directory.FullName, "scene.glb");
        var modelPath = Path.Combine(directory.FullName, "scene.model.json");
        File.WriteAllText(inputPath, """
            {
              "schemaVersion": 1,
              "id": "scene",
              "name": "Model Output",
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
            ModelOutput = modelPath,
            CacheDirectory = Path.Combine(directory.FullName, "cache"),
            TimeoutSeconds = 30,
            DebounceMilliseconds = 50,
        };
        var runTask = Task.Run(() => WatchRunner.Run(options, standardOutput, standardError,
            cancellation.Token, (_, _) => watcher));

        try
        {
            await WaitForOutputAsync(runTask, standardOutput, standardError, "Build #1 succeeded:");
            Assert.True(File.Exists(outputPath));
            Assert.True(File.Exists(modelPath));
            var expected = SceneJsonSerializer.Serialize(SceneJsonSerializer.Load(inputPath));
            Assert.Equal(expected, File.ReadAllText(modelPath));
        }
        finally
        {
            cancellation.Cancel();
            await runTask.WaitAsync(TimeSpan.FromSeconds(10));
        }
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