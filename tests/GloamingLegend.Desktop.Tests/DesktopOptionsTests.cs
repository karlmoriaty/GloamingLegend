// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using GloamingLegend.Desktop;
using Xunit;

namespace GloamingLegend.Desktop.Tests;

public sealed class DesktopOptionsTests
{
    [Fact]
    public void ParsesExplicitWorkbenchPaths()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-desktop-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "viewer"));
        Directory.CreateDirectory(Path.Combine(directory, "workbench"));
        File.WriteAllText(Path.Combine(directory, "workbench", "index.html"), "<!doctype html>");
        var scene = Path.Combine(directory, "scene.cs");
        var cli = Path.Combine(directory, "gloaming.dll");
        var output = Path.Combine(directory, "preview.glb");
        var model = Path.Combine(directory, "preview.model.json");
        var log = Path.Combine(directory, "smoke.log");
        File.WriteAllText(scene, "// scene");
        File.WriteAllBytes(cli, []);
        try
        {
            var options = DesktopOptions.Parse([
                "--scene", scene, "--cli", cli, "--output", output, "--model-output", model,
                "--viewer", Path.Combine(directory, "viewer"),
                "--workbench-dir", Path.Combine(directory, "workbench"),
                "--workbench-smoke", "--smoke-log", log,
            ]);
            Assert.Equal(Path.GetFullPath(scene), options.ScenePath);
            Assert.Equal(Path.GetFullPath(cli), options.CliDllPath);
            Assert.Equal(Path.GetFullPath(output), options.OutputPath);
            Assert.Equal(Path.GetFullPath(model), options.ModelOutputPath);
            Assert.Equal(Path.GetFullPath(Path.Combine(directory, "workbench")), options.WorkbenchSourcePath);
            Assert.True(options.WorkbenchSmoke);
            Assert.False(options.WorkbenchSaveSmoke);
            Assert.Equal(Path.GetFullPath(log), options.SmokeLogPath);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void ParsesWorkbenchSaveSmoke()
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
            Assert.True(options.WorkbenchSmoke);
            Assert.True(options.WorkbenchSaveSmoke);
            Assert.Equal(Path.GetFullPath(Path.Combine(directory, "workbench")), options.WorkbenchSourcePath);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void DefaultsToWorkbenchWithoutSmokeAndAcceptsExplicitWorkbenchFlag()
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
            Assert.False(byDefault.WorkbenchSmoke);
            Assert.False(byDefault.WorkbenchSaveSmoke);

            var explicitWorkbench = DesktopOptions.Parse([.. common, "--workbench"]);
            Assert.False(explicitWorkbench.WorkbenchSmoke);
            Assert.Equal(byDefault.WorkbenchSourcePath, explicitWorkbench.WorkbenchSourcePath);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void RejectsMissingWorkbenchAssets()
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
            ]));
            Assert.Contains("Workbench assets", exception.Message);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Theory]
    [InlineData("--legacy-shell")]
    [InlineData("--smoke")]
    [InlineData("--editor-smoke")]
    [InlineData("--native-host-smoke")]
    [InlineData("--drift-smoke")]
    [InlineData("--timeline-smoke")]
    public void RejectsRemovedLegacyOptions(string option)
    {
        var exception = Assert.Throws<ArgumentException>(() => DesktopOptions.Parse([option]));
        Assert.Contains("Unknown option", exception.Message);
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
