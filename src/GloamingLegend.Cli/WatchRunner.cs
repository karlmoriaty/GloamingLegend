using System.Security.Cryptography;
using System.Text;
using GloamingLegend.Assets;
using GloamingLegend.Gltf;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal sealed class WatchOptions
{
    internal required string Input { get; init; }
    internal required string Output { get; init; }
    internal string? ModelOutput { get; init; }
    internal required string CacheDirectory { get; init; }
    internal required int TimeoutSeconds { get; init; }
    internal required int DebounceMilliseconds { get; init; }
}

internal static class WatchRunner
{
    internal static int Run(WatchOptions options, TextWriter output, TextWriter error,
        CancellationToken cancellationToken, Func<string, string, FileSystemWatcher>? watcherFactory = null)
    {
        var inputPath = Path.GetFullPath(options.Input);
        var outputPath = Path.GetFullPath(options.Output);
        var designerPath = Path.ChangeExtension(inputPath, ".designer.cs");
        var assetLibraryRoot = AssetLibrary.FindRoot(Path.GetDirectoryName(inputPath)!);
        var assetResolver = AssetLibrary.CreateResolver(assetLibraryRoot);
        Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);

        using var wake = new AutoResetEvent(false);
        var gate = new object();
        long version = 0;
        var lastEvent = DateTimeOffset.UtcNow;

        void Signal()
        {
            lock (gate)
            {
                version++;
                lastEvent = DateTimeOffset.UtcNow;
            }
            wake.Set();
        }

        bool Matches(string path)
        {
            return Path.GetFullPath(path).Equals(inputPath, StringComparison.OrdinalIgnoreCase);
        }

        using var watcher = watcherFactory?.Invoke(Path.GetDirectoryName(inputPath)!, Path.GetFileName(inputPath))
            ?? new FileSystemWatcher(Path.GetDirectoryName(inputPath)!, Path.GetFileName(inputPath));
        watcher.IncludeSubdirectories = false;
        watcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.CreationTime;
        FileSystemEventHandler changed = (_, eventArgs) =>
        {
            if (Matches(eventArgs.FullPath)) Signal();
        };
        RenamedEventHandler renamed = (_, eventArgs) =>
        {
            if (Matches(eventArgs.FullPath) || Matches(eventArgs.OldFullPath)) Signal();
        };
        ErrorEventHandler watcherError = (_, eventArgs) =>
        {
            GloamingCli.WriteDiagnostics(error, [new SceneDiagnostic(
                DiagnosticCodes.WatchError,
                DiagnosticSeverity.Warning,
                eventArgs.GetException().Message,
                null)]);
            Signal();
        };
        watcher.Changed += changed;
        watcher.Created += changed;
        watcher.Deleted += changed;
        watcher.Renamed += renamed;
        watcher.Error += watcherError;

        using var designerWatcher = new FileSystemWatcher(Path.GetDirectoryName(inputPath)!, "*.designer.cs")
        {
            IncludeSubdirectories = false,
            NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.CreationTime,
        };
        FileSystemEventHandler designerChanged = (_, eventArgs) =>
        {
            if (Path.GetFullPath(eventArgs.FullPath).Equals(designerPath, StringComparison.OrdinalIgnoreCase)) Signal();
        };
        RenamedEventHandler designerRenamed = (_, eventArgs) =>
        {
            if (Path.GetFullPath(eventArgs.FullPath).Equals(designerPath, StringComparison.OrdinalIgnoreCase)
                || Path.GetFullPath(eventArgs.OldFullPath).Equals(designerPath, StringComparison.OrdinalIgnoreCase)) Signal();
        };
        designerWatcher.Changed += designerChanged;
        designerWatcher.Created += designerChanged;
        designerWatcher.Deleted += designerChanged;
        designerWatcher.Renamed += designerRenamed;
        using var cancellationRegistration = cancellationToken.Register(() => wake.Set());

