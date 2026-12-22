// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using GloamingLegend.Physics;

namespace GloamingLegend.Cli;

internal static class PhysicsCli
{
    internal static int Run(string[] args, TextWriter output, TextWriter error)
    {
        var command = args.Length == 0 ? "help" : args[0];
        if (command is "help" or "--help" or "-h")
        {
            WriteHelp(output);
            return 0;
        }
        if (command != "simulate")
        {
            throw new ArgumentException($"Unknown physics command '{command}'; expected simulate.");
        }
        string? input = null;
        string? outputPath = null;
        var json = false;
        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--json":
                    json = true;
                    break;
                case "--input" or "-i":
                    if (++index >= args.Length) throw new ArgumentException("--input requires a value.");
                    input = args[index];
                    break;
                case "--output" or "-o":
                    if (++index >= args.Length) throw new ArgumentException("--output requires a value.");
                    outputPath = args[index];
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("physics simulate accepts a single replay path.");
                    input = args[index];
                    break;
            }
        }
        if (input is null)
        {
            throw new ArgumentException("physics simulate requires a replay JSON path.");
        }
        var fullInput = Path.GetFullPath(input);
        if (!File.Exists(fullInput))
        {
            throw new FileNotFoundException($"Replay file '{input}' was not found.", fullInput);
        }
        ReplayDefinition definition;
        ReplayResult result;
        try
        {
            definition = ReplayJson.Parse(File.ReadAllText(fullInput, Encoding.UTF8));
            result = ReplayRunner.RunVerified(definition);
        }
        catch (PhysicsException exception)
        {
            error.WriteLine(string.Create(CultureInfo.InvariantCulture, $"{exception.Code}: {exception.Message}"));
            return 1;
        }
        var payload = ReplayJson.WriteResult(result);
        if (outputPath is not null)
        {
            var fullOutput = Path.GetFullPath(outputPath);
            var directory = Path.GetDirectoryName(fullOutput);
            if (!string.IsNullOrEmpty(directory))
            {
                Directory.CreateDirectory(directory);
            }
            File.WriteAllText(fullOutput, payload + "\n", new UTF8Encoding(false));
        }
        if (json)
        {
            output.WriteLine(payload);
        }
        else
        {
            output.WriteLine(string.Create(
                CultureInfo.InvariantCulture,
                $"physics replay: ok deterministic={result.Deterministic.ToString().ToLowerInvariant()} steps={result.Steps} bodies={result.FinalBodies.Count} commands={result.CommandsApplied} stateHash={result.StateHash}"));
        }
        return 0;
    }

    private static void WriteHelp(TextWriter output)
    {
        output.WriteLine("Physics replay (M13):");
        output.WriteLine("  gloaming physics simulate <replay.json> [--json] [--output <result.json>]");
        output.WriteLine("  Runs the fixed-step Jolt replay twice and reports whether both runs produced the same SHA-256 state hash.");
    }
}
