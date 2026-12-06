using System.Text.Json.Nodes;
using Xunit;
using static GloamingLegend.CSharpScene.Tests.CSharpSceneTestHost;

namespace GloamingLegend.CSharpScene.Tests;

public sealed class CSharpSceneProtocolTests
{
    private const string ThrowingScene = """
        using System;
        using GloamingLegend.SceneModel;

        public sealed class DiagnosticThrowingScene : SceneDefinition
        {
            public override SceneDocument Scene()
            {
                throw new InvalidOperationException("diagnostic scene boom");
            }
        }
        """;

    [Fact]
    public async Task TwoConcurrentSceneHostsSucceedWithOneColdCacheKeyAndIdenticalOutput()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cache = Path.Combine(directory.FullName, "cache");
        var firstOutput = Path.Combine(directory.FullName, "first.json");
        var secondOutput = Path.Combine(directory.FullName, "second.json");
        var firstResult = Path.Combine(directory.FullName, "first-result.json");
        var secondResult = Path.Combine(directory.FullName, "second-result.json");

        var firstTask = Task.Run(() => RunSceneHost(source, firstOutput, firstResult, cache));
        var secondTask = Task.Run(() => RunSceneHost(source, secondOutput, secondResult, cache));
        var results = await Task.WhenAll(firstTask, secondTask);

        Assert.All(results, result => Assert.True(result.ExitCode == 0, result.StandardOutput + result.StandardError));
        SingleCacheKey(cache);
        Assert.Equal(File.ReadAllBytes(firstOutput), File.ReadAllBytes(secondOutput));
        var cacheHits = new[] { ReadCacheHit(firstResult), ReadCacheHit(secondResult) };
        Assert.Equal(1, cacheHits.Count(hit => hit));
        Assert.Equal(1, cacheHits.Count(hit => !hit));
        Assert.Empty(Directory.GetFiles(cache, "*.tmp", SearchOption.AllDirectories));
    }

    [Fact]
    public void MultiMegabyteConsoleOutputDoesNotDeadlockOrPolluteJsonProtocols()
    {
        const string sourceText = """
            using System;
            using GloamingLegend.SceneModel;

            public sealed class ChattyScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    var payload = new string('x', 64 * 1024);
                    for (var index = 0; index < 40; index++)
                    {
                        Console.Out.WriteLine(payload);
                        Console.Error.WriteLine(payload);
                    }
                    return new SceneBuilder("scene", "Chatty Scene").Build();
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var cache = Path.Combine(directory.FullName, "cache");
        var output = Path.Combine(directory.FullName, "scene.json");
        var resultPath = Path.Combine(directory.FullName, "result.json");

        var host = RunSceneHost(source, output, resultPath, cache);

        Assert.Equal(0, host.ExitCode);
        Assert.True(host.StandardOutput.Length >= 2 * 1024 * 1024,
            $"Expected at least 2 MiB on stdout, received {host.StandardOutput.Length} characters.");
        Assert.True(host.StandardError.Length >= 2 * 1024 * 1024,
            $"Expected at least 2 MiB on stderr, received {host.StandardError.Length} characters.");
        var hostResult = JsonNode.Parse(File.ReadAllText(resultPath))!;
        Assert.False(hostResult["cacheHit"]!.GetValue<bool>());
        Assert.Empty(hostResult["diagnostics"]!.AsArray());
        var scene = JsonNode.Parse(File.ReadAllText(output))!;
        Assert.Equal("scene", scene["id"]!.GetValue<string>());
        Assert.Equal("Chatty Scene", scene["name"]!.GetValue<string>());

        var cli = RunCliProcess(directory.FullName, "validate", source, "--format", "json",
            "--cache-dir", cache);
        Assert.True(cli.ExitCode == 0, cli.StandardOutput + cli.StandardError);
        Assert.Equal("[]\n", cli.StandardOutput);
        Assert.Equal(string.Empty, cli.StandardError);
    }

    [Fact]
    public void NonZeroFakeHostWithoutResultReturnsExecutionDiagnostic()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, "exit-no-result");
        var result = RunCli(FakeSceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2202", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("exited with 23", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("fake-host-no-result", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void InvalidFakeHostResultProtocolReturnsExecutionDiagnostic()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, "invalid-result");
        var result = RunCli(FakeSceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2202", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("invalid result protocol", result.StandardError, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("601")]
    [InlineData("-1")]
    [InlineData("abc")]
    [InlineData("1.5")]
    [InlineData(null)]
    public void InvalidSceneTimeoutReturnsUsageError(string? timeout)
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var arguments = new List<string> { "validate", source, "--scene-timeout" };
        if (timeout is not null) arguments.Add(timeout);

        var result = RunCli(SceneHostPath, arguments.ToArray());

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2000", result.StandardError, StringComparison.Ordinal);
        if (timeout is null)
        {
            Assert.Contains("--scene-timeout requires a value", result.StandardError, StringComparison.Ordinal);
        }
        else
        {
            Assert.Contains("must be an integer between 1 and 600", result.StandardError, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void MissingCacheDirectoryValueReturnsUsageError()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var result = RunCli(SceneHostPath, "validate", source, "--cache-dir");

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2000", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("--cache-dir requires a value", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void CacheDirectoryPointingToFileFailsWithoutProducingGlb()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cacheFile = Path.Combine(directory.FullName, "cache-file");
        File.WriteAllText(cacheFile, "not a directory");
        var output = Path.Combine(directory.FullName, "scene.glb");

        var result = RunCli(SceneHostPath, "build", source, "--output", output, "--cache-dir", cacheFile);

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2001", result.StandardError, StringComparison.Ordinal);
        Assert.False(File.Exists(output));
        Assert.Equal("not a directory", File.ReadAllText(cacheFile));
    }

    [Fact]
    public void ExecutionExceptionDiagnosticsHandleOptionalLocationAndPreservePreviousGlb()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ThrowingScene);
        var output = Path.Combine(directory.FullName, "scene.glb");
        var previous = new byte[] { 0x67, 0x6C, 0x54, 0x46, 9, 8, 7, 6 };
        File.WriteAllBytes(output, previous);
        var diagnostics = Path.Combine(directory.FullName, "diagnostics.json");

        var result = RunCli(SceneHostPath, "build", source, "--output", output,
            "--diagnostics", diagnostics, "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(2, result.ExitCode);
        Assert.Equal(previous, File.ReadAllBytes(output));
        var diagnostic = Assert.Single(JsonNode.Parse(File.ReadAllText(diagnostics))!.AsArray())!;
        Assert.Equal("GL2202", diagnostic["code"]!.GetValue<string>());
        Assert.Equal("error", diagnostic["severity"]!.GetValue<string>());
        Assert.Contains("diagnostic scene boom", diagnostic["message"]!.GetValue<string>(), StringComparison.Ordinal);
        Assert.False(diagnostic.AsObject().ContainsKey("file"));
        Assert.False(diagnostic.AsObject().ContainsKey("line"));
        Assert.False(diagnostic.AsObject().ContainsKey("column"));
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));
    }

    private static bool ReadCacheHit(string resultPath)
    {
        return JsonNode.Parse(File.ReadAllText(resultPath))!["cacheHit"]!.GetValue<bool>();
    }
}