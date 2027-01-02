// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Text.Json;
using GloamingLegend.Editor.Workbench;
using GloamingLegend.NativePreview;

namespace GloamingLegend.Desktop;

public static class WorkbenchDriftRunner
{
    public static WorkbenchDriftResultDto Run(
        string glbPath,
        string scenePath,
        WorkbenchDriftRequest request,
        string outputDirectory)
    {
        Directory.CreateDirectory(outputDirectory);
        var faithfulPath = Path.Combine(outputDirectory, "drift-faithful.png");
        var nativePath = Path.Combine(outputDirectory, "drift-native.png");
        var reportPath = Path.Combine(outputDirectory, "drift-report.json");
        DriftResult result;
        try
        {
            File.WriteAllBytes(faithfulPath, request.FaithfulPng);
            if (string.IsNullOrWhiteSpace(glbPath) || !File.Exists(glbPath))
            {
                throw new InvalidOperationException("当前没有可用的已构建模型。");
            }
            var capture = NativePreviewCapture.Capture(glbPath, nativePath, request.Width, request.Height);
            result = DriftAnalyzer.Compare(request.FaithfulPng, File.ReadAllBytes(capture.Path), request.ThresholdPercent);
        }
        catch (Exception exception)
        {
            result = new DriftResult(0, 0, 0, 0, false, exception.Message);
        }
        WriteReport(reportPath, scenePath, request.ThresholdPercent, result, faithfulPath, nativePath);
        return new WorkbenchDriftResultDto(
            result.Width,
            result.Height,
            result.MeanDiffPercent,
            result.ChangedPixelRatio,
            request.ThresholdPercent,
            result.Warning,
            result.Error,
            faithfulPath,
            nativePath,
            reportPath);
    }

    private static void WriteReport(
        string path,
        string scenePath,
        double thresholdPercent,
        DriftResult result,
        string faithfulPath,
        string nativePath)
    {
        var report = new
        {
            generatedAt = DateTimeOffset.UtcNow,
            scene = scenePath,
            camera = "camera-main",
            viewport = new { width = result.Width, height = result.Height },
            faithful = "WebView2",
            native = "Silk.NET",
            meanDiffPercent = result.MeanDiffPercent,
            changedPixelRatio = result.ChangedPixelRatio,
            threshold = thresholdPercent,
            warning = result.Warning,
            error = result.Error,
            faithfulPng = faithfulPath,
            nativePng = nativePath,
        };
        File.WriteAllText(path, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
    }
}
