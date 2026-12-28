using System.Globalization;
using GloamingLegend.Budget;

namespace GloamingLegend.Cli;

internal static class BudgetCli
{
    internal static int Run(string[] args, TextWriter output, TextWriter error)
    {
        string? input = null;
        string? outputPath = null;
        string? runtimeStatsPath = null;
        string? splatReportPath = null;
        var profile = BudgetProfile.Interactive;
        int? maxDrawCalls = null;
        int? maxTriangles = null;
        double? maxTextureMib = null;
        double? maxFirstFrameMs = null;
        int? maxSplatGaussians = null;
        double? maxSplatRuntimeMib = null;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output" or "-o":
                    outputPath = RequireValue(args, ref index, args[index]);
                    break;
                case "--runtime-stats":
                    runtimeStatsPath = RequireValue(args, ref index, "--runtime-stats");
                    break;
                case "--profile":
                    profile = BudgetProfiles.Parse(RequireValue(args, ref index, "--profile"));
                    break;
                case "--max-draw-calls":
                    maxDrawCalls = ParseInt(RequireValue(args, ref index, "--max-draw-calls"), "--max-draw-calls", 0);
                    break;
                case "--max-triangles":
                    maxTriangles = ParseInt(RequireValue(args, ref index, "--max-triangles"), "--max-triangles", 0);
                    break;
                case "--max-texture-mib":
                    maxTextureMib = ParseDouble(RequireValue(args, ref index, "--max-texture-mib"), "--max-texture-mib", 0);
                    break;
                case "--max-first-frame-ms":
                    maxFirstFrameMs = ParseDouble(RequireValue(args, ref index, "--max-first-frame-ms"), "--max-first-frame-ms", 0);
                    break;
                case "--splat-report":
                    splatReportPath = RequireValue(args, ref index, "--splat-report");
                    break;
                case "--max-splat-gaussians":
                    maxSplatGaussians = ParseInt(RequireValue(args, ref index, "--max-splat-gaussians"), "--max-splat-gaussians", 0);
                    break;
                case "--max-splat-runtime-mib":
                    maxSplatRuntimeMib = ParseDouble(RequireValue(args, ref index, "--max-splat-runtime-mib"), "--max-splat-runtime-mib", 0);
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (input is not null) throw new ArgumentException("budget accepts exactly one scene GLB.");
                    input = args[index];
                    break;
            }
        }
        if (input is null || outputPath is null)
        {
            throw new ArgumentException("budget requires a scene GLB and --output.");
        }
        if (!Path.GetExtension(input).Equals(".glb", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("budget input must use the .glb extension.");
        }
        if (Path.GetFullPath(input).Equals(Path.GetFullPath(outputPath), StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Budget input and output paths must be different.");
        }

        try
        {
            var thresholds = BudgetProfiles.For(profile);
            if (maxDrawCalls is { } drawCallsOverride) thresholds = thresholds with { MaxDrawCalls = drawCallsOverride };
            if (maxTriangles is { } trianglesOverride) thresholds = thresholds with { MaxTriangles = trianglesOverride };
            if (maxTextureMib is { } textureOverride) thresholds = thresholds with { MaxTextureMib = textureOverride };
            if (maxFirstFrameMs is { } firstFrameOverride) thresholds = thresholds with { MaxFirstFrameMs = firstFrameOverride };
            if (maxSplatGaussians is { } splatGaussianOverride) thresholds = thresholds with { MaxSplatGaussians = splatGaussianOverride };
            if (maxSplatRuntimeMib is { } splatRuntimeOverride) thresholds = thresholds with { MaxSplatRuntimeMib = splatRuntimeOverride };
            var measurements = runtimeStatsPath is null
                ? null
                : GlbBudgetAnalyzer.ReadRuntimeStats(runtimeStatsPath);
            SplatBudgetReport? splat = null;
            if (splatReportPath is not null)
            {
                if (!File.Exists(splatReportPath))
                {
                    throw new BudgetException("SPLAT1001", $"Splat report '{splatReportPath}' was not found.");
                }
                splat = SplatBudgetAnalyzer.Analyze(File.ReadAllBytes(splatReportPath), thresholds);
            }
            var report = GlbBudgetAnalyzer.Analyze(File.ReadAllBytes(input), thresholds, measurements, input, splat);
            var json = BudgetJsonWriter.Write(report);
            WriteAtomically(outputPath, temporary => File.WriteAllText(temporary, json));
            output.WriteLine($"Budget: {(report.HasWarnings ? "warn" : "pass")}");
            output.WriteLine($"Report: {Path.GetFullPath(outputPath)}");
            output.WriteLine($"Profile: {BudgetProfiles.Name(profile)}");
            output.WriteLine($"Draw calls: {report.DrawCalls}/{thresholds.MaxDrawCalls}");
            output.WriteLine($"Triangles: {report.Triangles}/{thresholds.MaxTriangles}");
            output.WriteLine($"Texture memory: {report.EstimatedTextureBytes / 1024 / 1024:F2}/{thresholds.MaxTextureMib:F2} MiB");
            if (report.Splat is { } splatSummary)
            {
                output.WriteLine($"Splat gaussians: {splatSummary.GaussianCount}/{thresholds.MaxSplatGaussians}");
                output.WriteLine($"Splat runtime: {splatSummary.RuntimeBytes / 1024 / 1024:F3}/{thresholds.MaxSplatRuntimeMib:F2} MiB");
            }
            if (measurements is null)
            {
                output.WriteLine("First frame: waiting-for-measurement");
            }
            else
            {
                output.WriteLine($"First frame: {measurements.FirstFrameMs:F2}/{thresholds.MaxFirstFrameMs:F0} ms");
            }
            foreach (var warning in report.Warnings)
            {
                error.WriteLine($"{warning.Code}: {warning.Message}");
            }
            return report.HasWarnings ? 3 : 0;
        }
        catch (BudgetException exception)
        {
            error.WriteLine($"{exception.Code}: {exception.Message}");
            return 2;
        }
    }

    private static string RequireValue(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }

    private static int ParseInt(string value, string option, int minimum)
    {
        if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var result) || result < minimum)
        {
            throw new ArgumentException($"{option} must be an integer >= {minimum}.");
        }
        return result;
    }

    private static double ParseDouble(string value, string option, double minimum)
    {
        if (!double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var result)
            || !double.IsFinite(result) || result < minimum)
        {
            throw new ArgumentException($"{option} must be a finite number >= {minimum}.");
        }
        return result;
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
}