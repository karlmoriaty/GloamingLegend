// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using StbImageSharp;

namespace GloamingLegend.Desktop;

public sealed record DriftResult(
    int Width,
    int Height,
    double MeanDiffPercent,
    double ChangedPixelRatio,
    bool Warning,
    string? Error);

public static class DriftAnalyzer
{
    public static DriftResult Compare(byte[] faithfulPng, byte[] nativePng, double thresholdPercent = 5)
    {
        try
        {
            var faithful = ImageResult.FromMemory(faithfulPng, ColorComponents.RedGreenBlueAlpha);
            var native = ImageResult.FromMemory(nativePng, ColorComponents.RedGreenBlueAlpha);
            var faithfulData = faithful.Data;
            if (faithful.Width != native.Width || faithful.Height != native.Height)
            {
                var faithfulAspect = faithful.Width / (double)faithful.Height;
                var nativeAspect = native.Width / (double)native.Height;
                if (Math.Abs(faithfulAspect - nativeAspect) > 0.02)
                {
                    return new DriftResult(faithful.Width, faithful.Height, 0, 0, false,
                        $"size mismatch: {faithful.Width}x{faithful.Height} vs {native.Width}x{native.Height}");
                }
                faithfulData = ResizeNearest(faithful.Data, faithful.Width, faithful.Height,
                    native.Width, native.Height);
            }
            var pixels = native.Width * native.Height;
            if (pixels == 0) return new DriftResult(0, 0, 0, 0, false, "empty image");
            long channelDifference = 0;
            var changedPixels = 0;
            for (var index = 0; index < pixels; index++)
            {
                var offset = index * 4;
                var red = Math.Abs(faithfulData[offset] - native.Data[offset]);
                var green = Math.Abs(faithfulData[offset + 1] - native.Data[offset + 1]);
                var blue = Math.Abs(faithfulData[offset + 2] - native.Data[offset + 2]);
                channelDifference += red + green + blue;
                if (Math.Max(red, Math.Max(green, blue)) > 13) changedPixels++;
            }
            var mean = channelDifference / (pixels * 3.0) / 255.0 * 100.0;
            var changedRatio = changedPixels / (double)pixels;
            return new DriftResult(
                native.Width,
                native.Height,
                Math.Round(mean, 4),
                Math.Round(changedRatio, 4),
                mean > thresholdPercent,
                null);
        }
        catch (Exception exception)
        {
            return new DriftResult(0, 0, 0, 0, false, $"decode failed: {exception.Message}");
        }
    }

    private static byte[] ResizeNearest(byte[] source, int sourceWidth, int sourceHeight, int targetWidth, int targetHeight)
    {
        var target = new byte[targetWidth * targetHeight * 4];
        for (var y = 0; y < targetHeight; y++)
        {
            var sourceY = Math.Min(sourceHeight - 1, y * sourceHeight / targetHeight);
            for (var x = 0; x < targetWidth; x++)
            {
                var sourceX = Math.Min(sourceWidth - 1, x * sourceWidth / targetWidth);
                var sourceOffset = (sourceY * sourceWidth + sourceX) * 4;
                var targetOffset = (y * targetWidth + x) * 4;
                target[targetOffset] = source[sourceOffset];
                target[targetOffset + 1] = source[sourceOffset + 1];
                target[targetOffset + 2] = source[sourceOffset + 2];
                target[targetOffset + 3] = source[sourceOffset + 3];
            }
        }
        return target;
    }
}