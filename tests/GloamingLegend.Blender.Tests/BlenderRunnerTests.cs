// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Blender;
using Xunit;

namespace GloamingLegend.Blender.Tests;

public sealed class BlenderRunnerTests
{
    [Fact]
    public void SuccessfulJobWritesResultAndLog()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new BlenderRunner(new FakeRunner(arguments =>
        {
            File.WriteAllText(ArgumentValue(arguments, "--result"), """
                {"version":1,"id":"job-1","status":"ok","outputs":["out.glb"],"metrics":{"inputSha256":"sha","recipeHash":"recipe","blenderVersion":"4.5.10 LTS","durationMs":12},"error":null}
                """);
            return new BlenderProcessOutcome(false, 0, "stdout", string.Empty);
        }));

        var outcome = runner.Run("blender.exe", "worker.py", jobPath);

        Assert.Equal("ok", outcome.Result.Status);
        Assert.Equal("4.5.10 LTS", outcome.Result.Metrics!.BlenderVersion);
        Assert.True(File.Exists(outcome.ResultPath));
        var log = File.ReadAllText(outcome.LogPath);
        Assert.Contains("InputSha256:", log, StringComparison.Ordinal);
        Assert.Contains("RecipeHash:", log, StringComparison.Ordinal);
        Assert.Contains("Blender: blender.exe", log, StringComparison.Ordinal);
        Assert.Contains("Status: ok", log, StringComparison.Ordinal);
    }

    [Fact]
    public void TimeoutProducesTimeoutResult()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new BlenderRunner(new FakeRunner(_ => new BlenderProcessOutcome(true, -1, string.Empty, string.Empty)));

        var outcome = runner.Run("blender.exe", "worker.py", jobPath, timeoutSeconds: 5);

        Assert.Equal("timeout", outcome.Result.Status);
        Assert.Equal(BlenderErrorCodes.Timeout, outcome.Result.Error!.Code);
        Assert.True(File.Exists(outcome.ResultPath));
    }

    [Fact]
    public void MissingResultProducesFailure()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var jobPath = directory.WriteJob("job.json", "input.glb", "out.glb");
        var runner = new BlenderRunner(new FakeRunner(_ => new BlenderProcessOutcome(false, 1, string.Empty, "boom")));

        var outcome = runner.Run("blender.exe", "worker.py", jobPath);

        Assert.Equal("failed", outcome.Result.Status);
        Assert.Equal(BlenderErrorCodes.MissingResult, outcome.Result.Error!.Code);
        Assert.Contains("boom", outcome.Result.Error!.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void UnknownJobFieldIsRejected()
    {
        using var directory = new TempDirectory();
        var jobPath = Path.Combine(directory.FullName, "job.json");
        File.WriteAllText(jobPath, """
            {"version":1,"id":"j","input":"a.glb","output":"b.glb","recipe":"normalize","extra":1}
            """);
        var runner = new BlenderRunner(new FakeRunner(_ => new BlenderProcessOutcome(false, 0, string.Empty, string.Empty)));

        var exception = Assert.Throws<BlenderJobException>(() => runner.Run("blender.exe", "worker.py", jobPath));
        Assert.Equal(BlenderErrorCodes.InvalidJob, exception.Code);
    }

    [Fact]
    public void BatchOfHundredJobsSucceeds()
    {
        using var directory = new TempDirectory();
        directory.WriteFile("input.glb", "glb");
        var runner = new BlenderRunner(new FakeRunner(arguments =>
        {
            File.WriteAllText(ArgumentValue(arguments, "--result"), """
                {"version":1,"id":"job-1","status":"ok","outputs":[],"metrics":{},"error":null}
                """);
            return new BlenderProcessOutcome(false, 0, string.Empty, string.Empty);
        }));
        var succeeded = 0;
        for (var index = 0; index < 100; index++)
        {
            var jobPath = directory.WriteJob($"job-{index}.json", "input.glb", $"out-{index}.glb");
            var outcome = runner.Run("blender.exe", "worker.py", jobPath);
            if (outcome.Result.Status == "ok") succeeded++;
        }
        Assert.Equal(100, succeeded);
    }

    private static string ArgumentValue(IReadOnlyList<string> arguments, string name)
    {
        for (var index = 0; index < arguments.Count - 1; index++)
        {
            if (arguments[index] == name) return arguments[index + 1];
        }
        throw new InvalidOperationException($"Argument '{name}' was not provided.");
    }

    private sealed class FakeRunner : IBlenderProcessRunner
    {
        private readonly Func<IReadOnlyList<string>, BlenderProcessOutcome> _behavior;

        public FakeRunner(Func<IReadOnlyList<string>, BlenderProcessOutcome> behavior)
        {
            _behavior = behavior;
        }

        public BlenderProcessOutcome Run(string executable, IReadOnlyList<string> arguments, int timeoutMs,
            CancellationToken cancellationToken = default) => _behavior(arguments);
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-blender-run-");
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