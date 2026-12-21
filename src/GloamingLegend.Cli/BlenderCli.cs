// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using GloamingLegend.Blender;

namespace GloamingLegend.Cli;

internal static class BlenderCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("blender requires probe|install|run|batch.");
        return args[0] switch
        {
            "probe" => Probe(args.Skip(1).ToArray(), output),
            "install" => Install(args.Skip(1).ToArray(), output),
            "run" => RunJob(args.Skip(1).ToArray(), output),
            "batch" => Batch(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown blender command '{args[0]}'."),
        };
    }

    private static int Install(string[] args, TextWriter output)
    {
        string? version = null;
        string? home = null;
        string? sha256 = null;
        var json = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--version":
                    version = RequireValue(args, ref index, "--version");
                    break;
                case "--home":
                    home = RequireValue(args, ref index, "--home");
                    break;
                case "--sha256":
                    sha256 = RequireValue(args, ref index, "--sha256");
                    break;
                case "--json":
                    json = true;
                    break;
                default:
                    throw new ArgumentException($"Unknown blender install option '{args[index]}'.");
            }
        }
        if (string.IsNullOrWhiteSpace(version))
        {
            throw new ArgumentException("blender install requires --version <major>.<minor>[.<patch>].");
        }
        var plan = BlenderManagedInstaller.Plan(version, home, sha256);
        string executable;
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(30) };
            executable = BlenderManagedInstaller.InstallAsync(plan, async (url, token) =>
            {
                using var response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, token);
                response.EnsureSuccessStatusCode();
                var memory = new MemoryStream();
                await response.Content.CopyToAsync(memory, token);
                memory.Position = 0;
                return memory;
            }).GetAwaiter().GetResult();
        }
        catch (BlenderInstallException exception)
        {
            output.WriteLine($"{exception.Code} {exception.Message}");
            return 1;
        }
        catch (HttpRequestException exception)
        {
            output.WriteLine($"BL7010 Blender download failed: {exception.Message}");
            return 2;
        }
        if (json)
        {
            var payload = new JsonObject
            {
                ["path"] = executable,
                ["version"] = plan.Version,
                ["source"] = plan.Url,
                ["home"] = BlenderLocator.ManagedRoot(home),
            };
            output.Write(payload.ToJsonString() + "\n");
        }
        else
        {
            output.WriteLine($"Installed: {executable}");
            output.WriteLine($"Version: {plan.Version}");
            output.WriteLine($"Source: {plan.Url}");
        }
        return 0;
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

    private static int Batch(string[] args, TextWriter output)
    {
        string? batchPath = null;
        string? cacheDirectory = "cache/blender";
        string? reportPath = null;
        var jobs = 1;
        var timeoutSeconds = 600;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--cache-dir":
                    cacheDirectory = RequireValue(args, ref index, "--cache-dir");
                    break;
                case "--report":
                    reportPath = RequireValue(args, ref index, "--report");
                    break;
                case "--jobs":
                    if (!int.TryParse(RequireValue(args, ref index, "--jobs"), NumberStyles.None,
                            CultureInfo.InvariantCulture, out jobs) || jobs is < 1 or > 4)
                    {
                        throw new ArgumentException("--jobs must be an integer between 1 and 4.");
                    }
                    break;
                case "--timeout":
                    if (!int.TryParse(RequireValue(args, ref index, "--timeout"), NumberStyles.None,
                            CultureInfo.InvariantCulture, out timeoutSeconds) || timeoutSeconds is < 1 or > 3600)
                    {
                        throw new ArgumentException("--timeout must be an integer between 1 and 3600.");
                    }
                    break;
                default:
                    if (batchPath is not null) throw new ArgumentException("blender batch accepts exactly one batch file.");
                    batchPath = args[index];
                    break;
            }
        }
        if (batchPath is null) throw new ArgumentException("blender batch requires a batch JSON file.");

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

        var batchDirectory = Path.GetDirectoryName(Path.GetFullPath(batchPath))!;
        using var document = JsonDocument.Parse(File.ReadAllText(batchPath));
        if (!document.RootElement.TryGetProperty("jobs", out var jobsElement)
            || jobsElement.ValueKind != JsonValueKind.Array)
        {
            throw new ArgumentException("batch JSON must contain a 'jobs' array.");
        }
        var jobPaths = jobsElement.EnumerateArray()
            .Select(item => item.GetString() ?? string.Empty)
            .Where(path => path.Length > 0)
            .Select(path => Path.GetFullPath(Path.Combine(batchDirectory, path)))
            .ToArray();
        if (jobPaths.Length == 0) throw new ArgumentException("batch JSON contains no jobs.");
        reportPath ??= Path.Combine(batchDirectory,
            Path.GetFileNameWithoutExtension(batchPath) + ".report.json");

        var orchestrator = new BlenderJobOrchestrator(
            new BlenderRunner(), blenderPath, worker, version!, cacheDirectory);
        using var cancellation = new CancellationTokenSource();
        Console.CancelKeyPress += (_, eventArguments) =>
        {
            eventArguments.Cancel = true;
            cancellation.Cancel();
        };
        try
        {
            var report = orchestrator.Run(jobPaths, jobs, timeoutSeconds, reportPath, cancellation.Token);
            output.WriteLine($"Batch: {report.Total} total, {report.Succeeded} succeeded, " +
                $"{report.Failed} failed, {report.Cancelled} cancelled");
            output.WriteLine($"Cache: {report.CacheHits} hits ({report.CacheHitRate:P0})");
            output.WriteLine($"Retried: {report.Retried}");
            output.WriteLine($"Report: {Path.GetFullPath(reportPath)}");
            return report.Failed == 0 && report.Cancelled == 0 ? 0 : 1;
        }
        catch (OperationCanceledException)
        {
            output.WriteLine("Cancelled: batch terminated; completed jobs kept their outputs.");
            return 1;
        }
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }
}