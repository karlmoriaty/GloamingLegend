namespace GloamingLegend.Budget;

public enum BudgetProfile
{
    Interactive,
    Low,
    Cinematic,
}

public sealed record BudgetThresholds
{
    public BudgetProfile Profile { get; init; } = BudgetProfile.Interactive;
    public int MaxDrawCalls { get; init; } = 1_500;
    public int MaxTriangles { get; init; } = 1_500_000;
    public double MaxTextureMib { get; init; } = 256;
    public double MaxFirstFrameMs { get; init; } = 3_000;
    public int MaxSplatGaussians { get; init; } = 500_000;
    public double MaxSplatRuntimeMib { get; init; } = 128;
}

public static class BudgetProfiles
{
    /// <summary>D28 budget profiles: interactive (default) 1500 draw calls / 1.5M tris / 256 MiB; low ≤ 300 calls; cinematic relaxed.</summary>
    public static BudgetThresholds For(BudgetProfile profile)
    {
        return profile switch
        {
            BudgetProfile.Low => new BudgetThresholds
            {
                Profile = BudgetProfile.Low,
                MaxDrawCalls = 300,
                MaxTriangles = 300_000,
                MaxTextureMib = 64,
                MaxFirstFrameMs = 3_000,
                MaxSplatGaussians = 150_000,
                MaxSplatRuntimeMib = 32,
            },
            BudgetProfile.Cinematic => new BudgetThresholds
            {
                Profile = BudgetProfile.Cinematic,
                MaxDrawCalls = 4_000,
                MaxTriangles = 4_000_000,
                MaxTextureMib = 512,
                MaxFirstFrameMs = 5_000,
                MaxSplatGaussians = 2_000_000,
                MaxSplatRuntimeMib = 512,
            },
            _ => new BudgetThresholds(),
        };
    }

    public static BudgetProfile Parse(string value)
    {
        return value.Trim().ToLowerInvariant() switch
        {
            "interactive" => BudgetProfile.Interactive,
            "low" => BudgetProfile.Low,
            "cinematic" => BudgetProfile.Cinematic,
            _ => throw new ArgumentException($"Unknown budget profile '{value}'; expected interactive, low or cinematic."),
        };
    }

    public static string Name(BudgetProfile profile)
    {
        return profile switch
        {
            BudgetProfile.Low => "low",
            BudgetProfile.Cinematic => "cinematic",
            _ => "interactive",
        };
    }
}

public sealed record BudgetMeasurements
{
    public required int DrawCalls { get; init; }
    public required int Triangles { get; init; }
    public required double TextureBytes { get; init; }
    public required double FirstFrameMs { get; init; }
}

public sealed record BudgetMetricCheck(string Status, double Actual, double Max);

public sealed record SplatBudgetCheck(string Metric, double Actual, double Max, string Status);

public sealed class SplatBudgetReport
{
    public required string Profile { get; init; }
    public required int GaussianCount { get; init; }
    public required double RuntimeBytes { get; init; }
    public required IReadOnlyList<SplatBudgetCheck> Checks { get; init; }

    public bool Passed => Checks.All(check => check.Status == "pass");
    public string Status => Passed ? "pass" : "fail";
    public bool GaussiansExceeded => GaussianCount > MaxFor("gaussianCount");
    public bool RuntimeExceeded => RuntimeBytes > MaxFor("runtimeMib") * 1024 * 1024;

    private double MaxFor(string metric) => Checks.First(check => check.Metric == metric).Max;
}

public sealed record BudgetWarning(string Code, string Message);

public sealed record MeasuredComparison(string Metric, double Estimated, double Measured, double DeviationPercent, string Status);

public sealed class BudgetReport
{
    public int SchemaVersion { get; } = 1;
    public string Profile { get; init; } = "interactive";
    public required string Scene { get; init; }
    public required string Input { get; init; }
    public required long Bytes { get; init; }
    public required int Nodes { get; init; }
    public required int Meshes { get; init; }
    public required int Materials { get; init; }
    public required int Textures { get; init; }
    public required int DrawCalls { get; init; }
    public required int Triangles { get; init; }
    public required string TextureMemoryStatus { get; init; }
    public required double EstimatedTextureBytes { get; init; }
    public required double FirstFrameEstimateMs { get; init; }
    public double? MeasuredFirstFrameMs { get; init; }
    public required double FirstFrameTargetMs { get; init; }
    public required IReadOnlyList<BudgetMetricCheck> Checks { get; init; }
    public required IReadOnlyList<BudgetWarning> Warnings { get; init; }
    public required IReadOnlyList<MeasuredComparison> MeasuredComparison { get; init; }
    public SplatBudgetReport? Splat { get; init; }

    public bool HasWarnings => Warnings.Count > 0;
    public bool IsBudgetWarning => HasWarnings;
}

public sealed class BudgetException : Exception
{
    public BudgetException(string code, string message) : base(message)
    {
        Code = code;
    }

    public string Code { get; }
}