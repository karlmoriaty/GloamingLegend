using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text;
using GloamingLegend.SceneModel;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;
using Microsoft.CodeAnalysis.Text;
using DiagnosticSeverity = GloamingLegend.SceneModel.DiagnosticSeverity;

namespace GloamingLegend.SceneHost;

public sealed class SceneCompilation : IDisposable
{
    private readonly SceneAssemblyLoadContext _context;

    internal SceneCompilation(SceneAssemblyLoadContext context, Assembly assembly, bool cacheHit)
    {
        _context = context;
        Assembly = assembly;
        CacheHit = cacheHit;
    }

    public Assembly Assembly { get; }
    public bool CacheHit { get; }

    public void Dispose() => _context.Unload();
}

public sealed class CSharpSceneCompiler
{
    public SceneCompilation LoadOrCompile(string sourcePath, byte[] sourceBytes, string cacheRoot)
    {
        var designerPath = Path.ChangeExtension(sourcePath, ".designer.cs");
        var designerBytes = File.Exists(designerPath) ? File.ReadAllBytes(designerPath) : null;
        var key = ComputeKey(sourcePath, sourceBytes, designerBytes);
        var directory = Path.Combine(cacheRoot, key);
        Directory.CreateDirectory(directory);
        var assemblyPath = Path.Combine(directory, "scene.dll");
        var pdbPath = Path.Combine(directory, "scene.pdb");

        using var mutex = new Mutex(false, "GloamingLegend.SceneHost." + key);
        var acquired = false;
        try
        {
            try
            {
                acquired = mutex.WaitOne(TimeSpan.FromSeconds(55));
            }
            catch (AbandonedMutexException)
            {
                acquired = true;
            }
            if (!acquired)
            {
                throw new SceneHostException(2, new SceneDiagnostic(
                    DiagnosticCodes.CSharpTimeout, DiagnosticSeverity.Error,
                    "Timed out waiting for the C# compilation cache lock.", null));
            }

            var cached = TryLoad(assemblyPath, pdbPath, cacheHit: true);
            if (cached is not null) return cached;
            Compile(sourcePath, sourceBytes, designerPath, designerBytes, key, assemblyPath, pdbPath);
            return TryLoad(assemblyPath, pdbPath, cacheHit: false)
                ?? throw new InvalidOperationException("A freshly compiled scene could not be loaded.");
        }
        finally
        {
            if (acquired) mutex.ReleaseMutex();
        }
    }

    private static SceneCompilation? TryLoad(string assemblyPath, string pdbPath, bool cacheHit)
    {
        if (!File.Exists(assemblyPath) || !File.Exists(pdbPath))
        {
            DeleteIfExists(assemblyPath);
            DeleteIfExists(pdbPath);
            return null;
        }

        var context = new SceneAssemblyLoadContext();
        try
        {
            return new SceneCompilation(context, context.LoadFromAssemblyPath(assemblyPath), cacheHit);
        }
        catch (Exception exception) when (exception is BadImageFormatException or FileNotFoundException or FileLoadException)
        {
            context.Unload();
            DeleteIfExists(assemblyPath);
            DeleteIfExists(pdbPath);
            return null;
        }
    }

    private static void Compile(string sourcePath, byte[] sourceBytes, string designerPath,
        byte[]? designerBytes, string key, string assemblyPath, string pdbPath)
    {
        var sourceText = SourceText.From(new MemoryStream(sourceBytes), Encoding.UTF8,
            SourceHashAlgorithm.Sha256);
        var trees = new List<SyntaxTree>
        {
            CSharpSyntaxTree.ParseText(sourceText,
                new CSharpParseOptions(LanguageVersion.Latest), path: sourcePath),
        };
        if (designerBytes is not null)
        {
            trees.Add(CSharpSyntaxTree.ParseText(
                SourceText.From(new MemoryStream(designerBytes), Encoding.UTF8, SourceHashAlgorithm.Sha256),
                new CSharpParseOptions(LanguageVersion.Latest),
                path: designerPath));
        }
        var compilation = CSharpCompilation.Create(
            "GloamingLegend.Scene_" + key,
            trees,
            GetReferences(),
            new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                nullableContextOptions: NullableContextOptions.Enable,
                deterministic: true,
                generalDiagnosticOption: ReportDiagnostic.Error));

