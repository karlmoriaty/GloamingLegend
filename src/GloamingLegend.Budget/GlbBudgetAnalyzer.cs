// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Buffers.Binary;
using System.Text;
using System.Text.Json.Nodes;

namespace GloamingLegend.Budget;

public static class GlbBudgetAnalyzer
{
    private const uint GlbMagic = 0x46546C67;
    private const uint JsonChunk = 0x4E4F534A;
    private const uint BinChunk = 0x004E4942;

    public static BudgetReport Analyze(byte[] glb, BudgetThresholds thresholds,
        BudgetMeasurements? measured = null, string? sourceName = null, SplatBudgetReport? splat = null)
    {
        var document = ParseGlb(glb);
        var root = document.Json;
        var scenes = root["scenes"] as JsonArray;
        var nodes = root["nodes"] as JsonArray ?? [];
        var meshes = root["meshes"] as JsonArray ?? [];
        var materials = root["materials"] as JsonArray ?? [];
        var textures = root["textures"] as JsonArray ?? [];
        var accessors = root["accessors"] as JsonArray ?? [];
        var warnings = new List<BudgetWarning>();
        var sceneIndex = root["scene"]?.GetValue<int>() ?? 0;
        if (scenes is { Count: > 0 } && sceneIndex >= scenes.Count)
        {
            throw new BudgetException("GLB1001", $"Default scene index {sceneIndex} is out of range.");
        }
        var sceneNode = scenes is { Count: > 0 } ? scenes[sceneIndex] as JsonObject : null;
        var roots = sceneNode?["nodes"] as JsonArray;
        var rootIndexes = roots is { Count: > 0 }
            ? roots.Select(item => item!.GetValue<int>()).ToArray()
            : Enumerable.Range(0, nodes.Count).ToArray();

        var drawCalls = 0;
        var triangles = 0;
        foreach (var rootIndex in rootIndexes)
        {
            Traverse(rootIndex, []);
        }
        var allTextureBytes = EstimateTextureBytes(root, document.BinBytes, warnings);
        var textureStatus = warnings.Any(item => item.Code == "GLB1003") ? "unsupported" : "estimated";
        var estimateFirstFrame = 50 + triangles / 1000.0 * 0.5 + drawCalls * 0.1 + allTextureBytes / 1024 / 1024 * 1.0;

        var checks = new List<BudgetMetricCheck>();
        var warningsBeforeComparison = warnings.Count;
        var (max, actual, code) = (thresholds.MaxDrawCalls, drawCalls, "GLB2001");
        checks.Add(new BudgetMetricCheck(Check(actual, max), actual, max));
        if (actual > max) warnings.Add(new BudgetWarning(code, $"Draw calls {actual} exceed budget {max}."));

        (max, actual, code) = (thresholds.MaxTriangles, triangles, "GLB2002");
        checks.Add(new BudgetMetricCheck(Check(actual, max), actual, max));
        if (actual > max) warnings.Add(new BudgetWarning(code, $"Triangles {actual} exceed budget {max}."));

        var textureMib = allTextureBytes / 1024 / 1024;
        checks.Add(new BudgetMetricCheck(textureStatus == "unsupported" ? "unsupported" : Check(textureMib, thresholds.MaxTextureMib),
            textureMib, thresholds.MaxTextureMib));
        if (textureStatus != "unsupported" && textureMib > thresholds.MaxTextureMib)
        {
            warnings.Add(new BudgetWarning("GLB2003", $"Estimated texture memory {textureMib:F2} MiB exceeds budget {thresholds.MaxTextureMib:F2} MiB."));
        }

        var firstFrameCheck = measured is null
            ? new BudgetMetricCheck("waiting-for-measurement", 0, thresholds.MaxFirstFrameMs)
            : new BudgetMetricCheck(Check(measured.FirstFrameMs, thresholds.MaxFirstFrameMs), measured.FirstFrameMs, thresholds.MaxFirstFrameMs);
        checks.Add(firstFrameCheck);
        if (measured is not null && measured.FirstFrameMs > thresholds.MaxFirstFrameMs)
        {
            warnings.Add(new BudgetWarning("GLB2004", $"First frame {measured.FirstFrameMs:F2} ms exceeds budget {thresholds.MaxFirstFrameMs:F0} ms."));
        }

        var comparison = new List<MeasuredComparison>();
        if (measured is not null)
        {
            Compare("drawCalls", drawCalls, measured.DrawCalls, comparison, warnings);
            Compare("triangles", triangles, measured.Triangles, comparison, warnings);
            Compare("textureBytes", allTextureBytes, measured.TextureBytes, comparison, warnings);
        }

        if (splat is not null)
        {
            if (splat.GaussiansExceeded)
            {
                warnings.Add(new BudgetWarning("SPLAT2001",
                    $"Splat Gaussians {splat.GaussianCount} exceed budget {splat.Checks[0].Max:F0}."));
            }
            if (splat.RuntimeExceeded)
            {
                warnings.Add(new BudgetWarning("SPLAT2002",
                    $"Splat runtime memory {splat.RuntimeBytes / 1024 / 1024:F3} MiB exceeds budget {splat.Checks[1].Max:F2} MiB."));
            }
        }

        var sceneId = sceneNode?["extras"]?["gloamingLegend"]?["sceneId"]?.GetValue<string>();
        return new BudgetReport
        {
            Profile = BudgetProfiles.Name(thresholds.Profile),
            Scene = sceneId ?? Path.GetFileNameWithoutExtension(sourceName ?? "scene"),
            Input = Path.GetFileName(sourceName ?? "scene.glb"),
            Bytes = glb.LongLength,
            Nodes = nodes.Count,
            Meshes = meshes.Count,
            Materials = materials.Count,
            Textures = textures.Count,
            DrawCalls = drawCalls,
            Triangles = triangles,
            TextureMemoryStatus = textureStatus,
            EstimatedTextureBytes = allTextureBytes,
            FirstFrameEstimateMs = Math.Round(estimateFirstFrame, 2),
            MeasuredFirstFrameMs = measured?.FirstFrameMs,
            FirstFrameTargetMs = thresholds.MaxFirstFrameMs,
            Checks = checks,
            Warnings = warnings,
            MeasuredComparison = comparison,
            Splat = splat,
        };

        void Traverse(int nodeIndex, HashSet<int> path)
        {
            if (nodeIndex < 0 || nodeIndex >= nodes.Count)
            {
                throw new BudgetException("GLB1001", $"Node index {nodeIndex} is out of range.");
            }
            if (!path.Add(nodeIndex)) throw new BudgetException("GLB1001", "GLB node graph contains a cycle.");
            var node = nodes[nodeIndex] as JsonObject;
            if (node?["mesh"] is JsonValue meshValue)
            {
                var meshIndex = meshValue.GetValue<int>();
                if (meshIndex < 0 || meshIndex >= meshes.Count)
                {
                    throw new BudgetException("GLB1001", $"Mesh index {meshIndex} is out of range.");
                }
                var primitives = meshes[meshIndex]?["primitives"] as JsonArray ?? [];
                drawCalls += primitives.Count;
                foreach (var primitiveNode in primitives)
                {
                    if (primitiveNode is not JsonObject primitive) continue;
                    var mode = primitive["mode"]?.GetValue<int>() ?? 4;
                    if (mode != 4)
                    {
                        warnings.Add(new BudgetWarning("GLB1002", $"Primitive mode {mode} is not supported and was not counted."));
                        continue;
                    }
                    triangles += PrimitiveTriangles(primitive, accessors);
                }
            }
            if (node?["children"] is JsonArray children)
            {
                foreach (var childNode in children)
                {
                    Traverse(childNode!.GetValue<int>(), path);
                }
            }
            path.Remove(nodeIndex);
        }
    }

