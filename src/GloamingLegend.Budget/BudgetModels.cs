namespace GloamingLegend.Budget;

public sealed record BudgetThresholds
{
    public int MaxDrawCalls { get; init; } = 150;
    public int MaxTriangles { get; init; } = 500_000;
    public double MaxTextureMib { get; init; } = 128;
    public double MaxFirstFrameMs { get; init; } = 3_000;
}

public sealed record BudgetMeasurements
{
    public required int DrawCalls { get; init; }
    public required int Triangles { get; init; }
    public required double TextureBytes { get; init; }
    public required double FirstFrameMs { get; init; }
}

public sealed record BudgetMetricCheck(string Status, double Actual, double Max);

public sealed record BudgetWarning(string Code, string Message);

public sealed record MeasuredComparison(string Metric, double Estimated, double Measured, double DeviationPercent, string Status);

public sealed class BudgetReport
{
    public int SchemaVersion { get; } = 1;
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