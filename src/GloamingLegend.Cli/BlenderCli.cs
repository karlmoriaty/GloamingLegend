// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text.Json.Nodes;
using GloamingLegend.Blender;

namespace GloamingLegend.Cli;

internal static class BlenderCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("blender requires probe|run.");
        return args[0] switch
        {
            "probe" => Probe(args.Skip(1).ToArray(), output),
            "run" => RunJob(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown blender command '{args[0]}'."),
        };
    }

    private static int Probe(string[] args, TextWriter output)
    {
        var json = args.Contains("--json");
        var path = BlenderLocator.Find();
        if (path is null)
        {
            output.WriteLine("BL7003 Blender was not found. Set GLOAMING_BLENDER or install Blender 4.x.");
            return 2;
        }
        var version = BlenderLocator.ReadVersion(path);
        if (!BlenderLocator.IsSupported(version))
        {
            output.WriteLine($"BL7003 Unsupported Blender version '{version ?? "unknown"}' (minimum 4.0).");
            return 2;
        }
        if (json)
        {
            var payload = new JsonObject { ["path"] = path, ["version"] = version };
            output.Write(payload.ToJsonString() + "\n");
        }
        else
        {
            output.WriteLine($"Blender: {version}");
            output.WriteLine($"Path: {path}");
        }
        return 0;
    }

    private static int RunJob(string[] args, TextWriter output)
    {
        string? jobPath = null;
        string? resultPath = null;
        string? logPath = null;
        var timeoutSeconds = 600;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--result":
                    resultPath = RequireValue(args, ref index, "--result");
                    break;
                case "--log":
                    logPath = RequireValue(args, ref index, "--log");
                    break;
                case "--timeout":
                    if (!int.TryParse(RequireValue(args, ref index, "--timeout"), NumberStyles.None,
                            CultureInfo.InvariantCulture, out timeoutSeconds) || timeoutSeconds is < 1 or > 3600)
                    {
                        throw new ArgumentException("--timeout must be an integer between 1 and 3600.");
                    }
                    break;
                default:
                    if (jobPath is not null) throw new ArgumentException("blender run accepts exactly one job file.");
                    jobPath = args[index];
                    break;
            }
        }
        if (jobPath is null) throw new ArgumentException("blender run requires a job JSON file.");

        var blenderPath = BlenderLocator.Find();
        if (blenderPath is null)
        {
            output.WriteLine("BL7003 Blender was not found. Set GLOAMING_BLENDER or install Blender 4.x.");
            return 2;
        }
        var version = BlenderLocator.ReadVersion(blenderPath);
        if (!BlenderLocator.IsSupported(version))
        {
            output.WriteLine($"BL7003 Unsupported Blender version '{version ?? "unknown"}' (minimum 4.0).");
            return 2;
        }
        var worker = BlenderLocator.FindWorker(Environment.CurrentDirectory)
            ?? BlenderLocator.FindWorker(AppContext.BaseDirectory);
        if (worker is null)
        {
            output.WriteLine("BL7006 tools/blender-worker.py was not found.");
            return 2;
        }

        try
        {
            var outcome = new BlenderRunner().Run(blenderPath, worker, jobPath, resultPath, logPath, timeoutSeconds);
            output.WriteLine($"Status: {outcome.Result.Status}");
            output.WriteLine($"Result: {outcome.ResultPath}");
            output.WriteLine($"Log: {outcome.LogPath}");
            if (outcome.Result.Error is { } error) output.WriteLine($"{error.Code} {error.Message}");
            return string.Equals(outcome.Result.Status, "ok", StringComparison.Ordinal) ? 0 : 1;
        }
        catch (BlenderJobException exception)
        {
            output.WriteLine($"{exception.Code} {exception.Message}");
            return 1;
        }
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }
}