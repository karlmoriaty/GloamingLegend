// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;

namespace GloamingLegend.Desktop;

public sealed record DesktopOptions
{
    public required string ScenePath { get; init; }
    public required string CliDllPath { get; init; }
    public required string OutputPath { get; init; }
    public required string ModelOutputPath { get; init; }
    public required string ViewerSourcePath { get; init; }
    public required string WebRootPath { get; init; }
    public required string WorkbenchSourcePath { get; init; }
    public bool WorkbenchMode { get; init; }
    public bool WorkbenchSmoke { get; init; }
    public bool WorkbenchSaveSmoke { get; init; }
    public bool LegacyShell { get; init; }
    public bool SmokeTest { get; init; }
    public bool EditorSmokeTest { get; init; }
    public bool NativeHostSmoke { get; init; }
    public bool DriftSmoke { get; init; }
    public bool TimelineSmoke { get; init; }
    public string? SmokeLogPath { get; init; }

    public static DesktopOptions Parse(string[] args)
    {
        string? scene = null;
        string? cli = null;
        string? output = null;
        string? modelOutput = null;
        string? viewer = null;
        string? workbenchDir = null;
        string? smokeLog = null;
        var smoke = false;
        var editorSmoke = false;
        var nativeHostSmoke = false;
        var driftSmoke = false;
        var timelineSmoke = false;
        var workbenchMode = false;
        var workbenchSmoke = false;
        var workbenchSaveSmoke = false;
        var legacyShell = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--scene":
                    scene = Next(args, ref index, "--scene");
                    break;
                case "--cli":
                    cli = Next(args, ref index, "--cli");
                    break;
                case "--output":
                    output = Next(args, ref index, "--output");
                    break;
                case "--model-output":
                    modelOutput = Next(args, ref index, "--model-output");
                    break;
                case "--viewer":
                    viewer = Next(args, ref index, "--viewer");
                    break;
                case "--smoke":
                    smoke = true;
                    break;
                case "--editor-smoke":
                    editorSmoke = true;
                    break;
                case "--native-host-smoke":
                    nativeHostSmoke = true;
                    break;
                case "--drift-smoke":
                    driftSmoke = true;
                    break;
                case "--timeline-smoke":
                    timelineSmoke = true;
                    break;
                case "--workbench":
                    workbenchMode = true;
                    break;
                case "--workbench-smoke":
                    workbenchSmoke = true;
                    workbenchMode = true;
                    break;
                case "--workbench-save-smoke":
                    workbenchSaveSmoke = true;
                    workbenchSmoke = true;
                    workbenchMode = true;
                    break;
                case "--legacy-shell":
                    legacyShell = true;
                    break;
                case "--workbench-dir":
                    workbenchDir = Next(args, ref index, "--workbench-dir");
                    break;
                case "--smoke-log":
                    smokeLog = Next(args, ref index, "--smoke-log");
                    break;
                default:
                    throw new ArgumentException($"Unknown option '{args[index]}'.");
            }
        }

        if (!workbenchMode && !legacyShell && !smoke && !editorSmoke && !nativeHostSmoke && !driftSmoke && !timelineSmoke)
        {
            workbenchMode = true;
        }

        var baseDirectory = AppContext.BaseDirectory;
        scene = Path.GetFullPath(scene ?? FindRepositoryFile(baseDirectory, "samples/InteriorScene/interior.scene.cs"));
        cli = Path.GetFullPath(cli ?? Environment.GetEnvironmentVariable("GLOAMING_CLI_DLL")
            ?? Path.Combine(baseDirectory, "cli", "gloaming.dll"));
        viewer = Path.GetFullPath(viewer ?? Path.Combine(baseDirectory, "web"));
        var workbench = Path.GetFullPath(workbenchDir ?? Path.Combine(baseDirectory, "workbench"));
        var webRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "GloamingLegend", "preview", "web");
        output = Path.GetFullPath(output ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "GloamingLegend", "preview", "interior.glb"));
        modelOutput = Path.GetFullPath(modelOutput ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "GloamingLegend", "preview", "interior.model.json"));
        if (!File.Exists(scene)) throw new FileNotFoundException("Scene source was not found.", scene);
        if (!File.Exists(cli)) throw new FileNotFoundException("CLI was not found.", cli);
        if (!Directory.Exists(viewer)) throw new DirectoryNotFoundException($"Viewer assets were not found at '{viewer}'.");
        if ((workbenchMode || workbenchDir is not null) && !File.Exists(Path.Combine(workbench, "index.html")))
        {
            throw new FileNotFoundException("Workbench assets were not found.", Path.Combine(workbench, "index.html"));
        }
        if (!Path.GetExtension(output).Equals(".glb", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Desktop preview output must use the .glb extension.");
        }
        if (!Path.GetExtension(modelOutput).Equals(".json", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("Desktop model output must use the .json extension.");
        }

        return new DesktopOptions
        {
            ScenePath = scene,
            CliDllPath = cli,
            OutputPath = output,
            ModelOutputPath = modelOutput,
            ViewerSourcePath = viewer,
            WebRootPath = webRoot,
            WorkbenchSourcePath = workbench,
            WorkbenchMode = workbenchMode,
            WorkbenchSmoke = workbenchSmoke,
            WorkbenchSaveSmoke = workbenchSaveSmoke,
            LegacyShell = legacyShell,
            SmokeTest = smoke,
            EditorSmokeTest = editorSmoke,
            NativeHostSmoke = nativeHostSmoke,
            DriftSmoke = driftSmoke,
            TimelineSmoke = timelineSmoke,
            SmokeLogPath = smokeLog is null ? null : Path.GetFullPath(smokeLog),
        };
    }

    private static string Next(string[] args, ref int index, string option)
    {
        if (++index >= args.Length) throw new ArgumentException($"{option} requires a value.");
        return args[index];
    }

    private static string FindRepositoryFile(string start, string relative)
    {
        var directory = new DirectoryInfo(start);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, relative.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(candidate)) return candidate;
            directory = directory.Parent;
        }
        throw new FileNotFoundException($"Could not find '{relative}' from '{start}'.");
    }
}