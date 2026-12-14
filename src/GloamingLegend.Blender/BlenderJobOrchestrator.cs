// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GloamingLegend.Blender;

public sealed record BlenderBatchItem(
    string Job,
    string Status,
    bool Cached,
    int Attempts,
    string? Error);

public sealed record BlenderBatchReport(
    int Total,
    int Succeeded,
    int Failed,
    int Cancelled,
    int Retried,
    int CacheHits,
    double CacheHitRate,
    long TotalDurationMs,
    IReadOnlyList<BlenderBatchItem> Items);

public sealed class BlenderJobOrchestrator
{
    private static readonly HashSet<string> RetryableErrors = new(StringComparer.Ordinal)
    {
        BlenderErrorCodes.WorkerFailed,
        BlenderErrorCodes.Timeout,
        BlenderErrorCodes.MissingResult,
    };

    private readonly IBlenderJobRunner _runner;
    private readonly string _blenderPath;
    private readonly string _workerPath;
    private readonly string _blenderVersion;
    private readonly string _cacheRoot;

    public BlenderJobOrchestrator(
        IBlenderJobRunner runner,
        string blenderPath,
        string workerPath,
        string blenderVersion,
        string cacheRoot)
    {
        _runner = runner;
        _blenderPath = blenderPath;
        _workerPath = workerPath;
        _blenderVersion = blenderVersion;
        _cacheRoot = Path.GetFullPath(cacheRoot);
    }

    public BlenderBatchReport Run(
        IReadOnlyList<string> jobPaths,
        int maxParallel = 1,
        int timeoutSeconds = 600,
        string? reportPath = null,
        CancellationToken cancellationToken = default)
    {
        var started = Stopwatch.GetTimestamp();
        var items = new BlenderBatchItem[jobPaths.Count];
        var cacheHits = 0;
        var retried = 0;
        var cancelled = 0;
        var options = new ParallelOptions
        {
            MaxDegreeOfParallelism = Math.Clamp(maxParallel, 1, 4),
            CancellationToken = cancellationToken,
        };
        Parallel.ForEach(Enumerable.Range(0, jobPaths.Count), options, index =>
        {
            var (item, hits, retries) = Process(jobPaths[index], timeoutSeconds, cancellationToken);
            items[index] = item;
            Interlocked.Add(ref cacheHits, hits);
            Interlocked.Add(ref retried, retries);
            if (item.Status == "cancelled") Interlocked.Increment(ref cancelled);
        });
        var succeeded = items.Count(item => item.Status == "ok");
        var failed = items.Count(item => item.Status == "failed");
        var report = new BlenderBatchReport(
            items.Length,
            succeeded,
            failed,
            cancelled,
            retried,
            cacheHits,
            items.Length == 0 ? 0 : Math.Round((double)cacheHits / items.Length, 4),
            ElapsedMs(started),
            items);
        if (reportPath is not null) WriteReport(reportPath, report);
        return report;
    }

    private (BlenderBatchItem Item, int CacheHits, int Retries) Process(
        string jobPath, int timeoutSeconds, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var job = BlenderJobReader.Read(jobPath);
        var directory = Path.GetDirectoryName(Path.GetFullPath(jobPath))!;
        var inputPath = Path.GetFullPath(Path.Combine(directory, job.Input));
        var resultPath = Path.Combine(directory, Path.GetFileNameWithoutExtension(jobPath) + ".result.json");
        var logPath = Path.Combine(directory, Path.GetFileNameWithoutExtension(jobPath) + ".log");
        var inputSha = File.Exists(inputPath) ? Sha256File(inputPath) : "missing";
        var recipeHash = Sha256Text(job.Recipe + "\n" + (job.Params?.ToJsonString() ?? "{}"));
        var cacheKey = Sha256Text($"{inputSha}\n{recipeHash}\n{_blenderVersion}");
        var cacheDirectory = Path.Combine(_cacheRoot, cacheKey);

        if (TryRestore(cacheDirectory, directory, resultPath, out _))
        {
            return (new BlenderBatchItem(jobPath, "ok", true, 0, null), 1, 0);
        }

        var attempts = 0;
        while (true)
        {
            attempts++;
            BlenderRunOutcome outcome;
            try
            {
                outcome = _runner.Run(_blenderPath, _workerPath, jobPath, resultPath, logPath,
                    timeoutSeconds, cancellationToken);
            }
            catch (OperationCanceledException)
            {
                return (new BlenderBatchItem(jobPath, "cancelled", false, attempts, "cancelled"), 0, 0);
            }
            if (outcome.Result.Status == "ok")
            {
                SaveCache(cacheDirectory, outcome);
                return (new BlenderBatchItem(jobPath, "ok", false, attempts, null), 0, attempts - 1);
            }
            var code = outcome.Result.Error?.Code;
            if (attempts < 2 && code is not null && RetryableErrors.Contains(code)) continue;
            return (new BlenderBatchItem(jobPath, "failed", false, attempts, outcome.Result.Error?.Message),
                0, attempts - 1);
        }
    }

