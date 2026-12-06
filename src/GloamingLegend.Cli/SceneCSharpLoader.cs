using System.Diagnostics;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class SceneCSharpLoader
{
    internal static SceneDocument Load(string input, string cacheDirectory, int timeoutSeconds,
        CancellationToken cancellationToken = default)
    {
        var sourcePath = Path.GetFullPath(input);
        if (!File.Exists(sourcePath))
        {
            throw Invalid($"C# scene file '{sourcePath}' was not found.", sourcePath);
        }

        var hostPath = Environment.GetEnvironmentVariable("GLOAMING_SCENE_HOST")
            ?? Path.Combine(AppContext.BaseDirectory, "scene-host", "GloamingLegend.SceneHost.dll");
        if (!File.Exists(hostPath))
        {
            throw Execute(DiagnosticCodes.CSharpHostUnavailable,
                $"SceneHost was not found at '{Path.GetFullPath(hostPath)}'.");
        }

        var cacheRoot = Path.GetFullPath(cacheDirectory);
        var runDirectory = Path.Combine(cacheRoot, "runs", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(runDirectory);
        var outputPath = Path.Combine(runDirectory, "scene.json");
        var resultPath = Path.Combine(runDirectory, "result.json");
        try
        {
            var result = ExecuteHost(hostPath, sourcePath, outputPath, resultPath, cacheRoot, timeoutSeconds,
                cancellationToken);
            if (result.ExitCode != 0)
            {
                var diagnostics = ReadDiagnostics(resultPath, result);
                if (result.ExitCode == 1) throw new SceneValidationException(diagnostics);
                throw new SceneCSharpExecutionException(diagnostics);
            }
            if (!File.Exists(outputPath))
            {
                throw Execute(DiagnosticCodes.CSharpExecutionError,
                    "SceneHost reported success without producing canonical JSON.");
            }

            return SceneJsonSerializer.Deserialize(File.ReadAllText(outputPath), Path.GetDirectoryName(sourcePath));
        }
        finally
        {
            if (Directory.Exists(runDirectory)) Directory.Delete(runDirectory, recursive: true);
        }
    }

    private static HostProcessResult ExecuteHost(string hostPath, string sourcePath, string outputPath,
        string resultPath, string cacheRoot, int timeoutSeconds, CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "dotnet",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(sourcePath)!,
        };
        startInfo.ArgumentList.Add("exec");
        startInfo.ArgumentList.Add(Path.GetFullPath(hostPath));
        startInfo.ArgumentList.Add(sourcePath);
        startInfo.ArgumentList.Add(outputPath);
        startInfo.ArgumentList.Add(resultPath);
        startInfo.ArgumentList.Add(cacheRoot);

        using var process = new Process { StartInfo = startInfo };
        try
        {
            if (!process.Start())
            {
                throw Execute(DiagnosticCodes.CSharpHostUnavailable, "The dotnet SceneHost process did not start.");
            }
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            throw Execute(DiagnosticCodes.CSharpHostUnavailable,
                $"Unable to start dotnet SceneHost: {exception.Message}");
        }

        cancellationToken.ThrowIfCancellationRequested();
        var standardOutput = process.StandardOutput.ReadToEndAsync();
        var standardError = process.StandardError.ReadToEndAsync();
        void KillProcessTree()
        {

            try
            {
                if (!process.HasExited) process.Kill(entireProcessTree: true);
            }
            catch (InvalidOperationException) { }
            catch (NotSupportedException) { }
        }
        using var cancellationRegistration = cancellationToken.Register(KillProcessTree);
        if (!process.WaitForExit(timeoutSeconds * 1000))
        {
            KillProcessTree();
            process.WaitForExit();
            Task.WaitAll(standardOutput, standardError);
            throw Execute(DiagnosticCodes.CSharpTimeout,
                $"C# scene execution exceeded {timeoutSeconds} seconds; the process tree was terminated.");
        }
        Task.WaitAll(standardOutput, standardError);
        cancellationToken.ThrowIfCancellationRequested();
        return new HostProcessResult(process.ExitCode, standardOutput.Result, standardError.Result);
    }

    private static IReadOnlyList<SceneDiagnostic> ReadDiagnostics(string resultPath, HostProcessResult result)
    {
        if (File.Exists(resultPath))
        {
            try
            {
                var hostResult = SceneJsonSerializer.DeserializeExecutionResult(File.ReadAllText(resultPath));
                if (hostResult.Diagnostics.Count > 0) return hostResult.Diagnostics;
            }
            catch (Exception exception) when (exception is IOException or System.Text.Json.JsonException)
            {
                throw Execute(DiagnosticCodes.CSharpExecutionError,
                    $"SceneHost returned an invalid result protocol: {exception.Message}");
            }
        }

        var detail = string.IsNullOrWhiteSpace(result.StandardError) ? result.StandardOutput : result.StandardError;
        return [new SceneDiagnostic(
            DiagnosticCodes.CSharpExecutionError,
            DiagnosticSeverity.Error,
            $"SceneHost exited with {result.ExitCode}. {detail}".Trim(),
            null)];
    }

    private static SceneValidationException Invalid(string message, string file)
    {
        return new SceneValidationException([new SceneDiagnostic(
            DiagnosticCodes.CSharpInputError, DiagnosticSeverity.Error, message, null) { File = file }]);
    }

    private static SceneCSharpExecutionException Execute(string code, string message)
    {
        return new SceneCSharpExecutionException([new SceneDiagnostic(
            code, DiagnosticSeverity.Error, message, null)]);
    }

    private sealed record HostProcessResult(int ExitCode, string StandardOutput, string StandardError);
}

internal sealed class SceneCSharpExecutionException : Exception
{
    internal SceneCSharpExecutionException(IEnumerable<SceneDiagnostic> diagnostics)
        : base("C# scene execution failed.")
    {
        Diagnostics = diagnostics.ToArray();
    }

    internal IReadOnlyList<SceneDiagnostic> Diagnostics { get; }
}