using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using SharpGLTF.Schema2;
using Xunit;

namespace GloamingLegend.Watch.Tests;

public sealed class WatchContractTests
{
    private const int TestDebounceMilliseconds = 300;
    private static readonly TimeSpan BuildTimeout = TimeSpan.FromSeconds(90);
    private static readonly TimeSpan CommandTimeout = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan QuietPeriod = TimeSpan.FromMilliseconds(1_200);

    private const string ValidCSharpScene = """
        using GloamingLegend.SceneModel;

        public sealed class WatchScene : SceneDefinition
        {
            public override SceneDocument Scene()
            {
                return new SceneBuilder("scene", "CSharp Watch")
                    .Node("room", "Room", NodeKind.Group)
                    .Build();
            }
        }
        """;

    [Fact]
    public async Task JsonInitialBuildAndEditPublishDifferentVerifiedHashes()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Initial");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output, debounce: null);

        await WaitForSuccessAsync(watch, 1);
        var initialBytes = File.ReadAllBytes(output);
        var initialHash = Hash(initialBytes);
        Assert.Contains($"Build #1 succeeded: {initialBytes.Length} bytes, SHA-256 {initialHash}",
            watch.StandardOutput, StringComparison.Ordinal);
        AssertSceneName(initialBytes, "Initial");

        File.WriteAllText(input, JsonScene("Modified"));
        await WaitForSuccessAsync(watch, 2);
        var modifiedBytes = File.ReadAllBytes(output);
        var modifiedHash = Hash(modifiedBytes);
        Assert.NotEqual(initialHash, modifiedHash);
        Assert.Contains($"Build #2 succeeded: {modifiedBytes.Length} bytes, SHA-256 {modifiedHash}",
            watch.StandardOutput, StringComparison.Ordinal);
        AssertSceneName(modifiedBytes, "Modified");

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task InvalidEditPreservesPreviousGlbAndRepairRebuilds()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Before invalid edit");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);

        await WaitForSuccessAsync(watch, 1);
        var previous = File.ReadAllBytes(output);
        File.WriteAllText(input, "{ invalid json");
        await WaitForFailureAsync(watch, 2);
        Assert.Equal(previous, File.ReadAllBytes(output));
        Assert.Contains("GL1001", watch.StandardError, StringComparison.Ordinal);

        File.WriteAllText(input, JsonScene("Repaired"));
        await WaitForSuccessAsync(watch, 3);
        Assert.NotEqual(Hash(previous), Hash(File.ReadAllBytes(output)));
        AssertSceneName(File.ReadAllBytes(output), "Repaired");
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task RapidWritesAreTrailedIntoOneBuildOfLatestContent()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Before burst");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);
        await WaitForSuccessAsync(watch, 1);

        for (var index = 0; index < 12; index++)
        {
            File.WriteAllText(input, JsonScene($"Rapid {index}"));
        }

        await WaitForSuccessAsync(watch, 2);
        AssertSceneName(File.ReadAllBytes(output), "Rapid 11");
        await AssertBuildCountRemainsAsync(watch, 2, QuietPeriod);
        Assert.DoesNotContain("Build #2 failed", watch.StandardError, StringComparison.Ordinal);

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task DeleteAndRecreatePreservesThenReplacesGlb()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Before delete");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);
        await WaitForSuccessAsync(watch, 1);
        var previous = File.ReadAllBytes(output);

        File.Delete(input);
        await WaitForFailureAsync(watch, 2);
        Assert.Equal(previous, File.ReadAllBytes(output));

        File.WriteAllText(input, JsonScene("Recreated"));
        await WaitForSuccessAsync(watch, 3);
        AssertSceneName(File.ReadAllBytes(output), "Recreated");
        Assert.NotEqual(Hash(previous), Hash(File.ReadAllBytes(output)));
        await AssertBuildCountRemainsAsync(watch, 3, QuietPeriod);
        await TerminateAfterAssertionsAsync(watch);

