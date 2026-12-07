using System.Buffers.Binary;
using System.Text;
using GloamingLegend.Budget;
using GloamingLegend.Gltf;
using InteriorScene;
using Xunit;

namespace GloamingLegend.Budget.Tests;

public sealed class BudgetAnalyzerEdgeTests
{
    private static byte[] Glb(string json, byte[]? bin = null, uint? totalOverride = null)
    {
        var jsonBytes = Encoding.UTF8.GetBytes(json);
        var jsonPadded = (jsonBytes.Length + 3) / 4 * 4;
        var binBytes = bin ?? [];
        var binPadded = (binBytes.Length + 3) / 4 * 4;
        var total = 12 + 8 + jsonPadded + (binPadded > 0 ? 8 + binPadded : 0);
        using var stream = new MemoryStream();
        using var writer = new BinaryWriter(stream, Encoding.UTF8, leaveOpen: true);
        writer.Write(0x46546C67u);
        writer.Write(2u);
        writer.Write(totalOverride ?? (uint)total);
        writer.Write((uint)jsonPadded);
        writer.Write(0x4E4F534Au);
        writer.Write(jsonBytes);
        writer.Write(Enumerable.Repeat((byte)0x20, jsonPadded - jsonBytes.Length).ToArray());
        if (binPadded > 0)
        {
            writer.Write((uint)binPadded);
            writer.Write(0x004E4942u);
            writer.Write(binBytes);
            writer.Write(new byte[binPadded - binBytes.Length]);
        }
        writer.Flush();
        return stream.ToArray();
    }

    private static string SceneJson(string nodes = "[]", string meshes = "[]") => $$"""
        {
          "asset":{"version":"2.0"},
          "scene":0,
          "scenes":[{"nodes":{{(nodes == "[]" ? "[]" : "[0]")}}}],
          "nodes":{{nodes}},
          "meshes":{{meshes}}
        }
        """;

