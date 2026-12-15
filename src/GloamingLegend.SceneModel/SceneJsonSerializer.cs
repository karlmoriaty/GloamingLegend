using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace GloamingLegend.SceneModel;

public static class SceneJsonSerializer
{
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    public static string Serialize(SceneDocument scene)
    {
        SceneValidator.Validate(scene).ThrowIfInvalid();
        return SceneCanonicalJsonWriter.Write(scene);
    }

    public static SceneDocument Deserialize(string json, string? sourceDirectory = null)
    {
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                AllowTrailingCommas = false,
                CommentHandling = JsonCommentHandling.Disallow,
                MaxDepth = 64,
            });
        }
        catch (JsonException exception)
        {
            throw Error(DiagnosticCodes.JsonSyntax, "Invalid JSON syntax.", exception.Path);
        }

        using (document)
        {
            try
            {
                RejectDuplicateFields(document.RootElement);
            }
            catch (DuplicateFieldException exception)
            {
                throw Error(DiagnosticCodes.DuplicateField, exception.Message, exception.Path);
            }

            var version = ReadSchemaVersion(document.RootElement);
            if (version > SceneSchema.CurrentVersion)
            {
                throw Error(DiagnosticCodes.SchemaVersion,
                    $"Unsupported schema version {version}; expected {SceneSchema.CurrentVersion}.", "/schemaVersion");
            }
            if (version < SceneSchema.CurrentVersion)
            {
                JsonObject root;
                try
                {
                    root = JsonNode.Parse(json)!.AsObject();
                }
                catch (Exception exception) when (exception is JsonException or InvalidOperationException)
                {
                    throw Error(DiagnosticCodes.JsonStructure, "Scene document must be a JSON object.", null);
                }
                var migrated = SceneMigrations.Migrate(root, version, out _);
                json = migrated.ToJsonString();
            }
        }

        try
        {
            using var migratedDocument = JsonDocument.Parse(json);
            SceneJsonShapeValidator.Validate(migratedDocument.RootElement);
        }
        catch (JsonException exception)
        {
            throw Error(DiagnosticCodes.JsonSyntax, "Invalid JSON syntax.", exception.Path);
        }

        SceneDocument scene;
        try
        {
            scene = JsonSerializer.Deserialize(json, SceneJsonContext.Default.SceneDocument)
                ?? throw Error(DiagnosticCodes.JsonStructure, "Scene document cannot be null.", null);
        }
        catch (JsonException exception)
        {
            throw Error(DiagnosticCodes.JsonStructure, exception.Message, exception.Path);
        }

        SceneValidator.Validate(scene, sourceDirectory).ThrowIfInvalid();
        return scene;
    }

    public static SceneDocument Load(string path)
    {
        var sourcePath = Path.GetFullPath(path);
        string json;
        try
        {
            json = StrictUtf8.GetString(File.ReadAllBytes(sourcePath));
        }
        catch (DecoderFallbackException exception)
        {
            throw Error(DiagnosticCodes.JsonSyntax, "Scene file is not valid UTF-8.", null, exception);
        }
        return Deserialize(json, Path.GetDirectoryName(sourcePath));
    }

    public static void Save(SceneDocument scene, string path)
    {
        File.WriteAllText(path, Serialize(scene), StrictUtf8);
    }

    public static string SerializeDiagnostics(IEnumerable<SceneDiagnostic> diagnostics)
    {
        return JsonSerializer.Serialize(diagnostics.ToArray(), SceneJsonContext.Default.SceneDiagnosticArray) + "\n";
    }

    public static string SerializeExecutionResult(SceneExecutionResult result)
    {
        return JsonSerializer.Serialize(result, SceneJsonContext.Default.SceneExecutionResult) + "\n";
    }

    public static SceneExecutionResult DeserializeExecutionResult(string json)
    {
        return JsonSerializer.Deserialize(json, SceneJsonContext.Default.SceneExecutionResult)
            ?? throw new JsonException("SceneHost result cannot be null.");
    }

    private static int ReadSchemaVersion(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            throw Error(DiagnosticCodes.JsonStructure, "Scene document must be a JSON object.", null);
        }
        if (!root.TryGetProperty("schemaVersion", out var value)) return 0;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var version) || version < 0)
        {
            throw Error(DiagnosticCodes.SchemaVersion,
                "schemaVersion must be a non-negative integer.", "/schemaVersion");
        }
        return version;
    }

    private static SceneValidationException Error(string code, string message, string? path, Exception? inner = null)
    {
        var diagnostic = new SceneDiagnostic(code, DiagnosticSeverity.Error, message, path);
        return new SceneValidationException([diagnostic]);
    }

    private static void RejectDuplicateFields(JsonElement element, string path = "")
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in element.EnumerateObject())
            {
                if (!names.Add(property.Name))
                {
                    throw new DuplicateFieldException($"Duplicate JSON field '{property.Name}'.", path + "/" + Escape(property.Name));
                }
                RejectDuplicateFields(property.Value, path + "/" + Escape(property.Name));
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            var index = 0;
            foreach (var item in element.EnumerateArray())
            {
                RejectDuplicateFields(item, path + "/" + index);
                index++;
            }
        }
    }

    private static string Escape(string value) => value.Replace("~", "~0").Replace("/", "~1");

    private sealed class DuplicateFieldException(string message, string path) : Exception(message)
    {
        public string Path { get; } = path;
    }
}

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    RespectNullableAnnotations = true,
    RespectRequiredConstructorParameters = true)]
[JsonSerializable(typeof(SceneDocument))]
[JsonSerializable(typeof(SceneDiagnostic[]))]
[JsonSerializable(typeof(SceneExecutionResult))]
internal sealed partial class SceneJsonContext : JsonSerializerContext;