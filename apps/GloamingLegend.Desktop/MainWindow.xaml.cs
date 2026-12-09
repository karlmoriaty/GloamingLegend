// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;

namespace GloamingLegend.Desktop;

public partial class MainWindow : Window
{
    private const string PreviewHost = "app.gloaming.local";
    private readonly DesktopOptions _options;
    private HotReloadController? _watch;
    private bool _viewerReady;
    private bool _hasBuilt;
    private bool _smokeFinished;
    private DateTime _smokeStarted;
    private DispatcherTimer? _smokeTimer;

    public MainWindow(DesktopOptions options)
    {
        _options = options;
        InitializeComponent();
        SceneLabel.Text = options.ScenePath;
        Loaded += OnLoaded;
        Closed += (_, _) => _watch?.Dispose();
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            CopyViewerAssets();
            Directory.CreateDirectory(Path.GetDirectoryName(_options.OutputPath)!);
            var userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "GloamingLegend", "WebView2");
            Directory.CreateDirectory(userData);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: userData);
            await Viewer.EnsureCoreWebView2Async(environment);
            Viewer.CoreWebView2.SetVirtualHostNameToFolderMapping(
                PreviewHost, _options.WebRootPath, CoreWebView2HostResourceAccessKind.Allow);
            Viewer.CoreWebView2.NavigationCompleted += (_, _) => _viewerReady = true;
            Viewer.CoreWebView2.Navigate($"https://{PreviewHost}/index.html");

            _watch = new HotReloadController(_options);
            _watch.BuildSucceeded += OnBuildSucceeded;
            _watch.Diagnostic += OnDiagnostic;
            _watch.Exited += code => Dispatcher.InvokeAsync(() => SetStatus($"WATCH EXITED / {code}", true));
            _watch.Start();
            SetStatus("WATCHING FOR CHANGES", false);

            if (_options.SmokeTest)
            {
                _smokeStarted = DateTime.UtcNow;
                _smokeTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
                _smokeTimer.Tick += async (_, _) => await CheckSmokeAsync();
                _smokeTimer.Start();
            }
        }
        catch (Exception exception)
        {
            ShowError(exception.Message);
            if (_options.SmokeTest)
            {
                WriteSmoke($"FAIL {exception}");
                Application.Current.Shutdown(1);
            }
        }
    }

    private void OnBuildSucceeded(string line)
    {
        Dispatcher.InvokeAsync(() =>
        {
            _hasBuilt = true;
            try
            {
                var served = Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb");
                Directory.CreateDirectory(Path.GetDirectoryName(served)!);
                if (!Path.GetFullPath(served).Equals(Path.GetFullPath(_options.OutputPath), StringComparison.OrdinalIgnoreCase))
                {
                    File.Copy(_options.OutputPath, served, overwrite: true);
                }
            }
            catch (Exception exception)
            {
                ShowError($"Preview GLB copy failed: {exception.Message}");
                return;
            }
            SetStatus(line.Replace("Build #", "BUILD ", StringComparison.Ordinal).ToUpperInvariant(), false);
            ReloadViewer();
        });
    }

    private void ReloadViewer()
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        _ = Viewer.CoreWebView2.ExecuteScriptAsync("window.location.reload();");
    }

    private void OnDiagnostic(string line)
    {
        Dispatcher.InvokeAsync(() => SetStatus(line.ToUpperInvariant(), true));
    }

    private async Task CheckSmokeAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(45))
        {
            await FinishSmokeAsync(false, "smoke timeout");
            return;
        }
        if (!_hasBuilt || !_viewerReady) return;
        try
        {
            var result = await Viewer.CoreWebView2.ExecuteScriptAsync(
                "document.querySelector('[data-testid=\\\"scene-canvas\\\"]')?.getAttribute('data-scene-ready') === 'true'");
            if (string.Equals(result, "true", StringComparison.Ordinal)) await FinishSmokeAsync(true, "scene ready");
        }
        catch (Exception exception)
        {
            await FinishSmokeAsync(false, exception.Message);
        }
    }

    private async Task FinishSmokeAsync(bool success, string message)
    {
        if (_smokeFinished) return;
        _smokeFinished = true;
        _smokeTimer?.Stop();
        var backend = await Viewer.CoreWebView2.ExecuteScriptAsync(
            "document.querySelector('[data-testid=\\\"scene-canvas\\\"]')?.getAttribute('data-backend') || ''");
        var fallback = await Viewer.CoreWebView2.ExecuteScriptAsync(
            "document.querySelector('[data-testid=\\\"scene-canvas\\\"]')?.getAttribute('data-fallback-reason') || ''");
        await Dispatcher.InvokeAsync(() => Viewer.Dispose());
        WriteSmoke($"{(success ? "PASS" : "FAIL")} {message} backend={backend} fallback={fallback}");
        Application.Current.Shutdown(success ? 0 : 1);
    }

    private void WriteSmoke(string message)
    {
        if (_options.SmokeLogPath is null) return;
        try
        {
            File.WriteAllText(_options.SmokeLogPath, message + Environment.NewLine);
        }
        catch
        {
            // The smoke exit code remains authoritative.
        }
    }

    private void OnRetryClicked(object sender, RoutedEventArgs e)
    {
        ErrorPanel.Visibility = Visibility.Collapsed;
        if (_viewerReady) ReloadViewer();
        else ShowError("WebView2 is not initialized.");
    }

    private void SetStatus(string text, bool error)
    {
        StatusText.Text = text;
        StateLabel.Text = error ? "FAULT" : "LIVE";
        StateLabel.Foreground = error
            ? System.Windows.Media.Brushes.IndianRed
            : (System.Windows.Media.Brush)FindResource("AmberBrush");
    }

    private void ShowError(string message)
    {
        ErrorText.Text = message;
        ErrorPanel.Visibility = Visibility.Visible;
        SetStatus("PREVIEW FAULT", true);
    }

    private void CopyViewerAssets()
    {
        if (!Directory.Exists(_options.WebRootPath)) Directory.CreateDirectory(_options.WebRootPath);
        foreach (var source in Directory.EnumerateFiles(_options.ViewerSourcePath, "*", SearchOption.AllDirectories))
        {
            var relative = Path.GetRelativePath(_options.ViewerSourcePath, source);
            var target = Path.Combine(_options.WebRootPath, relative);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(source, target, overwrite: true);
        }
    }
}