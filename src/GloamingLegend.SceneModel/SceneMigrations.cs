// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;

namespace GloamingLegend.SceneModel;

public interface ISceneMigration
{
    int FromVersion { get; }
    int ToVersion { get; }
    JsonObject Apply(JsonObject document);
}

public static class SceneMigrations
{
    private static readonly IReadOnlyList<ISceneMigration> Registered = [new SchemaV0ToV1Migration()];

    public static IReadOnlyList<ISceneMigration> All => Registered;

    public static JsonObject Migrate(JsonObject document, int fromVersion, out int toVersion)
    {
        var current = document;
        var currentVersion = fromVersion;
        while (currentVersion < SceneSchema.CurrentVersion)
        {
            var migration = Registered.FirstOrDefault(item => item.FromVersion == currentVersion);
            if (migration is null)
            {
                throw LegacyError($"No migration registered from schema version {currentVersion}.", "/schemaVersion");
            }
            current = migration.Apply(current);
            currentVersion = migration.ToVersion;
        }
        toVersion = currentVersion;
        return current;
    }

    private static SceneValidationException LegacyError(string message, string path) =>
        new([new SceneDiagnostic("GL1004", DiagnosticSeverity.Error, message, path)]);
}

internal sealed class SchemaV0ToV1Migration : ISceneMigration
{
    private static readonly HashSet<string> AllowedFields = new(StringComparer.Ordinal)
    {
        "schemaVersion", "id", "name", "nodes", "materials", "environment", "animations",
    };

    public int FromVersion => 0;

    public int ToVersion => 1;

    public JsonObject Apply(JsonObject document)
    {
        foreach (var property in document.Select(item => item.Key))
        {
            if (!AllowedFields.Contains(property))
            {
                throw new SceneValidationException(
                [
                    new SceneDiagnostic("GL1004", DiagnosticSeverity.Error,
                        $"Unknown legacy field '{property}'.", "/" + property),
                ]);
            }
        }
        var migrated = (JsonObject)document.DeepClone();
        migrated["schemaVersion"] = 1;
        migrated["nodes"] ??= new JsonArray();
        migrated["materials"] ??= new JsonArray();
        if (migrated["environment"] is not JsonObject environment)
        {
            environment = new JsonObject();
            migrated["environment"] = environment;
        }
        environment["backgroundColor"] ??= new JsonArray(0.02, 0.022, 0.025);
        environment["ambientColor"] ??= new JsonArray(1, 1, 1);
        environment["ambientIntensity"] ??= 0.2;
        return migrated;
    }
}