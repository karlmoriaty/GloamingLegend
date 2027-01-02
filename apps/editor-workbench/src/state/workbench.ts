// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { reactive } from "vue";
import { BridgeError, WorkbenchClient, createWebView2Transport, type HostTransport } from "../bridge/bridgeClient";
import { createDemoTransport } from "../bridge/demoHost";
import {
  isViewerMessage,
  viewerCommand,
  type AuditEntryDto,
  type AuditListDto,
  type DriftCheckResultDto,
  type GizmoMode,
  type GizmoSpace,
  type HelloResult,
  type NativeDraftResultDto,
  type SceneSnapshotInfoDto,
  type SceneSnapshotListDto,
  type SceneSnapshotRestoreDto,
  type ViewerCaptureResult,
  type ViewerCommand,
  type ViewerStats,
  type ViewportStateDto,
  type ViewportStateResultDto,
  type ViewportStateSavedDto,
  type WorkbenchCommandName,
  type WorkbenchRequestPayload,
  type WorkbenchSnapshot,
  type WorldSettingsDto,
} from "../bridge/protocol";
import { PLACE_ACTORS, buildPrimitiveNode, collectNodeIds, nextNodeId, type PlaceActorKind } from "./placement";
import type { ShortcutAction } from "./shortcuts";

export type BottomTabId = "content" | "output" | "timeline" | "blender" | "problems" | "snapshots" | "audit";

export interface LogEntry {
  id: number;
  time: string;
  level: "info" | "warn" | "error";
  text: string;
}

export interface WorkbenchUiState {
  demo: boolean;
  connected: boolean;
  busy: boolean;
  banner: string | null;
  gizmoMode: GizmoMode;
  gizmoSpace: GizmoSpace;
  snapEnabled: boolean;
  snapStep: number;
  playMode: boolean;
  playPaused: boolean;
  physicsPreview: boolean;
  viewportMaximized: boolean;
  bottomTab: BottomTabId;
  paletteOpen: boolean;
  hiddenNodeIds: string[];
  lockedNodeIds: string[];
  logs: LogEntry[];
  viewerReady: boolean;
  viewerReloadKey: number;
  viewerStats: ViewerStats | null;
  backend: string | null;
  viewerError: string | null;
  snapshots: SceneSnapshotInfoDto[];
  snapshotsLoaded: boolean;
  auditEntries: AuditEntryDto[];
  auditLoaded: boolean;
  driftRunning: boolean;
  driftResult: DriftCheckResultDto | null;
}

export interface WorkbenchState {
  hello: HelloResult | null;
  snapshot: WorkbenchSnapshot | null;
  ui: WorkbenchUiState;
}

export type ViewerPoster = (command: ViewerCommand) => void;

export interface WorkbenchStore {
  state: WorkbenchState;
  connect(): Promise<void>;
  refresh(): Promise<void>;
  loadSnapshots(): Promise<void>;
  createSnapshot(): Promise<void>;
  restoreSnapshot(snapshotId: string): Promise<void>;
  loadAudit(): Promise<void>;
  select(nodeId: string | null): Promise<void>;
  execute(command: WorkbenchCommandName, args: Record<string, unknown>, label?: string): Promise<boolean>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  save(): Promise<void>;
  reloadScene(): Promise<void>;
  setGizmoMode(mode: GizmoMode): void;
  setGizmoSpace(space: GizmoSpace): void;
  toggleSnap(): void;
  setSnapStep(step: number): void;
  togglePlay(): void;
  togglePhysicsPreview(): void;
  togglePause(): void;
  exitPlay(): void;
  toggleMaximize(): void;
  setBottomTab(tab: BottomTabId): void;
  togglePalette(open?: boolean): void;
  focusSelection(): void;
  captureViewerFrame(width?: number, height?: number): Promise<ViewerCaptureResult | null>;
  runDriftCheck(thresholdPercent?: number): Promise<DriftCheckResultDto | null>;
  openNativeDraft(): Promise<boolean>;
  toggleVisibility(nodeId: string): void;
  toggleLock(nodeId: string): void;
  isHidden(nodeId: string): boolean;
  isLocked(nodeId: string): boolean;
  addPrimitive(kind: PlaceActorKind): Promise<void>;
  duplicateSelected(): Promise<void>;
  deleteSelected(): Promise<void>;
  updateNodeTransform(nodeId: string, transform: { translation: number[]; rotation: number[]; scale: number[] }): Promise<void>;
  updateWorld(patch: Partial<WorldSettingsDto>): Promise<void>;
  registerViewer(poster: ViewerPoster): void;
  unregisterViewer(): void;
  handleViewerMessage(message: unknown): void;
  runShortcut(action: ShortcutAction): void;
  log(level: LogEntry["level"], text: string): void;
  clearLogs(): void;
  dismissBanner(): void;
  dispose(): void;
}