        var temporaryAssembly = assemblyPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        var temporaryPdb = pdbPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            EmitResult result;
            using (var assemblyStream = new FileStream(temporaryAssembly, FileMode.CreateNew, FileAccess.Write))
            using (var pdbStream = new FileStream(temporaryPdb, FileMode.CreateNew, FileAccess.Write))
            {
                result = compilation.Emit(assemblyStream, pdbStream);
            }

            if (!result.Success)
            {
                throw new SceneValidationException(MapDiagnostics(result.Diagnostics));
            }
            Replace(temporaryAssembly, assemblyPath);
            Replace(temporaryPdb, pdbPath);
        }
        finally
        {
            DeleteIfExists(temporaryAssembly);
            DeleteIfExists(temporaryPdb);
        }
    }

    private static IReadOnlyList<MetadataReference> GetReferences()
    {
        var paths = ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES"))?
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) ?? [];
        paths = paths.Append(typeof(SceneDefinition).Assembly.Location)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(static path => path, StringComparer.Ordinal)
            .ToArray();
        return paths.Select(path => MetadataReference.CreateFromFile(path)).ToArray();
    }

    private static IReadOnlyList<SceneDiagnostic> MapDiagnostics(IEnumerable<Diagnostic> diagnostics)
    {
        return diagnostics
            .Where(static diagnostic => diagnostic.Severity is Microsoft.CodeAnalysis.DiagnosticSeverity.Error
                or Microsoft.CodeAnalysis.DiagnosticSeverity.Warning)
            .Select(diagnostic =>
            {
                var lineSpan = diagnostic.Location.GetLineSpan();
                var file = diagnostic.Location.SourceTree?.FilePath;
                return new SceneDiagnostic(
                    diagnostic.Id,
                    DiagnosticSeverity.Error,
                    diagnostic.GetMessage(CultureInfo.InvariantCulture),
                    null)
                {
                    File = string.IsNullOrEmpty(file) ? null : Path.GetFullPath(file),
                    Line = diagnostic.Location.IsInSource ? lineSpan.StartLinePosition.Line + 1 : null,
                    Column = diagnostic.Location.IsInSource ? lineSpan.StartLinePosition.Character + 1 : null,
                };
            })
            .OrderBy(static diagnostic => diagnostic.File, StringComparer.Ordinal)
            .ThenBy(static diagnostic => diagnostic.Line)
            .ThenBy(static diagnostic => diagnostic.Column)
            .ThenBy(static diagnostic => diagnostic.Code, StringComparer.Ordinal)
            .ThenBy(static diagnostic => diagnostic.Message, StringComparer.Ordinal)
            .ToArray();
    }

    private static string ComputeKey(string sourcePath, byte[] sourceBytes, byte[]? designerBytes)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        AddHashPart(hash, sourceBytes);
        AddHashPart(hash, designerBytes ?? []);
        AddHashPart(hash, Encoding.UTF8.GetBytes(Path.GetFullPath(sourcePath)));
        AddHashPart(hash, File.ReadAllBytes(typeof(SceneDefinition).Assembly.Location));
        AddHashPart(hash, Encoding.UTF8.GetBytes(typeof(CSharpSceneCompiler).Assembly.GetName().Version?.ToString() ?? "0"));
        AddHashPart(hash, Encoding.UTF8.GetBytes(RuntimeInformation.FrameworkDescription + "|" + RuntimeInformation.RuntimeIdentifier));
        return Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
    }

    private static void AddHashPart(IncrementalHash hash, byte[] value)
    {
        hash.AppendData(BitConverter.GetBytes(value.LongLength));
        hash.AppendData(value);
    }

    private static void Replace(string source, string destination)
    {
        if (File.Exists(destination)) File.Replace(source, destination, null);
        else File.Move(source, destination);
    }

    private static void DeleteIfExists(string path)
    {
        if (File.Exists(path)) File.Delete(path);
    }
}

public sealed class SceneAssemblyLoadContext : AssemblyLoadContext
{
    public SceneAssemblyLoadContext() : base(isCollectible: true) { }

    protected override Assembly? Load(AssemblyName assemblyName)
    {
        return assemblyName.Name == typeof(SceneDefinition).Assembly.GetName().Name
            ? typeof(SceneDefinition).Assembly
            : null;
    }
}