        Assert.Contains("GL2200", watch.StandardError, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("replace")]
    [InlineData("move")]
    public async Task AtomicSaveRebuildsOnceWithCompleteContent(string saveMode)
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Before atomic save");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);
        await WaitForSuccessAsync(watch, 1);
        var previousHash = Hash(File.ReadAllBytes(output));

        var temporary = Path.Combine(directory.FullName, "editor-buffer.tmp");
        File.WriteAllText(temporary, JsonScene($"After {saveMode}"));
        if (saveMode == "replace") File.Replace(temporary, input, null);
        else File.Move(temporary, input, overwrite: true);

        await WaitForSuccessAsync(watch, 2);
        AssertSceneName(File.ReadAllBytes(output), $"After {saveMode}");
        Assert.NotEqual(previousHash, Hash(File.ReadAllBytes(output)));
        await AssertBuildCountRemainsAsync(watch, 2, QuietPeriod);
        Assert.DoesNotContain("Build #2 failed", watch.StandardError, StringComparison.Ordinal);
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task OutputWritesDoNotCauseRebuildLoop()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "No loop");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);

        await WaitForSuccessAsync(watch, 1);
        await AssertBuildCountRemainsAsync(watch, 1, QuietPeriod);
        File.WriteAllText(input, JsonScene("One requested edit"));
        await WaitForSuccessAsync(watch, 2);
        await AssertBuildCountRemainsAsync(watch, 2, QuietPeriod);

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task InputAndOutputSamePathAreRejectedWithoutChangingInput()
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, "scene.glb");
        const string content = "existing input content";
        File.WriteAllText(input, content);

        var result = await RunCliAsync(directory.FullName, "watch", input, "--output", input);

        Assert.True(result.ExitCode == 2, result.Details);
        Assert.Contains("must be different", result.StandardError, StringComparison.Ordinal);
        Assert.Equal(content, File.ReadAllText(input));
    }

    [Fact]
    public async Task CSharpRebuildUsesExistingCompilationCache()
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, "scene.cs");
        File.WriteAllText(input, ValidCSharpScene);
        var output = Path.Combine(directory.FullName, "scene.glb");
        var cache = Path.Combine(directory.FullName, "cache");
        await using var watch = StartWatch(directory.FullName, input, output);

        await WaitForSuccessAsync(watch, 1);
        var firstHash = Hash(File.ReadAllBytes(output));
        var cacheKey = SingleCacheKey(cache);
        var cachedAssembly = Path.Combine(cacheKey, "scene.dll");
        var cachedAssemblyHash = Hash(File.ReadAllBytes(cachedAssembly));
        var cachedAssemblyWriteTime = File.GetLastWriteTimeUtc(cachedAssembly);

        File.WriteAllText(input, ValidCSharpScene);
        await WaitForSuccessAsync(watch, 2);

        Assert.Equal(firstHash, Hash(File.ReadAllBytes(output)));
        Assert.Equal(cacheKey, SingleCacheKey(cache));
        Assert.Equal(cachedAssemblyHash, Hash(File.ReadAllBytes(cachedAssembly)));
        Assert.Equal(cachedAssemblyWriteTime, File.GetLastWriteTimeUtc(cachedAssembly));
        Assert.Empty(Directory.GetDirectories(Path.Combine(cache, "runs")));
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task InvalidInitialJsonKeepsWatchingUntilRepair()
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, "scene.json");
        File.WriteAllText(input, "{ initial invalid json");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);

        await WaitForFailureAsync(watch, 1);
        Assert.Contains("GL1001", watch.StandardError, StringComparison.Ordinal);
        Assert.True(!watch.HasExited, watch.Details);
        Assert.False(File.Exists(output));

        File.WriteAllText(input, JsonScene("Initial failure repaired"));
        await WaitForSuccessAsync(watch, 2);
        AssertSceneName(File.ReadAllBytes(output), "Initial failure repaired");

        await TerminateAfterAssertionsAsync(watch);
    }

    [Theory]
    [InlineData("missing.scene.json", false)]
    [InlineData("scene.txt", true)]
    public async Task InitialMissingOrUnsupportedInputReturnsOne(string fileName, bool createInput)
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, fileName);
        if (createInput) File.WriteAllText(input, "not a supported scene");
        var output = Path.Combine(directory.FullName, "scene.glb");

        var result = await RunCliAsync(directory.FullName, "watch", input, "--output", output);

        Assert.True(result.ExitCode == 1, result.Details);
        Assert.Contains("GL2200", result.StandardError, StringComparison.Ordinal);
        Assert.DoesNotContain("Watching:", result.StandardOutput, StringComparison.Ordinal);
        Assert.False(File.Exists(output));
    }

    [Theory]
    [InlineData("0")]
    [InlineData("49")]
    [InlineData("10001")]
    [InlineData("-1")]
    [InlineData("abc")]
    [InlineData("1.5")]
    [InlineData(null)]
    public async Task InvalidDebounceReturnsUsageError(string? debounce)
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Debounce validation");
        var arguments = new List<string>
        {
            "watch", input, "--output", Path.Combine(directory.FullName, "scene.glb"), "--debounce-ms",
        };
        if (debounce is not null) arguments.Add(debounce);

        var result = await RunCliAsync(directory.FullName, arguments.ToArray());

        Assert.True(result.ExitCode == 2, result.Details);
        Assert.Contains("GL2000", result.StandardError, StringComparison.Ordinal);
        if (debounce is null)
        {
            Assert.Contains("--debounce-ms requires a value", result.StandardError, StringComparison.Ordinal);
        }
        else
        {
            Assert.Contains("must be an integer between 50 and 10000", result.StandardError,
                StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData(50)]
    [InlineData(10_000)]
    public async Task DebounceBoundaryIsAccepted(int debounce)
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, $"Debounce {debounce}");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output, debounce: debounce);

        await WaitForSuccessAsync(watch, 1);
        AssertSceneName(File.ReadAllBytes(output), $"Debounce {debounce}");
        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task SlowBuildCoalescesChangesIntoOneLatestRebuildWithoutConcurrency()
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, "scene.cs");
        var output = Path.Combine(directory.FullName, "scene.glb");
        File.WriteAllText(input, TestHostControl(directory.FullName, "Initial blocked", block: true));
        await using var watch = StartWatch(directory.FullName, input, output,
            WatchTestArtifacts.TestSceneHostPath);

        await WaitForFileAsync(watch, Path.Combine(directory.FullName, "host.started"));
        File.WriteAllText(input, TestHostControl(directory.FullName, "Intermediate", block: false));
        File.WriteAllText(input, TestHostControl(directory.FullName, "Latest", block: false));
        File.WriteAllText(Path.Combine(directory.FullName, "host.release"), "release");

        await WaitForSuccessAsync(watch, 1);
        await WaitForSuccessAsync(watch, 2);
        AssertSceneName(File.ReadAllBytes(output), "Latest");
        await AssertBuildCountRemainsAsync(watch, 2, QuietPeriod);
        Assert.False(File.Exists(Path.Combine(directory.FullName, "host.active")), watch.Details);
        var events = File.ReadAllLines(Path.Combine(directory.FullName, "invocations.jsonl"))
            .Select(line => JsonDocument.Parse(line).RootElement.GetProperty("eventName").GetString()
                ?? throw new InvalidOperationException("The test SceneHost event name was null."))
            .ToArray();
        Assert.Equal(new[] { "started", "finished", "started", "finished" }, events);

        await TerminateAfterAssertionsAsync(watch);
    }

    [Fact]
    public async Task CtrlCAfterSuccessfulBuildReturnsZeroAndCleansTemporaryFiles()
    {
        using var directory = new WatchTempDirectory();
        var input = WriteJsonScene(directory.FullName, "Ctrl C cleanup");
        var output = Path.Combine(directory.FullName, "scene.glb");
        await using var watch = StartWatch(directory.FullName, input, output);
        await WaitForSuccessAsync(watch, 1);

        var exitCode = await watch.StopWithCtrlCAsync();

        Assert.True(exitCode == 0, watch.Details);
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));
        Assert.True(File.Exists(output), watch.Details);
    }

    [Fact]
    public async Task CtrlCDuringCSharpHostBuildTerminatesChildAndCleansRunDirectory()
    {
        using var directory = new WatchTempDirectory();
        var input = Path.Combine(directory.FullName, "scene.cs");
        var output = Path.Combine(directory.FullName, "scene.glb");
        var cache = Path.Combine(directory.FullName, "cache");
        File.WriteAllText(input, TestHostControl(directory.FullName, "Cancelled", block: true));
        await using var watch = StartWatch(directory.FullName, input, output,
            WatchTestArtifacts.TestSceneHostPath);
        var startedPath = Path.Combine(directory.FullName, "host.started");
        var hostProcessId = 0;
        await watch.WaitUntilAsync((_, _) =>
        {
            try
            {
                return int.TryParse(WatchTestProcess.ReadSharedText(startedPath), NumberStyles.None,
                    CultureInfo.InvariantCulture, out hostProcessId) && hostProcessId > 0;
            }
            catch (IOException)
            {
                return false;
            }
        }, "a fully written SceneHost PID", BuildTimeout);
        var hostExited = false;

        try
        {
            var exitCode = await watch.StopWithCtrlCAsync();
            hostExited = await ProcessExitedAsync(hostProcessId, TimeSpan.FromSeconds(5));
            Assert.True(exitCode == 0, watch.Details);
        }
        catch (Exception exception)
        {
            hostExited = await ProcessExitedAsync(hostProcessId, TimeSpan.FromSeconds(5));
            throw new InvalidOperationException(
                $"Ctrl+C did not complete the in-flight build. SceneHostExited={hostExited}; "
                + $"WatchHasExited={watch.HasExited}.\n{watch.Details}", exception);
        }
        finally
        {
            if (!hostExited) ForceCleanupProcessTree(hostProcessId);
        }

        Assert.True(hostExited, $"SceneHost process {hostProcessId} survived Ctrl+C.\n{watch.Details}");
        var runs = Path.Combine(cache, "runs");
        Assert.True(!Directory.Exists(runs) || Directory.GetDirectories(runs).Length == 0, watch.Details);
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp", SearchOption.AllDirectories));
    }

    private static WatchTestProcess StartWatch(
        string workingDirectory,
        string input,
        string output,
        string? sceneHostPath = null,
        int? debounce = TestDebounceMilliseconds)
    {
        var arguments = new List<string>
        {
            "watch", input,
            "--output", output,
            "--cache-dir", Path.Combine(workingDirectory, "cache"),
            "--scene-timeout", "60",
        };
        if (debounce.HasValue)
        {
            arguments.Add("--debounce-ms");
            arguments.Add(debounce.Value.ToString(CultureInfo.InvariantCulture));
        }
        return WatchTestProcess.Start(workingDirectory, arguments,
            sceneHostPath ?? WatchTestArtifacts.SceneHostPath);
    }

    private static async Task<WatchProcessResult> RunCliAsync(
        string workingDirectory,
        params string[] arguments)
    {
        await using var process = WatchTestProcess.Start(workingDirectory, arguments,
            WatchTestArtifacts.SceneHostPath);
        return await process.WaitForExitResultAsync(CommandTimeout);
    }

    private static async Task WaitForSuccessAsync(WatchTestProcess watch, int buildNumber)
    {
        await watch.WaitUntilAsync(
            (stdout, _) => stdout.Contains($"Build #{buildNumber} succeeded:", StringComparison.Ordinal),
            $"successful build #{buildNumber}", BuildTimeout);
    }

    private static async Task WaitForFailureAsync(WatchTestProcess watch, int buildNumber)
    {
        await watch.WaitUntilAsync(
            (_, stderr) => stderr.Contains($"Build #{buildNumber} failed;", StringComparison.Ordinal),
            $"failed build #{buildNumber}", BuildTimeout);
    }

    private static async Task WaitForFileAsync(WatchTestProcess watch, string path)
    {
        await watch.WaitUntilAsync((_, _) => File.Exists(path) && new FileInfo(path).Length > 0,
            $"file {path}", BuildTimeout);
    }

    private static async Task AssertBuildCountRemainsAsync(
        WatchTestProcess watch,
        int expectedCount,
        TimeSpan quietPeriod)
    {
        var stopwatch = Stopwatch.StartNew();
        while (stopwatch.Elapsed < quietPeriod)
        {
            var count = CountBuilds(watch.StandardOutput, watch.StandardError);
            if (count > expectedCount)
            {
                throw watch.Failure($"Expected {expectedCount} debounced builds, observed {count}.");
            }
            if (watch.HasExited) throw watch.Failure("Watch exited during the quiescence observation window.");
            await Task.Delay(25);
        }
        var finalCount = CountBuilds(watch.StandardOutput, watch.StandardError);
        Assert.True(finalCount == expectedCount,
            $"Expected {expectedCount} builds after the quiet period, observed {finalCount}.\n{watch.Details}");
    }

    private static int CountBuilds(string stdout, string stderr)
    {
        return stdout.Split('\n').Concat(stderr.Split('\n'))
            .Count(line => line.TrimStart().StartsWith("Build #", StringComparison.Ordinal));
    }

    private static Task TerminateAfterAssertionsAsync(WatchTestProcess watch)
    {
        watch.TerminateForTeardown();
        return Task.CompletedTask;
    }

    private static string WriteJsonScene(string directory, string name)
    {
        var path = Path.Combine(directory, "scene.json");
        File.WriteAllText(path, JsonScene(name));
        return path;
    }

    private static string JsonScene(string name)
    {
        return JsonSerializer.Serialize(new
        {
            schemaVersion = 1,
            id = "scene",
            name,
            nodes = new[] { new { id = "room", name = "Room", kind = "group" } },
            materials = Array.Empty<object>(),
            environment = new { },
        });
    }

    private static string TestHostControl(string directory, string name, bool block)
    {
        return JsonSerializer.Serialize(new
        {
            name,
            block,
            startedPath = Path.Combine(directory, "host.started"),
            releasePath = Path.Combine(directory, "host.release"),
            activePath = Path.Combine(directory, "host.active"),
            invocationLog = Path.Combine(directory, "invocations.jsonl"),
        });
    }

    private static void AssertSceneName(byte[] glb, string expectedName)
    {
        using var stream = new MemoryStream(glb, writable: false);
        var model = ModelRoot.ReadGLB(stream);
        Assert.Equal(expectedName, model.DefaultScene.Name);
    }

    private static string SingleCacheKey(string cache)
    {
        var keys = Directory.GetDirectories(cache)
            .Where(path => !Path.GetFileName(path).Equals("runs", StringComparison.Ordinal))
            .ToArray();
        return Assert.Single(keys);
    }

    private static string Hash(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static async Task<bool> ProcessExitedAsync(int processId, TimeSpan timeout)
    {
        var stopwatch = Stopwatch.StartNew();
        while (stopwatch.Elapsed < timeout)
        {
            try
            {
                using var process = Process.GetProcessById(processId);
                if (process.HasExited) return true;
            }
            catch (ArgumentException)
            {
                return true;
            }
            await Task.Delay(25);
        }
        return false;
    }

    private static void ForceCleanupProcessTree(int processId)
    {
        try
        {
            using var process = Process.GetProcessById(processId);
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            if (!process.WaitForExit(5_000))
            {
                throw new TimeoutException($"Fixture process {processId} did not exit during bounded cleanup.");
            }
        }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
    }
}