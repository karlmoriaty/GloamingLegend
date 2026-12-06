using System.Diagnostics;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.CSharpScene.Tests;

internal static class CSharpSceneTestHost
{
    internal const string ValidScene = """
        using GloamingLegend.SceneModel;

        public sealed class TestScene : SceneDefinition
        {
            public override SceneDocument Scene()
            {
                return new SceneBuilder("scene", "CSharp Scene")
                    .Node("room", "Room", NodeKind.Group)
                    .Build();
            }
        }
        """;

    internal const string BrokenScene = """
        using GloamingLegend.SceneModel;

        public sealed class BrokenScene : SceneDefinition
        {
            public override SceneDocument Scene()
            {
                return MissingMethod();
            }
        }
        """;

    private static string Configuration => new DirectoryInfo(AppContext.BaseDirectory).Parent!.Name;

    internal static string RepositoryRoot { get; } = LocateRepositoryRoot();

    internal static string SceneHostPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "src", "GloamingLegend.SceneHost", "bin", Configuration, "net10.0",
        "GloamingLegend.SceneHost.dll"));

    internal static string CliPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "src", "GloamingLegend.Cli", "bin", Configuration, "net10.0", "gloaming.dll"));

    internal static string FakeSceneHostPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "tests", "GloamingLegend.CSharpScene.Tests.FakeHost", "bin", Configuration, "net10.0",
        "GloamingLegend.CSharpScene.Tests.FakeHost.dll"));

    internal static string SampleCSharpPath => Path.Combine(
        RepositoryRoot, "samples", "InteriorScene", "interior.scene.cs");

    internal static string SampleJsonPath => Path.Combine(
        RepositoryRoot, "samples", "InteriorScene", "interior.scene.json");

    internal static ProcessResult RunCli(string sceneHostPath, params string[] args)
    {
        var previous = Environment.GetEnvironmentVariable("GLOAMING_SCENE_HOST");
        try
        {
            Environment.SetEnvironmentVariable("GLOAMING_SCENE_HOST", sceneHostPath);
            var stdout = new StringWriter();
            var stderr = new StringWriter();
            var exitCode = GloamingCli.Run(args, stdout, stderr);
            return new ProcessResult(exitCode, stdout.ToString(), stderr.ToString());
        }
        finally
        {
            Environment.SetEnvironmentVariable("GLOAMING_SCENE_HOST", previous);
        }
    }

    internal static ProcessResult RunCliProcess(string workingDirectory, params string[] args)
    {
        var arguments = new List<string> { "exec", CliPath };
        arguments.AddRange(args);
        return RunDotNet(workingDirectory, arguments, SceneHostPath);
    }

    internal static ProcessResult RunSceneHost(
        string sourcePath, string outputPath, string resultPath, string cacheRoot)
    {
        return RunDotNet(Path.GetDirectoryName(sourcePath)!,
            ["exec", SceneHostPath, sourcePath, outputPath, resultPath, cacheRoot], sceneHostPath: null);
    }

    internal static string WriteScene(TempDirectory directory, string source, string fileName = "scene.scene.cs")
    {
        var path = Path.Combine(directory.FullName, fileName);
        File.WriteAllText(path, source);
        return path;
    }

    internal static string SingleCacheKey(string cacheRoot)
    {
        var directory = Assert.Single(CacheKeyDirectories(cacheRoot));
        Assert.True(File.Exists(Path.Combine(directory, "scene.dll")));
        Assert.True(File.Exists(Path.Combine(directory, "scene.pdb")));
        return directory;
    }

    internal static string[] CacheKeyDirectories(string cacheRoot)
    {
        return Directory.GetDirectories(cacheRoot)
            .Where(path => !Path.GetFileName(path).Equals("runs", StringComparison.Ordinal))
            .Order(StringComparer.Ordinal)
            .ToArray();
    }

    internal static bool ProcessExited(int processId)
    {
        for (var attempt = 0; attempt < 50; attempt++)
        {
            if (!ProcessIsRunning(processId)) return true;
            Thread.Sleep(100);
        }
        return !ProcessIsRunning(processId);
    }

    private static bool ProcessIsRunning(int processId)
    {
        try
        {
            using var process = Process.GetProcessById(processId);
            return !process.HasExited;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    private static ProcessResult RunDotNet(
        string workingDirectory, IEnumerable<string> arguments, string? sceneHostPath)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        if (sceneHostPath is not null)
        {
            startInfo.Environment["GLOAMING_SCENE_HOST"] = sceneHostPath;
        }
        foreach (var argument in arguments) startInfo.ArgumentList.Add(argument);

        using var process = new Process { StartInfo = startInfo };
        if (!process.Start()) throw new InvalidOperationException("The dotnet test process did not start.");
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        if (!process.WaitForExit(90_000))
        {
            process.Kill(entireProcessTree: true);
            process.WaitForExit();
            throw new TimeoutException("The dotnet test process did not exit within 90 seconds.");
        }
        Task.WaitAll(stdout, stderr);
        return new ProcessResult(process.ExitCode, stdout.Result, stderr.Result);
    }

    private static string LocateRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "GloamingLegend.slnx")))
        {
            directory = directory.Parent;
        }
        Assert.NotNull(directory);
        return directory!.FullName;
    }

    private static string RequiredArtifact(string path)
    {
        Assert.True(File.Exists(path), $"Required test artifact was not found at {path}.");
        return path;
    }
}

internal sealed record ProcessResult(int ExitCode, string StandardOutput, string StandardError);

internal sealed class TempDirectory : IDisposable
{
    private readonly DirectoryInfo _info = Directory.CreateTempSubdirectory("gloaming-csharp-tests-");

    internal string FullName => _info.FullName;

    public void Dispose()
    {
        if (Directory.Exists(FullName)) Directory.Delete(FullName, recursive: true);
    }
}