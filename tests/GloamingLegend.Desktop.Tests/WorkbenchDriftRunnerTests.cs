// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Text.Json;
using GloamingLegend.Editor.Workbench;
using GloamingLegend.Gltf;
using GloamingLegend.NativePreview;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Desktop.Tests;

public sealed class WorkbenchDriftRunnerTests
{
    [Fact]
    public void CapturesNativeFrameComparesAndWritesReport()
    {
        using var directory = new TempDirectory();
        var scene = new SceneBuilder("workbench-drift", "Workbench Drift")
            .Node("room", "Room", NodeKind.Mesh, node => node.Box(2, 1, 2))
            .Build();
        var glbPath = Path.Combine(directory.FullName, "scene.glb");
        File.WriteAllBytes(glbPath, GltfExporter.Export(scene));
        var faithfulPath = Path.Combine(directory.FullName, "faithful.png");
        PngWriter.Write(faithfulPath, 320, 180, Enumerable.Repeat((byte)128, 320 * 180 * 4).ToArray());
        var request = new WorkbenchDriftRequest(File.ReadAllBytes(faithfulPath), 320, 180, 5);
        var outputDirectory = Path.Combine(directory.FullName, "artifacts", "drift");

        var result = WorkbenchDriftRunner.Run(glbPath, "scenes/interior.scene.json", request, outputDirectory);

        Assert.Null(result.Error);
        Assert.Equal(320, result.Width);
        Assert.Equal(180, result.Height);
        Assert.Equal(5, result.ThresholdPercent);
        Assert.True(result.MeanDiffPercent > 0);
        Assert.Equal(result.MeanDiffPercent > 5, result.Warning);
        Assert.True(File.Exists(result.FaithfulPng));
        Assert.True(File.Exists(result.NativePng));
        Assert.True(File.Exists(result.ReportPath));
        Assert.Equal(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }, File.ReadAllBytes(result.NativePng)[..8]);

        using var report = JsonDocument.Parse(File.ReadAllText(result.ReportPath));
        var root = report.RootElement;
        Assert.Equal("scenes/interior.scene.json", root.GetProperty("scene").GetString());
        Assert.Equal("camera-main", root.GetProperty("camera").GetString());
        Assert.Equal("WebView2", root.GetProperty("faithful").GetString());
        Assert.Equal("Silk.NET", root.GetProperty("native").GetString());
        Assert.Equal(320, root.GetProperty("viewport").GetProperty("width").GetInt32());
        Assert.Equal(180, root.GetProperty("viewport").GetProperty("height").GetInt32());
        Assert.Equal(result.MeanDiffPercent, root.GetProperty("meanDiffPercent").GetDouble());
        Assert.Equal(result.ChangedPixelRatio, root.GetProperty("changedPixelRatio").GetDouble());
        Assert.Equal(5, root.GetProperty("threshold").GetDouble());
        Assert.Equal(result.Warning, root.GetProperty("warning").GetBoolean());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("error").ValueKind);
        Assert.Equal(result.FaithfulPng, root.GetProperty("faithfulPng").GetString());
        Assert.Equal(result.NativePng, root.GetProperty("nativePng").GetString());
    }

    [Fact]
    public void MissingGlbWritesFailureReport()
    {
        using var directory = new TempDirectory();
        var faithfulPath = Path.Combine(directory.FullName, "faithful.png");
        PngWriter.Write(faithfulPath, 32, 18, new byte[32 * 18 * 4]);
        var request = new WorkbenchDriftRequest(File.ReadAllBytes(faithfulPath), 32, 18, 2.5);
        var outputDirectory = Path.Combine(directory.FullName, "artifacts", "drift");

        var result = WorkbenchDriftRunner.Run(
            Path.Combine(directory.FullName, "missing.glb"),
            "scenes/interior.scene.json",
            request,
            outputDirectory);

        Assert.NotNull(result.Error);
        Assert.Contains("已构建模型", result.Error, StringComparison.Ordinal);
        Assert.False(result.Warning);
        Assert.Equal(2.5, result.ThresholdPercent);
        Assert.True(File.Exists(result.ReportPath));
        using var report = JsonDocument.Parse(File.ReadAllText(result.ReportPath));
        Assert.Contains("已构建模型", report.RootElement.GetProperty("error").GetString(), StringComparison.Ordinal);
        Assert.False(report.RootElement.GetProperty("warning").GetBoolean());
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-workbench-drift-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}
