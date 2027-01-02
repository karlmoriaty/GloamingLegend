// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Rectangle = System.Windows.Shapes.Rectangle;
using System.Windows.Threading;
using GloamingLegend.Designer;
using GloamingLegend.Editor;
using GloamingLegend.Editor.Workbench;
using GloamingLegend.Safety;
using GloamingLegend.Assets;
using GloamingLegend.Editor.Commands;
using GloamingLegend.SceneModel;
using Microsoft.Web.WebView2.Core;

namespace GloamingLegend.Desktop;

public partial class MainWindow : Window
{
    private const string PreviewHost = "app.gloaming.local";
    private const string WorkbenchHost = "workbench.gloaming.local";
    private const string WorkbenchViewerHost = "workbench-viewer.gloaming.local";
    private readonly DesktopOptions _options;
    private readonly SceneDocumentStore _store = new();
    private readonly EditorCommandBus _bus;
    private readonly CommandRegistry _registry = new();
    private HotReloadController? _watch;
    private DispatcherTimer? _smokeTimer;
    private DispatcherTimer? _telemetryTimer;
    private EditorLayoutSettings _layout = new();
    private bool _viewerReady;
    private bool _viewerSceneReady;
    private bool _viewportStateApplied;
    private bool _hasBuilt;
    private bool _modelLoaded;
    private bool _editorReady;
    private bool _smokeFinished;
    private WorkbenchBridge? _workbenchBridge;
    private bool _workbenchReady;
    private bool _workbenchSmokePrepared;
    private bool _workbenchSmokeBusy;
    private bool _workbenchSaveVerified;
    private int _workbenchBridgeRequests;
    private string _workbenchDiag = "not-started";
    private bool _suppressInspector;
    private DateTime _startedAt;
    private DateTime _smokeStarted;
    private double _editorReadyMs;
    private SceneNode? _selectedNode;
    private TextBox? _nameEditor;
    private IReadOnlySet<string> _designerNodeIds = new HashSet<string>(StringComparer.Ordinal);
    private readonly SnapshotStore _snapshotStore;
    private readonly CommandLog _commandLog;
    private readonly string _sceneDataDirectory;
    private bool _draftMode;
    private long _nativeSwitchStarted;
    private double _nativeSwitchMs;
    private NativeViewportHost? _nativeHost;
    private string? _servedGlbPath;
    private NativeDraftWindow? _nativeDraftWindow;
    private bool _driftRunning;
    private bool _driftCompleted;
    private DriftResult? _lastDrift;
    private string? _driftReportPath;
    private DispatcherTimer? _timelineTimer;
    private string? _timelineClipId;
    private bool _timelineUpdating;
    private bool _timelineDragging;
    private Rectangle? _timelinePlayhead;
    private int _draggingTrackIndex;
    private int _draggingKeyframeIndex;
    private double _draggingTime;
    private const double TimelineLabelWidth = 120;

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
        if (options.WorkbenchMode)
        {
            foreach (UIElement child in ((Grid)Content).Children)
            {
                if (child is FrameworkElement element && !ReferenceEquals(element, WorkbenchLayer))
                {
                    element.Visibility = Visibility.Collapsed;
                }
            }
            WorkbenchLayer.Visibility = Visibility.Visible;
        }

