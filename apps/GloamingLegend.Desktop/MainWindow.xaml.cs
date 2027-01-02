// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Threading;
using GloamingLegend.Designer;
using GloamingLegend.Editor;
using GloamingLegend.Editor.Workbench;
using GloamingLegend.Safety;
using GloamingLegend.SceneModel;
using Microsoft.Web.WebView2.Core;

namespace GloamingLegend.Desktop;

public partial class MainWindow : Window
{
    private const string WorkbenchHost = "workbench.gloaming.local";
    private const string WorkbenchViewerHost = "workbench-viewer.gloaming.local";
    private readonly DesktopOptions _options;
    private readonly SceneDocumentStore _store = new();
    private readonly EditorCommandBus _bus;
    private HotReloadController? _watch;
    private DispatcherTimer? _smokeTimer;
    private bool _modelLoaded;
    private bool _smokeFinished;
    private WorkbenchBridge? _workbenchBridge;
    private bool _workbenchReady;
    private bool _workbenchSmokePrepared;
    private bool _workbenchSmokeBusy;
    private bool _workbenchSaveVerified;
    private int _workbenchBridgeRequests;
    private string _workbenchDiag = "not-started";
    private DateTime _startedAt;
    private DateTime _smokeStarted;
    private readonly SnapshotStore _snapshotStore;
    private readonly CommandLog _commandLog;
    private readonly string _sceneDataDirectory;
    private string? _servedGlbPath;
    private NativeDraftWindow? _nativeDraftWindow;

    public MainWindow(DesktopOptions options)
    {
        _options = options;
        _bus = new EditorCommandBus(_store);
        var sceneDirectory = Path.GetDirectoryName(Path.GetFullPath(options.ScenePath))!;
        _sceneDataDirectory = Path.Combine(sceneDirectory, ".gloaming");
        _snapshotStore = new SnapshotStore(options.ScenePath, Path.Combine(_sceneDataDirectory, "snapshots"));
        _commandLog = new CommandLog(Path.Combine(_sceneDataDirectory, "command-log.jsonl"));
        _bus.Audit += (_, entry) =>
        {
            try
            {
                _commandLog.Append(entry.CommandId, entry.Title, entry.BeforeHash, entry.AfterHash);
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                AppendConsole($"Command log append failed: {exception.Message}");
            }
        };
        InitializeComponent();
        Loaded += OnLoaded;
        Closed += (_, _) =>
        {
            _watch?.Dispose();
            _smokeTimer?.Stop();
        };
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        _startedAt = DateTime.UtcNow;
        if (!_options.WorkbenchSmoke && SessionGuard.Begin())
        {
            SetStatus("上次会话异常退出，已保留快照", true);
        }
        try
        {
            CopyViewerAssets();
            Directory.CreateDirectory(Path.GetDirectoryName(_options.OutputPath)!);
            var userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "GloamingLegend", "WebView2");
            Directory.CreateDirectory(userData);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: userData);
            await InitializeWorkbenchAsync(environment);

            _watch = new HotReloadController(_options);
            _watch.BuildSucceeded += OnBuildSucceeded;
            _watch.Diagnostic += OnDiagnostic;
            _watch.Exited += code => Dispatcher.InvokeAsync(() => SetStatus($"WATCH EXITED / {code}", true));
            _watch.Start();
            SetStatus("WATCHING FOR CHANGES", false);

