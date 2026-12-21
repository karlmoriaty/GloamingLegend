using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;
using static GloamingLegend.CSharpScene.Tests.CSharpSceneTestHost;

namespace GloamingLegend.CSharpScene.Tests;

public sealed class CSharpSceneContractTests
{
    // Schema v2 (M11-A): GLB scene extras now carry schemaVersion 2, so the deterministic baseline hash moved.
    private const string M1ABaselineSha256 = "bf3ee25ec41c854f100ad91f2c005befdda3bc100d28a546614fca7b3088c808";

    [Fact]
    public void ValidateAndBuildAcceptGlobalCSharpEntryPoint()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cache = Path.Combine(directory.FullName, "cache");

        var validation = RunCli(SceneHostPath, "validate", source, "--cache-dir", cache);
        Assert.Equal(0, validation.ExitCode);
        Assert.Contains("Valid:", validation.StandardOutput, StringComparison.Ordinal);
        Assert.Contains("1 nodes", validation.StandardOutput, StringComparison.Ordinal);
        Assert.Equal(string.Empty, validation.StandardError);

        var output = Path.Combine(directory.FullName, "scene.glb");
        var build = RunCli(SceneHostPath, "build", source, "--output", output, "--cache-dir", cache);
        Assert.Equal(0, build.ExitCode);
        Assert.Equal(string.Empty, build.StandardError);
        var bytes = File.ReadAllBytes(output);
        Assert.Equal(0x46546C67, BitConverter.ToInt32(bytes, 0));
        Assert.Contains(Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant(),
            build.StandardOutput, StringComparison.Ordinal);
    }

    [Fact]
    public void CompilationErrorReportsAbsoluteFileLineAndColumn()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, BrokenScene);
        var result = RunCli(SceneHostPath, "validate", source, "--format", "json",
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Equal(string.Empty, result.StandardError);
        var diagnostic = Assert.Single(JsonNode.Parse(result.StandardOutput)!.AsArray())!;
        Assert.Equal("CS0103", diagnostic["code"]!.GetValue<string>());
        Assert.Equal("error", diagnostic["severity"]!.GetValue<string>());
        Assert.Equal(Path.GetFullPath(source), diagnostic["file"]!.GetValue<string>());
        Assert.Equal(7, diagnostic["line"]!.GetValue<int>());
        Assert.Equal(16, diagnostic["column"]!.GetValue<int>());
        Assert.Null(diagnostic["path"]);
        Assert.False(string.IsNullOrWhiteSpace(diagnostic["message"]!.GetValue<string>()));
    }

    [Fact]
    public void CompilationWarningIsTreatedAsError()
    {
        const string sourceText = """
            using GloamingLegend.SceneModel;

            public sealed class WarningScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    var unused = 42;
                    return new SceneBuilder("scene", "Scene").Build();
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var result = RunCli(SceneHostPath, "validate", source, "--format", "json",
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        var diagnostic = Assert.Single(JsonNode.Parse(result.StandardOutput)!.AsArray())!;
        Assert.Equal("CS0219", diagnostic["code"]!.GetValue<string>());
        Assert.Equal("error", diagnostic["severity"]!.GetValue<string>());
        Assert.Equal(Path.GetFullPath(source), diagnostic["file"]!.GetValue<string>());
        Assert.NotNull(diagnostic["line"]);
        Assert.NotNull(diagnostic["column"]);
    }

    [Fact]
    public void ZeroEntryPointsAreRejected()
    {
        const string sourceText = "public sealed class NotAScene { }\n";
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var result = RunCli(SceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("GL2203", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("found 0", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void MultipleEntryPointsAreRejected()
    {
        const string secondEntry = """

            public sealed class OtherScene : GloamingLegend.SceneModel.SceneDefinition
            {
                public override GloamingLegend.SceneModel.SceneDocument Scene()
                {
                    return new GloamingLegend.SceneModel.SceneBuilder("other", "Other").Build();
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene + secondEntry);
        var result = RunCli(SceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("GL2203", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("found 2", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void EntryPointRequiresPublicParameterlessConstructor()
    {
        const string sourceText = """
            using GloamingLegend.SceneModel;

            public sealed class NoDefaultScene : SceneDefinition
            {
                public NoDefaultScene(int value)
                {
                }

                public override SceneDocument Scene()
                {
                    return new SceneBuilder("scene", "Scene").Build();
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var result = RunCli(SceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("GL2203", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("requires a public parameterless constructor", result.StandardError,
            StringComparison.Ordinal);
    }

    [Fact]
    public void NullSceneReturnIsRejected()
    {
        const string sourceText = """
            using GloamingLegend.SceneModel;

            public sealed class NullScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    return null!;
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var result = RunCli(SceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("GL2203", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("returned null", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void SceneExecutionExceptionReturnsExitCodeTwo()
    {
        const string sourceText = """
            using System;
            using GloamingLegend.SceneModel;

            public sealed class ThrowingScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    throw new InvalidOperationException("scene boom");
                }
            }
            """;
        using var directory = new TempDirectory();
        var source = WriteScene(directory, sourceText);
        var result = RunCli(SceneHostPath, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2202", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("scene boom", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void CacheMissThenHitIsReportedByRealSceneHost()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cache = Path.Combine(directory.FullName, "cache");
        var firstOutput = Path.Combine(directory.FullName, "first.json");
        var secondOutput = Path.Combine(directory.FullName, "second.json");

        var first = RunSceneHost(source, firstOutput, Path.Combine(directory.FullName, "first-result.json"), cache);
        Assert.Equal(0, first.ExitCode);
        Assert.False(ReadCacheHit(Path.Combine(directory.FullName, "first-result.json")));
        SingleCacheKey(cache);

        var second = RunSceneHost(source, secondOutput, Path.Combine(directory.FullName, "second-result.json"), cache);
        Assert.Equal(0, second.ExitCode);
        Assert.True(ReadCacheHit(Path.Combine(directory.FullName, "second-result.json")));
        SingleCacheKey(cache);
        Assert.Equal(File.ReadAllBytes(firstOutput), File.ReadAllBytes(secondOutput));
    }

    [Fact]
    public void ContentChangeUsesDifferentCacheKey()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cache = Path.Combine(directory.FullName, "cache");
        var first = RunSceneHost(source, Path.Combine(directory.FullName, "first.json"),
            Path.Combine(directory.FullName, "first-result.json"), cache);
        Assert.Equal(0, first.ExitCode);
        var firstKey = SingleCacheKey(cache);

        File.WriteAllText(source, ValidScene.Replace("CSharp Scene", "Changed Scene", StringComparison.Ordinal));
        var secondOutput = Path.Combine(directory.FullName, "second.json");
        var secondResult = Path.Combine(directory.FullName, "second-result.json");
        var second = RunSceneHost(source, secondOutput, secondResult, cache);

        Assert.Equal(0, second.ExitCode);
        Assert.False(ReadCacheHit(secondResult));
        var keys = CacheKeyDirectories(cache);
        Assert.Equal(2, keys.Length);
        Assert.Contains(firstKey, keys);
        Assert.Equal("Changed Scene", JsonNode.Parse(File.ReadAllText(secondOutput))!["name"]!.GetValue<string>());
    }

    [Fact]
    public void CorruptedCachedAssemblyIsRebuiltInsteadOfExecuted()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var cache = Path.Combine(directory.FullName, "cache");
        var first = RunSceneHost(source, Path.Combine(directory.FullName, "first.json"),
            Path.Combine(directory.FullName, "first-result.json"), cache);
        Assert.Equal(0, first.ExitCode);
        var key = SingleCacheKey(cache);
        var cachedAssembly = Path.Combine(key, "scene.dll");
        File.WriteAllBytes(cachedAssembly, [0, 1, 2, 3]);

        var output = Path.Combine(directory.FullName, "second.json");
        var resultPath = Path.Combine(directory.FullName, "second-result.json");
        var second = RunSceneHost(source, output, resultPath, cache);

        Assert.Equal(0, second.ExitCode);
        Assert.False(ReadCacheHit(resultPath));
        Assert.Equal(key, SingleCacheKey(cache));
        Assert.True(new FileInfo(cachedAssembly).Length > 4);
        Assert.Equal("scene", JsonNode.Parse(File.ReadAllText(output))!["id"]!.GetValue<string>());
    }

    [Fact]
    public void TimeoutKillsSceneProcessTree()
    {
        using var directory = new TempDirectory();
        var armPath = Path.Combine(directory.FullName, "arm-timeout");
        var pidPath = Path.Combine(directory.FullName, "child.pid");
        var readyPath = Path.Combine(directory.FullName, "child.ready");
        var sourceText = TimeoutSceneSource(armPath, pidPath, readyPath);
        var source = WriteScene(directory, sourceText);
        var cache = Path.Combine(directory.FullName, "cache");

        var warm = RunSceneHost(source, Path.Combine(directory.FullName, "warm.json"),
            Path.Combine(directory.FullName, "warm-result.json"), cache);
        Assert.Equal(0, warm.ExitCode);
        SingleCacheKey(cache);
        File.WriteAllText(armPath, "armed");

        var output = Path.Combine(directory.FullName, "timeout.glb");
        var result = RunCli(SceneHostPath, "build", source, "--output", output,
            "--cache-dir", cache, "--scene-timeout", "2");

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2204", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("process tree was terminated", result.StandardError, StringComparison.Ordinal);
        Assert.False(File.Exists(output));
        Assert.True(File.Exists(readyPath), "The fixture child process did not start before the timeout.");
        var childId = int.Parse(File.ReadAllText(pidPath), NumberStyles.None, CultureInfo.InvariantCulture);
        Assert.True(ProcessExited(childId), $"Scene child process {childId} survived the CLI timeout.");
    }

    [Fact]
    public void MissingSceneHostReturnsHostUnavailableDiagnostic()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, ValidScene);
        var missingHost = Path.Combine(directory.FullName, "missing", "GloamingLegend.SceneHost.dll");
        var result = RunCli(missingHost, "validate", source,
            "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(2, result.ExitCode);
        Assert.Contains("GL2205", result.StandardError, StringComparison.Ordinal);
        Assert.Contains(missingHost, result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void UnsupportedInputExtensionReturnsInputDiagnostic()
    {
        using var directory = new TempDirectory();
        var input = Path.Combine(directory.FullName, "scene.txt");
        File.WriteAllText(input, "not a scene");
        var result = RunCli(SceneHostPath, "validate", input);

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("GL2200", result.StandardError, StringComparison.Ordinal);
        Assert.Contains("expected .json or .cs", result.StandardError, StringComparison.Ordinal);
    }

    [Fact]
    public void FailedCSharpBuildPreservesPreviousGlbAndLeavesNoTemporaryFiles()
    {
        using var directory = new TempDirectory();
        var source = WriteScene(directory, BrokenScene);
        var output = Path.Combine(directory.FullName, "scene.glb");
        var previous = new byte[] { 0x67, 0x6C, 0x54, 0x46, 1, 2, 3, 4 };
        File.WriteAllBytes(output, previous);
        var diagnostics = Path.Combine(directory.FullName, "diagnostics.json");

        var result = RunCli(SceneHostPath, "build", source, "--output", output,
            "--diagnostics", diagnostics, "--cache-dir", Path.Combine(directory.FullName, "cache"));

        Assert.Equal(1, result.ExitCode);
        Assert.Equal(previous, File.ReadAllBytes(output));
        Assert.Equal("CS0103", JsonNode.Parse(File.ReadAllText(diagnostics))!.AsArray()[0]!["code"]!.GetValue<string>());
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));
    }

    [Fact]
    public void CSharpAndJsonSamplesProduceIdenticalBaselineSha256AcrossRealProcesses()
    {
        using var directory = new TempDirectory();
        var csharpWorking = Directory.CreateDirectory(Path.Combine(directory.FullName, "csharp"));
        var jsonWorking = Directory.CreateDirectory(Path.Combine(directory.FullName, "json"));
        var csharpOutput = Path.Combine(csharpWorking.FullName, "csharp.glb");
        var jsonOutput = Path.Combine(jsonWorking.FullName, "json.glb");

        var csharp = RunCliProcess(csharpWorking.FullName, "build", SampleCSharpPath,
            "--output", csharpOutput, "--cache-dir", Path.Combine(directory.FullName, "csharp-cache"));
        var json = RunCliProcess(jsonWorking.FullName, "build", SampleJsonPath,
            "--output", jsonOutput, "--cache-dir", Path.Combine(directory.FullName, "json-cache"));

        Assert.True(csharp.ExitCode == 0, csharp.StandardOutput + csharp.StandardError);
        Assert.True(json.ExitCode == 0, json.StandardOutput + json.StandardError);
        var csharpHash = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(csharpOutput))).ToLowerInvariant();
        var jsonHash = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(jsonOutput))).ToLowerInvariant();
        Assert.Equal(M1ABaselineSha256, csharpHash);
        Assert.Equal(M1ABaselineSha256, jsonHash);
        Assert.Equal(jsonHash, csharpHash);
    }

    private static bool ReadCacheHit(string resultPath)
    {
        return JsonNode.Parse(File.ReadAllText(resultPath))!["cacheHit"]!.GetValue<bool>();
    }

    private static string TimeoutSceneSource(string armPath, string pidPath, string readyPath)
    {
        var arm = JsonSerializer.Serialize(armPath);
        var pid = JsonSerializer.Serialize(pidPath);
        var ready = JsonSerializer.Serialize(readyPath);
        return $$"""
            using System;
            using System.Diagnostics;
            using System.Globalization;
            using System.IO;
            using System.Threading;
            using GloamingLegend.SceneModel;

            public sealed class TimeoutScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    if (File.Exists({{arm}}))
                    {
                        var startInfo = new ProcessStartInfo
                        {
                            FileName = OperatingSystem.IsWindows() ? "ping.exe" : "/bin/sleep",
                            UseShellExecute = false,
                        };
                        if (OperatingSystem.IsWindows())
                        {
                            startInfo.ArgumentList.Add("-n");
                            startInfo.ArgumentList.Add("30");
                            startInfo.ArgumentList.Add("127.0.0.1");
                        }
                        else
                        {
                            startInfo.ArgumentList.Add("30");
                        }
                        var child = Process.Start(startInfo)!;
                        File.WriteAllText({{pid}}, child.Id.ToString(CultureInfo.InvariantCulture));
                        Thread.Sleep(250);
                        if (child.HasExited) throw new InvalidOperationException("The timeout fixture child exited early.");
                        File.WriteAllText({{ready}}, "ready");
                        Thread.Sleep(60000);
                    }
                    return new SceneBuilder("scene", "Scene").Build();
                }
            }
            """;
    }
}