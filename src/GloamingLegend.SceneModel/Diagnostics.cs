using System.Text.Json.Serialization;

namespace GloamingLegend.SceneModel;

[JsonConverter(typeof(LowercaseEnumConverter<DiagnosticSeverity>))]
public enum DiagnosticSeverity { Error, Warning }

public sealed record SceneDiagnostic(
    string Code,
    DiagnosticSeverity Severity,
    string Message,
    string? Path)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? File { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Line { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Column { get; init; }
}

public sealed class SceneValidationException : Exception
{
    public SceneValidationException(IEnumerable<SceneDiagnostic> diagnostics)
        : base("Scene validation failed.")
    {
        Diagnostics = diagnostics.ToArray();
        if (Diagnostics.Count == 0)
        {
            throw new ArgumentException("At least one diagnostic is required.", nameof(diagnostics));
        }
    }

    public IReadOnlyList<SceneDiagnostic> Diagnostics { get; }
}

public sealed class ValidationResult
{
    internal ValidationResult(IReadOnlyList<SceneDiagnostic> diagnostics)
    {
        Diagnostics = diagnostics;
    }

    public IReadOnlyList<SceneDiagnostic> Diagnostics { get; }
    public bool IsValid => Diagnostics.All(static item => item.Severity != DiagnosticSeverity.Error);

    public void ThrowIfInvalid()
    {
        if (!IsValid)
        {
            throw new SceneValidationException(Diagnostics);
        }
    }
}

public static class DiagnosticCodes
{
    public const string JsonSyntax = "GL1001";
    public const string DuplicateField = "GL1002";
    public const string JsonStructure = "GL1003";
    public const string SchemaVersion = "GL1004";
    public const string RequiredValue = "GL1101";
    public const string InvalidId = "GL1102";
    public const string DuplicateId = "GL1103";
    public const string MissingParent = "GL1104";
    public const string InvalidPayload = "GL1105";
    public const string MissingReference = "GL1106";
    public const string InvalidMetadata = "GL1107";
    public const string InvalidTransform = "GL1201";
    public const string InvalidNumber = "GL1202";
    public const string InvalidQuaternion = "GL1203";
    public const string InvalidScale = "GL1204";
    public const string InvalidGeometry = "GL1301";
    public const string InvalidResourcePath = "GL1302";
    public const string MissingResource = "GL1303";
    public const string InvalidMaterial = "GL1401";
    public const string InvalidLight = "GL1501";
    public const string InvalidCamera = "GL1601";
    public const string InvalidEnvironment = "GL1701";
    public const string InvalidPhysics = "GL1702";
    public const string InvalidAsset = "GL1703";
    public const string IoError = "GL2001";
    public const string ExportError = "GL2002";
    public const string UnsupportedCapability = "GL2101";
    public const string ExternalGeometryError = "GL2102";
    public const string AssetReferenceMissing = "GL6001";
    public const string ExtensionNotAllowed = "GL7001";
    public const string CSharpInputError = "GL2200";
    public const string CSharpExecutionError = "GL2202";
    public const string CSharpEntryError = "GL2203";
    public const string CSharpTimeout = "GL2204";
    public const string CSharpHostUnavailable = "GL2205";
    public const string WatchError = "GL2301";
    public const string WatchLifecycle = "GL2302";
}