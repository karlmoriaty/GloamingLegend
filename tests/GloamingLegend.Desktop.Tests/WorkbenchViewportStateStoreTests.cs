// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Text;
using GloamingLegend.Desktop;
using Xunit;

namespace GloamingLegend.Desktop.Tests;

public sealed class WorkbenchViewportStateStoreTests
{
    [Fact]
    public void PathForStoresSidecarNextToScene()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-viewport-" + Guid.NewGuid().ToString("N"));
        var scene = Path.Combine(directory, "interior.scene.cs");
        Assert.Equal(
            Path.Combine(Path.GetFullPath(directory), ".gloaming", "viewport", "interior.scene.bookmarks.json"),
            WorkbenchViewportStateStore.PathFor(scene));
    }

    [Fact]
    public void SaveAndLoadRoundTripOverwriteWithoutTemporaryFiles()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-viewport-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        var scene = Path.Combine(directory, "interior.scene.cs");
        try
        {
            Assert.Null(WorkbenchViewportStateStore.Load(scene));
            WorkbenchViewportStateStore.Save(scene, """{"version":1,"bookmarks":[{"slot":1}],"section":{"enabled":true}}""");
            WorkbenchViewportStateStore.Save(scene, """{"version":1,"bookmarks":[],"section":{"enabled":false}}""");
            var loaded = WorkbenchViewportStateStore.Load(scene);
            Assert.Equal("""{"version":1,"bookmarks":[],"section":{"enabled":false}}""", loaded);
            Assert.Equal(new UTF8Encoding(false).GetBytes(loaded!), File.ReadAllBytes(WorkbenchViewportStateStore.PathFor(scene)));
            Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(WorkbenchViewportStateStore.PathFor(scene))!, "*.tmp-*"));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void SaveRejectsNonObjectStateAndPreservesExistingFile()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-viewport-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        var scene = Path.Combine(directory, "interior.scene.cs");
        try
        {
            WorkbenchViewportStateStore.Save(scene, """{"version":1}""");
            Assert.Throws<ArgumentException>(() => WorkbenchViewportStateStore.Save(scene, "[1,2,3]"));
            Assert.ThrowsAny<Exception>(() => WorkbenchViewportStateStore.Save(scene, "not json"));
            Assert.Equal("""{"version":1}""", WorkbenchViewportStateStore.Load(scene));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }
}