            if (_options.WorkbenchSmoke)
            {
                _smokeStarted = DateTime.UtcNow;
                _smokeTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
                _smokeTimer.Tick += async (_, _) => await CheckWorkbenchSmokeAsync();
                _smokeTimer.Start();
            }
        }
        catch (Exception exception)
        {
            ShowError(exception.Message);
            if (_options.WorkbenchSmoke)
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
            AppendConsole(line);
            SetStatus(line.Replace("Build #", "BUILD ", StringComparison.Ordinal).ToUpperInvariant(), false);
            try
            {
                var served = Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb");
                Directory.CreateDirectory(Path.GetDirectoryName(served)!);
                if (!Path.GetFullPath(served).Equals(Path.GetFullPath(_options.OutputPath), StringComparison.OrdinalIgnoreCase))
                {
                    File.Copy(_options.OutputPath, served, overwrite: true);
                }
                _servedGlbPath = served;
                _nativeDraftWindow?.UpdateScene(served);
            }
            catch (Exception exception)
            {
                ShowError($"Preview GLB copy failed: {exception.Message}");
                return;
            }
            LoadModel();
        });
    }

    private void LoadModel()
    {
        try
        {
            if (!File.Exists(_options.ModelOutputPath)) return;
            var document = SceneJsonSerializer.Load(_options.ModelOutputPath);
            _store.Load(document);
            _modelLoaded = true;
            NotifyWorkbenchSceneLoaded();
        }
        catch (Exception exception)
        {
            ShowError($"Scene model load failed: {exception.Message}");
        }
    }

    private void OnDiagnostic(string line)
    {
        Dispatcher.InvokeAsync(() =>
        {
            AppendConsole(line);
            SetStatus(line.ToUpperInvariant(), true);
        });
    }

    private async Task InitializeWorkbenchAsync(CoreWebView2Environment environment)
    {
        await Workbench.EnsureCoreWebView2Async(environment);
        var core = Workbench.CoreWebView2;
        core.SetVirtualHostNameToFolderMapping(
            WorkbenchHost, _options.WorkbenchSourcePath, CoreWebView2HostResourceAccessKind.Allow);
        core.SetVirtualHostNameToFolderMapping(
            WorkbenchViewerHost, _options.WebRootPath, CoreWebView2HostResourceAccessKind.Allow);
        core.NavigationCompleted += (_, _) => { _workbenchReady = true; };
        core.WebMessageReceived += OnWorkbenchWebMessageReceived;
        _workbenchBridge = new WorkbenchBridge(
            _store,
            _bus,
            SaveFromWorkbench,
            ListWorkbenchSnapshots,
            CreateWorkbenchSnapshot,
            RestoreWorkbenchSnapshot,
            ListWorkbenchAudit,
            ReloadWorkbenchScene,
            RunWorkbenchDriftCheck,
            OpenNativeDraftPreview,
            LoadViewportState,
            SaveViewportState);
        var viewerUrl = Uri.EscapeDataString($"https://{WorkbenchViewerHost}/index.html?embed=1");
        core.Navigate($"https://{WorkbenchHost}/index.html?viewer={viewerUrl}");
    }

    private void OnWorkbenchWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (_workbenchBridge is null || Workbench.CoreWebView2 is null) return;
        _workbenchBridgeRequests++;
        string response;
        try
        {
            response = _workbenchBridge.Handle(e.WebMessageAsJson);
        }
        catch (Exception exception)
        {
            AppendConsole($"Workbench bridge failure: {exception.Message}");
            response = "{\"id\":0,\"ok\":false,\"error\":{\"code\":\"GLW2001\",\"message\":\"宿主桥接异常\"}}";
        }
        Workbench.CoreWebView2.PostWebMessageAsJson(response);
    }

    private bool SaveFromWorkbench()
    {
        if (_store.Document is null) return false;
        try
        {
            var result = DesignerWriter.Write(
                _options.ScenePath,
                _store.RequireDocument(),
                new DesignerWriterOptions { SnapshotDirectory = Path.Combine(_sceneDataDirectory, "designer-snapshots") });
            _ = Dispatcher.InvokeAsync(() =>
            {
                SetStatus($"DESIGNER SAVED / {result.Hash[..12]}", false);
                AppendConsole($"Designer saved: {result.FilePath}");
            });
            return true;
        }
        catch (Exception exception)
        {
            _ = Dispatcher.InvokeAsync(() =>
            {
                SetStatus(exception.Message, true);
                AppendConsole($"Designer save failed: {exception.Message}");
            });
            return false;
        }
    }

    private bool ReloadWorkbenchScene()
    {
        if (!File.Exists(_options.ModelOutputPath)) return false;
        LoadModel();
        return _modelLoaded;
    }

    private bool OpenNativeDraftPreview()
    {
        var glbPath = _servedGlbPath ?? Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb");
        if (!File.Exists(glbPath)) return false;
        if (_nativeDraftWindow is { IsLoaded: true } open)
        {
            open.UpdateScene(glbPath);
            if (open.WindowState == WindowState.Minimized) open.WindowState = WindowState.Normal;
            open.Activate();
            return true;
        }
        var window = new NativeDraftWindow(glbPath) { Owner = this };
        window.Closed += (_, _) => _nativeDraftWindow = null;
        _nativeDraftWindow = window;
        window.Show();
        return true;
    }

    private WorkbenchDriftResultDto RunWorkbenchDriftCheck(WorkbenchDriftRequest request)
    {
        var outputDirectory = Path.GetFullPath(Path.Combine(Environment.CurrentDirectory, "artifacts", "m10", "drift"));
        var glbPath = _servedGlbPath ?? Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb");
        return WorkbenchDriftRunner.Run(glbPath, _options.ScenePath, request, outputDirectory);
    }

    private string? LoadViewportState()
    {
        try
        {
            return WorkbenchViewportStateStore.Load(_options.ScenePath);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            AppendConsole($"Viewport state load failed: {exception.Message}");
            return null;
        }
    }

    private bool SaveViewportState(string json)
    {
        try
        {
            WorkbenchViewportStateStore.Save(_options.ScenePath, json);
            return true;
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException or JsonException or ArgumentException)
        {
            _ = Dispatcher.InvokeAsync(() =>
            {
                SetStatus("VIEWPORT STATE SAVE FAILED", true);
                AppendConsole($"Viewport state save failed: {exception.Message}");
            });
            return false;
        }
    }

    private IReadOnlyList<WorkbenchSnapshotInfoDto> ListWorkbenchSnapshots()
    {
        return _snapshotStore.List()
            .OrderByDescending(item => item.CreatedAt)
            .Select(ToWorkbenchSnapshotDto)
            .ToList();
    }

    private IReadOnlyList<WorkbenchSnapshotInfoDto> CreateWorkbenchSnapshot()
    {
        try
        {
            var created = _snapshotStore.Create(SnapshotReason.Manual);
            _ = Dispatcher.InvokeAsync(() =>
            {
                AppendConsole($"Snapshot created: {created.Id}");
                SetStatus($"SNAPSHOT {created.Id}", false);
            });
            return ListWorkbenchSnapshots();
        }
        catch (SnapshotException exception)
        {
            throw new InvalidOperationException($"{exception.Code} {exception.Message}", exception);
        }
    }

    private WorkbenchSnapshotRestoreDto RestoreWorkbenchSnapshot(string snapshotId)
    {
        try
        {
            var result = _snapshotStore.Restore(snapshotId);
            _ = Dispatcher.InvokeAsync(() =>
            {
                SetStatus("SNAPSHOT RESTORED", false);
                AppendConsole($"Snapshot restored: {result.Restored.Id}");
            });
            return new WorkbenchSnapshotRestoreDto(
                result.Restored.Id,
                result.PreRestoreSnapshot?.Id,
                ListWorkbenchSnapshots());
        }
        catch (SnapshotException exception)
        {
            throw new InvalidOperationException($"{exception.Code} {exception.Message}", exception);
        }
    }

    private IReadOnlyList<WorkbenchAuditEntryDto> ListWorkbenchAudit(int limit)
    {
        return _commandLog.List(limit)
            .Reverse()
            .Select(entry => new WorkbenchAuditEntryDto(
                entry.Sequence,
                entry.Timestamp,
                entry.CommandId,
                entry.Title,
                entry.BeforeHash,
                entry.AfterHash))
            .ToList();
    }

    private static WorkbenchSnapshotInfoDto ToWorkbenchSnapshotDto(SnapshotInfo snapshot)
    {
        return new WorkbenchSnapshotInfoDto(
            snapshot.Id,
            snapshot.Reason,
            snapshot.CreatedAt,
            snapshot.Files.Select(file => new WorkbenchSnapshotFileDto(file.Name, file.Sha256, file.Size)).ToList(),
            snapshot.TotalBytes);
    }

    private void NotifyWorkbenchSceneLoaded()
    {
        _workbenchBridge?.MarkSaved();
        if (!_workbenchReady || Workbench.CoreWebView2 is null) return;
        try
        {
            Workbench.CoreWebView2.PostWebMessageAsJson("{\"type\":\"event\",\"event\":\"scene.loaded\"}");
        }
        catch (Exception exception) when (exception is InvalidOperationException or ObjectDisposedException)
        {
            AppendConsole($"Workbench notify failed: {exception.Message}");
        }
    }

    private async Task<string> ExecuteWorkbenchScriptAsync(string script)
    {
        if (!_workbenchReady || Workbench.CoreWebView2 is null) return string.Empty;
        try
        {
            return await Workbench.CoreWebView2.ExecuteScriptAsync(script);
        }
        catch
        {
            return string.Empty;
        }
    }

    private async Task CheckWorkbenchSmokeAsync()
    {
        if (_smokeFinished || _workbenchSmokeBusy) return;
        _workbenchSmokeBusy = true;
        try
        {
            await CheckWorkbenchSmokeCoreAsync();
        }
        finally
        {
            _workbenchSmokeBusy = false;
        }
    }

    private async Task CheckWorkbenchSmokeCoreAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(90))
        {
            await FinishWorkbenchSmokeAsync(false, $"workbench smoke timeout {_workbenchDiag}");
            return;
        }
        if (!_workbenchReady || !_modelLoaded || Workbench.CoreWebView2 is null || _workbenchBridge is null) return;
        try
        {
            var hostText = await ExecuteWorkbenchScriptAsync(
                "document.querySelector('[data-testid=\\\"status-host\\\"] strong')?.textContent || ''");
            var backendText = await ExecuteWorkbenchScriptAsync(
                "document.querySelector('[data-testid=\\\"status-backend\\\"] strong')?.textContent || ''");
            var rowCountText = await ExecuteWorkbenchScriptAsync("document.querySelectorAll('.outliner-row').length");
            var bannerText = await ExecuteWorkbenchScriptAsync(
                "document.querySelector('[data-testid=\\\"banner\\\"]')?.textContent || ''");
            var logText = await ExecuteWorkbenchScriptAsync(
                "Array.from(document.querySelectorAll('.log-line')).slice(-3).map(item => item.textContent).join(' | ')");
            _workbenchDiag = $"host=\"{hostText.Trim('\"')}\" backend=\"{backendText.Trim('\"')}\" rows={rowCountText} banner=\"{bannerText.Trim('\"')}\" log=\"{logText.Trim('\"')}\" requests={_workbenchBridgeRequests} selected={_workbenchBridge.SelectedNodeId ?? "-"} prepared={_workbenchSmokePrepared}";
            if (!hostText.Contains("gloaming-workbench-bridge", StringComparison.Ordinal)) return;
            if (!backendText.Contains("WebGPU", StringComparison.OrdinalIgnoreCase)
                && !backendText.Contains("WebGL2", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            if (!int.TryParse(rowCountText.Trim('"'), out var nodeCount) || nodeCount <= 0) return;

            if (!_workbenchSmokePrepared)
            {
                const string selectScript =
                    "(() => { const rows = Array.from(document.querySelectorAll('.outliner-row')); " +
                    "const row = rows.find(item => !item.querySelector('.opaque-tag')); if (!row) return ''; " +
                    "row.click(); return row.getAttribute('data-testid') || 'clicked'; })()";
                var selectResult = (await ExecuteWorkbenchScriptAsync(selectScript)).Trim('"');
                if (selectResult.Length == 0) throw new InvalidOperationException("no editable outliner row found");
                _workbenchSmokePrepared = true;
                return;
            }

            var selectedId = _workbenchBridge.SelectedNodeId;
            if (selectedId is null) return;
            var detailsReady = (await ExecuteWorkbenchScriptAsync(
                "Boolean(document.querySelector('[data-testid=\\\"details-selection\\\"] [data-testid=\\\"details-name\\\"]'))")).Trim('"');
            if (detailsReady != "true") return;

            var node = _store.RequireDocument().Nodes.FirstOrDefault(item => string.Equals(item.Id, selectedId, StringComparison.Ordinal))
                ?? throw new InvalidOperationException($"selected node '{selectedId}' is missing from the store");
            var originalName = node.Name;
            var smokeName = $"{selectedId}-smoke";
            var renameScript =
                $"(() => {{ const input = document.querySelector('[data-testid=\\\"details-name\\\"]'); if (!input) return false; " +
                $"input.value = '{smokeName}'; input.dispatchEvent(new Event('change', {{ bubbles: true }})); return true; }})()";
            if ((await ExecuteWorkbenchScriptAsync(renameScript)).Trim('"') != "true")
            {
                throw new InvalidOperationException("rename script did not run");
            }
            await Task.Delay(300);
            var renamed = _store.RequireDocument().Nodes.FirstOrDefault(item => string.Equals(item.Id, selectedId, StringComparison.Ordinal))?.Name;
            if (!string.Equals(renamed, smokeName, StringComparison.Ordinal))
            {
                throw new InvalidOperationException("rename command did not reach the document");
            }
            if (!_workbenchBridge.IsDirty)
            {
                var dirtyText = (await ExecuteWorkbenchScriptAsync(
                    "document.querySelector('[data-testid=\\\"status-dirty\\\"]')?.textContent || ''")).Trim('"');
                var recentLogs = (await ExecuteWorkbenchScriptAsync(
                    "Array.from(document.querySelectorAll('.log-line')).slice(-4).map(item => item.textContent).join(' | ')")).Trim('"');
                throw new InvalidOperationException(
                    $"bridge did not mark the document dirty (name={CurrentName()} selected={selectedId} dirtyText={dirtyText} logs={recentLogs})");
            }

            var undoScript =
                "(() => { const button = document.querySelector('[data-testid=\\\"tool-undo\\\"]'); " +
                "if (!button || button.disabled) return false; button.click(); return true; })()";
            var redoScript =
                "(() => { const button = document.querySelector('[data-testid=\\\"tool-redo\\\"]'); " +
                "if (!button || button.disabled) return false; button.click(); return true; })()";
            string? CurrentName() => _store.RequireDocument().Nodes.FirstOrDefault(item => string.Equals(item.Id, selectedId, StringComparison.Ordinal))?.Name;

            if (_options.WorkbenchSaveSmoke)
            {
                var designerPath = Path.ChangeExtension(_options.ScenePath, ".designer.cs");
                var beforeSave = File.Exists(designerPath) ? File.ReadAllText(designerPath) : null;
                var saveScript =
                    "(() => { const button = document.querySelector('[data-testid=\\\"tool-save\\\"]'); " +
                    "if (!button) return false; button.click(); return true; })()";
                if ((await ExecuteWorkbenchScriptAsync(saveScript)).Trim('"') != "true")
                {
                    throw new InvalidOperationException("save button was not available");
                }
                await Task.Delay(450);
                if (_workbenchBridge.IsDirty) throw new InvalidOperationException("save did not clear the dirty flag");
                var afterSave = File.Exists(designerPath) ? File.ReadAllText(designerPath) : null;
                if (afterSave is null || string.Equals(beforeSave, afterSave, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("save did not update the designer file");
                }
                if (!afterSave.Contains(smokeName, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("designer file does not contain the renamed node");
                }
                _workbenchSaveVerified = true;

                if ((await ExecuteWorkbenchScriptAsync(undoScript)).Trim('"') != "true")
                {
                    throw new InvalidOperationException("undo button was not available after save");
                }
                await Task.Delay(300);
                if (!string.Equals(CurrentName(), originalName, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("undo after save did not restore the node name");
                }
                if (!_workbenchBridge.IsDirty) throw new InvalidOperationException("undo past a save did not mark the document dirty");

                if ((await ExecuteWorkbenchScriptAsync(redoScript)).Trim('"') != "true")
                {
                    throw new InvalidOperationException("redo button was not available");
                }
                await Task.Delay(300);
                if (!string.Equals(CurrentName(), smokeName, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("redo did not reapply the rename");
                }
                if (_workbenchBridge.IsDirty) throw new InvalidOperationException("redo back to the saved state was not clean");
            }
            else
            {
                if ((await ExecuteWorkbenchScriptAsync(undoScript)).Trim('"') != "true")
                {
                    throw new InvalidOperationException("undo button was not available");
                }
                await Task.Delay(300);
                if (!string.Equals(CurrentName(), originalName, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("undo did not restore the node name");
                }
                if (_workbenchBridge.IsDirty) throw new InvalidOperationException("dirty state was not cleared after undo");
            }

            var editorReadyMs = Math.Round((DateTime.UtcNow - _startedAt).TotalMilliseconds, 1);
            var saveDetail = _options.WorkbenchSaveSmoke ? $" saveVerified={_workbenchSaveVerified}" : string.Empty;
            await FinishWorkbenchSmokeAsync(true, $"workbench ready nodes={nodeCount} selected={selectedId} editorReadyMs={editorReadyMs:0}{saveDetail}");
        }
        catch (Exception exception)
        {
            await FinishWorkbenchSmokeAsync(false, exception.Message);
        }
    }

    private async Task FinishWorkbenchSmokeAsync(bool success, string message)
    {
        if (_smokeFinished) return;
        _smokeFinished = true;
        _smokeTimer?.Stop();
        var backend = (await ExecuteWorkbenchScriptAsync(
            "document.querySelector('[data-testid=\\\"status-backend\\\"] strong')?.textContent || ''")).Trim('"');
        await Dispatcher.InvokeAsync(() => Workbench.Dispose());
        WriteSmoke($"{(success ? "PASS" : "FAIL")} {message} backend=\"{backend}\"");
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

    private void OnTitleBarMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton != MouseButton.Left) return;
        if (e.ClickCount == 2)
        {
            WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
            return;
        }
        DragMove();
    }

    private void OnMinimizeClicked(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

    private void OnMaximizeClicked(object sender, RoutedEventArgs e) =>
        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;

    private void OnCloseClicked(object sender, RoutedEventArgs e) => Close();

    private void OnWindowClosing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!_options.WorkbenchSmoke) SessionGuard.MarkClean();
    }

    private void SetStatus(string text, bool error)
    {
        TitleStatus.Text = text;
        TitleStatus.Foreground = error
            ? (System.Windows.Media.Brush)FindResource("DangerBrush")
            : (System.Windows.Media.Brush)FindResource("MutedBrush");
    }

    private void AppendConsole(string line)
    {
        System.Diagnostics.Debug.WriteLine(line);
    }

    private void ShowError(string message)
    {
        SetStatus(message, true);
        AppendConsole(message);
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