    public static BudgetMeasurements ReadRuntimeStats(string path)
    {
        using var document = System.Text.Json.JsonDocument.Parse(File.ReadAllBytes(path));
        var root = document.RootElement;
        return new BudgetMeasurements
        {
            DrawCalls = root.GetProperty("drawCalls").GetInt32(),
            Triangles = root.GetProperty("triangles").GetInt32(),
            TextureBytes = root.GetProperty("textureBytes").GetDouble(),
            FirstFrameMs = root.GetProperty("firstFrameMs").GetDouble(),
        };
    }

    private static int PrimitiveTriangles(JsonObject primitive, JsonArray accessors)
    {
        JsonNode? accessorNode;
        if (primitive["indices"] is { } indices)
        {
            var index = indices.GetValue<int>();
            if (index < 0 || index >= accessors.Count) throw new BudgetException("GLB1001", "Triangle index accessor is out of range.");
            accessorNode = accessors[index];
        }
        else
        {
            var position = primitive["attributes"]?["POSITION"];
            if (position is null) return 0;
            var value = position.GetValue<int>();
            if (value < 0 || value >= accessors.Count) throw new BudgetException("GLB1001", "Triangle position accessor is out of range.");
            accessorNode = accessors[value];
        }
        var count = accessorNode?["count"]?.GetValue<int>() ?? 0;
        return count / 3;
    }

