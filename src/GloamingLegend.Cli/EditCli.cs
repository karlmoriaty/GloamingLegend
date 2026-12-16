// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using GloamingLegend.Safety;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

internal static class EditCli
{
    private const int MaxOperations = 32;
    private const string CodePath = "GLMCP0001";
    private const string CodeHash = "GLMCP0002";
    private const string CodeOperation = "GLMCP0004";
    private const string CodeWrite = "GLMCP0005";

    internal static int Run(string[] args, TextWriter output)
    {
        string? scenePath = null;
        string? operationsPath = null;
        string? expectedHash = null;
        string? snapshotDirectory = null;
        var dryRun = false;
        var json = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--ops":
                    operationsPath = Next(args, ref index, "--ops");
                    break;
                case "--expected-sha256":
                    expectedHash = Next(args, ref index, "--expected-sha256");
                    break;
                case "--snapshot-dir":
                    snapshotDirectory = Next(args, ref index, "--snapshot-dir");
                    break;
                case "--dry-run":
                    dryRun = true;
                    break;
                case "--json":
                    json = true;
                    break;
                default:
                    if (args[index].StartsWith("-", StringComparison.Ordinal))
                    {
                        throw new ArgumentException($"Unknown option '{args[index]}'.");
                    }
                    if (scenePath is not null) throw new ArgumentException("edit accepts exactly one scene path.");
                    scenePath = args[index];
                    break;
            }
        }
        if (scenePath is null) throw new ArgumentException("edit requires a scene JSON path.");
        if (operationsPath is null) throw new ArgumentException("edit requires --ops <operations.json>.");
        if (expectedHash is null) throw new ArgumentException("edit requires --expected-sha256 <sha256>.");
        var source = Path.GetFullPath(scenePath);
        if (!Path.GetExtension(source).Equals(".json", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("edit only accepts a .scene.json path.");
        }

        byte[] originalBytes;
        JsonArray operations;
        try
        {
            originalBytes = File.ReadAllBytes(source);
            operations = ParseOperations(File.ReadAllText(Path.GetFullPath(operationsPath)));
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            output.WriteLine($"{CodePath}: {exception.Message}");
            return 1;
        }
        catch (EditException exception)
        {
            output.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }

        var before = Convert.ToHexString(SHA256.HashData(originalBytes)).ToLowerInvariant();
        if (!string.Equals(before, expectedHash.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            output.WriteLine($"{CodeHash}: scene hash mismatch (expected {expectedHash.Trim()}, actual {before}).");
            return 1;
        }

        SceneDocument scene;
        try
        {
            scene = SceneJsonSerializer.Load(source);
        }
        catch (SceneValidationException exception)
        {
            foreach (var diagnostic in exception.Diagnostics)
            {
                output.WriteLine($"{diagnostic.Code} {diagnostic.Message}");
            }
            return 1;
        }

        var changed = new List<string>();
        try
        {
            Apply(scene, operations, changed);
        }
        catch (EditException exception)
        {
            output.WriteLine($"{exception.Code}: {exception.Message}");
            return 1;
        }
        var validation = SceneValidator.Validate(scene, Path.GetDirectoryName(source));
        if (!validation.IsValid)
        {
            foreach (var diagnostic in validation.Diagnostics.Where(
                static item => item.Severity == DiagnosticSeverity.Error))
            {
                output.WriteLine($"{diagnostic.Code} {diagnostic.Message}");
            }
            return 1;
        }

        var canonical = SceneJsonSerializer.Serialize(scene);
        var written = false;
        string? snapshotId = null;
        var contentChanged = !string.Equals(canonical, Encoding.UTF8.GetString(originalBytes),
            StringComparison.Ordinal);
        if (contentChanged && !dryRun)
        {
            try
            {
                snapshotId = new SnapshotStore(source, snapshotDirectory).Create(SnapshotReason.BeforeAiWrite).Id;
                WriteAtomically(source, Encoding.UTF8.GetBytes(canonical));
                written = true;
            }
            catch (SnapshotException exception)
            {
                output.WriteLine($"{CodeWrite}: {exception.Code} {exception.Message}");
                return 1;
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                output.WriteLine($"{CodeWrite}: {exception.Message}");
                return 1;
            }
        }
        var after = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();

        if (json)
        {
            var payload = new JsonObject
            {
                ["scene"] = Path.GetFileName(source),
                ["dryRun"] = dryRun,
                ["changed"] = new JsonArray(changed.Select(static item => (JsonNode?)JsonValue.Create(item)).ToArray()),
                ["written"] = written,
                ["snapshotId"] = snapshotId,
                ["sha256Before"] = before,
                ["sha256After"] = after,
            };
            output.Write(payload.ToJsonString() + "\n");
        }
        else
        {
            output.WriteLine($"Changed: {changed.Count}");
            foreach (var item in changed) output.WriteLine($"  {item}");
            output.WriteLine($"SHA-256: {before} -> {after}");
            if (dryRun) output.WriteLine("Dry run: no files were written.");
            else if (written) output.WriteLine($"Written: {source}");
            else output.WriteLine("No changes: file left untouched.");
            if (snapshotId is not null) output.WriteLine($"Snapshot: {snapshotId}");
        }
        return 0;
    }

    private static JsonArray ParseOperations(string text)
    {
        JsonNode? node;
        try
        {
            node = JsonNode.Parse(text);
        }
        catch (JsonException exception)
        {
            throw new EditException(CodeOperation, $"operations are not valid JSON: {exception.Message}");
        }
        if (node is not JsonArray operations)
        {
            throw new EditException(CodeOperation, "operations must be a JSON array.");
        }
        if (operations.Count == 0)
        {
            throw new EditException(CodeOperation, "operations must not be empty.");
        }
        if (operations.Count > MaxOperations)
        {
            throw new EditException(CodeOperation, $"operations exceed the {MaxOperations} entry limit.");
        }
        return operations;
    }

    private static void Apply(SceneDocument scene, JsonArray operations, List<string> changed)
    {
        foreach (var item in operations)
        {
            if (item is not JsonObject operation)
            {
                throw new EditException(CodeOperation, "each operation must be a JSON object.");
            }
            var kind = RequireString(operation, "op");
            switch (kind)
            {
                case "setNodeTransform":
                    SetNodeTransform(scene, operation, changed);
                    break;
                case "setLight":
                    SetLight(scene, operation, changed);
                    break;
                case "setMaterial":
                    SetMaterial(scene, operation, changed);
                    break;
                case "setEnvironment":
                    SetEnvironment(scene, operation, changed);
                    break;
                default:
                    throw new EditException(CodeOperation, $"unknown operation '{kind}'.");
            }
        }
    }

    private static void SetNodeTransform(SceneDocument scene, JsonObject operation, List<string> changed)
    {
        RejectUnknown(operation, ["op", "nodeId", "translation", "rotation", "scale"]);
        var node = FindNode(scene, RequireString(operation, "nodeId"));
        var transform = node.Transform;
        if (Has(operation, "translation")) transform.Translation = Vector(operation, "translation", 3);
        if (Has(operation, "rotation")) transform.Rotation = Vector(operation, "rotation", 4);
        if (Has(operation, "scale")) transform.Scale = Vector(operation, "scale", 3);
        node.Transform = transform;
        changed.Add($"setNodeTransform {node.Id}");
    }

    private static void SetLight(SceneDocument scene, JsonObject operation, List<string> changed)
    {
        RejectUnknown(operation, ["op", "nodeId", "color", "intensity", "range", "innerConeAngle", "outerConeAngle"]);
        var node = FindNode(scene, RequireString(operation, "nodeId"));
        var light = node.Light ?? throw new EditException(CodeOperation, $"node '{node.Id}' has no light.");
        if (Has(operation, "color")) light.Color = Vector(operation, "color", 3);
        if (Has(operation, "intensity")) light.Intensity = Number(operation, "intensity");
        if (Has(operation, "range")) light.Range = Number(operation, "range");
        if (Has(operation, "innerConeAngle")) light.InnerConeAngle = Number(operation, "innerConeAngle");
        if (Has(operation, "outerConeAngle")) light.OuterConeAngle = Number(operation, "outerConeAngle");
        node.Light = light;
        changed.Add($"setLight {node.Id}");
    }

    private static void SetMaterial(SceneDocument scene, JsonObject operation, List<string> changed)
    {
        RejectUnknown(operation, ["op", "materialId", "baseColor", "metallic", "roughness", "emissive",
            "doubleSided", "alphaMode", "alphaCutoff"]);
        var id = RequireString(operation, "materialId");
        var material = scene.Materials.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.Ordinal))
            ?? throw new EditException(CodeOperation, $"material '{id}' does not exist.");
        if (Has(operation, "baseColor")) material.BaseColor = Vector(operation, "baseColor", 4);
        if (Has(operation, "metallic")) material.Metallic = Number(operation, "metallic");
        if (Has(operation, "roughness")) material.Roughness = Number(operation, "roughness");
        if (Has(operation, "emissive")) material.Emissive = Vector(operation, "emissive", 3);
        if (Has(operation, "doubleSided")) material.DoubleSided = Bool(operation, "doubleSided");
        if (Has(operation, "alphaMode")) material.AlphaMode = ParseEnum<AlphaMode>(operation, "alphaMode");
        if (Has(operation, "alphaCutoff")) material.AlphaCutoff = Number(operation, "alphaCutoff");
        changed.Add($"setMaterial {material.Id}");
    }

    private static void SetEnvironment(SceneDocument scene, JsonObject operation, List<string> changed)
    {
        RejectUnknown(operation, ["op", "backgroundColor", "ambientColor", "ambientIntensity", "toneMapping",
            "exposure", "preset"]);
        var environment = scene.Environment;
        if (Has(operation, "backgroundColor")) environment.BackgroundColor = Vector(operation, "backgroundColor", 3);
        if (Has(operation, "ambientColor")) environment.AmbientColor = Vector(operation, "ambientColor", 3);
        if (Has(operation, "ambientIntensity")) environment.AmbientIntensity = Number(operation, "ambientIntensity");
        if (Has(operation, "toneMapping"))
        {
            environment.ToneMapping = ParseEnum<ToneMappingKind>(operation, "toneMapping");
        }
        if (Has(operation, "exposure")) environment.Exposure = Number(operation, "exposure");
        if (Has(operation, "preset")) environment.Preset = RequireString(operation, "preset");
        changed.Add("setEnvironment");
    }

    private static SceneNode FindNode(SceneDocument scene, string id)
    {
        return scene.Nodes.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.Ordinal))
            ?? throw new EditException(CodeOperation,
                $"node '{id}' does not exist; available: " +
                $"{string.Join(", ", scene.Nodes.Select(static item => item.Id))}.");
    }

    private static void RejectUnknown(JsonObject operation, string[] allowed)
    {
        foreach (var property in operation)
        {
            if (!allowed.Contains(property.Key, StringComparer.Ordinal))
            {
                throw new EditException(CodeOperation, $"unknown field '{property.Key}' in operation.");
            }
        }
    }

    private static bool Has(JsonObject operation, string name) => operation.ContainsKey(name);

    private static string RequireString(JsonObject operation, string name)
    {
        if (!operation.TryGetPropertyValue(name, out var node) || node is not JsonValue value
            || !value.TryGetValue<string>(out var text) || string.IsNullOrWhiteSpace(text))
        {
            throw new EditException(CodeOperation, $"'{name}' must be a non-empty string.");
        }
        return text;
    }

    private static double Number(JsonObject operation, string name)
    {
        if (!operation.TryGetPropertyValue(name, out var node) || node is not JsonValue value
            || !value.TryGetValue<double>(out var number) || !double.IsFinite(number))
        {
            throw new EditException(CodeOperation, $"'{name}' must be a finite number.");
        }
        return number;
    }

    private static bool Bool(JsonObject operation, string name)
    {
        if (!operation.TryGetPropertyValue(name, out var node) || node is not JsonValue value
            || !value.TryGetValue<bool>(out var flag))
        {
            throw new EditException(CodeOperation, $"'{name}' must be a boolean.");
        }
        return flag;
    }

    private static IReadOnlyList<double> Vector(JsonObject operation, string name, int length)
    {
        if (!operation.TryGetPropertyValue(name, out var node) || node is not JsonArray array
            || array.Count != length)
        {
            throw new EditException(CodeOperation, $"'{name}' must be an array of {length} numbers.");
        }
        var values = new double[length];
        for (var index = 0; index < length; index++)
        {
            if (array[index] is not JsonValue value || !value.TryGetValue<double>(out var number)
                || !double.IsFinite(number))
            {
                throw new EditException(CodeOperation, $"'{name}[{index}]' must be a finite number.");
            }
            values[index] = number;
        }
        return values;
    }

    private static T ParseEnum<T>(JsonObject operation, string name) where T : struct, Enum
    {
        var text = RequireString(operation, name);
        if (int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out _)
            || !Enum.TryParse<T>(text, ignoreCase: true, out var value) || !Enum.IsDefined(value))
        {
            throw new EditException(CodeOperation,
                $"'{name}' must be one of: {string.Join(", ", Enum.GetNames<T>())}.");
        }
        return value;
    }

    private static void WriteAtomically(string path, byte[] bytes)
    {
        var temporary = path + ".tmp-" + Guid.NewGuid().ToString("N");
        try
        {
            File.WriteAllBytes(temporary, bytes);
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static string Next(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }

    private sealed class EditException : Exception
    {
        internal EditException(string code, string message) : base(message)
        {
            Code = code;
        }

        internal string Code { get; }
    }
}