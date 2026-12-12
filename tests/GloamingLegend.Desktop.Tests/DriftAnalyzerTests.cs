using System.IO;
using GloamingLegend.Desktop;
using GloamingLegend.NativePreview;
using Xunit;

namespace GloamingLegend.Desktop.Tests;

public sealed class DriftAnalyzerTests
{
    [Fact]
    public void IdenticalImagesHaveZeroDrift()
    {
        using var directory = new TempDirectory();
        var path = Path.Combine(directory.FullName, "same.png");
        var pixels = Enumerable.Repeat((byte)128, 4 * 10 * 10).ToArray();
        PngWriter.Write(path, 10, 10, pixels);
        var bytes = File.ReadAllBytes(path);

        var result = DriftAnalyzer.Compare(bytes, bytes);
        Assert.Null(result.Error);
        Assert.Equal(0, result.MeanDiffPercent);
        Assert.False(result.Warning);
    }

    [Fact]
    public void BlackAndWhiteImagesWarnAboveFivePercent()
    {
        using var directory = new TempDirectory();
        var black = Enumerable.Repeat((byte)0, 4 * 10 * 10).ToArray();
        var white = Enumerable.Repeat((byte)255, 4 * 10 * 10).ToArray();
        var blackPath = Path.Combine(directory.FullName, "black.png");
        var whitePath = Path.Combine(directory.FullName, "white.png");
        PngWriter.Write(blackPath, 10, 10, black);
        PngWriter.Write(whitePath, 10, 10, white);

        var result = DriftAnalyzer.Compare(File.ReadAllBytes(blackPath), File.ReadAllBytes(whitePath));
        Assert.Null(result.Error);
        Assert.Equal(100, result.MeanDiffPercent);
        Assert.Equal(1, result.ChangedPixelRatio);
        Assert.True(result.Warning);
    }

    [Fact]
    public void DifferentScaleWithSameAspectIsNormalized()
    {
        using var directory = new TempDirectory();
        var small = Path.Combine(directory.FullName, "small.png");
        var large = Path.Combine(directory.FullName, "large.png");
        PngWriter.Write(small, 2, 2, new byte[2 * 2 * 4]);
        PngWriter.Write(large, 4, 4, Enumerable.Repeat((byte)255, 4 * 4 * 4).ToArray());

        var result = DriftAnalyzer.Compare(File.ReadAllBytes(small), File.ReadAllBytes(large));
        Assert.Null(result.Error);
        Assert.Equal(100, result.MeanDiffPercent);
        Assert.True(result.Warning);
    }

    [Fact]
    public void SizeMismatchIsReportedAsFailure()
    {
        using var directory = new TempDirectory();
        var small = Path.Combine(directory.FullName, "small.png");
        var large = Path.Combine(directory.FullName, "large.png");
        PngWriter.Write(small, 2, 2, new byte[2 * 2 * 4]);
        PngWriter.Write(large, 4, 3, new byte[4 * 3 * 4]);

        var result = DriftAnalyzer.Compare(File.ReadAllBytes(small), File.ReadAllBytes(large));
        Assert.NotNull(result.Error);
        Assert.Contains("size mismatch", result.Error, StringComparison.Ordinal);
        Assert.False(result.Warning);
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-drift-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}