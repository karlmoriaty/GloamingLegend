// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Interop;
using GloamingLegend.NativePreview;
using Silk.NET.Input;
using Silk.NET.Maths;
using Silk.NET.OpenGL;
using Silk.NET.Windowing;

namespace GloamingLegend.Desktop;

public sealed class NativeViewportHost : HwndHost
{
    private IWindow? _window;
    private Thread? _thread;
    private readonly ManualResetEventSlim _windowReady = new(false);
    private NativePreviewRenderer? _renderer;
    private GL? _gl;
    private nint _handle;
    private string? _scenePath;
    private string? _pendingScene;
    private bool _dragging;
    private System.Numerics.Vector2 _lastMouse;
    private TaskCompletionSource<string?>? _capture;
    private string? _capturePath;
    private bool _firstFrame;
    private string? _error;

    public bool IsNativeReady => _renderer is not null && _firstFrame;
    public bool HasFailed => _error is not null;
    public string? Error => _error;

    public event EventHandler? FirstFrame;

    public void SetScene(string glbPath)
    {
        lock (this)
        {
            _scenePath = glbPath;
            _pendingScene = glbPath;
        }
    }

    public void Orbit(float deltaX, float deltaY) => _renderer?.OrbitCamera(deltaX, deltaY);

    public void Dolly(float delta) => _renderer?.DollyCamera(delta);

    public Task<string?> CaptureScreenshotAsync(string path)
    {
        var completion = new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (this)
        {
            _capture = completion;
            _capturePath = path;
        }
        return completion.Task;
    }

    protected override HandleRef BuildWindowCore(HandleRef hwndParent)
    {
        if (_thread is null) StartWindowThread();
        if (!_windowReady.Wait(TimeSpan.FromSeconds(20)) || _handle == 0)
        {
            _error ??= "Native window did not start.";
            throw new InvalidOperationException(_error);
        }
        SetParent(_handle, hwndParent.Handle);
        var style = GetWindowLongPtr(_handle, -16).ToInt64();
        SetWindowLongPtr(_handle, -16, new IntPtr(style | 0x40000000 | 0x10000000));
        SetWindowPos(_handle, IntPtr.Zero, 0, 0, Math.Max(1, (int)ActualWidth),
            Math.Max(1, (int)ActualHeight), 0x0040 | 0x0004);
        ShowWindow(_handle, 1);
        return new HandleRef(this, _handle);
    }

    protected override void DestroyWindowCore(HandleRef hwnd)
    {
        try
        {
            _window?.Close();
            _thread?.Join(TimeSpan.FromSeconds(3));
        }
        catch
        {
            // The process is shutting down; an orphaned GLFW thread is not recoverable here.
        }
    }

    protected override void OnRenderSizeChanged(System.Windows.SizeChangedInfo sizeInfo)
    {
        base.OnRenderSizeChanged(sizeInfo);
        if (_window is not null)
        {
            _window.Size = new Vector2D<int>(Math.Max(1, (int)sizeInfo.NewSize.Width),
                Math.Max(1, (int)sizeInfo.NewSize.Height));
        }
        if (_handle != 0)
        {
            SetWindowPos(_handle, IntPtr.Zero, 0, 0,
                Math.Max(1, (int)sizeInfo.NewSize.Width),
                Math.Max(1, (int)sizeInfo.NewSize.Height), 0x0004);
        }
    }

    private void StartWindowThread()
    {
        _thread = new Thread(() =>
        {
            try
            {
                var options = WindowOptions.Default with
                {
                    Size = new Vector2D<int>(1, 1),
                    Title = "GloamingLegend Native Draft",
                    IsVisible = false,
                    VSync = false,
                    API = new GraphicsAPI(ContextAPI.OpenGL, ContextProfile.Core,
                        ContextFlags.ForwardCompatible, new APIVersion(3, 3)),
                };
                _window = Window.Create(options);
                _window.Load += OnWindowLoad;
                _window.Render += OnWindowRender;
                _window.Run();
            }
            catch (Exception exception)
            {
                _error = exception.Message;
                _windowReady.Set();
            }
        })
        {
            IsBackground = true,
            Name = "GloamingLegend.NativeViewport",
        };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
    }

    private void OnWindowLoad()
    {
        if (_window is null) return;
        _handle = _window.Handle;
        _windowReady.Set();
        _gl = _window.CreateOpenGL();
        _renderer = new NativePreviewRenderer(_gl);
        if (!string.IsNullOrEmpty(_scenePath)) _pendingScene = _scenePath;
        AttachInput();
        _window.IsVisible = true;
    }

    private void AttachInput()
    {
        if (_window is null) return;
        var input = _window.CreateInput();
        var mouse = input.Mice.FirstOrDefault();
        if (mouse is null) return;
        mouse.MouseDown += (_, button) =>
        {
            if (button == MouseButton.Left) _dragging = true;
        };
        mouse.MouseUp += (_, button) =>
        {
            if (button == MouseButton.Left) _dragging = false;
        };
        mouse.MouseMove += (_, move) =>
        {
            if (_dragging) _renderer?.OrbitCamera(move.X - _lastMouse.X, move.Y - _lastMouse.Y);
            _lastMouse = move;
        };
        mouse.Scroll += (_, scroll) => _renderer?.DollyCamera(scroll.Y);
    }

    private void OnWindowRender(double delta)
    {
        if (_window is null || _renderer is null) return;
        string? pending;
        lock (this)
        {
            pending = _pendingScene;
            _pendingScene = null;
        }
        if (pending is not null)
        {
            try
            {
                _renderer.Upload(GlbSceneLoader.Load(pending));
            }
            catch (Exception exception)
            {
                _error = $"GLR4002: {exception.Message}";
            }
        }
        var size = _window.FramebufferSize;
        _renderer.Render((uint)Math.Max(1, size.X), (uint)Math.Max(1, size.Y), delta * 1000);
        TaskCompletionSource<string?>? capture;
        string? capturePath;
        lock (this)
        {
            capture = _capture;
            capturePath = _capturePath;
            _capture = null;
            _capturePath = null;
        }
        if (capture is not null && capturePath is not null)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(capturePath))!);
                _renderer.SaveScreenshot(capturePath, (uint)Math.Max(1, size.X), (uint)Math.Max(1, size.Y));
                capture.SetResult(capturePath);
            }
            catch (Exception exception)
            {
                capture.SetException(exception);
            }
        }
        if (!_firstFrame)
        {
            _firstFrame = true;
            FirstFrame?.Invoke(this, EventArgs.Empty);
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter,
        int x, int y, int cx, int cy, uint flags);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}