        try
        {
            watcher.EnableRaisingEvents = true;
            designerWatcher.EnableRaisingEvents = true;
            output.WriteLine($"Watching: {inputPath}");
            output.WriteLine($"Output: {outputPath}");

            long completedVersion = -1;
            var hasBuilt = false;
            var buildNumber = 0;
            while (!cancellationToken.IsCancellationRequested)
            {
                long requestedVersion;
                TimeSpan delay;
                lock (gate)
                {
                    requestedVersion = version;
                    delay = hasBuilt
                        ? lastEvent + TimeSpan.FromMilliseconds(options.DebounceMilliseconds) - DateTimeOffset.UtcNow
                        : TimeSpan.Zero;
                    if (requestedVersion == completedVersion) delay = Timeout.InfiniteTimeSpan;
                }

                if (delay > TimeSpan.Zero && delay != Timeout.InfiniteTimeSpan)
                {
                    wake.WaitOne(delay);
                    continue;
                }
                if (delay == Timeout.InfiniteTimeSpan)
                {
                    wake.WaitOne();
                    continue;
                }
                if (cancellationToken.IsCancellationRequested) break;

                var currentBuild = ++buildNumber;
                try
                {
                    var scene = GloamingCli.LoadScene(inputPath, options.CacheDirectory,
                        options.TimeoutSeconds, cancellationToken);
                    var bytes = GltfExporter.Export(scene, Path.GetDirectoryName(inputPath), assetResolver);
                    cancellationToken.ThrowIfCancellationRequested();
                    GloamingCli.WriteAllBytesAtomically(outputPath, bytes);
                    if (options.ModelOutput is not null)
                    {
                        var modelJson = SceneJsonSerializer.Serialize(scene);
                        GloamingCli.WriteAllBytesAtomically(options.ModelOutput, new UTF8Encoding(false).GetBytes(modelJson));
                    }
                    var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                    output.WriteLine($"Build #{currentBuild} succeeded: {bytes.Length} bytes, SHA-256 {hash}");
                }
                catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                {
                    break;
                }
                catch (SceneValidationException exception)
                {
                    WriteBuildFailure(error, currentBuild, exception.Diagnostics);
                }
                catch (SceneCSharpExecutionException exception)
                {
                    WriteBuildFailure(error, currentBuild, exception.Diagnostics);
                }
                catch (FileNotFoundException exception)
                {
                    WriteBuildFailure(error, currentBuild, [new SceneDiagnostic(
                        DiagnosticCodes.CSharpInputError, DiagnosticSeverity.Error, exception.Message, null)
                    {
                        File = inputPath,
                    }]);
                }
                catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
                {
                    WriteBuildFailure(error, currentBuild, [new SceneDiagnostic(
                        DiagnosticCodes.IoError, DiagnosticSeverity.Error, exception.Message, null)]);
                }
                catch (Exception exception)
                {
                    WriteBuildFailure(error, currentBuild, [new SceneDiagnostic(
                        DiagnosticCodes.ExportError, DiagnosticSeverity.Error, exception.ToString(), null)]);
                }
                completedVersion = requestedVersion;
                hasBuilt = true;
            }
            return 0;
        }
        finally
        {
            watcher.EnableRaisingEvents = false;
            designerWatcher.EnableRaisingEvents = false;
            watcher.Changed -= changed;
            watcher.Created -= changed;
            watcher.Deleted -= changed;
            watcher.Renamed -= renamed;
            watcher.Error -= watcherError;
            designerWatcher.Changed -= designerChanged;
            designerWatcher.Created -= designerChanged;
            designerWatcher.Deleted -= designerChanged;
            designerWatcher.Renamed -= designerRenamed;
        }
    }

    private static void WriteBuildFailure(TextWriter error, int buildNumber,
        IEnumerable<SceneDiagnostic> diagnostics)
    {
        error.WriteLine($"Build #{buildNumber} failed; previous GLB is preserved.");
        GloamingCli.WriteDiagnostics(error, diagnostics);
    }
}