    private static double EstimateTextureBytes(JsonObject root, byte[] bin, List<BudgetWarning> warnings)
    {
        var images = root["images"] as JsonArray;
        var textures = root["textures"] as JsonArray;
        if (images is null || textures is null || textures.Count == 0) return 0;
        var bufferViews = root["bufferViews"] as JsonArray ?? [];
        var seen = new HashSet<int>();
        double total = 0;
        foreach (var textureNode in textures)
        {
            var source = textureNode?["source"]?.GetValue<int>();
            if (source is null || !seen.Add(source.Value) || source.Value < 0 || source.Value >= images.Count)
            {
                warnings.Add(new BudgetWarning("GLB1003", "Texture source is missing or out of range; texture memory cannot be estimated."));
                continue;
            }
            var image = images[source.Value] as JsonObject;
            var mime = image?["mimeType"]?.GetValue<string>() ?? "";
            if (image?["bufferView"] is not JsonValue viewValue ||
                !string.Equals(mime, "image/png", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(mime, "image/jpeg", StringComparison.OrdinalIgnoreCase))
            {
                warnings.Add(new BudgetWarning("GLB1003", $"Image {source.Value} is external or unsupported; texture memory cannot be estimated."));
                continue;
            }
            var viewIndex = viewValue.GetValue<int>();
            if (viewIndex < 0 || viewIndex >= bufferViews.Count)
            {
                warnings.Add(new BudgetWarning("GLB1003", $"Image {source.Value} bufferView is out of range."));
                continue;
            }
            var view = bufferViews[viewIndex] as JsonObject;
            var offset = view?["byteOffset"]?.GetValue<int>() ?? 0;
            var length = view?["byteLength"]?.GetValue<int>() ?? 0;
            if (offset < 0 || length <= 0 || offset + length > bin.Length)
            {
                warnings.Add(new BudgetWarning("GLB1003", $"Image {source.Value} bytes are outside the GLB binary chunk."));
                continue;
            }
            var bytes = bin.AsSpan(offset, length);
            var (width, height, channels) = string.Equals(mime, "image/png", StringComparison.OrdinalIgnoreCase)
                ? ParsePng(bytes)
                : ParseJpeg(bytes);
            if (width <= 0 || height <= 0 || channels <= 0)
            {
                warnings.Add(new BudgetWarning("GLB1003", $"Image {source.Value} dimensions could not be parsed."));
                continue;
            }
            total += width * (double)height * channels * 4 * 1.34;
        }
        return Math.Round(total);
    }

    private static (int Width, int Height, int Channels) ParsePng(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 33 || !bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })) return default;
        var width = (int)BinaryPrimitives.ReadUInt32BigEndian(bytes.Slice(16, 4));
        var height = (int)BinaryPrimitives.ReadUInt32BigEndian(bytes.Slice(20, 4));
        var colorType = bytes[25];
        var channels = colorType switch { 0 => 1, 2 => 3, 3 => 4, 4 => 2, 6 => 4, _ => 4 };
        return (width, height, channels);
    }

    private static (int Width, int Height, int Channels) ParseJpeg(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8) return default;
        var offset = 2;
        while (offset + 8 < bytes.Length)
        {
            if (bytes[offset] != 0xFF)
            {
                offset++;
                continue;
            }
            var marker = bytes[offset + 1];
            if (marker is 0xC0 or 0xC1 or 0xC2 or 0xC3 or 0xC5 or 0xC6 or 0xC7
                or 0xC9 or 0xCA or 0xCB or 0xCD or 0xCE or 0xCF)
            {
                var height = BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(offset + 5, 2));
                var width = BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(offset + 7, 2));
                var channels = bytes[offset + 9];
                return (width, height, channels);
            }
            if (offset + 3 >= bytes.Length) break;
            var segmentLength = BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(offset + 2, 2));
            offset += 2 + segmentLength;
        }
        return default;
    }

    private static (JsonObject Json, byte[] BinBytes) ParseGlb(byte[] bytes)
    {
        if (bytes.Length < 20 || BinaryPrimitives.ReadUInt32LittleEndian(bytes) != GlbMagic)
        {
            throw new BudgetException("GLB1001", "GLB magic or header is invalid.");
        }
        if (BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(4)) != 2)
        {
            throw new BudgetException("GLB1001", "Only GLB version 2 is supported.");
        }
        if (BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(8)) != bytes.Length)
        {
            throw new BudgetException("GLB1001", "GLB total length does not match the file.");
        }
        var offset = 12;
        JsonObject? json = null;
        byte[] bin = [];
        while (offset < bytes.Length)
        {
            if (offset + 8 > bytes.Length) throw new BudgetException("GLB1001", "GLB chunk header is truncated.");
            var length = (int)BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset));
            var type = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset + 4));
            if (offset + 8 + length > bytes.Length) throw new BudgetException("GLB1001", "GLB chunk exceeds file length.");
            var chunk = bytes.AsSpan(offset + 8, length);
            if (type == JsonChunk)
            {
                try
                {
                    var text = Encoding.UTF8.GetString(chunk).TrimEnd('\0', ' ');
                    json = JsonNode.Parse(text) as JsonObject
                        ?? throw new BudgetException("GLB1001", "GLB JSON chunk is not an object.");
                }
                catch (System.Text.Json.JsonException exception)
                {
                    throw new BudgetException("GLB1001", $"GLB JSON chunk is invalid: {exception.Message}");
                }
            }
            else if (type == BinChunk)
            {
                bin = chunk.ToArray();
            }
            offset += 8 + length;
        }
        if (json is null) throw new BudgetException("GLB1001", "GLB JSON chunk is missing.");
        return (json, bin);
    }

    private static void Compare(string metric, double estimated, double measured,
        List<MeasuredComparison> result, List<BudgetWarning> warnings)
    {
        if (measured < 0) return;
        var deviation = Math.Abs(estimated - measured) / Math.Max(measured, 1) * 100;
        var status = deviation <= 15 ? "pass" : "warn";
        result.Add(new MeasuredComparison(metric, estimated, measured, Math.Round(deviation, 2), status));
        if (status == "warn")
        {
            warnings.Add(new BudgetWarning("GLB2005", $"Estimated {metric} deviates {deviation:F2}% from runtime measurement (>15%)."));
        }
    }

    private static string Check(double actual, double max) => actual <= max ? "pass" : "warn";
}