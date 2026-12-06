namespace GloamingLegend.SceneModel;

public abstract class SceneDefinition
{
    public abstract SceneDocument Scene();
}

public sealed class SceneExecutionResult
{
    public required bool CacheHit { get; set; }
    public required IReadOnlyList<SceneDiagnostic> Diagnostics { get; set; } = [];
}