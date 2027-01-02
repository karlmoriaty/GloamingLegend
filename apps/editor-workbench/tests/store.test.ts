// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { HostTransport } from "../src/bridge/bridgeClient";
import { createDemoTransport } from "../src/bridge/demoHost";
import { createWorkbenchStore, type ViewerPoster } from "../src/state/workbench";

async function settle(rounds = 6): Promise<void> {
  for (let index = 0; index < rounds; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function connectedStore() {
  const store = createWorkbenchStore(createDemoTransport());
  await store.connect();
  return store;
}

describe("workbench store", () => {
  it("connects to the host and loads the scene snapshot", async () => {
    const store = await connectedStore();
    expect(store.state.ui.connected).toBe(true);
    expect(store.state.ui.demo).toBe(true);
    expect(store.state.hello?.protocolVersion).toBe(1);
    expect(store.state.snapshot?.nodeCount).toBe(8);
    expect(store.state.snapshot?.animations.length).toBe(1);
    expect(store.state.snapshot?.animations[0].id).toBe("lamp-pulse");
    expect(store.state.snapshot?.problems).toEqual([]);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("工作台已连接"))).toBe(true);
    store.dispose();
  });

  it("selects nodes and updates details", async () => {
    const store = await connectedStore();
    await store.select("lamp");
    expect(store.state.snapshot?.selection?.nodeId).toBe("lamp");
    expect(store.state.snapshot?.selection?.light?.kind).toBe("point");
    await store.select(null);
    expect(store.state.snapshot?.selection).toBeNull();
    store.dispose();
  });

  it("executes commands, undo and redo through shortcuts", async () => {
    const store = await connectedStore();
    await store.select("table");
    expect(await store.execute("renameNode", { nodeId: "table", name: "desk" }, "重命名")).toBe(true);
    expect(store.state.snapshot?.selection?.name).toBe("desk");
    expect(store.state.snapshot?.history.dirty).toBe(true);

    store.runShortcut("edit.undo");
    await settle();
    expect(store.state.snapshot?.selection?.name).toBe("table");

    store.runShortcut("edit.redo");
    await settle();
    expect(store.state.snapshot?.selection?.name).toBe("desk");

    store.runShortcut("edit.save");
    await settle();
    expect(store.state.snapshot?.history.dirty).toBe(false);
    store.dispose();
  });

  it("places primitives, duplicates and deletes them", async () => {
    const store = await connectedStore();
    await store.addPrimitive("box");
    expect(store.state.snapshot?.selection?.nodeId).toBe("box-1");
    expect(store.state.snapshot?.selection?.geometry?.kind).toBe("box");

    await store.addPrimitive("box");
    expect(store.state.snapshot?.selection?.nodeId).toBe("box-2");

    await store.select("box-1");
    await store.duplicateSelected();
    expect(store.state.snapshot?.selection?.nodeId).toBe("box-1-copy-1");

    await store.deleteSelected();
    expect(store.state.snapshot?.selection).toBeNull();
    expect(store.state.snapshot?.nodeCount).toBe(10);
    store.dispose();
  });

  it("protects opaque nodes from delete and duplicate", async () => {
    const store = await connectedStore();
    await store.select("room");
    await store.deleteSelected();
    await store.duplicateSelected();
    expect(store.state.snapshot?.nodeCount).toBe(8);
    expect(store.state.ui.logs.filter((entry) => entry.level === "warn").length).toBeGreaterThanOrEqual(2);
    store.dispose();
  });

  it("tracked gizmo mode, snap, play and maximize transitions", async () => {
    const store = await connectedStore();
    const posted: Array<Record<string, unknown>> = [];
    const poster: ViewerPoster = (command) => posted.push(command as unknown as Record<string, unknown>);
    store.registerViewer(poster);

    store.runShortcut("gizmo.rotate");
    expect(store.state.ui.gizmoMode).toBe("rotate");
    expect(posted.some((command) => command.command === "set-gizmo-mode" && command.mode === "rotate")).toBe(true);

    store.setGizmoSpace("local");
    expect(posted.some((command) => command.command === "set-gizmo-space" && command.space === "local")).toBe(true);

    store.toggleSnap();
    expect(store.state.ui.snapEnabled).toBe(true);
    expect(posted.some((command) => command.command === "set-gizmo-snap" && command.snap === 0.25)).toBe(true);
    store.setSnapStep(0.5);
    expect(posted.some((command) => command.command === "set-gizmo-snap" && command.snap === 0.5)).toBe(true);

    store.togglePlay();
    expect(store.state.ui.playMode).toBe(true);
    expect(posted.some((command) => command.command === "set-play-mode" && command.playing === true)).toBe(true);
    store.togglePause();
    expect(store.state.ui.playPaused).toBe(true);
    store.runShortcut("play.exit");
    expect(store.state.ui.playMode).toBe(false);
    expect(store.state.ui.playPaused).toBe(false);

    store.togglePhysicsPreview();
    expect(store.state.ui.physicsPreview).toBe(true);
    expect(store.state.ui.playMode).toBe(true);
    expect(posted.some((command) => command.command === "set-physics-preview" && command.enabled === true)).toBe(true);
    store.togglePhysicsPreview();
    expect(store.state.ui.physicsPreview).toBe(false);
    expect(posted.some((command) => command.command === "set-physics-preview" && command.enabled === false)).toBe(true);
    store.togglePhysicsPreview();
    store.togglePlay();
    expect(store.state.ui.playMode).toBe(false);
    expect(store.state.ui.physicsPreview).toBe(false);
    store.handleViewerMessage({ source: "gloaming-viewer", type: "physics-preview", active: true, bodyCount: 2 });
    expect(store.state.ui.physicsPreview).toBe(true);
    store.handleViewerMessage({ source: "gloaming-viewer", type: "physics-preview", active: false });
    expect(store.state.ui.physicsPreview).toBe(false);

    store.toggleMaximize();
    expect(store.state.ui.viewportMaximized).toBe(true);
    store.togglePalette(true);
    expect(store.state.ui.paletteOpen).toBe(true);
    store.dispose();
  });

  it("toggles visibility and lock state", async () => {
    const store = await connectedStore();
    const posted: Array<Record<string, unknown>> = [];
    store.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));
    store.toggleVisibility("table");
    expect(store.isHidden("table")).toBe(true);
    expect(posted.some((command) => command.command === "set-node-visibility" && command.visible === false)).toBe(true);
    store.toggleVisibility("table");
    expect(store.isHidden("table")).toBe(false);

    store.toggleLock("table");
    expect(store.isLocked("table")).toBe(true);
    store.toggleLock("table");
    expect(store.isLocked("table")).toBe(false);
    store.dispose();
  });

  it("handles viewer events: ready, stats, pick and transform commit", async () => {
    const store = await connectedStore();
    const posted: Array<Record<string, unknown>> = [];
    store.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));

    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgpu" });
    expect(store.state.ui.viewerReady).toBe(true);
    expect(store.state.ui.backend).toBe("webgpu");
    expect(posted.some((command) => command.command === "set-selection")).toBe(true);

    store.handleViewerMessage({
      source: "gloaming-viewer",
      type: "stats",
      stats: { quality: "high", backend: "webgpu", fps: 60, frameTimeMs: 16.6, firstFrameMs: 100, drawCalls: 3, triangles: 542, geometries: 3, textures: 0, textureBytes: 0, animationTime: 0 },
    });
    expect(store.state.ui.viewerStats?.fps).toBe(60);
    expect(store.state.ui.viewerStats?.drawCalls).toBe(3);

    store.handleViewerMessage({ source: "gloaming-viewer", type: "node-pick", nodeId: "table" });
    await settle();
    expect(store.state.snapshot?.selection?.nodeId).toBe("table");

    store.handleViewerMessage({
      source: "gloaming-viewer",
      type: "transform-commit",
      commit: { nodeId: "table", translation: [2, 0.5, -1], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
    });
    await settle();
    expect(store.state.snapshot?.selection?.transform.translation).toEqual([2, 0.5, -1]);
    expect(store.state.snapshot?.history.undoCount).toBe(1);
    store.dispose();
  });

  it("captures viewer frames through the embedded command round trip", async () => {
    const inner = createDemoTransport();
    const transport: HostTransport = {
      kind: "webview2",
      send: (message) => inner.send(message),
      subscribe: (handler) => inner.subscribe(handler),
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    const posted: Array<Record<string, unknown>> = [];
    store.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));
    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgl2" });

    const pending = store.captureViewerFrame(640, 360);
    const first = posted.find((command) => command.command === "capture-frame");
    expect(first).toMatchObject({ requestId: 1, width: 640, height: 360 });
    store.handleViewerMessage({
      source: "gloaming-viewer",
      type: "capture-frame",
      requestId: 1,
      dataUrl: "data:image/png;base64,AAAA",
      width: 640,
      height: 360,
    });
    await expect(pending).resolves.toEqual({ dataUrl: "data:image/png;base64,AAAA", width: 640, height: 360 });

    const failed = store.captureViewerFrame();
    const second = posted.filter((command) => command.command === "capture-frame")[1];
    expect(second).toMatchObject({ requestId: 2 });
    expect(second.width).toBeUndefined();
    expect(second.height).toBeUndefined();
    store.handleViewerMessage({ source: "gloaming-viewer", type: "capture-frame", requestId: 2, error: "帧捕获失败" });
    await expect(failed).resolves.toBeNull();
    expect(store.state.ui.logs.some((entry) => entry.level === "error" && entry.text.includes("帧捕获失败"))).toBe(true);

    const early = store.captureViewerFrame();
    store.unregisterViewer();
    await expect(early).resolves.toBeNull();
    store.dispose();
  });

  it("runs the demo drift check and surfaces warnings and validation", async () => {
    const store = await connectedStore();
    const result = await store.runDriftCheck();
    expect(result).toMatchObject({ width: 1280, height: 720, thresholdPercent: 5, warning: false, error: null });
    expect(store.state.ui.driftResult).toEqual(result);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("双后端漂移"))).toBe(true);

    const warned = await store.runDriftCheck(0.1);
    expect(warned?.warning).toBe(true);
    expect(store.state.ui.banner).toContain("双后端漂移告警");
    expect(store.state.ui.logs.some((entry) => entry.level === "warn" && entry.text.includes("告警"))).toBe(true);
    store.dismissBanner();

    await expect(store.runDriftCheck(-1)).resolves.toBeNull();
    expect(store.state.ui.logs.some((entry) => entry.level === "warn" && entry.text.includes("漂移阈值"))).toBe(true);
    store.dispose();
  });

  it("captures the faithful frame and forwards it to the host drift check", async () => {
    const inner = createDemoTransport();
    const sent: Array<Record<string, unknown>> = [];
    const transport: HostTransport = {
      kind: "webview2",
      send: (message) => {
        sent.push(message as Record<string, unknown>);
        inner.send(message);
      },
      subscribe: (handler) => inner.subscribe(handler),
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    const posted: Array<Record<string, unknown>> = [];
    store.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));

    await expect(store.runDriftCheck()).resolves.toBeNull();
    expect(store.state.ui.banner).toContain("无法捕获保真视口帧");
    store.dismissBanner();

    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgl2" });
    const pending = store.runDriftCheck(2.5);
    const capture = posted.find((command) => command.command === "capture-frame");
    expect(capture).toBeDefined();
    store.handleViewerMessage({
      source: "gloaming-viewer",
      type: "capture-frame",
      requestId: capture!.requestId,
      dataUrl: "data:image/png;base64,QUJD",
      width: 640,
      height: 360,
    });
    await expect(pending).resolves.toMatchObject({ thresholdPercent: 2.5, error: null });
    const request = sent.find((message) => message.type === "drift.check");
    expect(request).toMatchObject({
      faithfulPngBase64: "QUJD",
      width: 640,
      height: 360,
      thresholdPercent: 2.5,
    });
    expect(store.state.ui.driftRunning).toBe(false);
    store.dispose();
  });

  it("opens the native draft preview through the host bridge", async () => {
    const inner = createDemoTransport();
    const sent: Array<Record<string, unknown>> = [];
    const transport: HostTransport = {
      kind: "webview2",
      send: (message) => {
        sent.push(message as Record<string, unknown>);
        inner.send(message);
      },
      subscribe: (handler) => inner.subscribe(handler),
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    await expect(store.openNativeDraft()).resolves.toBe(true);
    expect(sent.some((message) => message.type === "native.open")).toBe(true);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("原生草稿视口"))).toBe(true);
    store.dispose();
  });

  it("hydrates viewport state on viewer-ready and only persists changes after hydration", async () => {
    const inner = createDemoTransport();
    const sent: Array<Record<string, unknown>> = [];
    const transport: HostTransport = {
      kind: "webview2",
      send: (message) => {
        sent.push(message as Record<string, unknown>);
        inner.send(message);
      },
      subscribe: (handler) => inner.subscribe(handler),
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    const posted: Array<Record<string, unknown>> = [];
    store.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));

    const initial = { version: 1, bookmarks: [{ slot: 1 }], section: { enabled: false } };
    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewport-state", state: initial });
    expect(sent.some((message) => message.type === "viewport.state.save")).toBe(false);

    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgl2" });
    await settle();
    expect(sent.some((message) => message.type === "viewport.state.load")).toBe(true);
    expect(posted.some((command) => command.command === "load-state")).toBe(false);
    expect(sent.some((message) => message.type === "viewport.state.save" && JSON.stringify(message.state) === JSON.stringify(initial))).toBe(true);

    const updated = { version: 1, bookmarks: [], section: { enabled: true } };
    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewport-state", state: updated });
    await settle();
    const saves = sent.filter((message) => message.type === "viewport.state.save");
    expect(saves.at(-1)?.state).toEqual(updated);
    store.dispose();
  });

  it("loads stored viewport state into the viewer after ready", async () => {
    const inner = createDemoTransport();
    const wrap = (): HostTransport => ({
      kind: "webview2",
      send: (message) => inner.send(message),
      subscribe: (handler) => inner.subscribe(handler),
    });
    const stored = { version: 1, bookmarks: [{ slot: 3 }], section: { enabled: true } };
    const first = createWorkbenchStore(wrap());
    await first.connect();
    first.registerViewer(() => undefined);
    first.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgl2" });
    await settle();
    first.handleViewerMessage({ source: "gloaming-viewer", type: "viewport-state", state: stored });
    await settle();
    first.dispose();

    const second = createWorkbenchStore(wrap());
    await second.connect();
    const posted: Array<Record<string, unknown>> = [];
    second.registerViewer((command) => posted.push(command as unknown as Record<string, unknown>));
    second.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-ready", backend: "webgl2" });
    await settle();
    expect(posted.find((command) => command.command === "load-state")?.state).toEqual(stored);
    second.dispose();
  });

  it("logs viewer errors and command failures without crashing", async () => {
    const store = await connectedStore();
    store.handleViewerMessage({ source: "gloaming-viewer", type: "viewer-error", code: "GLR3001", message: "WebGPU unavailable" });
    expect(store.state.ui.viewerError).toContain("GLR3001");
    expect(store.state.ui.logs.some((entry) => entry.level === "error")).toBe(true);

    await store.execute("setNodeTransform", { nodeId: "table", translation: [1], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
    expect(store.state.ui.banner).toContain("GLW1004");
    store.dismissBanner();
    expect(store.state.ui.banner).toBeNull();
    store.dispose();
  });

  it("stays connected when the host has no scene yet and refreshes after scene.loaded", async () => {
    const inner = createDemoTransport();
    const handlers = new Set<(message: unknown) => void>();
    let failFirstSnapshot = true;
    const transport: HostTransport = {
      kind: "demo",
      send: (message) => {
        const record = message as { id: number; type: string };
        if (record.type === "scene.snapshot" && failFirstSnapshot) {
          failFirstSnapshot = false;
          const response = { id: record.id, ok: false, error: { code: "GLW1005", message: "当前没有已加载的场景。" } };
          queueMicrotask(() => {
            for (const handler of handlers) handler(response);
          });
          return;
        }
        inner.send(message);
      },
      subscribe: (handler) => {
        handlers.add(handler);
        const unsubscribe = inner.subscribe(handler);
        return () => {
          handlers.delete(handler);
          unsubscribe();
        };
      },
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    expect(store.state.ui.connected).toBe(true);
    expect(store.state.snapshot).toBeNull();
    expect(store.state.ui.logs.some((entry) => entry.level === "warn" && entry.text.includes("GLW1005"))).toBe(true);

    for (const handler of handlers) handler({ type: "event", event: "scene.loaded" });
    await settle();
    expect(store.state.ui.connected).toBe(true);
    expect(store.state.snapshot?.nodeCount).toBe(8);
    store.dispose();
  });

  it("refreshes the snapshot and reloads the viewer on host scene.loaded events", async () => {
    const inner = createDemoTransport();
    const handlers = new Set<(message: unknown) => void>();
    const transport: HostTransport = {
      kind: "demo",
      send: (message) => inner.send(message),
      subscribe: (handler) => {
        handlers.add(handler);
        const unsubscribe = inner.subscribe(handler);
        return () => {
          handlers.delete(handler);
          unsubscribe();
        };
      },
    };
    const store = createWorkbenchStore(transport);
    await store.connect();
    const before = store.state.ui.logs.length;
    for (const handler of handlers) handler({ type: "event", event: "scene.loaded" });
    await settle();
    expect(store.state.ui.viewerReloadKey).toBe(1);
    expect(store.state.ui.logs.slice(before).some((entry) => entry.text.includes("场景已重新加载"))).toBe(true);
    expect(store.state.snapshot?.nodeCount).toBe(8);
    store.dispose();
  });

  it("loads snapshots, creates and restores them and reads command audit", async () => {
    const store = await connectedStore();
    await store.select("table");
    await store.execute("renameNode", { nodeId: "table", name: "desk" }, "重命名");
    await store.loadSnapshots();
    expect(store.state.ui.snapshotsLoaded).toBe(true);
    expect(store.state.ui.snapshots).toHaveLength(0);
    await store.createSnapshot();
    expect(store.state.ui.snapshots).toHaveLength(1);
    expect(store.state.ui.snapshots[0].reason).toBe("Manual");
    expect(store.state.ui.logs.some((entry) => entry.text.includes(`已创建快照：${store.state.ui.snapshots[0].id}`))).toBe(true);

    await store.execute("renameNode", { nodeId: "table", name: "desk-two" }, "重命名");
    await store.loadAudit();
    expect(store.state.ui.auditLoaded).toBe(true);
    expect(store.state.ui.auditEntries[0].commandId).toBe("renameNode");
    expect(store.state.ui.auditEntries[0].title).toContain("table");

    const snapshotId = store.state.ui.snapshots[0].id;
    await store.restoreSnapshot(snapshotId);
    expect(store.state.ui.snapshots.length).toBeGreaterThanOrEqual(2);
    expect(store.state.snapshot?.selection?.name).toBe("desk");
    expect(store.state.ui.logs.some((entry) => entry.text.includes(`已恢复快照 ${snapshotId}`))).toBe(true);
    store.dispose();
  });

  it("reloads the built scene model and bumps the viewer reload key", async () => {
    const store = await connectedStore();
    await store.execute("renameNode", { nodeId: "table", name: "desk" }, "重命名");
    await store.reloadScene();
    expect(store.state.ui.viewerReloadKey).toBe(1);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("场景模型已重新加载"))).toBe(true);
    expect(store.state.snapshot?.nodeCount).toBe(8);
    store.dispose();
  });

  it("updates world settings and node transforms", async () => {
    const store = await connectedStore();
    await store.updateWorld({ exposure: 1.25, toneMapping: "aces" });
    expect(store.state.snapshot?.world.exposure).toBe(1.25);
    expect(store.state.snapshot?.world.toneMapping).toBe("aces");

    await store.select("table");
    await store.updateNodeTransform("table", { translation: [1, 1, 1], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
    expect(store.state.snapshot?.selection?.transform.translation).toEqual([1, 1, 1]);
    store.dispose();
  });
});
