// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;

namespace GloamingLegend.Budget;

/// <summary>Parses tools/splat-import.mjs JSON output and evaluates it against D28 splat budgets.</summary>
public static class SplatBudgetAnalyzer
{
    public static SplatBudgetReport Analyze(byte[] json, BudgetThresholds thresholds)
    {
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(json);
        }
        catch (JsonException exception)
        {
            throw new BudgetException("SPLAT1001", $"Splat report is not valid JSON: {exception.Message}");
        }

        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                throw new BudgetException("SPLAT1001", "Splat report must be a JSON object.");
            }
            if (!root.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number
                || !version.TryGetInt32(out var versionNumber) || versionNumber != 1)
            {
                throw new BudgetException("SPLAT1001", "Splat report version must be 1.");
            }
            if (!root.TryGetProperty("gaussianCount", out var gaussianElement) || gaussianElement.ValueKind != JsonValueKind.Number
                || !gaussianElement.TryGetInt32(out var gaussianCount) || gaussianCount < 0)
            {
                throw new BudgetException("SPLAT1001", "Splat report requires a non-negative integer gaussianCount.");
            }
            if (!root.TryGetProperty("runtimeAttributes", out var runtimeAttributes) || runtimeAttributes.ValueKind != JsonValueKind.Object
                || !runtimeAttributes.TryGetProperty("estimatedBytes", out var bytesElement) || bytesElement.ValueKind != JsonValueKind.Number
                || !bytesElement.TryGetDouble(out var runtimeBytes) || !double.IsFinite(runtimeBytes) || runtimeBytes < 0)
            {
                throw new BudgetException("SPLAT1001", "Splat report requires non-negative runtimeAttributes.estimatedBytes.");
            }
            return Evaluate(gaussianCount, runtimeBytes, thresholds);
        }
    }

    public static SplatBudgetReport Evaluate(int gaussianCount, double runtimeBytes, BudgetThresholds thresholds)
    {
        if (gaussianCount < 0)
        {
            throw new BudgetException("SPLAT1001", "gaussianCount must be >= 0.");
        }
        if (!double.IsFinite(runtimeBytes) || runtimeBytes < 0)
        {
            throw new BudgetException("SPLAT1001", "runtimeBytes must be a finite number >= 0.");
        }
        var runtimeMib = Math.Round(runtimeBytes / 1024 / 1024, 3, MidpointRounding.AwayFromZero);
        var checks = new List<SplatBudgetCheck>
        {
            new("gaussianCount", gaussianCount, thresholds.MaxSplatGaussians,
                gaussianCount <= thresholds.MaxSplatGaussians ? "pass" : "fail"),
            new("runtimeMib", runtimeMib, thresholds.MaxSplatRuntimeMib,
                runtimeBytes <= thresholds.MaxSplatRuntimeMib * 1024 * 1024 ? "pass" : "fail"),
        };
        return new SplatBudgetReport
        {
            Profile = BudgetProfiles.Name(thresholds.Profile),
            GaussianCount = gaussianCount,
            RuntimeBytes = runtimeBytes,
            Checks = checks,
        };
    }
}
