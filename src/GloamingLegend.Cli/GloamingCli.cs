using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using GloamingLegend.Budget;
using GloamingLegend.Assets;
using GloamingLegend.Designer;
using GloamingLegend.Gltf;
using GloamingLegend.Safety;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

public static class GloamingCli
{
    private const string Version = "0.5.0";
    private const string Attribution = "karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty";

    public static int Run(string[] args, TextWriter standardOutput, TextWriter standardError)
    {
        if (args.Length == 1 && args[0] is "--version" or "-v")
        {
            WriteVersion(standardOutput);
            return 0;
        }
        if (args.Length == 1 && args[0] is "--help" or "-h")
        {
            WriteHelp(standardOutput);
            return 0;
        }
        if (args.Length == 0)
        {
            WriteHelp(standardError);
            return 2;
        }

        try
        {
            return args[0] switch
            {
                "validate" => Validate(args.Skip(1).ToArray(), standardOutput),
                "inspect" => Inspect(args.Skip(1).ToArray(), standardOutput),
                "build" => Build(args.Skip(1).ToArray(), standardOutput),
                "watch" => Watch(args.Skip(1).ToArray(), standardOutput, standardError),
                "designer" => Designer(args.Skip(1).ToArray(), standardOutput),
                "asset" => AssetsCli.Run(args.Skip(1).ToArray(), standardOutput),
                "blender" => BlenderCli.Run(args.Skip(1).ToArray(), standardOutput),
                "lighting" => Lighting(args.Skip(1).ToArray(), standardOutput),
                "template" => TemplateCli.Run(args.Skip(1).ToArray(), standardOutput),
                "lint" => Lint(args.Skip(1).ToArray(), standardOutput),
                "migrate" => MigrateCli.Run(args.Skip(1).ToArray(), standardOutput),
                "edit" => EditCli.Run(args.Skip(1).ToArray(), standardOutput),
                "snapshot" or "audit" or "guard" => SafetyCli.Run(args, standardOutput),
                "budget" => BudgetCli.Run(args.Skip(1).ToArray(), standardOutput, standardError),
                "integrations" => IntegrationsCli.Run(args.Skip(1).ToArray(), standardOutput, standardError),
                "physics" => PhysicsCli.Run(args.Skip(1).ToArray(), standardOutput, standardError),
                _ => throw new ArgumentException($"Unknown command '{args[0]}'."),
            };
        }
        catch (SceneValidationException exception)
        {
            WriteDiagnostics(standardError, exception.Diagnostics);
            return 1;
        }
        catch (SceneCSharpExecutionException exception)
        {
            WriteDiagnostics(standardError, exception.Diagnostics);
            return 2;
        }
        catch (DesignerWriteException exception)
        {
            standardError.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }
        catch (AssetException exception)
        {
            standardError.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }
        catch (SnapshotException exception)
        {
            standardError.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }
        catch (ArtifactGuardException exception)
        {
            standardError.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }
        catch (InvalidOperationException exception)
        {
            standardError.WriteLine(exception.Message);
            return 1;
        }
        catch (ArgumentException exception)
        {
            standardError.WriteLine($"GL2000: {exception.Message}");
            WriteHelp(standardError);
            return 2;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or NotSupportedException)
        {
            standardError.WriteLine($"GL2001: {exception.Message}");
            return 2;
        }
        catch (Exception exception)
        {
            standardError.WriteLine($"GL2002: {exception.GetType().Name}: {exception.Message}");
            return 2;
        }
    }