const MAX_LOGS = 200;

function timestamp(): string {
  const now = new Date();
  const pad = (value: number, width = 2) => value.toString().padStart(width, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function createInitialUi(): WorkbenchUiState {
  return {
    demo: false,
    connected: false,
    busy: false,
    banner: null,
    gizmoMode: "translate",
    gizmoSpace: "world",
    snapEnabled: false,
    snapStep: 0.25,
    playMode: false,
    playPaused: false,
    physicsPreview: false,
    viewportMaximized: false,
    bottomTab: "output",
    paletteOpen: false,
    hiddenNodeIds: [],
    lockedNodeIds: [],
    logs: [],
    viewerReady: false,
    viewerReloadKey: 0,
    viewerStats: null,
    backend: null,
    viewerError: null,
    snapshots: [],
    snapshotsLoaded: false,
    auditEntries: [],
    auditLoaded: false,
    driftRunning: false,
    driftResult: null,
  };
}

export function createDefaultTransport(): HostTransport {
  return createWebView2Transport() ?? createDemoTransport();
}

export function createWorkbenchStore(transport?: HostTransport): WorkbenchStore {
  const resolvedTransport = transport ?? createDefaultTransport();
  const client = new WorkbenchClient(resolvedTransport);
  const state = reactive<WorkbenchState>({
    hello: null,
    snapshot: null,
    ui: createInitialUi(),
  });
  let viewerPoster: ViewerPoster | null = null;
  let logCounter = 1;
  let lastSelectionPushed: string | null = null;
  let captureRequestCounter = 1;
  const pendingCaptures = new Map<
    number,
    { resolve: (result: ViewerCaptureResult | null) => void; timer: ReturnType<typeof setTimeout> }
  >();
  let viewportStateHydrated = false;
  let viewportStateSession = 0;
  let pendingViewportState: ViewportStateDto | null = null;
  let queuedViewportState: ViewportStateDto | null = null;
  let viewportStateSaving = false;

  function cancelPendingCaptures(): void {
    for (const entry of pendingCaptures.values()) {
      clearTimeout(entry.timer);
      entry.resolve(null);
    }
    pendingCaptures.clear();
  }

  client.onEvent((event) => {
    if (event.event === "scene.loaded") {
      log("info", "场景已重新加载");
      state.ui.viewerReloadKey += 1;
      void runSnapshotRequest({ type: "scene.snapshot" }, "刷新场景失败");
    }
  });

  function log(level: LogEntry["level"], text: string): void {
    state.ui.logs.push({ id: logCounter++, time: timestamp(), level, text });
    if (state.ui.logs.length > MAX_LOGS) state.ui.logs.splice(0, state.ui.logs.length - MAX_LOGS);
  }

  function describeError(error: unknown): string {
    if (error instanceof BridgeError) return `${error.code}：${error.message}`;
    return error instanceof Error ? error.message : String(error);
  }

  function handleError(error: unknown, prefix: string): void {
    const detail = describeError(error);
    log("error", `${prefix}（${detail}）`);
    state.ui.banner = `${prefix} · ${detail}`;
  }

  function pushToViewer(command: string, payload: Record<string, unknown> = {}): void {
    viewerPoster?.(viewerCommand(command, payload));
  }

  async function persistViewportState(state: ViewportStateDto): Promise<void> {
    queuedViewportState = state;
    if (viewportStateSaving) return;
    viewportStateSaving = true;
    try {
      while (queuedViewportState) {
        const current = queuedViewportState;
        queuedViewportState = null;
        try {
          const result = await client.request<ViewportStateSavedDto>({ type: "viewport.state.save", state: current });
          if (!result.saved) log("warn", "视口状态未保存");
        } catch (error) {
          log("warn", `视口状态保存失败（${describeError(error)}）`);
        }
      }
    } finally {
      viewportStateSaving = false;
    }
  }

  async function hydrateViewportState(): Promise<void> {
    const session = ++viewportStateSession;
    viewportStateHydrated = false;
    try {
      const result = await client.request<ViewportStateResultDto>({ type: "viewport.state.load" });
      if (session !== viewportStateSession) return;
      viewportStateHydrated = true;
      if (result.state) {
        pendingViewportState = null;
        pushToViewer("load-state", { state: result.state });
      } else if (pendingViewportState) {
        const pending = pendingViewportState;
        pendingViewportState = null;
        void persistViewportState(pending);
      }
    } catch (error) {
      if (session !== viewportStateSession) return;
      viewportStateHydrated = true;
      log("warn", `视口状态加载失败（${describeError(error)}）`);
    }
  }

  function syncViewer(): void {
    if (!viewerPoster) return;
    pushToViewer("set-gizmo-mode", { mode: state.ui.gizmoMode });
    pushToViewer("set-gizmo-space", { space: state.ui.gizmoSpace });
    pushToViewer("set-gizmo-snap", { snap: state.ui.snapEnabled ? state.ui.snapStep : null });
    pushToViewer("set-play-mode", { playing: state.ui.playMode });
    pushToViewer("set-paused", { paused: state.ui.playPaused });
    pushToViewer("set-physics-preview", { enabled: state.ui.physicsPreview && state.ui.playMode });
    const selected = state.snapshot?.selection?.nodeId ?? null;
    pushToViewer("set-selection", { nodeIds: selected ? [selected] : [] });
    lastSelectionPushed = selected;
  }

  function applySnapshot(snapshot: WorkbenchSnapshot): void {
    state.snapshot = snapshot;
    const ids = collectNodeIds(snapshot.tree);
    state.ui.hiddenNodeIds = state.ui.hiddenNodeIds.filter((id) => ids.has(id));
    state.ui.lockedNodeIds = state.ui.lockedNodeIds.filter((id) => ids.has(id));
    const selected = snapshot.selection?.nodeId ?? null;
    if (selected !== lastSelectionPushed) {
      pushToViewer("set-selection", { nodeIds: selected ? [selected] : [] });
      lastSelectionPushed = selected;
    }
  }

  async function runSnapshotRequest(
    payload: Parameters<WorkbenchClient["request"]>[0],
    failurePrefix: string,
  ): Promise<boolean> {
    if (state.ui.busy) return false;
    state.ui.busy = true;
    try {
      const snapshot = await client.request<WorkbenchSnapshot>(payload);
      applySnapshot(snapshot);
      state.ui.banner = null;
      return true;
    } catch (error) {
      handleError(error, failurePrefix);
      return false;
    } finally {
      state.ui.busy = false;
    }
  }

  async function connect(): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    try {
      const hello = await client.hello();
      state.hello = hello;
      state.ui.connected = true;
      state.ui.demo = resolvedTransport.kind === "demo";
      log("info", `工作台已连接 ${hello.host} · 协议 v${hello.protocolVersion}`);
      try {
        const snapshot = await client.request<WorkbenchSnapshot>({ type: "scene.snapshot" });
        applySnapshot(snapshot);
        state.ui.banner = null;
        syncViewer();
      } catch (error) {
        // The host may still be compiling the first scene; scene.loaded will trigger a refresh.
        log("warn", `场景快照暂不可用（${describeError(error)}）`);
      }
    } catch (error) {
      state.ui.connected = false;
      handleError(error, "连接宿主失败");
    } finally {
      state.ui.busy = false;
    }
  }

  async function refresh(): Promise<void> {
    await runSnapshotRequest({ type: "scene.snapshot" }, "刷新场景失败");
  }

  async function loadSnapshots(): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    try {
      const result = await client.request<SceneSnapshotListDto>({ type: "snapshot.list" });
      state.ui.snapshots = result.snapshots;
      state.ui.snapshotsLoaded = true;
      state.ui.banner = null;
    } catch (error) {
      handleError(error, "读取快照失败");
    } finally {
      state.ui.busy = false;
    }
  }

  async function createSnapshot(): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    try {
      const result = await client.request<SceneSnapshotListDto>({ type: "snapshot.create" });
      state.ui.snapshots = result.snapshots;
      state.ui.snapshotsLoaded = true;
      state.ui.banner = null;
      log("info", `已创建快照：${result.snapshots[0]?.id ?? "未知"}`);
    } catch (error) {
      handleError(error, "创建快照失败");
    } finally {
      state.ui.busy = false;
    }
  }

  async function restoreSnapshot(snapshotId: string): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    let restored = false;
    try {
      const result = await client.request<SceneSnapshotRestoreDto>({ type: "snapshot.restore", snapshotId });
      state.ui.snapshots = result.snapshots;
      state.ui.snapshotsLoaded = true;
      state.ui.banner = null;
      const preRestore = result.preRestoreId ? `（恢复前快照 ${result.preRestoreId}）` : "";
      log("info", `已恢复快照 ${result.restoredId}${preRestore}，等待场景重新加载`);
      restored = true;
    } catch (error) {
      handleError(error, "恢复快照失败");
    } finally {
      state.ui.busy = false;
    }
    if (restored) {
      // Real hosts push scene.loaded after rebuilding; the immediate refresh keeps demo hosts in sync.
      await runSnapshotRequest({ type: "scene.snapshot" }, "恢复后刷新场景失败");
    }
  }

  async function loadAudit(): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    try {
      const result = await client.request<AuditListDto>({ type: "audit.list", limit: 200 });
      state.ui.auditEntries = result.entries;
      state.ui.auditLoaded = true;
      state.ui.banner = null;
    } catch (error) {
      handleError(error, "读取命令审计失败");
    } finally {
      state.ui.busy = false;
    }
  }

  async function select(nodeId: string | null): Promise<void> {
    if (state.ui.busy) return;
    if (state.ui.playMode && nodeId !== null && state.snapshot?.selection?.readOnly) {
      // Selecting while playing is still allowed; the runtime owns the camera.
    }
    await runSnapshotRequest({ type: "scene.select", nodeId }, "选择节点失败");
  }

  async function execute(command: WorkbenchCommandName, args: Record<string, unknown>, label?: string): Promise<boolean> {
    const ok = await runSnapshotRequest({ type: "command.execute", command, args }, `执行 ${label ?? command} 失败`);
    if (ok) log("info", `已执行：${label ?? command}`);
    return ok;
  }

  async function undo(): Promise<void> {
    if (!state.snapshot?.history.canUndo) return;
    if (await runSnapshotRequest({ type: "edit.undo" }, "撤销失败")) log("info", "已撤销");
  }

  async function redo(): Promise<void> {
    if (!state.snapshot?.history.canRedo) return;
    if (await runSnapshotRequest({ type: "edit.redo" }, "重做失败")) log("info", "已重做");
  }

  async function save(): Promise<void> {
    if (await runSnapshotRequest({ type: "scene.save" }, "保存失败")) {
      log("info", "场景已保存（宿主写盘）");
    }
  }

  async function reloadScene(): Promise<void> {
    if (state.ui.busy) return;
    state.ui.busy = true;
    try {
      const snapshot = await client.request<WorkbenchSnapshot>({ type: "scene.reload" });
      applySnapshot(snapshot);
      state.ui.viewerReloadKey += 1;
      state.ui.banner = null;
      log("info", "场景模型已重新加载");
    } catch (error) {
      handleError(error, "重新加载场景失败");
    } finally {
      state.ui.busy = false;
    }
  }

  function setGizmoMode(mode: GizmoMode): void {
    state.ui.gizmoMode = mode;
    pushToViewer("set-gizmo-mode", { mode });
  }

  function setGizmoSpace(space: GizmoSpace): void {
    state.ui.gizmoSpace = space;
    pushToViewer("set-gizmo-space", { space });
  }

  function toggleSnap(): void {
    state.ui.snapEnabled = !state.ui.snapEnabled;
    pushToViewer("set-gizmo-snap", { snap: state.ui.snapEnabled ? state.ui.snapStep : null });
    log("info", state.ui.snapEnabled ? `吸附开启（步长 ${state.ui.snapStep}）` : "吸附关闭");
  }

  function setSnapStep(step: number): void {
    if (!Number.isFinite(step) || step <= 0) return;
    state.ui.snapStep = step;
    if (state.ui.snapEnabled) pushToViewer("set-gizmo-snap", { snap: step });
  }

  function stopPhysicsPreview(): void {
    if (!state.ui.physicsPreview) return;
    state.ui.physicsPreview = false;
    pushToViewer("set-physics-preview", { enabled: false });
  }

  function togglePlay(): void {
    state.ui.playMode = !state.ui.playMode;
    state.ui.playPaused = false;
    if (!state.ui.playMode) stopPhysicsPreview();
    pushToViewer("set-play-mode", { playing: state.ui.playMode });
    pushToViewer("set-paused", { paused: false });
    log("info", state.ui.playMode ? "进入运行模式（PIE）" : "退出运行模式");
  }

  function togglePhysicsPreview(): void {
    if (state.ui.physicsPreview) {
      stopPhysicsPreview();
      log("info", "已停止物理预览");
      return;
    }
    state.ui.physicsPreview = true;
    if (!state.ui.playMode) {
      state.ui.playMode = true;
      state.ui.playPaused = false;
      pushToViewer("set-play-mode", { playing: true });
      pushToViewer("set-paused", { paused: false });
    }
    pushToViewer("set-physics-preview", { enabled: true });
    log("info", "开始物理预览");
  }

  function togglePause(): void {
    if (!state.ui.playMode) return;
    state.ui.playPaused = !state.ui.playPaused;
    pushToViewer("set-paused", { paused: state.ui.playPaused });
    log("info", state.ui.playPaused ? "运行已暂停" : "运行继续");
  }

  function exitPlay(): void {
    if (!state.ui.playMode && !state.ui.paletteOpen) return;
    if (state.ui.paletteOpen) state.ui.paletteOpen = false;
    if (!state.ui.playMode) return;
    state.ui.playMode = false;
    state.ui.playPaused = false;
    stopPhysicsPreview();
    pushToViewer("set-play-mode", { playing: false });
    pushToViewer("set-paused", { paused: false });
    log("info", "已退出运行模式");
  }

  function toggleMaximize(): void {
    state.ui.viewportMaximized = !state.ui.viewportMaximized;
  }

  function setBottomTab(tab: BottomTabId): void {
    state.ui.bottomTab = tab;
    if (tab === "snapshots" && !state.ui.snapshotsLoaded) void loadSnapshots();
    if (tab === "audit" && !state.ui.auditLoaded) void loadAudit();
  }

  function togglePalette(open?: boolean): void {
    state.ui.paletteOpen = open ?? !state.ui.paletteOpen;
  }

  function focusSelection(): void {
    if (!state.snapshot?.selection) {
      log("warn", "没有选中对象，无法聚焦");
      return;
    }
    pushToViewer("focus-selection");
    log("info", `聚焦：${state.snapshot.selection.nodeId}`);
  }

  function captureViewerFrame(width?: number, height?: number): Promise<ViewerCaptureResult | null> {
    if (state.ui.demo) {
      log("warn", "演示视口无法捕获帧");
      return Promise.resolve(null);
    }
    if (!viewerPoster || !state.ui.viewerReady) {
      log("warn", "视口尚未就绪，无法捕获帧");
      return Promise.resolve(null);
    }
    const requestId = captureRequestCounter++;
    return new Promise<ViewerCaptureResult | null>((resolve) => {
      const timer = setTimeout(() => {
        pendingCaptures.delete(requestId);
        log("error", "视口帧捕获超时");
        resolve(null);
      }, 15000);
      pendingCaptures.set(requestId, { resolve, timer });
      const payload: Record<string, unknown> = { requestId };
      if (width !== undefined) payload.width = width;
      if (height !== undefined) payload.height = height;
      viewerPoster?.(viewerCommand("capture-frame", payload));
    });
  }

  async function runDriftCheck(thresholdPercent = 5): Promise<DriftCheckResultDto | null> {
    if (state.ui.driftRunning) return null;
    if (
      typeof thresholdPercent !== "number" ||
      !Number.isFinite(thresholdPercent) ||
      thresholdPercent < 0 ||
      thresholdPercent > 100
    ) {
      log("warn", "漂移阈值必须是 0–100 的数字");
      return null;
    }
    state.ui.driftRunning = true;
    try {
      let payload: WorkbenchRequestPayload;
      if (state.ui.demo) {
        payload = { type: "drift.check", thresholdPercent };
      } else {
        const frame = await captureViewerFrame();
        if (!frame) {
          state.ui.banner = "双后端漂移检测失败 · 无法捕获保真视口帧";
          return null;
        }
        payload = {
          type: "drift.check",
          faithfulPngBase64: frame.dataUrl.slice("data:image/png;base64,".length),
          width: frame.width,
          height: frame.height,
          thresholdPercent,
        };
      }
      const result = await client.request<DriftCheckResultDto>(payload, 60000);
      state.ui.driftResult = result;
      if (result.error) {
        log("error", `双后端漂移检测失败：${result.error}`);
        state.ui.banner = `双后端漂移检测失败 · ${result.error}`;
        return result;
      }
      if (result.warning) {
        state.ui.banner = `双后端漂移告警 · ${result.meanDiffPercent.toFixed(3)}% > ${result.thresholdPercent}%`;
      }
      log(
        result.warning ? "warn" : "info",
        `双后端漂移 ${result.meanDiffPercent.toFixed(3)}%（${result.width}×${result.height}）· 阈值 ${result.thresholdPercent}%${result.warning ? " · 告警" : ""} · 报告 ${result.reportPath}`,
      );
      return result;
    } catch (error) {
      handleError(error, "双后端漂移检测失败");
      return null;
    } finally {
      state.ui.driftRunning = false;
    }
  }

  async function openNativeDraft(): Promise<boolean> {
    try {
      const result = await client.request<NativeDraftResultDto>({ type: "native.open" });
      if (!result.opened) {
        log("error", "原生草稿视口未打开");
        return false;
      }
      state.ui.banner = null;
      log("info", "已打开原生草稿视口（Silk.NET）");
      return true;
    } catch (error) {
      handleError(error, "打开原生草稿视口失败");
      return false;
    }
  }

  function toggleVisibility(nodeId: string): void {
    const hidden = state.ui.hiddenNodeIds.includes(nodeId);
    if (hidden) {
      state.ui.hiddenNodeIds = state.ui.hiddenNodeIds.filter((id) => id !== nodeId);
    } else {
      state.ui.hiddenNodeIds = [...state.ui.hiddenNodeIds, nodeId];
    }
    pushToViewer("set-node-visibility", { nodeId, visible: hidden });
  }

  function toggleLock(nodeId: string): void {
    const locked = state.ui.lockedNodeIds.includes(nodeId);
    state.ui.lockedNodeIds = locked
      ? state.ui.lockedNodeIds.filter((id) => id !== nodeId)
      : [...state.ui.lockedNodeIds, nodeId];
    const node = state.snapshot?.selection?.nodeId === nodeId ? state.snapshot.selection : null;
    log("info", `${locked ? "解锁" : "锁定"}：${node?.name ?? nodeId}`);
  }

  function isHidden(nodeId: string): boolean {
    return state.ui.hiddenNodeIds.includes(nodeId);
  }

  function isLocked(nodeId: string): boolean {
    return state.ui.lockedNodeIds.includes(nodeId);
  }

  async function addPrimitive(kind: PlaceActorKind): Promise<void> {
    const descriptor = PLACE_ACTORS.find((item) => item.kind === kind);
    if (!descriptor) return;
    const snapshot = state.snapshot;
    if (!snapshot) return;
    const existing = collectNodeIds(snapshot.tree);
    const id = nextNodeId(descriptor.idPrefix, existing);
    const payload = buildPrimitiveNode(kind, id, null);
    if (await execute("addNode", { node: payload.node, parentId: payload.parentId }, `放置 ${descriptor.label} (${id})`)) {
      await select(id);
    }
  }

  async function duplicateSelected(): Promise<void> {
    const selection = state.snapshot?.selection;
    if (!selection) {
      log("warn", "没有选中对象可复制");
      return;
    }
    if (selection.readOnly) {
      log("warn", `节点 '${selection.nodeId}' 由代码生成，只读`);
      return;
    }
    const existing = collectNodeIds(state.snapshot!.tree);
    const newId = nextNodeId(`${selection.nodeId}-copy`, existing);
    await execute("duplicateNode", { nodeId: selection.nodeId, newId }, `复制节点 ${selection.nodeId}`);
  }

  async function deleteSelected(): Promise<void> {
    const selection = state.snapshot?.selection;
    if (!selection) {
      log("warn", "没有选中对象可删除");
      return;
    }
    if (selection.readOnly) {
      log("warn", `节点 '${selection.nodeId}' 由代码生成，只读`);
      return;
    }
    await execute("deleteNode", { nodeId: selection.nodeId }, `删除节点 ${selection.nodeId}`);
  }

  async function updateNodeTransform(
    nodeId: string,
    transform: { translation: number[]; rotation: number[]; scale: number[] },
  ): Promise<void> {
    await execute("setNodeTransform", { nodeId, ...transform }, `修改变换 ${nodeId}`);
  }

  async function updateWorld(patch: Partial<WorldSettingsDto>): Promise<void> {
    await execute("setEnvironment", patch as Record<string, unknown>, "修改环境设置");
  }

  function registerViewer(poster: ViewerPoster): void {
    viewerPoster = poster;
    syncViewer();
  }

  function unregisterViewer(): void {
    viewerPoster = null;
    cancelPendingCaptures();
  }

  function handleViewerMessage(message: unknown): void {
    if (!isViewerMessage(message)) return;
    switch (message.type) {
      case "viewer-ready": {
        state.ui.viewerReady = true;
        state.ui.viewerError = null;
        state.ui.backend = typeof message.backend === "string" ? message.backend : null;
        log("info", `视口就绪（${state.ui.backend ?? "未知后端"}）`);
        syncViewer();
        void hydrateViewportState();
        break;
      }
      case "viewer-error": {
        const code = typeof message.code === "string" ? message.code : "GLR1000";
        const text = typeof message.message === "string" ? message.message : "视口初始化失败";
        state.ui.viewerError = `${code}：${text}`;
        log("error", `视口错误 ${code}：${text}`);
        break;
      }
      case "stats": {
        const stats = message.stats;
        if (typeof stats === "object" && stats !== null) state.ui.viewerStats = stats as ViewerStats;
        break;
      }
      case "node-pick": {
        if (typeof message.nodeId === "string" && message.nodeId.length > 0) void select(message.nodeId);
        break;
      }
      case "physics-preview": {
        if (message.active === true) {
          state.ui.physicsPreview = true;
          const bodyCount = typeof message.bodyCount === "number" ? message.bodyCount : 0;
          log("info", `物理预览运行中（${bodyCount} 刚体）`);
        } else if (state.ui.physicsPreview) {
          state.ui.physicsPreview = false;
          log("warn", "物理预览未启动：场景缺少物理元数据或尚未就绪");
        }
        break;
      }
      case "viewport-state": {
        if (!isPlainRecord(message.state)) break;
        if (!viewportStateHydrated) {
          pendingViewportState = message.state as ViewportStateDto;
          break;
        }
        void persistViewportState(message.state);
        break;
      }
      case "capture-frame": {
        const requestId = typeof message.requestId === "number" ? message.requestId : null;
        if (requestId === null) break;
        const pending = pendingCaptures.get(requestId);
        if (!pending) break;
        pendingCaptures.delete(requestId);
        clearTimeout(pending.timer);
        const dataUrl = typeof message.dataUrl === "string" ? message.dataUrl : "";
        const width = typeof message.width === "number" ? message.width : 0;
        const height = typeof message.height === "number" ? message.height : 0;
        if (!dataUrl.startsWith("data:image/png;base64,") || width <= 0 || height <= 0) {
          const error = typeof message.error === "string" ? message.error : "未返回有效 PNG 帧";
          log("error", `视口帧捕获失败：${error}`);
          pending.resolve(null);
          break;
        }
        pending.resolve({ dataUrl, width, height });
        break;
      }
      case "transform-commit": {
        const commit = message.commit as
          | { nodeId?: unknown; translation?: unknown; rotation?: unknown; scale?: unknown }
          | undefined;
        if (
          commit &&
          typeof commit.nodeId === "string" &&
          Array.isArray(commit.translation) &&
          Array.isArray(commit.rotation) &&
          Array.isArray(commit.scale)
        ) {
          void updateNodeTransform(commit.nodeId, {
            translation: commit.translation as number[],
            rotation: commit.rotation as number[],
            scale: commit.scale as number[],
          });
        }
        break;
      }
      default:
        break;
    }
  }

  function runShortcut(action: ShortcutAction): void {
    switch (action) {
      case "gizmo.select":
        setGizmoMode("select");
        break;
      case "gizmo.move":
        setGizmoMode("translate");
        break;
      case "gizmo.rotate":
        setGizmoMode("rotate");
        break;
      case "gizmo.scale":
        setGizmoMode("scale");
        break;
      case "focus":
        focusSelection();
        break;
      case "palette.toggle":
        togglePalette();
        break;
      case "edit.undo":
        void undo();
        break;
      case "edit.redo":
        void redo();
        break;
      case "edit.save":
        void save();
        break;
      case "edit.duplicate":
        void duplicateSelected();
        break;
      case "edit.delete":
        void deleteSelected();
        break;
      case "play.toggle":
        togglePlay();
        break;
      case "play.exit":
        exitPlay();
        break;
      case "viewport.maximize":
        toggleMaximize();
        break;
    }
  }

  function clearLogs(): void {
    state.ui.logs.splice(0, state.ui.logs.length);
  }

  function dismissBanner(): void {
    state.ui.banner = null;
  }

  function dispose(): void {
    client.dispose();
    viewerPoster = null;
    viewportStateSession++;
    viewportStateHydrated = false;
    pendingViewportState = null;
    queuedViewportState = null;
    cancelPendingCaptures();
  }

  return {
    state,
    connect,
    refresh,
    loadSnapshots,
    createSnapshot,
    restoreSnapshot,
    loadAudit,
    select,
    execute,
    undo,
    redo,
    save,
    reloadScene,
    setGizmoMode,
    setGizmoSpace,
    toggleSnap,
    setSnapStep,
    togglePlay,
    togglePhysicsPreview,
    togglePause,
    exitPlay,
    toggleMaximize,
    setBottomTab,
    togglePalette,
    focusSelection,
    captureViewerFrame,
    runDriftCheck,
    openNativeDraft,
    toggleVisibility,
    toggleLock,
    isHidden,
    isLocked,
    addPrimitive,
    duplicateSelected,
    deleteSelected,
    updateNodeTransform,
    updateWorld,
    registerViewer,
    unregisterViewer,
    handleViewerMessage,
    runShortcut,
    log,
    clearLogs,
    dismissBanner,
    dispose,
  };
}
