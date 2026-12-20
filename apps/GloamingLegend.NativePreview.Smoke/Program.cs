// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.Numerics;
using System.Text.Json;
using GloamingLegend.NativePreview;
using Silk.NET.Maths;
using Silk.NET.OpenGL;
using Silk.NET.Windowing;

var options = new SmokeOptions(args);
NativeScene scene;
try
{
    scene = options.Benchmark
        ? NativeBenchmark.Create(options.Triangles)
        : GlbSceneLoader.Load(options.GlbPath!);
}
catch (Exception exception)
{
    Console.Error.WriteLine(exception.Message);
    return 1;
}

var windowOptions = WindowOptions.Default with
{
    Size = new Vector2D<int>(options.Width, options.Height),
    Title = "GloamingLegend Native Preview",
    VSync = false,
    API = new GraphicsAPI(ContextAPI.OpenGL, ContextProfile.Core, ContextFlags.ForwardCompatible, new APIVersion(3, 3)),
};
using var window = Window.Create(windowOptions);
GL? gl = null;
NativePreviewRenderer? renderer = null;
var frameCount = 0;
var stopwatch = Stopwatch.StartNew();
NativeRenderStats? lastStats = null;
try
{
    window.Load += () =>
    {
        gl = window.CreateOpenGL();
        renderer = new NativePreviewRenderer(gl);
        renderer.Upload(scene);
        Console.WriteLine($"Camera: {scene.Camera.Position} -> {scene.Camera.Target}");
        Console.WriteLine($"Loaded: {scene.Meshes.Count} meshes / {scene.TriangleCount} triangles");
    };
    window.Render += delta =>
    {
        if (renderer is null) return;
        var size = window.FramebufferSize;
        lastStats = renderer.Render((uint)size.X, (uint)size.Y, delta * 1000);
        frameCount++;
        if (frameCount >= options.Frames)
        {
            var directory = Path.GetDirectoryName(Path.GetFullPath(options.OutputPath))!;
            Directory.CreateDirectory(directory);
            renderer.SaveScreenshot(options.OutputPath, (uint)size.X, (uint)size.Y);
            var stats = new
            {
                backend = "native-draft",
                meshes = scene.Meshes.Count,
                drawCalls = lastStats.DrawCalls,
                triangles = lastStats.Triangles,
                vertices = lastStats.Vertices,
                frames = frameCount,
                fps = lastStats.Fps,
                p50FrameMs = lastStats.P50FrameMs,
                elapsedMs = stopwatch.ElapsedMilliseconds,
                width = size.X,
                height = size.Y,
            };
            File.WriteAllText(options.StatsPath,
                JsonSerializer.Serialize(stats, new JsonSerializerOptions { WriteIndented = true }));
            Console.WriteLine($"Native smoke passed: {lastStats.Triangles} triangles, {lastStats.Fps} fps");
            renderer.Dispose();
            renderer = null;
            gl?.Dispose();
            gl = null;
            window.Close();
        }
    };
    window.Run();
    return 0;
}
catch (Exception exception)
{
    Console.Error.WriteLine(exception);
    return 1;
}
finally
{
    renderer?.Dispose();
    gl?.Dispose();
}

internal sealed class SmokeOptions
{
    public SmokeOptions(string[] arguments)
    {
        for (var index = 0; index < arguments.Length; index++)
        {
            switch (arguments[index])
            {
                case "--glb":
                    GlbPath = Next(arguments, ref index);
                    break;
                case "--output":
                    OutputPath = Next(arguments, ref index);
                    break;
                case "--stats":
                    StatsPath = Next(arguments, ref index);
                    break;
                case "--frames":
                    Frames = int.Parse(Next(arguments, ref index));
                    break;
                case "--width":
                    Width = int.Parse(Next(arguments, ref index));
                    break;
                case "--height":
                    Height = int.Parse(Next(arguments, ref index));
                    break;
                case "--benchmark":
                    Benchmark = true;
                    break;
                case "--native-benchmark":
                    Benchmark = true;
                    break;
                case "--native-smoke":
                    break;
                case "--triangles":
                    Triangles = int.Parse(Next(arguments, ref index));
                    break;
                default:
                    throw new ArgumentException($"Unknown option '{arguments[index]}'.");
            }
        }
        if (!Benchmark && GlbPath is null) throw new ArgumentException("--glb is required for native smoke.");
    }

    public string? GlbPath { get; private set; }
    public string OutputPath { get; private set; } = "artifacts/m5/native-smoke.png";
    public string StatsPath { get; private set; } = "artifacts/m5/native-smoke.json";
    public int Frames { get; private set; } = 5;
    public int Width { get; private set; } = 1280;
    public int Height { get; private set; } = 720;
    public bool Benchmark { get; private set; }
    public int Triangles { get; private set; } = 200_000;

    private static string Next(string[] arguments, ref int index)
    {
        if (index + 1 >= arguments.Length) throw new ArgumentException($"Option '{arguments[index]}' requires a value.");
        return arguments[++index];
    }
}