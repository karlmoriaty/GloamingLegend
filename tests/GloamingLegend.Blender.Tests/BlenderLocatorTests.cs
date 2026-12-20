// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Blender;
using Xunit;

namespace GloamingLegend.Blender.Tests;

public sealed class BlenderLocatorTests
{
    [Fact]
    public void FindUsesEnvironmentVariable()
    {
        var previous = Environment.GetEnvironmentVariable("GLOAMING_BLENDER");
        using var directory = new TempDirectory();
        try
        {
            var fake = Path.Combine(directory.FullName, "blender.exe");
            File.WriteAllText(fake, string.Empty);
            Environment.SetEnvironmentVariable("GLOAMING_BLENDER", fake);
            Assert.Equal(Path.GetFullPath(fake), BlenderLocator.Find());
        }
        finally
        {
            Environment.SetEnvironmentVariable("GLOAMING_BLENDER", previous);
        }
    }

    [Fact]
    public void FindWorkerWalksUpDirectories()
    {
        using var root = new TempDirectory();
        var tools = Path.Combine(root.FullName, "tools");
        Directory.CreateDirectory(tools);
        var worker = Path.Combine(tools, "blender-worker.py");
        File.WriteAllText(worker, string.Empty);
        var nested = Path.Combine(root.FullName, "assets", "library");
        Directory.CreateDirectory(nested);

        Assert.Equal(Path.GetFullPath(worker), BlenderLocator.FindWorker(nested));
    }

    [Theory]
    [InlineData("4.5.10 LTS", true)]
    [InlineData("4.0", true)]
    [InlineData("3.6.5", false)]
    [InlineData(null, false)]
    public void SupportedVersion(string? version, bool expected)
    {
        Assert.Equal(expected, BlenderLocator.IsSupported(version));
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-blender-");
        }

        public DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}