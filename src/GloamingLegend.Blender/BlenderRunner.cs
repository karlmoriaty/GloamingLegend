// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GloamingLegend.Blender;

public static class BlenderErrorCodes
{
    public const string WorkerFailed = "BL7001";
    public const string InvalidJob = "BL7002";
    public const string BlenderMissing = "BL7003";
    public const string Timeout = "BL7004";
    public const string MissingResult = "BL7005";
    public const string WorkerMissing = "BL7006";
}

public sealed class BlenderJobException : Exception
{
    public BlenderJobException(string code, string message) : base(message)
    {
        Code = code;
    }

    public string Code { get; }
}

public sealed record BlenderJob(
    int Version,
    string Id,
    string Input,
    string Output,
    string Recipe,
    JsonObject? Params);

public sealed record BlenderError(string Code, string Message);

public sealed record BlenderMetrics(
    string? InputSha256,
    string? RecipeHash,
    string? BlenderVersion,
    long DurationMs);

public sealed record BlenderResult(
    int Version,
    string Id,
    string Status,
    IReadOnlyList<string> Outputs,
    BlenderMetrics? Metrics,
    BlenderError? Error);

public sealed record BlenderRunOutcome(BlenderResult Result, string ResultPath, string LogPath);

public static class BlenderJobReader
{
    private static readonly HashSet<string> AllowedFields = new(StringComparer.Ordinal)
    {
        "version", "id", "input", "output", "recipe", "params", "cacheKey",
    };

    public static BlenderJob Read(string path)
    {
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(File.ReadAllText(path));
        }
        catch (JsonException exception)
        {
            throw new BlenderJobException(BlenderErrorCodes.InvalidJob, $"Job JSON is invalid: {exception.Message}");
        }
        using (document)
        {
            var root = document.RootElement;
            foreach (var property in root.EnumerateObject())
            {
                if (!AllowedFields.Contains(property.Name))
                {
                    throw new BlenderJobException(BlenderErrorCodes.InvalidJob,
                        $"Unknown job field '{property.Name}'.");
                }
            }
            var version = root.TryGetProperty("version", out var versionElement) ? versionElement.GetInt32() : 0;
            if (version != 1)
            {
                throw new BlenderJobException(BlenderErrorCodes.InvalidJob, "Job version must be 1.");
            }
            var id = RequiredString(root, "id");
            var input = RequiredString(root, "input");
            var output = RequiredString(root, "output");
            var recipe = RequiredString(root, "recipe");
            JsonObject? parameters = null;
            if (root.TryGetProperty("params", out var paramsElement) && paramsElement.ValueKind != JsonValueKind.Null)
            {
                parameters = JsonNode.Parse(paramsElement.GetRawText()) as JsonObject
                    ?? throw new BlenderJobException(BlenderErrorCodes.InvalidJob, "Job params must be an object.");
            }
            return new BlenderJob(version, id, input, output, recipe, parameters);
        }
    }

    private static string RequiredString(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.String
            || string.IsNullOrWhiteSpace(element.GetString()))
        {
            throw new BlenderJobException(BlenderErrorCodes.InvalidJob, $"Job field '{name}' is required.");
        }
        return element.GetString()!;
    }
}

public interface IBlenderJobRunner
{
    BlenderRunOutcome Run(string blenderPath, string workerPath, string jobPath, string? resultPath = null,
        string? logPath = null, int timeoutSeconds = 600, CancellationToken cancellationToken = default);
}

public sealed class BlenderRunner : IBlenderJobRunner
{
    private readonly IBlenderProcessRunner _processRunner;

    public BlenderRunner(IBlenderProcessRunner? processRunner = null)
    {
        _processRunner = processRunner ?? new SystemBlenderProcessRunner();
    }

    public BlenderRunOutcome Run(
        string blenderPath,
        string workerPath,
        string jobPath,
        string? resultPath = null,
        string? logPath = null,
        int timeoutSeconds = 600,
        CancellationToken cancellationToken = default)
    {
        if (timeoutSeconds is < 1 or > 3600)
        {
            throw new BlenderJobException(BlenderErrorCodes.InvalidJob, "Timeout must be between 1 and 3600 seconds.");
        }
        var job = BlenderJobReader.Read(jobPath);
        var jobDirectory = Path.GetDirectoryName(Path.GetFullPath(jobPath))!;
        var inputPath = Path.GetFullPath(Path.Combine(jobDirectory, job.Input));
        var outputPath = Path.GetFullPath(Path.Combine(jobDirectory, job.Output));
        var resolvedResult = Path.GetFullPath(resultPath
            ?? Path.Combine(jobDirectory, Path.GetFileNameWithoutExtension(jobPath) + ".result.json"));
        var resolvedLog = Path.GetFullPath(logPath
            ?? Path.Combine(jobDirectory, Path.GetFileNameWithoutExtension(jobPath) + ".log"));
        var inputSha = File.Exists(inputPath) ? Sha256File(inputPath) : null;
        var recipeHash = Sha256Text(job.Recipe + "\n" + (job.Params?.ToJsonString() ?? "{}"));
        var normalizedJobPath = Path.Combine(jobDirectory, ".gloaming-job.json");
        var normalized = new JsonObject
        {
            ["version"] = 1,
            ["id"] = job.Id,
            ["input"] = inputPath,
            ["output"] = outputPath,
            ["recipe"] = job.Recipe,
            ["params"] = job.Params?.DeepClone() ?? new JsonObject(),
        };
        File.WriteAllText(normalizedJobPath, normalized.ToJsonString());
        if (File.Exists(resolvedResult)) File.Delete(resolvedResult);

        BlenderProcessOutcome process;
        try
        {
            process = _processRunner.Run(blenderPath,
            [
                "--background", "--factory-startup", "--python", workerPath, "--",
                "--job", normalizedJobPath, "--result", resolvedResult,
            ], timeoutSeconds * 1000, cancellationToken);
        }
        finally
        {
            try
            {
                if (File.Exists(normalizedJobPath)) File.Delete(normalizedJobPath);
            }
            catch (IOException)
            {
                // Best-effort cleanup.
            }
        }

        BlenderResult result;
        if (process.TimedOut)
        {
            result = new BlenderResult(1, job.Id, "timeout", [], new BlenderMetrics(inputSha, recipeHash, null,
                timeoutSeconds * 1000L), new BlenderError(BlenderErrorCodes.Timeout,
                $"Blender job exceeded {timeoutSeconds} seconds and was terminated."));
            WriteResult(resolvedResult, result);
        }
        else if (!File.Exists(resolvedResult))
        {
            var detail = string.IsNullOrWhiteSpace(process.StdErr) ? process.StdOut.Trim() : process.StdErr.Trim();
            result = new BlenderResult(1, job.Id, "failed", [], new BlenderMetrics(inputSha, recipeHash, null, 0),
                new BlenderError(BlenderErrorCodes.MissingResult,
                    detail.Length == 0 ? "Blender worker did not write a result file." : detail));
            WriteResult(resolvedResult, result);
        }
        else
        {
            result = ReadResult(resolvedResult, job.Id, inputSha, recipeHash);
        }

        WriteLog(resolvedLog, blenderPath, job, inputSha, recipeHash, process, result);
        return new BlenderRunOutcome(result, resolvedResult, resolvedLog);
    }

