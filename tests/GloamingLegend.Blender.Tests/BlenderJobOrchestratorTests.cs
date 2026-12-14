// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.Text.Json.Nodes;
using GloamingLegend.Blender;
using Xunit;

namespace GloamingLegend.Blender.Tests;

public sealed class BlenderJobOrchestratorTests
{
    [Fact]
    public void SecondRunUsesContentHashCache()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new FakeJobRunner((_, resultPath, _) => WriteOk(jobPath: jobPath, resultPath: resultPath));
        var orchestrator = new BlenderJobOrchestrator(runner, "blender.exe", "worker.py", "4.5.10 LTS",
            Path.Combine(directory.FullName, "cache"));

        var first = orchestrator.Run([jobPath], reportPath: Path.Combine(directory.FullName, "first.json"));
        var second = orchestrator.Run([jobPath], reportPath: Path.Combine(directory.FullName, "second.json"));

        Assert.Equal(0, first.CacheHits);
        Assert.Equal(1, second.CacheHits);
        Assert.Equal(100, (int)Math.Round(second.CacheHitRate * 100));
        Assert.Equal(1, runner.Calls);
        Assert.True(File.Exists(Path.Combine(directory.FullName, "out.glb")));
    }

    [Fact]
    public void RetriesTransientFailureOnce()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new FakeJobRunner((_, resultPath, attempt) => attempt == 1
            ? WriteFailure(resultPath!, "BL7001", "worker crashed")
            : WriteOk(jobPath, resultPath));
        var orchestrator = new BlenderJobOrchestrator(runner, "blender.exe", "worker.py", "4.5.10 LTS",
            Path.Combine(directory.FullName, "cache"));

        var report = orchestrator.Run([jobPath]);

        Assert.Equal(1, report.Succeeded);
        Assert.Equal(1, report.Retried);
        Assert.Equal(2, runner.Calls);
        Assert.Equal(2, Assert.Single(report.Items).Attempts);
    }

    [Fact]
    public void RecipeFailureIsNotRetried()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new FakeJobRunner((_, resultPath, _) =>
            WriteFailure(resultPath!, "BL7101", "non-manifold"));
        var orchestrator = new BlenderJobOrchestrator(runner, "blender.exe", "worker.py", "4.5.10 LTS",
            Path.Combine(directory.FullName, "cache"));

        var report = orchestrator.Run([jobPath]);

        Assert.Equal(1, report.Failed);
        Assert.Equal(0, report.Retried);
        Assert.Equal(1, runner.Calls);
    }

    [Fact]
    public async Task CancellationStopsBatchWithinTwoSeconds()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new FakeJobRunner(async (_, resultPath, _, token) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(10), token);
            return WriteOk(jobPath, resultPath);
        });
        var orchestrator = new BlenderJobOrchestrator(runner, "blender.exe", "worker.py", "4.5.10 LTS",
            Path.Combine(directory.FullName, "cache"));
        using var cancellation = new CancellationTokenSource(TimeSpan.FromMilliseconds(100));
        var stopwatch = Stopwatch.StartNew();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            Task.Run(() => orchestrator.Run([jobPath], cancellationToken: cancellation.Token)));

        Assert.True(stopwatch.Elapsed < TimeSpan.FromSeconds(2), $"Cancellation took {stopwatch.Elapsed}.");
    }

    private static BlenderRunOutcome WriteOk(string jobPath, string? resultPath)
    {
        var output = Path.Combine(Path.GetDirectoryName(jobPath)!, "out.glb");
        File.WriteAllText(output, "glb");
        var result = new BlenderResult(1, "job-1", "ok", [output],
            new BlenderMetrics("sha", "recipe", "4.5.10 LTS", 1), null);
        WriteResult(resultPath!, result);
        return new BlenderRunOutcome(result, resultPath!, Path.ChangeExtension(jobPath, ".log"));
    }

    private static BlenderRunOutcome WriteFailure(string resultPath, string code, string message)
    {
        var result = new BlenderResult(1, "job-1", "failed", [],
            new BlenderMetrics("sha", "recipe", "4.5.10 LTS", 1), new BlenderError(code, message));
        WriteResult(resultPath, result);
        return new BlenderRunOutcome(result, resultPath, Path.ChangeExtension(resultPath, ".log"));
    }

    private static void WriteResult(string path, BlenderResult result)
    {
        var payload = new JsonObject
        {
            ["version"] = 1,
            ["id"] = result.Id,
            ["status"] = result.Status,
            ["outputs"] = new JsonArray(result.Outputs.Select(output => (JsonNode)output).ToArray()),
            ["metrics"] = new JsonObject
            {
                ["inputSha256"] = result.Metrics?.InputSha256,
                ["recipeHash"] = result.Metrics?.RecipeHash,
                ["blenderVersion"] = result.Metrics?.BlenderVersion,
                ["durationMs"] = result.Metrics?.DurationMs ?? 0,
            },
            ["error"] = result.Error is null
                ? null
                : new JsonObject { ["code"] = result.Error.Code, ["message"] = result.Error.Message },
        };
        File.WriteAllText(path, payload.ToJsonString() + "\n");
    }

    private sealed class FakeJobRunner : IBlenderJobRunner
    {
        private readonly Func<string, string?, int, CancellationToken, Task<BlenderRunOutcome>> _behavior;

        public FakeJobRunner(Func<string, string?, int, BlenderRunOutcome> behavior)
        {
            _behavior = (jobPath, resultPath, attempt, _) => Task.FromResult(behavior(jobPath, resultPath, attempt));
        }

        public FakeJobRunner(Func<string, string?, int, CancellationToken, Task<BlenderRunOutcome>> behavior)
        {
            _behavior = behavior;
        }

        public int Calls { get; private set; }

        public BlenderRunOutcome Run(string blenderPath, string workerPath, string jobPath, string? resultPath = null,
            string? logPath = null, int timeoutSeconds = 600, CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Calls++;
            return _behavior(jobPath, resultPath, Calls, cancellationToken).GetAwaiter().GetResult();
        }
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-orchestrator-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void WriteFile(string name, string content) =>
            File.WriteAllText(Path.Combine(FullName, name), content);

        public string WriteJob(string name, string input, string output)
        {
            var path = Path.Combine(FullName, name);
            File.WriteAllText(path,
                $"{{\"version\":1,\"id\":\"job-1\",\"input\":\"{input}\",\"output\":\"{output}\",\"recipe\":\"normalize\",\"params\":{{}}}}");
            return path;
        }

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}