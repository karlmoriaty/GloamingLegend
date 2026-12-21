using System.Buffers.Binary;
using System.Text;
using System.Text.Json.Nodes;
using GloamingLegend.Budget;
using GloamingLegend.Gltf;
using InteriorScene;
using Xunit;

namespace GloamingLegend.Budget.Tests;

public sealed class BudgetAnalyzerTests
{
    private static byte[] InteriorGlb() => GltfExporter.Export(InteriorSceneDefinition.Create());

    private static byte[] Glb(string json, byte[]? bin = null)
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
        writer.Write((uint)total);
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

    [Fact]
    public void InteriorSampleHasStableStructuralBudget()
    {
        var report = GlbBudgetAnalyzer.Analyze(InteriorGlb(), new BudgetThresholds());
        Assert.Equal("interior", report.Scene);
        Assert.Equal(10, report.Nodes);
        Assert.Equal(3, report.Meshes);
        Assert.Equal(3, report.Materials);
        Assert.Equal(3, report.DrawCalls);
        Assert.Equal(542, report.Triangles);
        Assert.Equal(0, report.Textures);
        Assert.Equal(0, report.EstimatedTextureBytes);
        Assert.Empty(report.Warnings);
    }

    [Fact]
    public void RuntimeComparisonMatchesBrowserBaselineWithinTolerance()
    {
        var measured = new BudgetMeasurements
        {
            DrawCalls = 3,
            Triangles = 542,
            TextureBytes = 0,
            FirstFrameMs = 100,
        };
        var report = GlbBudgetAnalyzer.Analyze(InteriorGlb(), new BudgetThresholds(), measured);
        Assert.Empty(report.Warnings);
        Assert.All(report.MeasuredComparison, item =>
        {
            Assert.Equal("pass", item.Status);
            Assert.InRange(item.DeviationPercent, 0, 15);
        });
        Assert.Equal("measured", report.MeasuredFirstFrameMs is null ? "unmeasured" : "measured");
    }

    [Fact]
    public void BudgetWarningsAreStableAndDoNotHideMetricValues()
    {
        var measured = new BudgetMeasurements
        {
            DrawCalls = 3,
            Triangles = 600,
            TextureBytes = 10,
            FirstFrameMs = 4_000,
        };
        var thresholds = new BudgetThresholds
        {
            MaxDrawCalls = 2,
            MaxTriangles = 100,
            MaxTextureMib = 0.000001,
            MaxFirstFrameMs = 3_000,
        };
        var report = GlbBudgetAnalyzer.Analyze(InteriorGlb(), thresholds, measured);
        var codes = report.Warnings.Select(item => item.Code).ToHashSet(StringComparer.Ordinal);
        Assert.Contains("GLB2001", codes);
        Assert.Contains("GLB2002", codes);
        Assert.Contains("GLB2004", codes);
        Assert.Contains("GLB2005", codes);
        Assert.DoesNotContain("GLB2003", codes);
        Assert.True(report.HasWarnings);
    }

    [Fact]
    public void ReportJsonIsDeterministicAndSchemaStable()
    {
        var report = GlbBudgetAnalyzer.Analyze(InteriorGlb(), new BudgetThresholds(), sourceName: "interior.glb");
        var first = BudgetJsonWriter.Write(report);
        var second = BudgetJsonWriter.Write(report);
        Assert.Equal(first, second);
        var root = JsonNode.Parse(first)!.AsObject();
        Assert.Equal(1, root["schemaVersion"]!.GetValue<int>());
        Assert.Equal(3, root["counts"]!["drawCalls"]!.GetValue<int>());
        Assert.Equal(542, root["counts"]!["triangles"]!.GetValue<int>());
        Assert.Equal("interior.glb", root["input"]!.GetValue<string>());
    }

