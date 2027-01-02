// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using Silk.NET.Maths;
using Silk.NET.OpenGL;
using Silk.NET.Windowing;

namespace GloamingLegend.NativePreview;

public sealed record NativeCaptureResult(string Path, int Width, int Height, int DrawCalls, int Triangles);

public static class NativePreviewCapture
{
    public static NativeCaptureResult Capture(string glbPath, string outputPath, int width = 1280, int height = 720)
    {
        if (width is < 16 or > 4096) throw new ArgumentOutOfRangeException(nameof(width), "Width must be 16..4096.");
        if (height is < 16 or > 4096) throw new ArgumentOutOfRangeException(nameof(height), "Height must be 16..4096.");
        if (!File.Exists(glbPath)) throw new NativePreviewException("GLR4002", $"GLB not found: {glbPath}");

        var output = System.IO.Path.GetFullPath(outputPath);
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(output)!);
        var scene = GlbSceneLoader.Load(glbPath);
        var completion = new TaskCompletionSource<NativeCaptureResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            IWindow? window = null;
            GL? gl = null;
            NativePreviewRenderer? renderer = null;
            try
            {
                var options = WindowOptions.Default with
                {
                    Size = new Vector2D<int>(width, height),
                    Title = "GloamingLegend Native Capture",
                    IsVisible = false,
                    VSync = false,
                    API = new GraphicsAPI(ContextAPI.OpenGL, ContextProfile.Core,
                        ContextFlags.ForwardCompatible, new APIVersion(3, 3)),
                };
                window = Window.Create(options);
                var frames = 0;
                window.Load += () =>
                {
                    gl = window.CreateOpenGL();
                    renderer = new NativePreviewRenderer(gl);
                    renderer.Upload(scene);
                };
                window.Render += delta =>
                {
                    if (window is null || renderer is null) return;
                    var framebuffer = window.FramebufferSize;
                    var captureWidth = (uint)Math.Max(1, framebuffer.X);
                    var captureHeight = (uint)Math.Max(1, framebuffer.Y);
                    var stats = renderer.Render(captureWidth, captureHeight, delta * 1000);
                    frames++;
                    if (frames < 2) return;
                    renderer.SaveScreenshot(output, captureWidth, captureHeight);
                    completion.TrySetResult(new NativeCaptureResult(output,
                        (int)captureWidth, (int)captureHeight, stats.DrawCalls, stats.Triangles));
                    window.Close();
                };
                window.Run();
                if (renderer is not null && gl is not null)
                {
                    renderer.Dispose();
                }
                renderer = null;
                gl?.Dispose();
                gl = null;
                window.Dispose();
                window = null;
                if (!completion.Task.IsCompleted)
                {
                    completion.TrySetException(new NativePreviewException("GLR4002", "Native capture produced no frame."));
                }
            }
            catch (Exception exception)
            {
                completion.TrySetException(exception);
            }
            finally
            {
                try
                {
                    renderer?.Dispose();
                    gl?.Dispose();
                    window?.Dispose();
                }
                catch
                {
                    // Context teardown during a failed capture must not mask the original error.
                }
            }
        })
        {
            IsBackground = true,
            Name = "GloamingLegend.NativeCapture",
        };
        if (OperatingSystem.IsWindows()) thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        return completion.Task.GetAwaiter().GetResult();
    }
}
