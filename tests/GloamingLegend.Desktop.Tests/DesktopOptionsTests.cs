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
            Assert.False(options.WorkbenchMode);
            Assert.False(options.WorkbenchSmoke);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void ParsesWorkbenchOptions()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-workbench-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "viewer"));
        Directory.CreateDirectory(Path.Combine(directory, "workbench"));
        File.WriteAllText(Path.Combine(directory, "workbench", "index.html"), "<!doctype html>");
        var scene = Path.Combine(directory, "scene.cs");
        var cli = Path.Combine(directory, "gloaming.dll");
        File.WriteAllText(scene, "// scene");
        File.WriteAllBytes(cli, []);
        try
        {
            var options = DesktopOptions.Parse([
                "--scene", scene, "--cli", cli, "--output", Path.Combine(directory, "preview.glb"),
                "--model-output", Path.Combine(directory, "preview.model.json"),
                "--viewer", Path.Combine(directory, "viewer"),
                "--workbench-dir", Path.Combine(directory, "workbench"),
                "--workbench-save-smoke", "--smoke-log", Path.Combine(directory, "smoke.log"),
            ]);
            Assert.True(options.WorkbenchMode);
            Assert.True(options.WorkbenchSmoke);
            Assert.True(options.WorkbenchSaveSmoke);
            Assert.False(options.LegacyShell);
            Assert.Equal(Path.GetFullPath(Path.Combine(directory, "workbench")), options.WorkbenchSourcePath);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void DefaultsToWorkbenchModeAndAllowsLegacyShellOptOut()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-workbench-default-" + Guid.NewGuid().ToString("N"));
        var viewerDirectory = Path.Combine(directory, "viewer");
        var workbenchDirectory = Path.Combine(directory, "workbench");
        Directory.CreateDirectory(viewerDirectory);
        Directory.CreateDirectory(workbenchDirectory);
        File.WriteAllText(Path.Combine(workbenchDirectory, "index.html"), "<!doctype html>");
        var scene = Path.Combine(directory, "scene.cs");
        var cli = Path.Combine(directory, "gloaming.dll");
        File.WriteAllText(scene, "// scene");
        File.WriteAllBytes(cli, []);
        try
        {
            string[] common =
            [
                "--scene", scene, "--cli", cli, "--output", Path.Combine(directory, "preview.glb"),
                "--model-output", Path.Combine(directory, "preview.model.json"),
                "--viewer", viewerDirectory, "--workbench-dir", workbenchDirectory,
            ];
            var byDefault = DesktopOptions.Parse(common);
            Assert.True(byDefault.WorkbenchMode);
            Assert.False(byDefault.WorkbenchSmoke);
            Assert.False(byDefault.LegacyShell);

            var legacy = DesktopOptions.Parse([.. common, "--legacy-shell"]);
            Assert.False(legacy.WorkbenchMode);
            Assert.True(legacy.LegacyShell);

            var legacySmoke = DesktopOptions.Parse([
                "--scene", scene, "--cli", cli, "--output", Path.Combine(directory, "preview.glb"),
                "--model-output", Path.Combine(directory, "preview.model.json"),
                "--viewer", viewerDirectory, "--editor-smoke",
            ]);
            Assert.False(legacySmoke.WorkbenchMode);
            Assert.True(legacySmoke.EditorSmokeTest);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void RejectsWorkbenchModeWhenAssetsAreMissing()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-workbench-missing-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "viewer"));
        var scene = Path.Combine(directory, "scene.cs");
        var cli = Path.Combine(directory, "gloaming.dll");
        File.WriteAllText(scene, "// scene");
        File.WriteAllBytes(cli, []);
        try
        {
            var exception = Assert.Throws<FileNotFoundException>(() => DesktopOptions.Parse([
                "--scene", scene, "--cli", cli, "--output", Path.Combine(directory, "preview.glb"),
                "--model-output", Path.Combine(directory, "preview.model.json"),
                "--viewer", Path.Combine(directory, "viewer"),
                "--workbench-dir", Path.Combine(directory, "workbench"),
                "--workbench",
            ]));
            Assert.Contains("Workbench assets", exception.Message);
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