        _timelineTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(150) };
        _timelineTimer.Tick += OnTimelineTick;
        _timelineTimer.Start();
        RegisterCommands();
        SceneTabText.Text = Path.GetFileName(options.ScenePath);
        ViewportTabText.Text = Path.GetFileName(options.ScenePath);
        ViewportSceneLabel.Text = Path.GetFileName(options.ScenePath);
        Loaded += OnLoaded;
        Closed += (_, _) =>
        {
            _watch?.Dispose();
            _telemetryTimer?.Stop();
            _timelineTimer?.Stop();
        };
    }

    private void RegisterCommands()
    {
        _registry.Register(new EditorCommandDescriptor("rename-selected", "重命名选中节点", "F2"));
        _registry.Register(new EditorCommandDescriptor("reset-transform", "重置选中节点变换", null));
        _registry.Register(new EditorCommandDescriptor("undo", "撤销", "Ctrl+Z"));
        _registry.Register(new EditorCommandDescriptor("redo", "重做", "Ctrl+Y"));
        _registry.Register(new EditorCommandDescriptor("save-designer", "保存 Designer 写回", "Ctrl+S"));
        _registry.Register(new EditorCommandDescriptor("snapshot-center", "打开快照中心", null));
        _registry.Register(new EditorCommandDescriptor("create-snapshot", "创建手动快照", null));
        _registry.Register(new EditorCommandDescriptor("drift-check", "双后端漂移检测", null));
        _registry.Register(new EditorCommandDescriptor("toggle-bottom", "折叠 / 展开底部面板", "Ctrl+J"));
        _registry.Register(new EditorCommandDescriptor("toggle-sides", "折叠 / 展开侧栏", "Ctrl+\\"));
        _registry.Register(new EditorCommandDescriptor("reload-viewer", "重新加载视口", null));
        _registry.Register(new EditorCommandDescriptor("viewport-save-bookmark", "保存相机书签", null));
        _registry.Register(new EditorCommandDescriptor("viewport-measure", "视口测量", null));
        _registry.Register(new EditorCommandDescriptor("viewport-section", "切换剖切平面", null));
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        _startedAt = DateTime.UtcNow;
        _layout = EditorLayoutSettings.Load();
        ApplyLayout();
        if (!_options.SmokeTest && !_options.EditorSmokeTest && !_options.WorkbenchSmoke && SessionGuard.Begin())
        {
            CrashBanner.Visibility = Visibility.Visible;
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
            if (_options.WorkbenchMode)
            {
                await InitializeWorkbenchAsync(environment);
            }
            else
            {
                await Viewer.EnsureCoreWebView2Async(environment);
                Viewer.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    PreviewHost, _options.WebRootPath, CoreWebView2HostResourceAccessKind.Allow);
                Viewer.CoreWebView2.NavigationCompleted += (_, _) =>
                {
                    _viewerReady = true;
                    UpdateEditorReady();
                };
                Viewer.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                Viewer.CoreWebView2.Navigate($"https://{PreviewHost}/index.html?tools=1");
            }

            _watch = new HotReloadController(_options);
            _watch.BuildSucceeded += OnBuildSucceeded;
            _watch.Diagnostic += OnDiagnostic;
            _watch.Exited += code => Dispatcher.InvokeAsync(() => SetStatus($"WATCH EXITED / {code}", true));
            _watch.Start();
            SetStatus("WATCHING FOR CHANGES", false);
            StartTelemetry();

            if (_options.SmokeTest || _options.EditorSmokeTest || _options.NativeHostSmoke
                || _options.DriftSmoke || _options.TimelineSmoke || _options.WorkbenchSmoke)
            {
                _smokeStarted = DateTime.UtcNow;
                _smokeTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
                _smokeTimer.Tick += async (_, _) =>
                {
                    if (_options.WorkbenchSmoke) await CheckWorkbenchSmokeAsync();
                    else if (_options.DriftSmoke) await CheckDriftSmokeAsync();
                    else if (_options.NativeHostSmoke) await CheckNativeHostSmokeAsync();
                    else if (_options.TimelineSmoke) await CheckTimelineSmokeAsync();
                    else if (_options.EditorSmokeTest) await CheckEditorSmokeAsync();
                    else await CheckPreviewSmokeAsync();
                };
                _smokeTimer.Start();
            }
        }
        catch (Exception exception)
        {
            ShowError(exception.Message);
            if (_options.SmokeTest || _options.EditorSmokeTest || _options.TimelineSmoke || _options.WorkbenchSmoke)
            {
                WriteSmoke($"FAIL {exception}");
                Application.Current.Shutdown(1);
            }
        }
    }

    private void StartTelemetry()
    {
        _telemetryTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        _telemetryTimer.Tick += async (_, _) =>
        {
            if (!_viewerReady || Viewer.CoreWebView2 is null) return;
            try
            {
                var backend = await ReadAttributeAsync("data-backend");
                if (backend.Length > 0)
                {
                    BackendLabel.Text = $"GPU {backend}";
                    BackendStatusText.Text = $"GPU {backend}";
                }
                var sceneReady = await ReadAttributeAsync("data-scene-ready");
                if (sceneReady == "true")
                {
                    _viewerSceneReady = true;
                    if (!_viewportStateApplied)
                    {
                        _viewportStateApplied = true;
                        await ApplyViewportStateAsync();
                    }
                    UpdateEditorReady();
                }
                if (_draftMode && _nativeHost?.HasFailed == true)
                {
                    var error = _nativeHost.Error ?? "native viewport failed";
                    ShowFaithful();
                    ShowError($"GLR4002: {error}");
                }
            }
            catch
            {
                // Telemetry is best-effort while the viewer reloads.
            }
        };
        _telemetryTimer.Start();
    }

    private void OnBuildSucceeded(string line)
    {
        Dispatcher.InvokeAsync(() =>
        {
            _hasBuilt = true;
            AppendConsole(line);
            BuildStatusText.Text = line.Replace("Build #", "BUILD ", StringComparison.Ordinal).ToUpperInvariant();
            try
            {
                var served = Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb");
                Directory.CreateDirectory(Path.GetDirectoryName(served)!);
                if (!Path.GetFullPath(served).Equals(Path.GetFullPath(_options.OutputPath), StringComparison.OrdinalIgnoreCase))
                {
                    File.Copy(_options.OutputPath, served, overwrite: true);
                }
                _servedGlbPath = served;
                _nativeHost?.SetScene(served);
                _nativeDraftWindow?.UpdateScene(served);
            }
            catch (Exception exception)
            {
                ShowError($"Preview GLB copy failed: {exception.Message}");
                return;
            }

            ViewportUpdatedLabel.Text = "正在更新…";
            _viewerSceneReady = false;
            ReloadViewer();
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
            _designerNodeIds = DesignerFileInspector.ReadDesignerNodeIds(_options.ScenePath);
            _modelLoaded = true;
            var firstSelectable = document.Nodes.FirstOrDefault(node => node.Kind == NodeKind.Mesh)
                ?? document.Nodes.FirstOrDefault();
            RefreshTree(firstSelectable?.Id);
            RefreshTimeline();
            UpdateEditorReady();
            NotifyWorkbenchSceneLoaded();
        }
        catch (Exception exception)
        {
            ShowError($"Scene model load failed: {exception.Message}");
        }
    }

    private void UpdateEditorReady()
    {
        if (_editorReady || !_modelLoaded || !_viewerReady || !_viewerSceneReady || !_hasBuilt) return;
        _editorReady = true;
        _editorReadyMs = Math.Round((DateTime.UtcNow - _startedAt).TotalMilliseconds, 1);
    }

    private void OnDiagnostic(string line)
    {
        Dispatcher.InvokeAsync(() =>
        {
            AppendConsole(line);
            SetStatus(line.ToUpperInvariant(), true);
        });
    }

    private async Task CheckPreviewSmokeAsync()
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
            if (string.Equals(result, "true", StringComparison.Ordinal))
            {
                await FinishSmokeAsync(true, "scene ready");
            }
        }
        catch (Exception exception)
        {
            await FinishSmokeAsync(false, exception.Message);
        }
    }

    private async Task CheckEditorSmokeAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(60))
        {
            await FinishSmokeAsync(false, "editor smoke timeout");
            return;
        }
        if (!_editorReady) return;
        try
        {
            if (SceneTree.Items.Count == 0) throw new InvalidOperationException("scene tree is empty");
            if (_selectedNode is null) throw new InvalidOperationException("no node selected");
            if (InspectorHost.Children.Count == 0) throw new InvalidOperationException("inspector is empty");
            var treeNodes = Flatten((IEnumerable<SceneTreeNode>)SceneTree.ItemsSource).ToList();
            var opaqueCount = treeNodes.Count(node => node.Opaque);
            if (opaqueCount == 0) throw new InvalidOperationException("opaque nodes were not marked");
            var document = _store.RequireDocument();
            var initial = SceneJsonSerializer.Serialize(document);
            for (var index = 1; index <= 100; index++)
            {
                _bus.Execute(new RenameNodeCommand(_selectedNode.Id, $"{_selectedNode.Id}-smoke-{index}"));
            }
            for (var index = 0; index < 100; index++)
            {
                if (!_bus.Undo()) throw new InvalidOperationException("undo stack underflow");
            }
            if (!string.Equals(initial, SceneJsonSerializer.Serialize(document), StringComparison.Ordinal))
            {
                throw new InvalidOperationException("undo drift detected");
            }
            await FinishSmokeAsync(true, $"editor ready opaque={opaqueCount} editorReadyMs={_editorReadyMs:0}");
        }
        catch (Exception exception)
        {
            await FinishSmokeAsync(false, exception.Message);
        }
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
            OpenNativeDraftPreview);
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
            _designerNodeIds = DesignerFileInspector.ReadDesignerNodeIds(_options.ScenePath);
            _ = Dispatcher.InvokeAsync(() =>
            {
                SaveStateLabel.Text = "已保存";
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
                SaveStateLabel.Text = "已恢复";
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
        if (!_options.WorkbenchMode) return;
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

    private async Task CheckNativeHostSmokeAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(35))
        {
            await FinishSmokeAsync(false, "native host smoke timeout");
            return;
        }
        if (!_editorReady) return;
        if (!_draftMode)
        {
            ShowDraft();
            return;
        }
        if (_nativeSwitchMs <= 0) return;
        ShowFaithful();
        await FinishSmokeAsync(true, $"native host ready switchMs={_nativeSwitchMs:0}");
    }

    private async Task CheckDriftSmokeAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(90))
        {
            await FinishSmokeAsync(false, "drift smoke timeout");
            return;
        }
        if (!_editorReady) return;
        if (!_driftCompleted)
        {
            await RunDriftCheckAsync();
            return;
        }
        if (_lastDrift is null || _driftReportPath is null || !File.Exists(_driftReportPath))
        {
            await FinishSmokeAsync(false, "drift report missing");
            return;
        }
        if (_lastDrift.Error is not null)
        {
            await FinishSmokeAsync(false, $"drift failed: {_lastDrift.Error}");
            return;
        }
        await FinishSmokeAsync(true, $"drift {_lastDrift.MeanDiffPercent:0.###}% warning={_lastDrift.Warning}");
    }

    private async Task RunDriftCheckAsync()
    {
        if (_driftRunning) return;
        _driftRunning = true;
        var outputDirectory = Path.GetFullPath(Path.Combine(Environment.CurrentDirectory, "artifacts", "m5"));
        Directory.CreateDirectory(outputDirectory);
        var faithfulPath = Path.Combine(outputDirectory, "drift-faithful.png");
        var nativePath = Path.Combine(outputDirectory, "drift-native.png");
        var reportPath = Path.Combine(outputDirectory, "drift-report.json");
        _driftReportPath = reportPath;
        try
        {
            ShowDraft();
            if (!await WaitForNativeReadyAsync(TimeSpan.FromSeconds(20)))
            {
                var detail = _nativeHost is null
                    ? "host null"
                    : $"ready={_nativeHost.IsNativeReady} failed={_nativeHost.HasFailed} error={_nativeHost.Error}";
                throw new InvalidOperationException($"native host did not become ready ({detail})");
            }
            ShowFaithful();
            NavigateViewer(drift: true);
            if (!await WaitForViewerSceneReadyAsync(TimeSpan.FromSeconds(30)))
            {
                throw new InvalidOperationException("faithful viewer did not become ready");
            }
            await Task.Delay(500);
            await CaptureFaithfulAsync(faithfulPath);
            ShowDraft();
            await Task.Delay(300);
            if (_nativeHost is null || !_nativeHost.IsNativeReady)
            {
                throw new InvalidOperationException("native host is not ready for capture");
            }
            await _nativeHost.CaptureScreenshotAsync(nativePath);
            var result = DriftAnalyzer.Compare(File.ReadAllBytes(faithfulPath), File.ReadAllBytes(nativePath));
            _lastDrift = result;
            WriteDriftReport(reportPath, result, faithfulPath, nativePath);
            UpdateDriftUi(result, reportPath);
        }
        catch (Exception exception)
        {
            var failed = new DriftResult(0, 0, 0, 0, false, exception.Message);
            _lastDrift = failed;
            WriteDriftReport(reportPath, failed, faithfulPath, nativePath);
            UpdateDriftUi(failed, reportPath);
        }
        finally
        {
            ShowFaithful();
            NavigateViewer(drift: false);
            _driftRunning = false;
            _driftCompleted = true;
        }
    }

    private void NavigateViewer(bool drift)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        _viewerSceneReady = false;
        _viewportStateApplied = false;
        var suffix = drift ? "?drift=1" : "?tools=1";
        Viewer.CoreWebView2.Navigate($"https://{PreviewHost}/index.html{suffix}");
    }

    private async Task ApplyViewportStateAsync()
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        try
        {
            var state = ViewportStateStore.Load(_options.ScenePath);
            if (string.IsNullOrWhiteSpace(state)) return;
            var payload = JsonSerializer.Serialize(state);
            await Viewer.CoreWebView2.ExecuteScriptAsync(
                $"window.__gloamingViewport?.loadState(JSON.parse({payload}))");
        }
        catch (JsonException)
        {
            // A corrupt sidecar must never block scene opening.
        }
    }

    private void SaveViewportState(string json)
    {
        try
        {
            ViewportStateStore.Save(_options.ScenePath, json);
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException or JsonException or ArgumentException)
        {
            SetStatus("VIEWPORT STATE SAVE FAILED", true);
        }
    }

    private void ExecuteViewportScript(string method)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        _ = Viewer.CoreWebView2.ExecuteScriptAsync($"window.__gloamingViewport?.{method}()");
    }

    private async Task<bool> WaitForViewerSceneReadyAsync(TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < deadline)
        {
            if (_viewerReady && await ReadAttributeAsync("data-scene-ready") == "true") return true;
            await Task.Delay(100);
        }
        return false;
    }

    private async Task<bool> WaitForNativeReadyAsync(TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < deadline)
        {
            if (_nativeHost?.IsNativeReady == true) return true;
            if (_nativeHost?.HasFailed == true) return false;
            await Task.Delay(100);
        }
        return false;
    }

    private async Task CaptureFaithfulAsync(string path)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null)
        {
            throw new InvalidOperationException("WebView2 is not ready");
        }
        using var stream = new MemoryStream();
        await Viewer.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
        File.WriteAllBytes(path, stream.ToArray());
    }

    private void WriteDriftReport(string path, DriftResult result, string faithfulPath, string nativePath)
    {
        var report = new
        {
            generatedAt = DateTimeOffset.UtcNow,
            scene = _options.ScenePath,
            camera = "camera-main",
            viewport = new { width = result.Width, height = result.Height },
            faithful = "WebView2",
            native = "Silk.NET",
            meanDiffPercent = result.MeanDiffPercent,
            changedPixelRatio = result.ChangedPixelRatio,
            threshold = 5,
            warning = result.Warning,
            error = result.Error,
            faithfulPng = faithfulPath,
            nativePng = nativePath,
        };
        File.WriteAllText(path, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
    }

    private void UpdateDriftUi(DriftResult result, string reportPath)
    {
        DriftBanner.Visibility = result.Warning ? Visibility.Visible : Visibility.Collapsed;
        if (result.Error is not null)
        {
            SetStatus($"DRIFT SKIPPED: {result.Error}", true);
        }
        else
        {
            SetStatus($"DRIFT {result.MeanDiffPercent:0.###}% {(result.Warning ? ">5%" : "≤5%")}", result.Warning);
        }
        AppendConsole($"Drift report: {reportPath}");
    }

    private void OnDriftBannerClicked(object sender, MouseButtonEventArgs e)
    {
        if (_driftReportPath is null || !File.Exists(_driftReportPath)) return;
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(_driftReportPath)
        {
            UseShellExecute = true,
        });
    }

    private async Task FinishSmokeAsync(bool success, string message)
    {
        if (_smokeFinished) return;
        _smokeFinished = true;
        _smokeTimer?.Stop();
        var backend = await ReadAttributeAsync("data-backend");
        var fallback = await ReadAttributeAsync("data-fallback-reason");
        await Dispatcher.InvokeAsync(() => Viewer.Dispose());
        WriteSmoke($"{(success ? "PASS" : "FAIL")} {message} backend=\"{backend}\" fallback=\"{fallback}\"");
        Application.Current.Shutdown(success ? 0 : 1);
    }

    private async Task<string> ReadAttributeAsync(string attribute)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return string.Empty;
        try
        {
            var raw = await Viewer.CoreWebView2.ExecuteScriptAsync(
                $"document.querySelector('[data-testid=\\\"scene-canvas\\\"]')?.getAttribute('{attribute}') || ''");
            return raw.Trim('"');
        }
        catch
        {
            return string.Empty;
        }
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

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            if (message.RootElement.TryGetProperty("type", out var type)
                && type.GetString() == "node-pick"
                && message.RootElement.TryGetProperty("nodeId", out var nodeId)
                && nodeId.GetString() is { } id)
            {
                Dispatcher.InvokeAsync(() => SelectNode(id));
            }
            else if (type.GetString() == "viewport-state"
                && message.RootElement.TryGetProperty("state", out var state))
            {
                var json = state.GetRawText();
                Dispatcher.InvokeAsync(() => SaveViewportState(json));
            }
        }
        catch (JsonException)
        {
            // Ignore non-editor messages from the viewer.
        }
    }

    private void OnRetryClicked(object sender, RoutedEventArgs e)
    {
        ErrorPanel.Visibility = Visibility.Collapsed;
        if (_viewerReady) ReloadViewer();
        else ShowError("WebView2 is not initialized.");
    }

    private void ReloadViewer()
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        _ = Viewer.CoreWebView2.ExecuteScriptAsync("window.location.reload();");
    }

    private void OnSceneTreeSelected(object sender, RoutedPropertyChangedEventArgs<object> e)
    {
        if (e.NewValue is SceneTreeNode node) SelectNode(node.Id);
    }

    private void SelectNode(string nodeId)
    {
        var node = _store.FindNode(nodeId);
        if (node is null) return;
        _selectedNode = node;
        RenderInspector();
        _ = PushSelectionAsync(nodeId);
    }

    private async Task PushSelectionAsync(string nodeId)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        try
        {
            var json = JsonSerializer.Serialize(new[] { nodeId });
            await Viewer.CoreWebView2.ExecuteScriptAsync($"window.__gloamingExperience?.setSelection({json})");
        }
        catch
        {
            // Selection refresh is best-effort.
        }
    }

    private void RenderInspector()
    {
        _suppressInspector = true;
        InspectorHost.Children.Clear();
        _nameEditor = null;
        var node = _selectedNode;
        if (node is null)
        {
            InspectorTitle.Text = "未选择";
            InspectorType.Text = "—";
            InspectorReadOnlyBadge.Visibility = Visibility.Collapsed;
            _suppressInspector = false;
            return;
        }

        InspectorTitle.Text = node.Name;
        InspectorType.Text = $"{node.Kind.ToString().ToLowerInvariant()} · {node.Id}";
        AddLightingPresetRow(_store.RequireDocument());
        var effectiveOpaque = node.Opaque || !_designerNodeIds.Contains(node.Id);
        InspectorReadOnlyBadge.Visibility = effectiveOpaque ? Visibility.Visible : Visibility.Collapsed;
        var sections = InspectorModelBuilder.Build(_store.RequireDocument(), node, effectiveOpaque);
        foreach (var section in sections)
        {
            var header = new TextBlock
            {
                Text = section.Title,
                FontSize = 11,
                Foreground = (System.Windows.Media.Brush)FindResource("SecondaryBrush"),
                Margin = new Thickness(0, 10, 0, 4),
            };
            InspectorHost.Children.Add(header);
            foreach (var field in section.Fields)
            {
                AddInspectorRow(field);
            }
        }
        _suppressInspector = false;
    }

    private void AddLightingPresetRow(SceneDocument document)
    {
        var grid = new Grid { Margin = new Thickness(0, 6, 0, 2) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(96) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        var label = new TextBlock
        {
            Text = "光照预设",
            FontSize = 11,
            Foreground = (System.Windows.Media.Brush)FindResource("MutedBrush"),
            VerticalAlignment = VerticalAlignment.Center,
        };
        grid.Children.Add(label);
        var combo = new ComboBox { Height = 24 };
        foreach (var preset in LightingPresets.All)
        {
            combo.Items.Add(new ComboBoxItem { Content = preset.Title, Tag = preset.Id });
        }
        var selected = -1;
        for (var index = 0; index < LightingPresets.All.Count; index++)
        {
            if (string.Equals(LightingPresets.All[index].Id, document.Environment.Preset,
                    StringComparison.OrdinalIgnoreCase))
            {
                selected = index;
                break;
            }
        }
        if (selected >= 0) combo.SelectedIndex = selected;
        combo.SelectionChanged += OnLightingPresetChanged;
        Grid.SetColumn(combo, 1);
        grid.Children.Add(combo);
        InspectorHost.Children.Add(grid);
    }

    private void OnLightingPresetChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressInspector || sender is not ComboBox
            { SelectedItem: ComboBoxItem { Tag: string presetId } })
        {
            return;
        }
        _bus.Execute(new ApplyLightingPresetCommand(presetId));
        RenderInspector();
        _ = ApplyLightingAsync(_store.RequireDocument());
        SetStatus($"已应用光照预设：{presetId}", false);
    }

    private async Task ApplyLightingAsync(SceneDocument document)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        var lights = new JsonArray();
        foreach (var node in document.Nodes.Where(item => item.Kind == NodeKind.Light && item.Light is not null))
        {
            var light = node.Light!;
            lights.Add(new JsonObject
            {
                ["id"] = node.Id,
                ["kind"] = light.Kind switch
                {
                    LightKind.Directional => "directional",
                    LightKind.Spot => "spot",
                    _ => "point",
                },
                ["color"] = Numbers(light.Color),
                ["intensity"] = light.Intensity,
                ["position"] = Numbers(node.Transform.Translation),
                ["rotation"] = Numbers(node.Transform.Rotation),
                ["range"] = light.Range,
                ["innerConeAngle"] = light.InnerConeAngle,
                ["outerConeAngle"] = light.OuterConeAngle,
            });
        }
        var update = new JsonObject
        {
            ["environment"] = new JsonObject
            {
                ["backgroundColor"] = Numbers(document.Environment.BackgroundColor),
                ["ambientColor"] = Numbers(document.Environment.AmbientColor),
                ["ambientIntensity"] = document.Environment.AmbientIntensity,
                ["toneMapping"] = document.Environment.ToneMapping switch
                {
                    ToneMappingKind.Aces => "aces",
                    ToneMappingKind.Reinhard => "reinhard",
                    _ => "linear",
                },
                ["exposure"] = document.Environment.Exposure,
                ["preset"] = document.Environment.Preset,
            },
            ["lights"] = lights,
        };
        var stopwatch = System.Diagnostics.Stopwatch.StartNew();
        try
        {
            await Viewer.CoreWebView2.ExecuteScriptAsync(
                $"window.__gloamingExperience?.applyLighting({update.ToJsonString()})");
            stopwatch.Stop();
            SetStatus($"光照预设已应用（{stopwatch.ElapsedMilliseconds}ms）", false);
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
        }
    }

    private static JsonArray Numbers(IReadOnlyList<double> values)
    {
        var array = new JsonArray();
        foreach (var value in values) array.Add(value);
        return array;
    }

    private void AddInspectorRow(InspectorField field)
    {
        var grid = new Grid { Margin = new Thickness(0, 1, 0, 1) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(96) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        var label = new TextBlock
        {
            Text = field.Label,
            FontSize = 11,
            Foreground = (System.Windows.Media.Brush)FindResource("MutedBrush"),
            VerticalAlignment = VerticalAlignment.Center,
        };
        grid.Children.Add(label);
        if (field.ReadOnly || !IsEditableField(field.Id))
        {
            var value = new TextBlock
            {
                Text = field.Value,
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 2, 0, 2),
            };
            Grid.SetColumn(value, 1);
            grid.Children.Add(value);
        }
        else
        {
            var editor = new TextBox { Text = field.Value, Tag = field.Id, Height = 24, VerticalAlignment = VerticalAlignment.Center };
            editor.LostFocus += OnInspectorCommit;
            editor.KeyDown += OnInspectorKeyDown;
            Grid.SetColumn(editor, 1);
            grid.Children.Add(editor);
            if (field.Id == "name") _nameEditor = editor;
        }
        InspectorHost.Children.Add(grid);
    }

    private static bool IsEditableField(string fieldId)
    {
        return fieldId is "name" or "translation" or "rotation" or "scale"
            or "material.baseColor" or "material.metallic" or "material.roughness" or "material.emissive"
            or "material.doubleSided" or "material.alphaMode" or "material.alphaCutoff";
    }

    private void OnInspectorKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key != Key.Enter || sender is not TextBox editor) return;
        CommitInspectorValue(editor);
        e.Handled = true;
    }

    private void OnInspectorCommit(object sender, RoutedEventArgs e)
    {
        if (sender is TextBox editor) CommitInspectorValue(editor);
    }

    private void CommitInspectorValue(TextBox editor)
    {
        if (_suppressInspector || _selectedNode is null || editor.Tag is not string fieldId) return;
        var node = _selectedNode;
        try
        {
            switch (fieldId)
            {
                case "name":
                    if (!string.Equals(editor.Text, node.Name, StringComparison.Ordinal))
                    {
                        _bus.Execute(new RenameNodeCommand(node.Id, editor.Text));
                        RefreshTree(node.Id);
                        RenderInspector();
                    }
                    break;
                case "translation":
                    RequireVector(editor.Text, 3, out var translation);
                    _bus.Execute(new SetNodeTransformCommand(node.Id, translation,
                        node.Transform.Rotation.ToArray(), node.Transform.Scale.ToArray()));
                    RenderInspector();
                    break;
                case "rotation":
                    RequireVector(editor.Text, 3, out var rotation);
                    _bus.Execute(new SetNodeTransformCommand(node.Id,
                        node.Transform.Translation.ToArray(), EulerToQuaternion(rotation), node.Transform.Scale.ToArray()));
                    RenderInspector();
                    break;
                case "scale":
                    RequireVector(editor.Text, 3, out var scale);
                    _bus.Execute(new SetNodeTransformCommand(node.Id,
                        node.Transform.Translation.ToArray(), node.Transform.Rotation.ToArray(), scale));
                    RenderInspector();
                    break;
                case "material.baseColor":
                    RequireVector(editor.Text, 4, out var baseColor);
                    ExecuteMaterial(node, MaterialProperty.BaseColor, baseColor);
                    RenderInspector();
                    break;
                case "material.emissive":
                    RequireVector(editor.Text, 3, out var emissive);
                    ExecuteMaterial(node, MaterialProperty.Emissive, emissive);
                    RenderInspector();
                    break;
                case "material.roughness":
                    ExecuteMaterial(node, MaterialProperty.Roughness, RequireNumber(editor.Text));
                    RenderInspector();
                    break;
                case "material.metallic":
                    ExecuteMaterial(node, MaterialProperty.Metallic, RequireNumber(editor.Text));
                    RenderInspector();
                    break;
                case "material.doubleSided":
                    ExecuteMaterial(node, MaterialProperty.DoubleSided, RequireBool(editor.Text));
                    RenderInspector();
                    break;
                case "material.alphaMode":
                    ExecuteMaterial(node, MaterialProperty.AlphaMode, ParseAlphaMode(editor.Text));
                    RenderInspector();
                    break;
                case "material.alphaCutoff":
                    ExecuteMaterial(node, MaterialProperty.AlphaCutoff, RequireNumber(editor.Text));
                    RenderInspector();
                    break;
            }
            SaveStateLabel.Text = "未写回（M4）";
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
            RenderInspector();
        }
    }

    private void ExecuteMaterial(SceneNode node, MaterialProperty property, object? value)
    {
        if (node.MaterialId is null) return;
        _bus.Execute(new SetMaterialPropertyCommand(node.MaterialId, property, value));
    }

    private static bool RequireBool(string text)
    {
        if (bool.TryParse(text, out var value)) return value;
        if (text == "1") return true;
        if (text == "0") return false;
        throw new FormatException($"'{text}' 不是有效布尔值（true/false）。");
    }

    private static GloamingLegend.SceneModel.AlphaMode ParseAlphaMode(string text)
    {
        if (Enum.TryParse<GloamingLegend.SceneModel.AlphaMode>(text, ignoreCase: true, out var value)) return value;
        throw new FormatException($"'{text}' 不是有效透明模式（opaque/mask/blend）。");
    }

    private static double RequireNumber(string text)
    {
        if (!double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var value))
        {
            throw new FormatException($"'{text}' 不是有效数值。");
        }
        return value;
    }

    private static void RequireVector(string text, int length, out double[] values)
    {
        var parts = text.Split([',', ' '], StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != length) throw new FormatException($"需要 {length} 个数值，实际 {parts.Length} 个。");
        values = parts.Select(part =>
        {
            if (!double.TryParse(part, NumberStyles.Float, CultureInfo.InvariantCulture, out var value))
            {
                throw new FormatException($"'{part}' 不是有效数值。");
            }
            return value;
        }).ToArray();
    }

    private static double[] EulerToQuaternion(double[] degrees)
    {
        var roll = degrees[0] * Math.PI / 180;
        var pitch = degrees[1] * Math.PI / 180;
        var yaw = degrees[2] * Math.PI / 180;
        var cr = Math.Cos(roll / 2);
        var sr = Math.Sin(roll / 2);
        var cp = Math.Cos(pitch / 2);
        var sp = Math.Sin(pitch / 2);
        var cy = Math.Cos(yaw / 2);
        var sy = Math.Sin(yaw / 2);
        return
        [
            sr * cp * cy - cr * sp * sy,
            cr * sp * cy + sr * cp * sy,
            cr * cp * sy - sr * sp * cy,
            cr * cp * cy + sr * sp * sy,
        ];
    }

    private void RefreshTree(string? selectId = null)
    {
        var document = _store.Document;
        if (document is null) return;
        var roots = SceneTreeBuilder.Build(document, _designerNodeIds);
        var query = SceneSearch.Text.Trim();
        IReadOnlyList<SceneTreeNode> items = query.Length == 0
            ? roots
            : Flatten(roots).Where(node => node.Name.Contains(query, StringComparison.OrdinalIgnoreCase)).ToList();
        SceneTree.ItemsSource = items;
        NodeCountText.Text = document.Nodes.Count.ToString(CultureInfo.InvariantCulture);
        NodeSummaryText.Text = $"{document.Nodes.Count} 个节点 · {document.Materials.Count} 个材质";
        if (selectId is not null)
        {
            Dispatcher.InvokeAsync(() => TrySelectTreeNode(SceneTree, selectId), DispatcherPriority.Loaded);
        }
    }

    private static IEnumerable<SceneTreeNode> Flatten(IEnumerable<SceneTreeNode> nodes)
    {
        foreach (var node in nodes)
        {
            yield return node;
            foreach (var child in Flatten(node.Children)) yield return child;
        }
    }

    private static bool TrySelectTreeNode(ItemsControl parent, string id)
    {
        foreach (var item in parent.Items)
        {
            if (item is not SceneTreeNode node) continue;
            var container = parent.ItemContainerGenerator.ContainerFromItem(item) as TreeViewItem;
            if (string.Equals(node.Id, id, StringComparison.Ordinal))
            {
                if (container is not null) container.IsSelected = true;
                return true;
            }
            if (container is not null && node.Children.Count > 0)
            {
                container.IsExpanded = true;
                container.UpdateLayout();
                if (TrySelectTreeNode(container, id)) return true;
            }
        }
        return false;
    }

    private void SaveDesigner()
    {
        if (_store.Document is null)
        {
            SetStatus("NO SCENE LOADED", true);
            return;
        }
        try
        {
            var result = DesignerWriter.Write(_options.ScenePath, _store.RequireDocument());
            _designerNodeIds = DesignerFileInspector.ReadDesignerNodeIds(_options.ScenePath);
            SaveStateLabel.Text = "已保存";
            SetStatus($"DESIGNER SAVED / {result.Hash[..12]}", false);
            AppendConsole($"Designer saved: {result.FilePath}");
            if (result.SnapshotPath is not null) AppendConsole($"Snapshot: {result.SnapshotPath}");
            RefreshTree(_selectedNode?.Id);
            RenderInspector();
        }
        catch (DesignerWriteException exception)
        {
            SetStatus($"{exception.Code} {exception.Message}", true);
            AppendConsole($"{exception.Code}: {exception.Message}");
            if (exception.Code == "GL3001")
            {
                var answer = MessageBox.Show(this,
                    $"{exception.Message}\n\n打开快照中心恢复最近快照？",
                    "Designer 冲突", MessageBoxButton.YesNo, MessageBoxImage.Warning);
                if (answer == MessageBoxResult.Yes) OpenSnapshotCenter();
            }
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
            AppendConsole($"Designer save failed: {exception.Message}");
        }
    }

    private void OnSceneSearchChanged(object sender, TextChangedEventArgs e)
    {
        RefreshTree(_selectedNode?.Id);
    }

    private void OpenSnapshotCenter()
    {
        var window = new SnapshotWindow(_options.ScenePath, _snapshotStore.RootDirectory) { Owner = this };
        window.ShowDialog();
        CrashBanner.Visibility = Visibility.Collapsed;
        if (window.Restored)
        {
            SaveStateLabel.Text = "已恢复";
            _viewerSceneReady = false;
            ReloadViewer();
            SetStatus("SNAPSHOT RESTORED", false);
        }
    }

    private void CreateManualSnapshot()
    {
        try
        {
            var snapshot = _snapshotStore.Create(SnapshotReason.Manual);
            AppendConsole($"Snapshot created: {snapshot.Id}");
            SetStatus($"SNAPSHOT {snapshot.Id}", false);
        }
        catch (SnapshotException exception)
        {
            SetStatus($"{exception.Code} {exception.Message}", true);
            AppendConsole($"{exception.Code}: {exception.Message}");
        }
    }

    private void OnCrashBannerClicked(object sender, RoutedEventArgs e) => OpenSnapshotCenter();

    private void OnFaithfulClicked(object sender, MouseButtonEventArgs e) => ShowFaithful();

    private void OnDraftClicked(object sender, MouseButtonEventArgs e) => ShowDraft();

    private void ShowDraft()
    {
        if (_draftMode) return;
        try
        {
            if (_nativeHost is null)
            {
                _nativeHost = new NativeViewportHost
                {
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    VerticalAlignment = VerticalAlignment.Stretch,
                };
                _nativeHost.FirstFrame += OnNativeFirstFrame;
                ViewportHost.Children.Add(_nativeHost);
            }
            _draftMode = true;
            _nativeSwitchStarted = System.Diagnostics.Stopwatch.GetTimestamp();
            _nativeHost.SetScene(_servedGlbPath ?? Path.Combine(_options.WebRootPath, "scenes", "interior", "interior.glb"));
            _nativeHost.Visibility = Visibility.Visible;
            Viewer.Visibility = Visibility.Collapsed;
            ViewportHudLeft.Visibility = Visibility.Collapsed;
            ViewportHudRight.Visibility = Visibility.Collapsed;
            LoadingBanner.Visibility = Visibility.Collapsed;
            ErrorPanel.Visibility = Visibility.Collapsed;
            CrashBanner.Visibility = Visibility.Collapsed;
            DraftBadge.Visibility = Visibility.Visible;
            FaithfulTab.Background = System.Windows.Media.Brushes.Transparent;
            DraftTab.Background = (System.Windows.Media.Brush)FindResource("ActiveBrush");
            SetStatus("SWITCHING TO DRAFT", false);
        }
        catch (Exception exception)
        {
            _draftMode = false;
            if (_nativeHost is not null) _nativeHost.Visibility = Visibility.Collapsed;
            Viewer.Visibility = Visibility.Visible;
            ShowError($"GLR4001: {exception.Message}");
        }
    }

    private void ShowFaithful()
    {
        _draftMode = false;
        _nativeHost?.Visibility = Visibility.Collapsed;
        Viewer.Visibility = Visibility.Visible;
        ViewportHudLeft.Visibility = Visibility.Visible;
        ViewportHudRight.Visibility = Visibility.Visible;
        LoadingBanner.Visibility = Visibility.Collapsed;
        DraftBadge.Visibility = Visibility.Collapsed;
        FaithfulTab.Background = (System.Windows.Media.Brush)FindResource("ActiveBrush");
        DraftTab.Background = System.Windows.Media.Brushes.Transparent;
        SetStatus("FAITHFUL VIEW", false);
    }

    private void OnNativeFirstFrame(object? sender, EventArgs e)
    {
        Dispatcher.InvokeAsync(() =>
        {
            if (!_draftMode) return;
            _nativeSwitchMs = (System.Diagnostics.Stopwatch.GetTimestamp() - _nativeSwitchStarted)
                * 1000.0 / System.Diagnostics.Stopwatch.Frequency;
            SetStatus($"DRAFT READY / {_nativeSwitchMs:0}ms", false);
            AppendConsole($"Native draft first frame: {_nativeSwitchMs:0}ms");
        });
    }

    private void OnRailSceneClicked(object sender, RoutedEventArgs e)
    {
        SceneSearch.Focus();
    }

    private void OnRailAssetsClicked(object sender, RoutedEventArgs e)
    {
        var sceneDirectory = Path.GetDirectoryName(Path.GetFullPath(_options.ScenePath))!;
        var root = AssetLibrary.FindRoot(sceneDirectory)
            ?? Path.Combine(sceneDirectory, "assets", "library");
        var window = new AssetBrowserWindow(root) { Owner = this };
        window.ShowDialog();
    }

    private void OnPreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (_options.WorkbenchMode) return;
        if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.K)
        {
            OpenCommandPalette();
            e.Handled = true;
        }
        else if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.Z)
        {
            if (_bus.Undo()) { RenderInspector(); RefreshTree(_selectedNode?.Id); }
            e.Handled = true;
        }
        else if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.Y)
        {
            if (_bus.Redo()) { RenderInspector(); RefreshTree(_selectedNode?.Id); }
            e.Handled = true;
        }
        else if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.J)
        {
            ToggleBottom();
            e.Handled = true;
        }
        else if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.S)
        {
            SaveDesigner();
            e.Handled = true;
        }
        else if (Keyboard.Modifiers == ModifierKeys.Control && e.Key == Key.OemBackslash)
        {
            ToggleSides();
            e.Handled = true;
        }
        else if (e.Key == Key.F2 && _nameEditor is not null)
        {
            _nameEditor.Focus();
            _nameEditor.SelectAll();
            e.Handled = true;
        }
        else if (e.Key == Key.Escape)
        {
            ErrorPanel.Visibility = Visibility.Collapsed;
        }
    }

    private void OpenCommandPalette()
    {
        var palette = new CommandPaletteWindow(_registry) { Owner = this };
        if (palette.ShowDialog() == true && palette.Selected is not null)
        {
            ExecuteCommand(palette.Selected.Id);
        }
    }

    private void ExecuteCommand(string id)
    {
        switch (id)
        {
            case "rename-selected":
                _nameEditor?.Focus();
                _nameEditor?.SelectAll();
                break;
            case "reset-transform":
                if (_selectedNode is not null)
                {
                    _bus.Execute(new SetNodeTransformCommand(_selectedNode.Id, [0, 0, 0], [0, 0, 0, 1], [1, 1, 1]));
                    RenderInspector();
                }
                break;
            case "undo":
                if (_bus.Undo()) { RenderInspector(); RefreshTree(_selectedNode?.Id); }
                break;
            case "redo":
                if (_bus.Redo()) { RenderInspector(); RefreshTree(_selectedNode?.Id); }
                break;
            case "save-designer":
                SaveDesigner();
                break;
            case "snapshot-center":
                OpenSnapshotCenter();
                break;
            case "create-snapshot":
                CreateManualSnapshot();
                break;
            case "drift-check":
                _ = RunDriftCheckAsync();
                break;
            case "toggle-bottom":
                ToggleBottom();
                break;
            case "toggle-sides":
                ToggleSides();
                break;
            case "reload-viewer":
                ReloadViewer();
                break;
            case "viewport-save-bookmark":
                ExecuteViewportScript("saveBookmark");
                break;
            case "viewport-measure":
                ExecuteViewportScript("beginMeasure");
                break;
            case "viewport-section":
                ExecuteViewportScript("toggleSection");
                break;
        }
    }

    private void ToggleBottom()
    {
        _layout = _layout with { BottomCollapsed = !_layout.BottomCollapsed };
        ApplyLayout();
    }

    private void ToggleSides()
    {
        var collapsed = !_layout.LeftCollapsed;
        _layout = _layout with { LeftCollapsed = collapsed, RightCollapsed = collapsed };
        ApplyLayout();
    }

    private void ApplyLayout()
    {
        Width = Math.Max(MinWidth, _layout.WindowWidth);
        Height = Math.Max(MinHeight, _layout.WindowHeight);
        LeftColumn.Width = new GridLength(_layout.LeftCollapsed ? 0 : _layout.LeftWidth);
        RightColumn.Width = new GridLength(_layout.RightCollapsed ? 0 : _layout.RightWidth);
        LeftPanel.Visibility = _layout.LeftCollapsed ? Visibility.Collapsed : Visibility.Visible;
        RightPanel.Visibility = _layout.RightCollapsed ? Visibility.Collapsed : Visibility.Visible;
        BottomRow.Height = new GridLength(_layout.BottomCollapsed ? 0 : _layout.BottomHeight);
        BottomPanel.Visibility = _layout.BottomCollapsed ? Visibility.Collapsed : Visibility.Visible;
    }

    private void SaveLayout()
    {
        _layout = _layout with
        {
            WindowWidth = ActualWidth > 0 ? ActualWidth : Width,
            WindowHeight = ActualHeight > 0 ? ActualHeight : Height,
            LeftWidth = LeftColumn.ActualWidth > 0 ? LeftColumn.ActualWidth : _layout.LeftWidth,
            RightWidth = RightColumn.ActualWidth > 0 ? RightColumn.ActualWidth : _layout.RightWidth,
            BottomHeight = BottomRow.ActualHeight > 0 ? BottomRow.ActualHeight : _layout.BottomHeight,
        };
        try
        {
            _layout.Save();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            AppendConsole($"Layout save failed: {exception.Message}");
        }
    }

    private void OnLeftSplitterDoubleClick(object sender, MouseButtonEventArgs e)
    {
        _layout = _layout with { LeftWidth = 280 };
        ApplyLayout();
    }

    private void OnRightSplitterDoubleClick(object sender, MouseButtonEventArgs e)
    {
        _layout = _layout with { RightWidth = 320 };
        ApplyLayout();
    }

    private void OnBottomSplitterDoubleClick(object sender, MouseButtonEventArgs e)
    {
        _layout = _layout with { BottomHeight = 260, BottomCollapsed = false };
        ApplyLayout();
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
        if (!_options.SmokeTest && !_options.EditorSmokeTest && !_options.NativeHostSmoke && !_options.DriftSmoke && !_options.WorkbenchSmoke) SessionGuard.MarkClean();
        SaveLayout();
    }

    private void SetStatus(string text, bool error)
    {
        StatusText.Text = text;
        StatusText.Foreground = error
            ? (System.Windows.Media.Brush)FindResource("DangerBrush")
            : (System.Windows.Media.Brush)FindResource("MutedBrush");
    }

    private void AppendConsole(string line)
    {
        ConsoleLog.AppendText($"{DateTime.Now:HH:mm:ss}  {line}{Environment.NewLine}");
        ConsoleLog.ScrollToEnd();
    }

    private void ShowError(string message)
    {
        ErrorText.Text = message;
        ErrorPanel.Visibility = Visibility.Visible;
        SetStatus("PREVIEW FAULT", true);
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