// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using GloamingLegend.Desktop;
using Xunit;

namespace GloamingLegend.Desktop.Tests;

public sealed class DesktopOptionsTests
{
    [Fact]
    public void ParsesExplicitPaths()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-desktop-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "viewer"));
        var scene = Path.Combine(directory, "scene.cs");
        var cli = Path.Combine(directory, "gloaming.dll");
        var output = Path.Combine(directory, "preview.glb");
        var model = Path.Combine(directory, "preview.model.json");
        File.WriteAllText(scene, "// scene");
        File.WriteAllBytes(cli, []);
        try
        {
            var options = DesktopOptions.Parse([
                "--scene", scene, "--cli", cli, "--output", output, "--model-output", model,
                "--viewer", Path.Combine(directory, "viewer"), "--smoke", "--editor-smoke",
                "--native-host-smoke", "--drift-smoke", "--smoke-log", Path.Combine(directory, "smoke.log"),
            ]);
            Assert.Equal(Path.GetFullPath(scene), options.ScenePath);
            Assert.Equal(Path.GetFullPath(cli), options.CliDllPath);
            Assert.Equal(Path.GetFullPath(output), options.OutputPath);
            Assert.Equal(Path.GetFullPath(model), options.ModelOutputPath);
            Assert.True(options.SmokeTest);
            Assert.True(options.EditorSmokeTest);
            Assert.True(options.NativeHostSmoke);
            Assert.True(options.DriftSmoke);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Theory]
    [InlineData("Build #1 succeeded: 20548 bytes, SHA-256 abc")]
    [InlineData("BUILD #10 SUCCEEDED: 1 bytes")]
    public void RecognizesBuildSuccessLines(string line)
    {
        Assert.True(HotReloadController.IsBuildSuccessLine(line));
    }

    [Theory]
    [InlineData("Build #1 failed; previous GLB is preserved.")]
    [InlineData("Watching: /tmp/scene.json")]
    [InlineData("")]
    public void RejectsNonSuccessLines(string line)
    {
        Assert.False(HotReloadController.IsBuildSuccessLine(line));
    }

    [Fact]
    public void RejectsUnknownOption()
    {
        Assert.Throws<ArgumentException>(() => DesktopOptions.Parse(["--unknown"]));
    }
}