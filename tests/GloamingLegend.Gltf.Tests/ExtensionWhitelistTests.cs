// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text;
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Gltf.Tests;

public sealed class ExtensionWhitelistTests
{
    [Fact]
    public void ExportWarnsOnDisallowedExternalExtension()
    {
        using var directory = new TemporaryDirectory();
        var bad = RewriteWithExtension(SampleAsset(), "KHR_materials_clearcoat");
        File.WriteAllBytes(Path.Combine(directory.FullName, "bad.glb"), bad);

        var scene = new SceneBuilder("scene", "Scene")
            .Node("imported", "Imported", NodeKind.Mesh, node => node.External("bad.glb"))
            .Build();
        var result = GltfExporter.ExportWithDiagnostics(scene, directory.FullName);

        var warning = Assert.Single(result.Warnings);
        Assert.Equal(DiagnosticCodes.ExtensionNotAllowed, warning.Code);
        Assert.Equal(DiagnosticSeverity.Warning, warning.Severity);
        Assert.Contains("KHR_materials_clearcoat", warning.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void ExportDoesNotWarnOnWhitelistedExtension()
    {
        using var directory = new TemporaryDirectory();
        var allowed = RewriteWithExtension(SampleAsset(), "KHR_texture_transform");
        File.WriteAllBytes(Path.Combine(directory.FullName, "ok.glb"), allowed);

        var scene = new SceneBuilder("scene", "Scene")
            .Node("imported", "Imported", NodeKind.Mesh, node => node.External("ok.glb"))
            .Build();
        var result = GltfExporter.ExportWithDiagnostics(scene, directory.FullName);

        Assert.DoesNotContain(result.Warnings, warning => warning.Code == DiagnosticCodes.ExtensionNotAllowed);
    }

    private static byte[] SampleAsset()
    {
        return GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
    }

    private static byte[] RewriteWithExtension(byte[] glb, string extension)
    {
        var jsonLength = BitConverter.ToInt32(glb, 12);
        var jsonText = Encoding.UTF8.GetString(glb, 20, jsonLength);
        var json = JsonNode.Parse(jsonText)!.AsObject();
        var used = json["extensionsUsed"] as JsonArray ?? new JsonArray();
        if (!used.Any(item => item?.GetValue<string>() == extension)) used.Add(extension);
        json["extensionsUsed"] = used;

        var newJson = Encoding.UTF8.GetBytes(json.ToJsonString());
        var paddedLength = (newJson.Length + 3) / 4 * 4;
        var jsonChunk = new byte[paddedLength];
        Array.Fill(jsonChunk, (byte)0x20);
        newJson.CopyTo(jsonChunk, 0);

        var binHeader = 20 + jsonLength;
        var binLength = BitConverter.ToInt32(glb, binHeader);
        var bin = glb[(binHeader + 8)..(binHeader + 8 + binLength)];
        var total = 12 + 8 + paddedLength + 8 + bin.Length;

        using var stream = new MemoryStream();
        using var writer = new BinaryWriter(stream);
        writer.Write(0x46546C67);
        writer.Write(2);
        writer.Write(total);
        writer.Write(paddedLength);
        writer.Write(0x4E4F534A);
        writer.Write(jsonChunk);
        writer.Write(bin.Length);
        writer.Write(0x004E4942);
        writer.Write(bin);
        return stream.ToArray();
    }

    private sealed class TemporaryDirectory : IDisposable
    {
        public TemporaryDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-whitelist-");
        }

        public DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}