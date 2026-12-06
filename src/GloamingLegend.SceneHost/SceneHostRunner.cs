
using System.Text;
using GloamingLegend.SceneModel;

namespace GloamingLegend.SceneHost;

public static class SceneHostRunner
{
    public static int Run(string[] args)
    {
        if (args.Length != 4)
        {
            Console.Error.WriteLine("Usage: SceneHost <scene.cs> <output.json> <result.json> <cache-dir>");
            return 2;
        }

        var resultPath = Path.GetFullPath(args[2]);
        try
        {
            byte[] sourceBytes;
            try
            {
                sourceBytes = File.ReadAllBytes(Path.GetFullPath(args[0]));
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                throw new SceneHostException(1,
                    new SceneDiagnostic(DiagnosticCodes.CSharpInputError, DiagnosticSeverity.Error,
                        exception.Message, null)
                    {
                        File = Path.GetFullPath(args[0]),
                    });
            }

            var compiler = new CSharpSceneCompiler();
            using var compilation = compiler.LoadOrCompile(
                Path.GetFullPath(args[0]), sourceBytes, Path.GetFullPath(args[3]));
            var definition = CreateEntry(compilation);
            SceneDocument scene = definition.Scene()
                ?? throw new SceneValidationException([Entry("SceneDefinition.Scene() returned null.")]);
            SceneJsonSerializer.Save(scene, Path.GetFullPath(args[1]));
            WriteResult(resultPath, new SceneExecutionResult
            {
                CacheHit = compilation.CacheHit,
                Diagnostics = [],
            });
            return 0;
        }
        catch (SceneValidationException exception)
        {
            WriteResult(resultPath, new SceneExecutionResult { CacheHit = false, Diagnostics = exception.Diagnostics });
            return 1;
        }
        catch (SceneHostException exception)
        {
            WriteResult(resultPath, new SceneExecutionResult { CacheHit = false, Diagnostics = exception.Diagnostics });
            return exception.ExitCode;
        }
        catch (Exception exception)
        {
            WriteResult(resultPath, new SceneExecutionResult
            {
                CacheHit = false,
                Diagnostics = [new SceneDiagnostic(
                    DiagnosticCodes.CSharpExecutionError,
                    DiagnosticSeverity.Error,
                    exception.ToString(),
                    null)],
            });
            return 2;
        }
    }

    private static SceneDefinition CreateEntry(SceneCompilation compilation)
    {
        var candidates = compilation.Assembly.GetTypes()
            .Where(type => type.IsPublic && !type.IsAbstract && typeof(SceneDefinition).IsAssignableFrom(type))
            .OrderBy(static type => type.FullName, StringComparer.Ordinal)
            .ToArray();
        if (candidates.Length != 1)
        {
            throw new SceneValidationException([Entry(
                $"Expected exactly one public concrete SceneDefinition; found {candidates.Length}.")]);
        }
        if (candidates[0].GetConstructor(Type.EmptyTypes) is null)
        {
            throw new SceneValidationException([Entry(
                $"SceneDefinition '{candidates[0].FullName}' requires a public parameterless constructor.")]);
        }
        return (SceneDefinition)Activator.CreateInstance(candidates[0])!;
    }

    private static SceneDiagnostic Entry(string message)
    {
        return new SceneDiagnostic(DiagnosticCodes.CSharpEntryError, DiagnosticSeverity.Error, message, null);
    }

    private static void WriteResult(string path, SceneExecutionResult result)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, SceneJsonSerializer.SerializeExecutionResult(result), new UTF8Encoding(false));
    }


}