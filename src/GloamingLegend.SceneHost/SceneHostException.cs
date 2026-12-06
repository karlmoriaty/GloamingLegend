using GloamingLegend.SceneModel;

namespace GloamingLegend.SceneHost;

internal sealed class SceneHostException : Exception
{
    internal SceneHostException(int exitCode, params SceneDiagnostic[] diagnostics)
        : base(diagnostics.FirstOrDefault()?.Message)
    {
        ExitCode = exitCode;
        Diagnostics = diagnostics;
    }

    internal int ExitCode { get; }
    internal IReadOnlyList<SceneDiagnostic> Diagnostics { get; }
}