    private static bool TryRestore(string cacheDirectory, string jobDirectory, string resultPath,
        out IReadOnlyList<string> outputs)
    {
        outputs = [];
        var cachedResult = Path.Combine(cacheDirectory, "result.json");
        if (!File.Exists(cachedResult)) return false;
        try
        {
            var payload = JsonNode.Parse(File.ReadAllText(cachedResult))!.AsObject();
            var cachedOutputs = payload["outputs"]?.AsArray().Select(node => node?.GetValue<string>())
                .Where(name => !string.IsNullOrWhiteSpace(name)).Cast<string>().ToArray() ?? [];
            if (cachedOutputs.Length == 0) return false;
            foreach (var name in cachedOutputs)
            {
                if (!File.Exists(Path.Combine(cacheDirectory, Path.GetFileName(name)))) return false;
            }
            var restored = new List<string>();
            foreach (var name in cachedOutputs)
            {
                var target = Path.Combine(jobDirectory, Path.GetFileName(name));
                File.Copy(Path.Combine(cacheDirectory, Path.GetFileName(name)), target, overwrite: true);
                restored.Add(target);
            }
            payload["outputs"] = new JsonArray(restored.Select(path => (JsonNode)path).ToArray());
            File.WriteAllText(resultPath, payload.ToJsonString() + "\n");
            outputs = restored;
            return true;
        }
        catch (Exception exception) when (exception is IOException or JsonException or InvalidOperationException)
        {
            try
            {
                if (Directory.Exists(cacheDirectory)) Directory.Delete(cacheDirectory, recursive: true);
            }
            catch (IOException)
            {
                // Cache will be overwritten on the next successful run.
            }
            return false;
        }
    }

    private static void SaveCache(string cacheDirectory, BlenderRunOutcome outcome)
    {
        Directory.CreateDirectory(cacheDirectory);
        var payload = JsonNode.Parse(File.ReadAllText(outcome.ResultPath))!.AsObject();
        var names = new List<string>();
        if (payload["outputs"] is JsonArray outputs)
        {
            foreach (var node in outputs)
            {
                var path = node?.GetValue<string>();
                if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) continue;
                var name = Path.GetFileName(path);
                File.Copy(path, Path.Combine(cacheDirectory, name), overwrite: true);
                names.Add(name);
            }
        }
        payload["outputs"] = new JsonArray(names.Select(name => (JsonNode)name).ToArray());
        File.WriteAllText(Path.Combine(cacheDirectory, "result.json"), payload.ToJsonString() + "\n");
    }

    private static void WriteReport(string reportPath, BlenderBatchReport report)
    {
        var payload = new JsonObject
        {
            ["total"] = report.Total,
            ["succeeded"] = report.Succeeded,
            ["failed"] = report.Failed,
            ["cancelled"] = report.Cancelled,
            ["retried"] = report.Retried,
            ["cacheHits"] = report.CacheHits,
            ["cacheHitRate"] = report.CacheHitRate,
            ["totalDurationMs"] = report.TotalDurationMs,
            ["items"] = new JsonArray(report.Items.Select(item => (JsonNode)new JsonObject
            {
                ["job"] = item.Job,
                ["status"] = item.Status,
                ["cached"] = item.Cached,
                ["attempts"] = item.Attempts,
                ["error"] = item.Error,
            }).ToArray()),
        };
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(reportPath))!);
        File.WriteAllText(Path.GetFullPath(reportPath), payload.ToJsonString() + "\n");
    }

    private static long ElapsedMs(long started) =>
        (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds;

    private static string Sha256File(string path)
    {
        using var stream = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
    }

    private static string Sha256Text(string text) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();
}