    private static int Watch(string[] args, TextWriter output, TextWriter error)
    {
        string? input = null;
        string? outputPath = null;
        string? modelOutputPath = null;
        var cacheDirectory = DefaultCacheDirectory();
        var timeoutSeconds = 60;
        var debounceMilliseconds = 500;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output" or "-o":
                    outputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--model-output":
                    modelOutputPath = RequireValue(args, ref index, "--model-output");
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, args[index]);
                    break;
                case "--scene-timeout":
                    timeoutSeconds = ParseTimeout(RequireValue(args, ref index, "--scene-timeout"));
                    break;
                case "--debounce-ms":
                    debounceMilliseconds = ParseDebounce(RequireValue(args, ref index, "--debounce-ms"));
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("watch accepts exactly one scene file.");
                    input = args[index];
                    break;
            }
        }
        if (input is null || outputPath is null)
        {
            throw new ArgumentException("watch requires a scene file and --output.");
        }
        if (!Path.GetExtension(outputPath).Equals(".glb", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Watch output must use the .glb extension.");
        }
        if (Path.GetFullPath(input).Equals(Path.GetFullPath(outputPath), StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Input and output paths must be different.");
        }
        if (modelOutputPath is not null)
        {
            if (!Path.GetExtension(modelOutputPath).Equals(".json", StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("Watch model output must use the .json extension.");
            }
            if (Path.GetFullPath(input).Equals(Path.GetFullPath(modelOutputPath), StringComparison.OrdinalIgnoreCase)
                || Path.GetFullPath(outputPath).Equals(Path.GetFullPath(modelOutputPath), StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("Watch model output must differ from input and GLB output.");
            }
        }
        var extension = Path.GetExtension(input);
        if (!extension.Equals(".json", StringComparison.OrdinalIgnoreCase)
            && !extension.Equals(".cs", StringComparison.OrdinalIgnoreCase))
        {
            throw new SceneValidationException([new SceneDiagnostic(
                DiagnosticCodes.CSharpInputError, DiagnosticSeverity.Error,
                $"Unsupported scene extension '{extension}'; expected .json or .cs.", null)]);
        }
        if (!File.Exists(input))
        {
            throw new SceneValidationException([new SceneDiagnostic(
                DiagnosticCodes.CSharpInputError, DiagnosticSeverity.Error,
                $"Scene file '{Path.GetFullPath(input)}' was not found.", null)
            {
                File = Path.GetFullPath(input),
            }]);
        }

        using var cancellation = new CancellationTokenSource();
        using var consoleCancellation = ConsoleCancellation.Register(cancellation);
        return WatchRunner.Run(new WatchOptions
        {
            Input = input,
            Output = outputPath,
            ModelOutput = modelOutputPath,
            CacheDirectory = cacheDirectory,
            TimeoutSeconds = timeoutSeconds,
            DebounceMilliseconds = debounceMilliseconds,
        }, output, error, cancellation.Token);
    }

    private static int Designer(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("designer requires a subcommand: write|ids.");
        return args[0] switch
        {
            "write" => DesignerWrite(args.Skip(1).ToArray(), output),
            "ids" => DesignerIds(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown designer command '{args[0]}'."),
        };
    }

    private static int DesignerIds(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? inputPath = null;
        string? outputPath = null;
        var cacheDirectory = DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--input" or "-i":
                    inputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--output" or "-o":
                    outputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, "--cache-dir");
                    break;
                case "--scene-timeout":
                    timeoutSeconds = ParseTimeout(RequireValue(args, ref index, "--scene-timeout"));
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (scenePath is not null) throw new ArgumentException("designer ids accepts exactly one scene file.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("designer ids requires a .cs scene file.");
        if (!Path.GetExtension(scenePath).Equals(".cs", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("designer ids requires a .cs scene file.");
        }
        var document = inputPath is not null
            ? SceneJsonSerializer.Load(inputPath)
            : LoadScene(scenePath, cacheDirectory, timeoutSeconds);
        var provenance = DesignerFileInspector.Inspect(scenePath, document);
        var json = FormatProvenance(provenance);
        if (outputPath is null) output.WriteLine(json);
        else
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputPath))!);
            File.WriteAllText(outputPath, json + "\n", new UTF8Encoding(false));
            output.WriteLine($"Written: {Path.GetFullPath(outputPath)}");
        }
        return 0;
    }

    private static string FormatProvenance(DesignerProvenance provenance)
    {
        static string Quote(string value) => "\"" + value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal) + "\"";
        var designer = string.Join(", ", provenance.DesignerNodeIds.Order(StringComparer.Ordinal).Select(Quote));
        var opaque = string.Join(", ", provenance.OpaqueNodeIds.Order(StringComparer.Ordinal).Select(Quote));
        return $"{{\n  \"designerNodeIds\": [{designer}],\n  \"opaqueNodeIds\": [{opaque}]\n}}";
    }

    private static int DesignerWrite(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? inputPath = null;
        string? snapshotDirectory = null;
        var allowCreate = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--input" or "-i":
                    inputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--snapshot-dir":
                    snapshotDirectory = RequireValue(args, ref index, "--snapshot-dir");
                    break;
                case "--create":
                    allowCreate = true;
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (scenePath is not null) throw new ArgumentException("designer write accepts exactly one scene file.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null || inputPath is null)
        {
            throw new ArgumentException("designer write requires a scene file and --input <model.json>.");
        }
        if (!Path.GetExtension(scenePath).Equals(".cs", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("designer write requires a .cs scene file.");
        }
        var document = SceneJsonSerializer.Load(inputPath);
        var result = DesignerWriter.Write(scenePath, document, new DesignerWriterOptions
        {
            SnapshotDirectory = snapshotDirectory,
            AllowCreate = allowCreate,
        });
        output.WriteLine($"Written: {result.FilePath}");
        output.WriteLine($"Hash: {result.Hash}");
        output.WriteLine($"Nodes: {result.NodeCount}");
        output.WriteLine($"Materials: {result.MaterialCount}");
        if (result.SnapshotPath is not null) output.WriteLine($"Snapshot: {result.SnapshotPath}");
        return 0;
    }

    private static int Inspect(string[] args, TextWriter output)
    {        string? input = null;
        string? outputPath = null;
        var cacheDirectory = DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output" or "-o":
                    outputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, "--cache-dir");
                    break;
                case "--scene-timeout":
                    timeoutSeconds = ParseTimeout(RequireValue(args, ref index, "--scene-timeout"));
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("inspect accepts exactly one scene file.");
                    input = args[index];
                    break;
            }
        }
        if (input is null || outputPath is null)
        {
            throw new ArgumentException("inspect requires a scene file and --output.");
        }
        if (!Path.GetExtension(outputPath).Equals(".json", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Inspect output must use the .json extension.");
        }
        if (Path.GetFullPath(input).Equals(Path.GetFullPath(outputPath), StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Input and output paths must be different.");
        }

        var scene = LoadScene(input, cacheDirectory, timeoutSeconds);
        var json = SceneJsonSerializer.Serialize(scene);
        var bytes = new UTF8Encoding(false).GetBytes(json);
        WriteAllBytesAtomically(outputPath, bytes);
        var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        output.WriteLine($"Inspected: {Path.GetFullPath(outputPath)}");
        output.WriteLine($"Nodes: {scene.Nodes.Count}");
        output.WriteLine($"Materials: {scene.Materials.Count}");
        output.WriteLine($"SHA-256: {hash}");
        return 0;
    }

    private static int Validate(string[] args, TextWriter output)
    {
        string? input = null;
        var format = "text";
        var cacheDirectory = DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--format")
            {
                format = RequireValue(args, ref index, "--format");
                if (format is not "text" and not "json") throw new ArgumentException("--format must be text or json.");
            }
            else if (args[index] == "--cache-dir")
            {
                cacheDirectory = RequireValue(args, ref index, "--cache-dir");
            }
            else if (args[index] == "--scene-timeout")
            {
                timeoutSeconds = ParseTimeout(RequireValue(args, ref index, "--scene-timeout"));
            }
            else if (args[index].StartsWith("-", StringComparison.Ordinal))
            {
                throw new ArgumentException($"Unknown option '{args[index]}'.");
            }
            else if (input is null)
            {
                input = args[index];
            }
            else
            {
                throw new ArgumentException("validate accepts exactly one scene file.");
            }
        }
        if (input is null) throw new ArgumentException("validate requires a scene file.");

        try
        {
            var scene = LoadScene(input, cacheDirectory, timeoutSeconds);
            var warnings = CollectExportWarnings(input, scene);
            if (format == "json")
            {
                output.Write(warnings.Count == 0 ? "[]\n" : SceneJsonSerializer.SerializeDiagnostics(warnings));
            }
            else
            {
                WriteDiagnostics(output, warnings);
                output.WriteLine($"Valid: {Path.GetFullPath(input)} ({scene.Nodes.Count} nodes, {scene.Materials.Count} materials)");
            }
            return 0;
        }
        catch (SceneValidationException exception) when (format == "json")
        {
            output.Write(SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            return 1;
        }
        catch (SceneCSharpExecutionException exception) when (format == "json")
        {
            output.Write(SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            return 2;
        }
    }

    private static int Lighting(string[] args, TextWriter output)
    {
        if (args.Length == 0 || args[0] != "preset")
        {
            throw new ArgumentException("lighting requires preset.");
        }
        string? scenePath = null;
        string? preset = null;
        string? outputPath = null;
        string? cacheDirectory = null;
        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--preset":
                    if (++index >= args.Length) throw new ArgumentException("--preset requires a value.");
                    preset = args[index];
                    break;
                case "--output":
                    if (++index >= args.Length) throw new ArgumentException("--output requires a value.");
                    outputPath = args[index];
                    break;
                case "--cache-dir":
                    if (++index >= args.Length) throw new ArgumentException("--cache-dir requires a value.");
                    cacheDirectory = args[index];
                    break;
                default:
                    if (scenePath is not null) throw new ArgumentException("lighting preset accepts exactly one scene path.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null || preset is null || outputPath is null)
        {
            throw new ArgumentException(
                "lighting preset requires <scene.json|scene.cs> --preset <studio|sunset|night> --output <glb>.");
        }
        var scene = LoadScene(scenePath, cacheDirectory ?? "cache", 30);
        LightingPresets.Apply(scene, preset);
        var sourceDirectory = Path.GetDirectoryName(Path.GetFullPath(scenePath));
        var assetLibraryRoot = AssetLibrary.FindRoot(sourceDirectory!);
        var bytes = GltfExporter.Export(scene, sourceDirectory, AssetLibrary.CreateResolver(assetLibraryRoot));
        WriteAllBytesAtomically(outputPath, bytes);
        output.WriteLine($"Preset: {preset}");
        output.WriteLine($"Bytes: {bytes.Length}");
        output.WriteLine($"SHA-256: {Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()}");
        return 0;
    }

    private static int Lint(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? cacheDirectory = null;
        string? budgetPath = null;
        var json = false;
        var strict = false;
        var timeoutSeconds = 30;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--json":
                    json = true;
                    break;
                case "--strict":
                    strict = true;
                    break;
                case "--budget":
                    if (++index >= args.Length) throw new ArgumentException("--budget requires a value.");
                    budgetPath = args[index];
                    break;
                case "--cache-dir":
                    if (++index >= args.Length) throw new ArgumentException("--cache-dir requires a value.");
                    cacheDirectory = args[index];
                    break;
                case "--scene-timeout":
                    if (++index >= args.Length
                        || !int.TryParse(args[index], NumberStyles.None, CultureInfo.InvariantCulture, out timeoutSeconds)
                        || timeoutSeconds <= 0)
                    {
                        throw new ArgumentException("--scene-timeout requires a positive integer.");
                    }
                    break;
                default:
                    if (scenePath is not null) throw new ArgumentException("lint accepts exactly one scene path.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("lint requires a scene path.");

        var scene = LoadScene(scenePath, cacheDirectory ?? "cache", timeoutSeconds);
        var diagnostics = LintRules.Analyze(scene).ToList();
        if (budgetPath is not null)
        {
            var report = GlbBudgetAnalyzer.Analyze(File.ReadAllBytes(budgetPath), new BudgetThresholds(),
                sourceName: budgetPath);
            foreach (var warning in report.Warnings)
            {
                diagnostics.Add(new SceneDiagnostic("GL9005", DiagnosticSeverity.Warning,
                    $"{warning.Code}: {warning.Message}", "budget"));
            }
        }
        if (json)
        {
            output.Write(SceneJsonSerializer.SerializeDiagnostics(diagnostics));
        }
        else
        {
            WriteDiagnostics(output, diagnostics);
        }
        var errors = diagnostics.Count(item => item.Severity == DiagnosticSeverity.Error);
        var warnings = diagnostics.Count(item => item.Severity == DiagnosticSeverity.Warning);
        if (!json) output.WriteLine($"Lint: {errors} errors, {warnings} warnings");
        return errors > 0 || (strict && warnings > 0) ? 1 : 0;
    }

    private static int Build(string[] args, TextWriter output)
    {
        string? input = null;
        string? outputPath = null;
        string? diagnosticsPath = null;
        var cacheDirectory = DefaultCacheDirectory();
        var timeoutSeconds = 60;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output" or "-o":
                    outputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--diagnostics":
                    diagnosticsPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, args[index]);
                    break;
                case "--scene-timeout":
                    timeoutSeconds = ParseTimeout(RequireValue(args, ref index, "--scene-timeout"));
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("build accepts exactly one scene file.");
                    input = args[index];
                    break;
            }
        }
        if (input is null || outputPath is null) throw new ArgumentException("build requires a scene file and --output.");
        if (!Path.GetExtension(outputPath).Equals(".glb", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Build output must use the .glb extension.");
        }
        if (Path.GetFullPath(input).Equals(Path.GetFullPath(outputPath), StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Input and output paths must be different.");
        }

        try
        {
            var scene = LoadScene(input, cacheDirectory, timeoutSeconds);
            var sourceDirectory = Path.GetDirectoryName(Path.GetFullPath(input));
            var assetLibraryRoot = AssetLibrary.FindRoot(sourceDirectory!);
            var export = GltfExporter.ExportWithDiagnostics(scene, sourceDirectory, AssetLibrary.CreateResolver(assetLibraryRoot));
            var bytes = export.Glb;
            WriteAllBytesAtomically(outputPath, bytes);
            var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
            output.WriteLine($"Built: {Path.GetFullPath(outputPath)}");
            output.WriteLine($"Bytes: {bytes.Length}");
            output.WriteLine($"SHA-256: {hash}");
            WriteDiagnostics(output, export.Warnings);
            return 0;
        }
        catch (SceneValidationException exception) when (diagnosticsPath is not null)
        {
            WriteTextAtomically(diagnosticsPath, SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            throw;
        }
        catch (SceneCSharpExecutionException exception) when (diagnosticsPath is not null)
        {
            WriteTextAtomically(diagnosticsPath, SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            throw;
        }
    }

    internal static SceneDocument LoadScene(string input, string cacheDirectory, int timeoutSeconds,
        CancellationToken cancellationToken = default)
    {
        var extension = Path.GetExtension(input);
        if (extension.Equals(".json", StringComparison.OrdinalIgnoreCase)) return SceneJsonSerializer.Load(input);
        if (extension.Equals(".cs", StringComparison.OrdinalIgnoreCase))
        {
            return SceneCSharpLoader.Load(input, cacheDirectory, timeoutSeconds, cancellationToken);
        }
        throw new SceneValidationException([new SceneDiagnostic(
            DiagnosticCodes.CSharpInputError,
            DiagnosticSeverity.Error,
            $"Unsupported scene extension '{extension}'; expected .json or .cs.",
            null)]);
    }

    internal static string DefaultCacheDirectory()
    {
        return Environment.GetEnvironmentVariable("GLOAMING_CACHE_DIR") ?? "cache/scene-csharp";
    }

    private static int ParseTimeout(string value)
    {
        if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var seconds)
            || seconds is < 1 or > 600)
        {
            throw new ArgumentException("--scene-timeout must be an integer between 1 and 600.");
        }
        return seconds;
    }

    private static int ParseDebounce(string value)
    {
        if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var milliseconds)
            || milliseconds is < 50 or > 10000)
        {
            throw new ArgumentException("--debounce-ms must be an integer between 50 and 10000.");
        }
        return milliseconds;
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }

    private static IReadOnlyList<SceneDiagnostic> CollectExportWarnings(string input, SceneDocument scene)
    {
        try
        {
            var sourceDirectory = Path.GetDirectoryName(Path.GetFullPath(input));
            var libraryRoot = AssetLibrary.FindRoot(sourceDirectory!);
            return GltfExporter.ExportWithDiagnostics(scene, sourceDirectory, AssetLibrary.CreateResolver(libraryRoot)).Warnings;
        }
        catch (SceneValidationException)
        {
            return [];
        }
        catch (SceneCSharpExecutionException)
        {
            return [];
        }
        catch (IOException)
        {
            return [];
        }
        catch (InvalidOperationException)
        {
            return [];
        }
    }

    internal static void WriteDiagnostics(TextWriter output, IEnumerable<SceneDiagnostic> diagnostics)
    {
        foreach (var diagnostic in diagnostics)
        {
            if (diagnostic.File is not null)
            {
                output.WriteLine($"{diagnostic.File}({diagnostic.Line ?? 0},{diagnostic.Column ?? 0}): "
                    + $"{diagnostic.Code} {diagnostic.Message}");
            }
            else
            {
                output.WriteLine($"{diagnostic.Code} {diagnostic.Path}: {diagnostic.Message}");
            }
        }
    }

    internal static void WriteAllBytesAtomically(string path, byte[] bytes)
    {
        WriteAtomically(path, temporary => File.WriteAllBytes(temporary, bytes));
    }

    private static void WriteTextAtomically(string path, string value)
    {
        WriteAtomically(path, temporary => File.WriteAllText(temporary, value));
    }

    private static void WriteAtomically(string path, Action<string> write)
    {
        var fullPath = Path.GetFullPath(path);
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        var temporary = fullPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            write(temporary);
            if (File.Exists(fullPath)) File.Replace(temporary, fullPath, null);
            else File.Move(temporary, fullPath);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static void WriteHelp(TextWriter output)
    {
        output.WriteLine($"GloamingLegend scene pipeline · gloaming {Version}");
        output.WriteLine("  gloaming validate <scene.json|scene.cs> [--format text|json] [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming inspect <scene.json|scene.cs> --output <model.json> [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming build <scene.json|scene.cs> --output <scene.glb>");
        output.WriteLine("      [--diagnostics <file>] [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming watch <scene.json|scene.cs> --output <scene.glb>");
        output.WriteLine("      [--model-output <model.json>] [--cache-dir <path>] [--scene-timeout <seconds>] [--debounce-ms <50-10000>]");
        output.WriteLine("  gloaming designer write <scene.cs> --input <model.json> [--snapshot-dir <path>] [--create]");
        output.WriteLine("  gloaming asset import|import-splat|list|verify|optimize|textures|variant <files...|scene.cs|assetId> [--library <path>] [--profile <web>] [--ktx2]");
        output.WriteLine("      [--texture-max <px>] [--texture-format <jpeg|png|webp|avif>] [--max-size <px>] [--json] [--file <glb>]");
        output.WriteLine("  gloaming blender probe [--json] | install --version <x.y[.z]> [--home <dir>] [--sha256 <hex>] [--json] | run <job.json> [--result <file>] [--log <file>] [--timeout <1-3600>]");
        output.WriteLine("      | batch <batch.json> [--cache-dir <dir>] [--jobs <1-4>] [--report <file>] [--timeout <1-3600>]");
        output.WriteLine("  gloaming lighting preset <scene.json|scene.cs> --preset <studio|sunset|night> --output <scene.glb> [--cache-dir <path>]");
        output.WriteLine("  gloaming template list [--json] | template new <id> --output <scene.json> [--force]");
        output.WriteLine("  gloaming lint <scene.json|scene.cs> [--json] [--strict] [--budget <glb>] [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming migrate <scene.json> [--output <path>|--in-place] [--backup <path>] [--json] [--force] [--force-backup]");
        output.WriteLine("  gloaming edit <scene.json> --ops <operations.json> --expected-sha256 <sha256>");
        output.WriteLine("      [--dry-run] [--json] [--snapshot-dir <path>]");
        output.WriteLine("  gloaming designer ids <scene.cs> [--input <model.json>] [--output <ids.json>] [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming snapshot list|create|restore <scene.cs> [--root <path>] [--reason <manual|before-ai-write|before-restore|before-write>] [--snapshot <id>]");
        output.WriteLine("  gloaming audit append|list [--task <id>] [--file <path>] [--before-hash <sha>] [--after-hash <sha>] [--limit <n>]");
        output.WriteLine("  gloaming guard verify|rebuild-check <scene.cs|artifact> [--expected <sha>] [--expected-glb <sha>] [--cache-dir <path>] [--scene-timeout <seconds>]");
        output.WriteLine("  gloaming budget <scene.glb> --output <budget.json> [--runtime-stats <stats.json>] [--profile interactive|low|cinematic]");
        output.WriteLine("  gloaming integrations list|show <id>|verify [--json] [--catalog <path>]");
        output.WriteLine("  gloaming physics simulate <replay.json> [--json] [--output <result.json>]");
        output.WriteLine("  gloaming physics scene <scene.json> [--json] [--emit-replay <replay.json>] [--steps <n>]");
        output.WriteLine("      [--max-draw-calls 150] [--max-triangles 500000] [--max-texture-mib 128] [--max-first-frame-ms 3000]");
        output.WriteLine($"  gloaming --version");
        output.WriteLine(Attribution);
    }

    private static void WriteVersion(TextWriter output)
    {
        output.WriteLine($"gloaming {Version}");
        output.WriteLine(Attribution);
    }
}