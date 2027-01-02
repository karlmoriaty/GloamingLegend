// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Windows;
using System.Windows.Threading;

namespace GloamingLegend.Desktop;

public partial class NativeDraftWindow : Window
{
    private readonly NativeViewportHost _host = new()
    {
        HorizontalAlignment = HorizontalAlignment.Stretch,
        VerticalAlignment = VerticalAlignment.Stretch,
    };
    private readonly DispatcherTimer _statusTimer = new() { Interval = TimeSpan.FromMilliseconds(250) };
    private readonly System.Diagnostics.Stopwatch _started = System.Diagnostics.Stopwatch.StartNew();
    private string _glbPath;
    private bool _firstFrame;

    public NativeDraftWindow(string glbPath)
    {
        _glbPath = glbPath;
        InitializeComponent();
        ViewportHost.Children.Add(_host);
        _host.FirstFrame += OnFirstFrame;
        _statusTimer.Tick += OnStatusTimerTick;
        _statusTimer.Start();
        Loaded += (_, _) => _host.SetScene(_glbPath);
        Closed += (_, _) =>
        {
            _statusTimer.Stop();
            _host.FirstFrame -= OnFirstFrame;
        };
    }

    public void UpdateScene(string glbPath)
    {
        _glbPath = glbPath;
        _firstFrame = false;
        _host.SetScene(glbPath);
        StatusText.Text = "SILK.NET · LOADING NATIVE DRAFT…";
        if (!_statusTimer.IsEnabled) _statusTimer.Start();
    }

    private void OnStatusTimerTick(object? sender, EventArgs e)
    {
        if (_host.HasFailed)
        {
            StatusText.Text = $"NATIVE FAILED · {_host.Error}";
            _statusTimer.Stop();
        }
    }

    private void OnFirstFrame(object? sender, EventArgs e)
    {
        _ = Dispatcher.InvokeAsync(() =>
        {
            if (_firstFrame) return;
            _firstFrame = true;
            StatusText.Text = $"NATIVE READY / {_started.ElapsedMilliseconds}ms · {Path.GetFileName(_glbPath)}";
            _statusTimer.Stop();
        });
    }
}
