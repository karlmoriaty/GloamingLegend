// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text;
using GloamingLegend.Gltf;
using InteriorScene;
using Xunit;

namespace GloamingLegend.Budget.Tests;

public sealed class SplatBudgetTests
{
    private const string SampleSplat =
        """{"version":1,"format":"ply","gaussianCount":48,"runtimeAttributes":{"estimatedBytes":2688},"budget":{"profile":"interactive","status":"pass"}}""";

    [Fact]
    public void ParsesSplatImportJsonAndAppliesProfileThresholds()
    {
        var thresholds = BudgetProfiles.For(BudgetProfile.Interactive);
        var report = SplatBudgetAnalyzer.Analyze(Encoding.UTF8.GetBytes(SampleSplat), thresholds);
        Assert.True(report.Passed);
        Assert.Equal("pass", report.Status);
        Assert.Equal("interactive", report.Profile);
        Assert.Equal(48, report.GaussianCount);
        Assert.Equal(2688, report.RuntimeBytes);
        Assert.False(report.GaussiansExceeded);
        Assert.False(report.RuntimeExceeded);
        Assert.Collection(report.Checks,
            check =>
            {
                Assert.Equal("gaussianCount", check.Metric);
                Assert.Equal(48, check.Actual);
                Assert.Equal(500_000, check.Max);
                Assert.Equal("pass", check.Status);
            },
            check =>
            {
                Assert.Equal("runtimeMib", check.Metric);
                Assert.Equal(0.003, check.Actual);
                Assert.Equal(128, check.Max);
                Assert.Equal("pass", check.Status);
            });

        var low = BudgetProfiles.For(BudgetProfile.Low);
        Assert.True(SplatBudgetAnalyzer.Evaluate(150_000, 32L * 1024 * 1024, low).Passed);
        var lowOverGaussians = SplatBudgetAnalyzer.Evaluate(150_001, 32L * 1024 * 1024, low);
        Assert.False(lowOverGaussians.Passed);
        Assert.True(lowOverGaussians.GaussiansExceeded);
        Assert.False(lowOverGaussians.RuntimeExceeded);
        var lowOverRuntime = SplatBudgetAnalyzer.Evaluate(150_000, 32L * 1024 * 1024 + 1, low);
        Assert.False(lowOverRuntime.Passed);
        Assert.False(lowOverRuntime.GaussiansExceeded);
        Assert.True(lowOverRuntime.RuntimeExceeded);

        var cinematic = BudgetProfiles.For(BudgetProfile.Cinematic);
        Assert.Equal(2_000_000, cinematic.MaxSplatGaussians);
        Assert.Equal(512, cinematic.MaxSplatRuntimeMib);
        Assert.True(SplatBudgetAnalyzer.Evaluate(2_000_000, 512L * 1024 * 1024, cinematic).Passed);
        Assert.False(SplatBudgetAnalyzer.Evaluate(2_000_001, 0, cinematic).Passed);
    }

    [Fact]
    public void OversizedSplatReportWarnsInGlbBudgetAndSerializes()
    {
        var bytes = GltfExporter.Export(InteriorSceneDefinition.Create());
        var thresholds = BudgetProfiles.For(BudgetProfile.Interactive);

        var passingSplat = SplatBudgetAnalyzer.Analyze(Encoding.UTF8.GetBytes(SampleSplat), thresholds);
        var passReport = GlbBudgetAnalyzer.Analyze(bytes, thresholds, splat: passingSplat);
        Assert.False(passReport.HasWarnings);
        var passJson = BudgetJsonWriter.Write(passReport);
        Assert.Contains("\"splat\"", passJson, StringComparison.Ordinal);
        Assert.Contains("\"status\": \"pass\"", passJson, StringComparison.Ordinal);
        Assert.Contains("\"metric\": \"gaussianCount\"", passJson, StringComparison.Ordinal);
        Assert.DoesNotContain("SPLAT2001", passJson, StringComparison.Ordinal);

        var oversized = SplatBudgetAnalyzer.Evaluate(500_001, 200L * 1024 * 1024, thresholds);
        Assert.False(oversized.Passed);
        Assert.True(oversized.GaussiansExceeded);
        Assert.True(oversized.RuntimeExceeded);
        var warned = GlbBudgetAnalyzer.Analyze(bytes, thresholds, splat: oversized);
        Assert.True(warned.HasWarnings);
        Assert.NotNull(warned.Splat);
        Assert.Contains(warned.Warnings, item => item.Code == "SPLAT2001");
        Assert.Contains(warned.Warnings, item => item.Code == "SPLAT2002");
        Assert.Equal(4, warned.Checks.Count);
        var json = BudgetJsonWriter.Write(warned);
        Assert.Contains("\"status\": \"fail\"", json, StringComparison.Ordinal);
        Assert.Contains("\"runtimeMib\": 200", json, StringComparison.Ordinal);
        Assert.Contains("\"actual\": 500001", json, StringComparison.Ordinal);
        Assert.Contains("SPLAT2001", json, StringComparison.Ordinal);
        Assert.Contains("SPLAT2002", json, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsMalformedSplatReports()
    {
        var thresholds = new BudgetThresholds();
        var invalid = new[]
        {
            "",
            "not json",
            "[]",
            """{"gaussianCount":1,"runtimeAttributes":{"estimatedBytes":1}}""",
            """{"version":2,"gaussianCount":1,"runtimeAttributes":{"estimatedBytes":1}}""",
            """{"version":1,"gaussianCount":-1,"runtimeAttributes":{"estimatedBytes":1}}""",
            """{"version":1,"gaussianCount":1.5,"runtimeAttributes":{"estimatedBytes":1}}""",
            """{"version":1,"gaussianCount":"1","runtimeAttributes":{"estimatedBytes":1}}""",
            """{"version":1,"gaussianCount":1}""",
            """{"version":1,"gaussianCount":1,"runtimeAttributes":[]}""",
            """{"version":1,"gaussianCount":1,"runtimeAttributes":{"estimatedBytes":-1}}""",
            """{"version":1,"gaussianCount":1,"runtimeAttributes":{"estimatedBytes":"x"}}""",
        };
        foreach (var document in invalid)
        {
            var exception = Assert.Throws<BudgetException>(() =>
                SplatBudgetAnalyzer.Analyze(Encoding.UTF8.GetBytes(document), thresholds));
            Assert.Equal("SPLAT1001", exception.Code);
        }
        Assert.Equal("SPLAT1001", Assert.Throws<BudgetException>(() =>
            SplatBudgetAnalyzer.Evaluate(-1, 0, thresholds)).Code);
        Assert.Equal("SPLAT1001", Assert.Throws<BudgetException>(() =>
            SplatBudgetAnalyzer.Evaluate(0, double.NaN, thresholds)).Code);
        Assert.Equal("SPLAT1001", Assert.Throws<BudgetException>(() =>
            SplatBudgetAnalyzer.Evaluate(0, -1, thresholds)).Code);
    }
}