    private static BlenderResult ReadResult(string path, string jobId, string? inputSha, string recipeHash)
    {
        try
        {
            using var document = JsonDocument.Parse(File.ReadAllText(path));
            var root = document.RootElement;
            var status = root.TryGetProperty("status", out var statusElement)
                ? statusElement.GetString() ?? "failed"
                : "failed";
            var id = root.TryGetProperty("id", out var idElement) ? idElement.GetString() ?? jobId : jobId;
            var outputs = root.TryGetProperty("outputs", out var outputsElement) && outputsElement.ValueKind == JsonValueKind.Array
                ? outputsElement.EnumerateArray().Select(item => item.GetString() ?? string.Empty).ToArray()
                : [];
            BlenderMetrics? metrics = null;
            if (root.TryGetProperty("metrics", out var metricsElement) && metricsElement.ValueKind == JsonValueKind.Object)
            {
                metrics = new BlenderMetrics(
                    metricsElement.TryGetProperty("inputSha256", out var sha) ? sha.GetString() : inputSha,
                    metricsElement.TryGetProperty("recipeHash", out var recipe) ? recipe.GetString() : recipeHash,
                    metricsElement.TryGetProperty("blenderVersion", out var version) ? version.GetString() : null,
                    metricsElement.TryGetProperty("durationMs", out var duration) ? duration.GetInt64() : 0);
            }
            BlenderError? error = null;
            if (root.TryGetProperty("error", out var errorElement) && errorElement.ValueKind == JsonValueKind.Object)
            {
                error = new BlenderError(
                    errorElement.TryGetProperty("code", out var code) ? code.GetString() ?? "BL7001" : "BL7001",
                    errorElement.TryGetProperty("message", out var message) ? message.GetString() ?? string.Empty : string.Empty);
            }
            return new BlenderResult(1, id, status, outputs, metrics, error);
        }
        catch (JsonException exception)
        {
            return new BlenderResult(1, jobId, "failed", [], new BlenderMetrics(inputSha, recipeHash, null, 0),
                new BlenderError(BlenderErrorCodes.MissingResult, $"Result JSON is invalid: {exception.Message}"));
        }
    }

    private static void WriteResult(string path, BlenderResult result)
    {
        var payload = new JsonObject
        {
            ["version"] = 1,
            ["id"] = result.Id,
            ["status"] = result.Status,
            ["outputs"] = new JsonArray(result.Outputs.Select(static item => (JsonNode)item).ToArray()),
            ["metrics"] = new JsonObject
            {
                ["inputSha256"] = result.Metrics?.InputSha256,
                ["recipeHash"] = result.Metrics?.RecipeHash,
                ["blenderVersion"] = result.Metrics?.BlenderVersion,
                ["durationMs"] = result.Metrics?.DurationMs ?? 0,
            },
            ["error"] = result.Error is null
                ? null
                : new JsonObject { ["code"] = result.Error.Code, ["message"] = result.Error.Message },
        };
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, payload.ToJsonString() + "\n");
    }

    private static void WriteLog(string path, string blenderPath, BlenderJob job, string? inputSha,
        string recipeHash, BlenderProcessOutcome process, BlenderResult result)
    {
        var text = new StringBuilder();
        text.AppendLine($"Job: {job.Id}");
        text.AppendLine($"Blender: {blenderPath}");
        text.AppendLine($"InputSha256: {inputSha ?? "(missing)"}");
        text.AppendLine($"RecipeHash: {recipeHash}");
        text.AppendLine($"Timeout: {process.TimedOut}");
        text.AppendLine($"ExitCode: {process.ExitCode}");
        text.AppendLine($"Status: {result.Status}");
        text.AppendLine("--- stdout ---");
        text.AppendLine(process.StdOut);
        text.AppendLine("--- stderr ---");
        text.AppendLine(process.StdErr);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text.ToString());
    }

    private static string Sha256File(string path)
    {
        using var stream = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
    }

    private static string Sha256Text(string text) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();
}