    [Theory]
    [InlineData("bad-magic", "GLB1001")]
    [InlineData("bad-version", "GLB1001")]
    [InlineData("bad-length", "GLB1001")]
    public void InvalidHeadersAreRejected(string invalidKind, string code)
    {
        var glb = Glb(SceneJson());
        var bytes = glb.ToArray();
        if (invalidKind == "bad-magic") bytes[0] = 0;
        if (invalidKind == "bad-version") BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(4), 3);
        if (invalidKind == "bad-length") BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(8), (uint)bytes.Length + 4);
        var exception = Assert.Throws<BudgetException>(() => GlbBudgetAnalyzer.Analyze(bytes, new BudgetThresholds()));
        Assert.Equal(code, exception.Code);
    }

    [Fact]
    public void MalformedJsonAndTruncatedGlbAreRejected()
    {
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb("{"), new BudgetThresholds())).Code);
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze([1, 2, 3], new BudgetThresholds())).Code);
    }

    [Fact]
    public void SceneIndexNodeMeshAndCycleFailuresAreReported()
    {
        const string baseJson = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[]}]}
            """;
        var sceneOut = baseJson.Replace("\"scene\":0", "\"scene\":4", StringComparison.Ordinal);
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(sceneOut), new BudgetThresholds())).Code);

        const string nodeOut = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[9]}],"nodes":[],"meshes":[]}
            """;
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(nodeOut), new BudgetThresholds())).Code);

        const string meshOut = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":4}],"meshes":[]}
            """;
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(meshOut), new BudgetThresholds())).Code);

        const string cycle = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"children":[0]}],"meshes":[]}
            """;
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(cycle), new BudgetThresholds())).Code);
    }

    [Fact]
    public void NonTrianglePrimitiveIsUnsupportedAndNotCounted()
    {
        var json = SceneJson("[{\"mesh\":0}]",
            "[{\"primitives\":[{\"mode\":1,\"attributes\":{\"POSITION\":0}}]}]")
            + "\n";
        var report = GlbBudgetAnalyzer.Analyze(Glb(json), new BudgetThresholds());
        Assert.Equal(1, report.DrawCalls);
        Assert.Equal(0, report.Triangles);
        Assert.Contains(report.Warnings, item => item.Code == "GLB1002");
    }

    [Fact]
    public void MissingSceneRootsFallsBackToAllNodes()
    {
        const string json = """
            {"asset":{"version":"2.0"},"scenes":[{}],"nodes":[{}],"meshes":[]}
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json), new BudgetThresholds());
        Assert.Equal(1, report.Nodes);
        Assert.Equal(0, report.DrawCalls);
    }

    [Fact]
    public void JpegTextureMemoryIsEstimated()
    {
        var jpeg = new byte[20];
        jpeg[0] = 0xFF;
        jpeg[1] = 0xD8;
        jpeg[2] = 0xFF;
        jpeg[3] = 0xC0;
        BinaryPrimitives.WriteUInt16BigEndian(jpeg.AsSpan(7), 50);
        BinaryPrimitives.WriteUInt16BigEndian(jpeg.AsSpan(9), 100);
        jpeg[11] = 3;
        const string json = """
            {
              "asset":{"version":"2.0"},
              "scene":0,"scenes":[{"nodes":[]}],"nodes":[],
              "textures":[{"source":0}],
              "images":[{"mimeType":"image/jpeg","bufferView":0}],
              "bufferViews":[{"byteLength":20}]
            }
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json, jpeg), new BudgetThresholds());
        Assert.Equal("estimated", report.TextureMemoryStatus);
        Assert.Equal(80400, report.EstimatedTextureBytes);
    }

    [Fact]
    public void ExternalAndCorruptTexturePathsAreUnsupported()
    {
        const string externalJson = """
            {
              "asset":{"version":"2.0"},
              "scene":0,"scenes":[{"nodes":[]}],"nodes":[],
              "textures":[{"source":0}],
              "images":[{"uri":"texture.png"}],
              "bufferViews":[]
            }
            """;
        var external = GlbBudgetAnalyzer.Analyze(Glb(externalJson), new BudgetThresholds());
        Assert.Equal("unsupported", external.TextureMemoryStatus);
        Assert.Contains(external.Warnings, item => item.Code == "GLB1003");

        const string badViewJson = """
            {
              "asset":{"version":"2.0"},
              "scene":0,"scenes":[{"nodes":[]}],"nodes":[],
              "textures":[{"source":0}],
              "images":[{"mimeType":"image/png","bufferView":3}],
              "bufferViews":[]
            }
            """;
        var badView = GlbBudgetAnalyzer.Analyze(Glb(badViewJson, [1]), new BudgetThresholds());
        Assert.Equal("unsupported", badView.TextureMemoryStatus);
    }

    [Fact]
    public void MeasuredFirstFrameAndWarningsAreSerialized()
    {
        var bytes = GltfExporter.Export(InteriorSceneDefinition.Create());
        var measured = new BudgetMeasurements
        {
            DrawCalls = 30,
            Triangles = 542,
            TextureBytes = 0,
            FirstFrameMs = 4000,
        };
        var report = GlbBudgetAnalyzer.Analyze(bytes,
            new BudgetThresholds { MaxDrawCalls = 3, MaxFirstFrameMs = 3000 }, measured);
        var text = BudgetJsonWriter.Write(report);
        Assert.Contains("\"status\": \"measured\"", text, StringComparison.Ordinal);
        Assert.Contains("\"actualMs\": 4000", text, StringComparison.Ordinal);
        Assert.Contains("\"measuredComparison\"", text, StringComparison.Ordinal);
        Assert.Contains("GLB2005", text, StringComparison.Ordinal);
    }

    [Fact]
    public void MissingPositionAndIndexedTrianglesUseAccessorCounts()
    {
        var missing = SceneJson("[{\"mesh\":0}]", "[{\"primitives\":[{\"attributes\":{}}]}]");
        Assert.Equal(0, GlbBudgetAnalyzer.Analyze(Glb(missing), new BudgetThresholds()).Triangles);

        var indexed = """
            {
              "asset":{"version":"2.0"},"scene":0,
              "scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
              "meshes":[{"primitives":[{"indices":0,"attributes":{"POSITION":1}}]}],
              "accessors":[{"count":6},{"count":4}]
            }
            """;
        Assert.Equal(2, GlbBudgetAnalyzer.Analyze(Glb(indexed), new BudgetThresholds()).Triangles);
    }

    [Fact]
    public void OutOfRangePositionAndIndexAccessorsAreRejected()
    {
        var position = SceneJson("[{\"mesh\":0}]",
            "[{\"primitives\":[{\"attributes\":{\"POSITION\":2}}]}]");
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(position), new BudgetThresholds())).Code);

        var index = SceneJson("[{\"mesh\":0}]",
            "[{\"primitives\":[{\"indices\":2,\"attributes\":{\"POSITION\":0}}]}]");
        Assert.Equal("GLB1001", Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze(Glb(index), new BudgetThresholds())).Code);
    }

    [Fact]
    public void MissingTextureSourceAndInvalidImageRangesAreUnsupported()
    {
        const string missingSource = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[],
             "textures":[{}],"images":[],"bufferViews":[]}
            """;
        var missing = GlbBudgetAnalyzer.Analyze(Glb(missingSource), new BudgetThresholds());
        Assert.Equal("unsupported", missing.TextureMemoryStatus);
        Assert.Contains(missing.Warnings, item => item.Code == "GLB1003");

        const string outside = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[],
             "textures":[{"source":0}],
             "images":[{"mimeType":"image/png","bufferView":0}],
             "bufferViews":[{"byteOffset":40,"byteLength":33}]}
            """;
        Assert.Equal("unsupported",
            GlbBudgetAnalyzer.Analyze(Glb(outside, new byte[4]), new BudgetThresholds()).TextureMemoryStatus);

        var badPng = new byte[33];
        new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }.CopyTo(badPng, 0);
        var corrupt = outside.Replace("\"byteOffset\":40", "\"byteOffset\":0", StringComparison.Ordinal);
        Assert.Equal("unsupported",
            GlbBudgetAnalyzer.Analyze(Glb(corrupt, badPng), new BudgetThresholds()).TextureMemoryStatus);
    }

    [Fact]
    public void CorruptJpegScanDoesNotProduceFakeMemory()
    {
        var badJpeg = new byte[44];
        badJpeg[0] = 0xFF;
        badJpeg[1] = 0xD8;
        for (var index = 2; index < badJpeg.Length; index++) badJpeg[index] = 0;
        const string json = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[],
             "textures":[{"source":0}],
             "images":[{"mimeType":"image/jpeg","bufferView":0}],
             "bufferViews":[{"byteLength":44}]}
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json, badJpeg), new BudgetThresholds());
        Assert.Equal("unsupported", report.TextureMemoryStatus);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(6)]
    public void PngColorTypesHaveDeterministicMemoryEstimates(byte colorType)
    {
        var png = new byte[33];
        new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }.CopyTo(png, 0);
        BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(16), 2);
        BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(20), 2);
        png[25] = colorType;
        const string json = """
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[],
             "textures":[{"source":0}],
             "images":[{"mimeType":"image/png","bufferView":0}],
             "bufferViews":[{"byteLength":33}]}
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json, png), new BudgetThresholds());
        Assert.Equal("estimated", report.TextureMemoryStatus);
        Assert.True(report.EstimatedTextureBytes > 0);
    }

    [Fact]
    public void RuntimeStatsReaderParsesRequiredMeasurements()
    {
        var path = Path.Combine(Path.GetTempPath(), "gloaming-stats-" + Guid.NewGuid().ToString("N") + ".json");
        try
        {
            File.WriteAllText(path, """
                {"drawCalls":3,"triangles":542,"textureBytes":10,"firstFrameMs":12.5}
                """);
            var stats = GlbBudgetAnalyzer.ReadRuntimeStats(path);
            Assert.Equal(3, stats.DrawCalls);
            Assert.Equal(542, stats.Triangles);
            Assert.Equal(10, stats.TextureBytes);
            Assert.Equal(12.5, stats.FirstFrameMs);
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }
}