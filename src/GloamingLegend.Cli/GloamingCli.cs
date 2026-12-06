using System.Security.Cryptography;
using GloamingLegend.Gltf;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

public static class GloamingCli
{
    public static int Run(string[] args, TextWriter standardOutput, TextWriter standardError)
    {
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
                "build" => Build(args.Skip(1).ToArray(), standardOutput),
                _ => throw new ArgumentException($"Unknown command '{args[0]}'."),
            };
        }
        catch (SceneValidationException exception)
        {
            WriteDiagnostics(standardError, exception.Diagnostics, false);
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

    private static int Validate(string[] args, TextWriter output)
    {
        string? input = null;
        var format = "text";
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == "--format")
            {
                format = RequireValue(args, ref index, "--format");
                if (format is not "text" and not "json") throw new ArgumentException("--format must be text or json.");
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
            var scene = SceneJsonSerializer.Load(input);
            if (format == "json") output.Write("[]\n");
            else output.WriteLine($"Valid: {Path.GetFullPath(input)} ({scene.Nodes.Count} nodes, {scene.Materials.Count} materials)");
            return 0;
        }
        catch (SceneValidationException exception) when (format == "json")
        {
            output.Write(SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            return 1;
        }
    }

    private static int Build(string[] args, TextWriter output)
    {
        string? input = null;
        string? outputPath = null;
        string? diagnosticsPath = null;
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
            var scene = SceneJsonSerializer.Load(input);
            var bytes = GltfExporter.Export(scene);
            WriteAllBytesAtomically(outputPath, bytes);
            var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
            output.WriteLine($"Built: {Path.GetFullPath(outputPath)}");
            output.WriteLine($"Bytes: {bytes.Length}");
            output.WriteLine($"SHA-256: {hash}");
            return 0;
        }
        catch (SceneValidationException exception) when (diagnosticsPath is not null)
        {
            WriteTextAtomically(diagnosticsPath, SceneJsonSerializer.SerializeDiagnostics(exception.Diagnostics));
            throw;
        }
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }

    private static void WriteDiagnostics(TextWriter output, IEnumerable<SceneDiagnostic> diagnostics, bool json)
    {
        if (json)
        {
            output.Write(SceneJsonSerializer.SerializeDiagnostics(diagnostics));
            return;
        }
        foreach (var diagnostic in diagnostics)
        {
            output.WriteLine($"{diagnostic.Code} {diagnostic.Path}: {diagnostic.Message}");
        }
    }

    private static void WriteAllBytesAtomically(string path, byte[] bytes)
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
        output.WriteLine("GloamingLegend scene pipeline (M1-A)");
        output.WriteLine("  gloaming validate <scene.scene.json> [--format text|json]");
        output.WriteLine("  gloaming build <scene.scene.json> --output <scene.glb> [--diagnostics <diagnostics.json>]");
    }
}