    [Fact]
    public void BudgetProfilesExposeDocumentedThresholds()
    {
        var interactive = BudgetProfiles.For(BudgetProfile.Interactive);
        Assert.Equal(BudgetProfile.Interactive, interactive.Profile);
        Assert.Equal(1500, interactive.MaxDrawCalls);
        Assert.Equal(1_500_000, interactive.MaxTriangles);
        Assert.Equal(256, interactive.MaxTextureMib);
        Assert.Equal(3_000, interactive.MaxFirstFrameMs);

        var low = BudgetProfiles.For(BudgetProfile.Low);
        Assert.Equal(BudgetProfile.Low, low.Profile);
        Assert.Equal(300, low.MaxDrawCalls);
        Assert.Equal(300_000, low.MaxTriangles);
        Assert.Equal(64, low.MaxTextureMib);

        var cinematic = BudgetProfiles.For(BudgetProfile.Cinematic);
        Assert.Equal(BudgetProfile.Cinematic, cinematic.Profile);
        Assert.Equal(4_000, cinematic.MaxDrawCalls);
        Assert.Equal(4_000_000, cinematic.MaxTriangles);
        Assert.Equal(512, cinematic.MaxTextureMib);
        Assert.Equal(5_000, cinematic.MaxFirstFrameMs);

        Assert.Equal(BudgetProfile.Interactive, BudgetProfiles.Parse("interactive"));
        Assert.Equal(BudgetProfile.Low, BudgetProfiles.Parse(" LOW "));
        Assert.Equal(BudgetProfile.Cinematic, BudgetProfiles.Parse("Cinematic"));
        Assert.Throws<ArgumentException>(() => BudgetProfiles.Parse("ultra"));
        Assert.Equal("interactive", BudgetProfiles.Name(BudgetProfile.Interactive));
        Assert.Equal("low", BudgetProfiles.Name(BudgetProfile.Low));
        Assert.Equal("cinematic", BudgetProfiles.Name(BudgetProfile.Cinematic));
    }

    [Fact]
    public void ReportCarriesTheSelectedProfileAndRespectsItsLimits()
    {
        var report = GlbBudgetAnalyzer.Analyze(InteriorGlb(), BudgetProfiles.For(BudgetProfile.Low), sourceName: "interior.glb");
        Assert.Equal("low", report.Profile);
        Assert.Empty(report.Warnings);
        var root = JsonNode.Parse(BudgetJsonWriter.Write(report))!.AsObject();
        Assert.Equal("low", root["profile"]!.GetValue<string>());
        Assert.Equal(1500, new BudgetThresholds().MaxDrawCalls);

        var strict = BudgetProfiles.For(BudgetProfile.Low) with { MaxDrawCalls = 2 };
        var warned = GlbBudgetAnalyzer.Analyze(InteriorGlb(), strict);
        Assert.Contains(warned.Warnings, item => item.Code == "GLB2001");
        Assert.Equal("low", warned.Profile);
    }

    [Fact]
    public void InvalidGlbIsRejected()
    {
        var exception = Assert.Throws<BudgetException>(() =>
            GlbBudgetAnalyzer.Analyze([0, 1, 2, 3], new BudgetThresholds()));
        Assert.Equal("GLB1001", exception.Code);
    }

    [Fact]
    public void EmbeddedPngDimensionsDriveTextureBudget()
    {
        var png = new byte[33];
        new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }.CopyTo(png, 0);
        BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(8), 13);
        Encoding.ASCII.GetBytes("IHDR").CopyTo(png, 12);
        BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(16), 100);
        BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(20), 50);
        png[24] = 8;
        png[25] = 6;
        var json = """
            {
              "asset":{"version":"2.0"},
              "scene":0,
              "scenes":[{"nodes":[]}],
              "nodes":[],
              "textures":[{"source":0}],
              "images":[{"mimeType":"image/png","bufferView":0}],
              "bufferViews":[{"byteLength":33}]
            }
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json, png),
            new BudgetThresholds { MaxTextureMib = 0.001 });
        Assert.Equal("estimated", report.TextureMemoryStatus);
        Assert.Equal(107200, report.EstimatedTextureBytes);
        Assert.Contains(report.Warnings, item => item.Code == "GLB2003");
    }

    [Fact]
    public void UnsupportedTextureIsNotReportedAsZeroPass()
    {
        var json = """
            {
              "asset":{"version":"2.0"},
              "scene":0,
              "scenes":[{"nodes":[]}],
              "nodes":[],
              "textures":[{"source":0}],
              "images":[{"mimeType":"image/ktx2","bufferView":0}],
              "bufferViews":[{"byteLength":4}]
            }
            """;
        var report = GlbBudgetAnalyzer.Analyze(Glb(json, [1, 2, 3, 4]), new BudgetThresholds());
        Assert.Equal("unsupported", report.TextureMemoryStatus);
        Assert.Contains(report.Warnings, item => item.Code == "GLB1003");
    }
}