// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { DemoHost } from "../src/bridge/demoHost";
import {
  ErrorCodes,
  type AuditListDto,
  type HelloResult,
  type SceneSnapshotListDto,
  type SceneSnapshotRestoreDto,
  type WorkbenchSnapshot,
} from "../src/bridge/protocol";
import { buildPrimitiveNode } from "../src/state/placement";

function okSnapshot(host: DemoHost, request: Record<string, unknown>): WorkbenchSnapshot {
  const response = host.handle({ id: 1, ...request });
  expect(response.ok).toBe(true);
  return response.result as WorkbenchSnapshot;
}

function flattenIds(tree: WorkbenchSnapshot["tree"]): string[] {
  const ids: string[] = [];
  const visit = (nodes: WorkbenchSnapshot["tree"]): void => {
    for (const node of nodes) {
      ids.push(node.id);
      visit(node.children);
    }
  };
  visit(tree);
  return ids;
}

describe("DemoHost", () => {
  it("answers hello with the protocol version and capabilities", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 7, type: "workbench.hello", protocolVersion: 1 });
    expect(response.id).toBe(7);
    expect(response.ok).toBe(true);
    const hello = response.result as HelloResult;
    expect(hello.protocolVersion).toBe(1);
    expect(hello.host).toBe("gloaming-demo-host");
    expect(hello.capabilities).toContain("scene.authoring");
    expect(hello.capabilities).toContain("drift.check");
    expect(hello.capabilities).toContain("native.draft");
    expect(hello.capabilities).toContain("viewport.state");
  });

  it("simulates the dual-backend drift check and validates its threshold", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 3, type: "drift.check" });
    expect(response.ok).toBe(true);
    const result = response.result as {
      width: number;
      height: number;
      meanDiffPercent: number;
      thresholdPercent: number;
      warning: boolean;
      error: string | null;
      reportPath: string;
    };
    expect(result).toMatchObject({
      width: 1280,
      height: 720,
      meanDiffPercent: 0.42,
      thresholdPercent: 5,
      warning: false,
      error: null,
      reportPath: "demo://drift-report.json",
    });

    const warned = host.handle({ id: 4, type: "drift.check", thresholdPercent: 0.1 });
    expect(warned.ok).toBe(true);
    expect((warned.result as { warning: boolean }).warning).toBe(true);

    const invalid = host.handle({ id: 5, type: "drift.check", thresholdPercent: 120 });
    expect(invalid.ok).toBe(false);
    expect(invalid.error?.code).toBe(ErrorCodes.invalidArguments);
  });

  it("opens the native draft preview through the demo host", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 6, type: "native.open" });
    expect(response.ok).toBe(true);
    expect(response.result).toEqual({ opened: true });
  });

  it("stores and returns viewport state through the demo host", () => {
    const host = new DemoHost();
    const empty = host.handle({ id: 7, type: "viewport.state.load" });
    expect(empty.ok).toBe(true);
    expect(empty.result).toEqual({ state: null });

    const state = { version: 1, bookmarks: [{ slot: 2 }], section: { enabled: true } };
    const saved = host.handle({ id: 8, type: "viewport.state.save", state });
    expect(saved.ok).toBe(true);
    expect(saved.result).toEqual({ saved: true });
    const loaded = host.handle({ id: 9, type: "viewport.state.load" });
    expect(loaded.result).toEqual({ state });

    const invalid = host.handle({ id: 10, type: "viewport.state.save", state: [1] });
    expect(invalid.ok).toBe(false);
    expect(invalid.error?.code).toBe(ErrorCodes.invalidArguments);
  });

  it("rejects mismatched protocol versions", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 1, type: "workbench.hello", protocolVersion: 2 });
    expect(response.ok).toBe(false);
    expect(response.error?.code).toBe(ErrorCodes.protocolMismatch);
  });

  it("returns an initial snapshot with a tree, materials and world settings", () => {
    const host = new DemoHost();
    const snapshot = okSnapshot(host, { type: "scene.snapshot" });
    expect(snapshot.scene.id).toBe("interior-demo");
    expect(snapshot.nodeCount).toBe(8);
    expect(snapshot.selection).toBeNull();
    expect(snapshot.materials.map((material) => material.id)).toEqual(["mat-floor", "mat-wall", "mat-wood"]);
    expect(snapshot.world.toneMapping).toBe("linear");
    expect(snapshot.animations).toHaveLength(1);
    expect(snapshot.animations[0]).toMatchObject({ id: "lamp-pulse", name: "Lamp pulse", duration: 4 });
    expect(snapshot.animations[0].tracks[0].nodeId).toBe("lamp");
    expect(snapshot.animations[0].tracks[0].keyframes).toHaveLength(3);
    expect(snapshot.problems).toEqual([]);
    expect(snapshot.history).toMatchObject({ undoCount: 0, redoCount: 0, dirty: false, canUndo: false, canRedo: false });
    const ids = flattenIds(snapshot.tree);
    expect(ids).toEqual(["room", "floor", "wall-back", "table", "lamp", "anchor-door", "sun", "camera-main"]);
  });

  it("selects a node and projects structured details", () => {
    const host = new DemoHost();
    const snapshot = okSnapshot(host, { type: "scene.select", nodeId: "table" });
    expect(snapshot.selection?.nodeId).toBe("table");
    expect(snapshot.selection?.kind).toBe("mesh");
    expect(snapshot.selection?.readOnly).toBe(false);
    expect(snapshot.selection?.materialId).toBe("mat-wood");
    expect(snapshot.selection?.material?.name).toBe("walnut");
    expect(snapshot.selection?.transform.translation).toEqual([0, 0.375, 0.2]);
    expect(snapshot.selection?.sections.map((section) => section.title)).toContain("变换");
  });

  it("rejects selecting an unknown node", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 1, type: "scene.select", nodeId: "missing" });
    expect(response.ok).toBe(false);
    expect(response.error?.code).toBe(ErrorCodes.notFound);
  });

  it("renames a node, tracks dirty state and supports undo/redo", () => {
    const host = new DemoHost();
    okSnapshot(host, { type: "scene.select", nodeId: "table" });
    const renamed = okSnapshot(host, { type: "command.execute", command: "renameNode", args: { nodeId: "table", name: "coffee-table" } });
    expect(renamed.selection?.name).toBe("coffee-table");
    expect(renamed.history).toMatchObject({ undoCount: 1, canUndo: true, dirty: true });

    const undone = okSnapshot(host, { type: "edit.undo" });
    expect(undone.selection?.name).toBe("table");
    expect(undone.history).toMatchObject({ undoCount: 0, redoCount: 1, canRedo: true });

    const redone = okSnapshot(host, { type: "edit.redo" });
    expect(redone.selection?.name).toBe("coffee-table");
    expect(redone.history).toMatchObject({ undoCount: 1, redoCount: 0 });
  });

  it("refuses to rename a code-generated opaque node", () => {
    const host = new DemoHost();
    const response = host.handle({ id: 1, type: "command.execute", command: "renameNode", args: { nodeId: "room", name: "x" } });
    expect(response.ok).toBe(false);
    expect(response.error?.code).toBe(ErrorCodes.commandFailed);
    expect(okSnapshot(host, { type: "scene.snapshot" }).history.undoCount).toBe(0);
  });

  it("updates transforms and restores them on undo", () => {
    const host = new DemoHost();
    const moved = okSnapshot(host, {
      type: "command.execute",
      command: "setNodeTransform",
      args: { nodeId: "table", translation: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [2, 2, 2] },
    });
    const table = moved.tree[0].children.find((node) => node.id === "table");
    expect(table).toBeDefined();
    const selected = okSnapshot(host, { type: "scene.select", nodeId: "table" });
    expect(selected.selection?.transform.translation).toEqual([1, 2, 3]);
    expect(selected.selection?.transform.scale).toEqual([2, 2, 2]);
  });

  it("deletes a subtree, clears selection and can undo", () => {
    const host = new DemoHost();
    okSnapshot(host, { type: "scene.select", nodeId: "lamp" });
    const deleted = okSnapshot(host, { type: "command.execute", command: "deleteNode", args: { nodeId: "room" } });
    expect(deleted.nodeCount).toBe(2);
    expect(flattenIds(deleted.tree)).toEqual(["sun", "camera-main"]);
    expect(deleted.selection).toBeNull();
    const restored = okSnapshot(host, { type: "edit.undo" });
    expect(restored.nodeCount).toBe(8);
    expect(flattenIds(restored.tree)).toContain("table");
  });

  it("duplicates a node with a generated id and selects the copy", () => {
    const host = new DemoHost();
    const duplicated = okSnapshot(host, { type: "command.execute", command: "duplicateNode", args: { nodeId: "table", newId: "table-copy-1" } });
    expect(duplicated.selection?.nodeId).toBe("table-copy-1");
    expect(duplicated.selection?.name).toBe("table Copy");
    expect(duplicated.nodeCount).toBe(9);
    const conflict = host.handle({ id: 2, type: "command.execute", command: "duplicateNode", args: { nodeId: "table", newId: "table-copy-1" } });
    expect(conflict.ok).toBe(false);
  });

  it("adds primitive nodes built by the placement helpers", () => {
    const host = new DemoHost();
    const payload = buildPrimitiveNode("point-light", "lamp-1", null);
    const added = okSnapshot(host, { type: "command.execute", command: "addNode", args: payload });
    expect(added.nodeCount).toBe(9);
    expect(flattenIds(added.tree)).toContain("lamp-1");
    const selected = okSnapshot(host, { type: "scene.select", nodeId: "lamp-1" });
    expect(selected.selection?.kind).toBe("light");
    expect(selected.selection?.light?.kind).toBe("point");
  });

  it("edits light, camera, material and environment properties", () => {
    const host = new DemoHost();
    const light = okSnapshot(host, {
      type: "command.execute",
      command: "setLightProperty",
      args: { nodeId: "lamp", property: "intensity", value: 42 },
    });
    const lightSelection = okSnapshot(host, { type: "scene.select", nodeId: "lamp" });
    expect(lightSelection.selection?.light?.intensity).toBe(42);
    expect(light.selection).toBeNull();

    okSnapshot(host, { type: "command.execute", command: "setCameraProperty", args: { nodeId: "camera-main", property: "yfov", value: 0.6 } });
    expect(okSnapshot(host, { type: "scene.select", nodeId: "camera-main" }).selection?.camera?.yfov).toBe(0.6);

    const material = okSnapshot(host, {
      type: "command.execute",
      command: "setMaterialProperty",
      args: { materialId: "mat-wood", property: "roughness", value: 0.3 },
    });
    expect(material.materials.find((item) => item.id === "mat-wood")?.roughness).toBe(0.3);

    const world = okSnapshot(host, {
      type: "command.execute",
      command: "setEnvironment",
      args: { exposure: 1.4, toneMapping: "aces", ambientIntensity: 0.5 },
    });
    expect(world.world).toMatchObject({ exposure: 1.4, toneMapping: "aces", ambientIntensity: 0.5 });
  });

  it("applies lighting presets", () => {
    const host = new DemoHost();
    const sunset = okSnapshot(host, { type: "command.execute", command: "applyLightingPreset", args: { preset: "sunset" } });
    expect(sunset.world).toMatchObject({ preset: "sunset", toneMapping: "aces", exposure: 1.1 });
    const unknown = host.handle({ id: 3, type: "command.execute", command: "applyLightingPreset", args: { preset: "neon" } });
    expect(unknown.ok).toBe(false);
  });

  it("lists, creates and restores snapshots while recording command audit", () => {
    const host = new DemoHost();
    okSnapshot(host, { type: "command.execute", command: "renameNode", args: { nodeId: "table", name: "desk" } });
    const created = host.handle({ id: 1, type: "snapshot.create" });
    expect(created.ok).toBe(true);
    const snapshots = (created.result as SceneSnapshotListDto).snapshots;
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].reason).toBe("Manual");
    expect(snapshots[0].files[0].name).toBe("demo.scene.json");
    expect(snapshots[0].totalBytes).toBeGreaterThan(0);

    okSnapshot(host, { type: "command.execute", command: "renameNode", args: { nodeId: "table", name: "desk-two" } });
    const restored = host.handle({ id: 2, type: "snapshot.restore", snapshotId: snapshots[0].id });
    expect(restored.ok).toBe(true);
    const restoreResult = restored.result as SceneSnapshotRestoreDto;
    expect(restoreResult.restoredId).toBe(snapshots[0].id);
    expect(restoreResult.preRestoreId).toBeTruthy();
    expect(restoreResult.snapshots).toHaveLength(2);

    const after = okSnapshot(host, { type: "scene.snapshot" });
    const room = after.tree.find((node) => node.id === "room");
    expect(room?.children.find((node) => node.id === "table")?.name).toBe("desk");
    expect(after.history.dirty).toBe(false);

    const audit = host.handle({ id: 3, type: "audit.list", limit: 10 });
    expect(audit.ok).toBe(true);
    const entries = (audit.result as AuditListDto).entries;
    expect(entries).toHaveLength(2);
    expect(entries[0].commandId).toBe("renameNode");
    expect(entries[0].title).toContain("table");
    expect(entries[0].afterHash).not.toBe(entries[0].beforeHash);
    expect(host.handle({ id: 4, type: "snapshot.restore", snapshotId: "missing" }).error?.code).toBe(ErrorCodes.notFound);
    expect(host.handle({ id: 5, type: "audit.list", limit: 0 }).error?.code).toBe(ErrorCodes.invalidArguments);
  });

  it("edits schema v2 material and environment fields", () => {
    const host = new DemoHost();
    const material = okSnapshot(host, {
      type: "command.execute",
      command: "setMaterialProperty",
      args: { materialId: "mat-wood", property: "emissiveStrength", value: 3 },
    }).materials.find((item) => item.id === "mat-wood");
    expect(material?.emissiveStrength).toBe(3);
    const coated = okSnapshot(host, {
      type: "command.execute",
      command: "setMaterialProperty",
      args: { materialId: "mat-wood", property: "clearcoat", value: 0.6 },
    }).materials.find((item) => item.id === "mat-wood");
    expect(coated?.clearcoat).toBe(0.6);
    const roughCoat = okSnapshot(host, {
      type: "command.execute",
      command: "setMaterialProperty",
      args: { materialId: "mat-wood", property: "clearcoatRoughness", value: 0.25 },
    }).materials.find((item) => item.id === "mat-wood");
    expect(roughCoat?.clearcoatRoughness).toBe(0.25);

    const world = okSnapshot(host, {
      type: "command.execute",
      command: "setEnvironment",
      args: { hdri: "studio-hdri", environmentIntensity: 1.4, rotationY: 0.5, toneMapping: "agx" },
    }).world;
    expect(world).toMatchObject({
      hdri: "studio-hdri",
      environmentIntensity: 1.4,
      rotationY: 0.5,
      toneMapping: "agx",
    });

    const preset = okSnapshot(host, {
      type: "command.execute",
      command: "applyLightingPreset",
      args: { preset: "studio" },
    }).world;
    expect(preset).toMatchObject({
      preset: "studio",
      toneMapping: "aces",
      hdri: "studio-hdri",
      environmentIntensity: 1.4,
      rotationY: 0.5,
    });
  });

  it("patches, merges and clears post-processing settings", () => {
    const host = new DemoHost();
    const patched = okSnapshot(host, {
      type: "command.execute",
      command: "setEnvironment",
      args: { post: { bloom: { strength: 0.6 }, ao: { enabled: false }, smaa: false, vignette: 0.2, grain: 0.05 } },
    }).world.post;
    expect(patched).toMatchObject({
      bloom: { threshold: 0.8, strength: 0.6, radius: 0.4 },
      ao: { enabled: false, radius: 0.25, intensity: 1 },
      smaa: false,
      vignette: 0.2,
      grain: 0.05,
    });
    const merged = okSnapshot(host, {
      type: "command.execute",
      command: "setEnvironment",
      args: { post: { dof: { enabled: true, aperture: 0.0002 } } },
    }).world.post;
    expect(merged?.dof).toEqual({ enabled: true, focusDistance: 0.02, aperture: 0.0002, focalLength: 50 });
    expect(merged?.bloom?.strength).toBe(0.6);
    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setEnvironment",
      args: { post: null },
    }).world.post;
    expect(cleared).toBeNull();
    expect(host.handle({ id: 1, type: "command.execute", command: "setEnvironment", args: { post: { smaa: "yes" } } }).error?.code).toBe(
      ErrorCodes.invalidArguments,
    );
  });

  it("enables and patches physics settings and body properties", () => {
    const host = new DemoHost();
    const initial = okSnapshot(host, { type: "scene.snapshot" });
    expect(initial.physics).toEqual({
      enabled: false,
      gravity: [0, -9.81, 0],
      fixedDeltaSeconds: 1 / 60,
      jointCount: 0,
      joints: [],
      hasCollisionMatrix: false,
      collisionMatrix: null,
      hasSolver: false,
      solver: null,
    });

    const enabled = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysics",
      args: { enabled: true, gravity: [0, -12, 0], fixedDeltaSeconds: 0.02 },
    });
    expect(enabled.physics).toMatchObject({ enabled: true, gravity: [0, -12, 0], fixedDeltaSeconds: 0.02 });
    const patched = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysics",
      args: { fixedDeltaSeconds: 0.01 },
    });
    expect(patched.physics).toMatchObject({ enabled: true, gravity: [0, -12, 0], fixedDeltaSeconds: 0.01 });
    expect(
      host.handle({ id: 1, type: "command.execute", command: "setPhysics", args: { fixedDeltaSeconds: 0.5 } }).error?.code,
    ).toBe(ErrorCodes.commandFailed);
    expect(host.handle({ id: 2, type: "command.execute", command: "setPhysics", args: { gravity: [0, 1] } }).error?.code).toBe(
      ErrorCodes.invalidArguments,
    );
    expect(okSnapshot(host, { type: "scene.snapshot" }).history.undoCount).toBe(2);
    const disabled = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysics",
      args: { enabled: false },
    });
    expect(disabled.physics).toMatchObject({ enabled: false, gravity: [0, -9.81, 0], fixedDeltaSeconds: 1 / 60 });

    const selected = okSnapshot(host, { type: "scene.select", nodeId: "table" });
    expect(selected.selection?.physicsBody).toBeNull();
    expect(selected.selection?.sections.map((section) => section.title)).not.toContain("物理");
    const withBody = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: {
        nodeId: "table",
        enabled: true,
        motion: "dynamic",
        friction: 0.7,
        restitution: 0.2,
        linearDamping: 0.1,
        angularDamping: 0.2,
        collisionLayer: 5,
        trigger: true,
      },
    });
    expect(withBody.selection?.physicsBody).toEqual({
      motion: "dynamic",
      friction: 0.7,
      restitution: 0.2,
      linearDamping: 0.1,
      angularDamping: 0.2,
      collisionLayer: 5,
      trigger: true,
    });
    expect(withBody.selection?.sections.map((section) => section.title)).toContain("物理");

    const merged = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", friction: 0.3 },
    });
    expect(merged.selection?.physicsBody).toMatchObject({
      motion: "dynamic",
      friction: 0.3,
      collisionLayer: 5,
      trigger: true,
    });
    for (const badArgs of [
      { nodeId: "table", friction: -1 },
      { nodeId: "table", restitution: 2 },
      { nodeId: "table", linearDamping: 101 },
      { nodeId: "table", collisionLayer: 32 },
    ]) {
      expect(host.handle({ id: 3, type: "command.execute", command: "setPhysicsBody", args: badArgs }).error?.code).toBe(
        ErrorCodes.commandFailed,
      );
    }
    expect(
      host.handle({ id: 4, type: "command.execute", command: "setPhysicsBody", args: { nodeId: "table", motion: "bouncy" } }).error
        ?.code,
    ).toBe(ErrorCodes.invalidArguments);
    expect(
      host.handle({ id: 5, type: "command.execute", command: "setPhysicsBody", args: { nodeId: "table", enabled: "yes" } }).error
        ?.code,
    ).toBe(ErrorCodes.invalidArguments);
    expect(
      host.handle({ id: 6, type: "command.execute", command: "setPhysicsBody", args: { nodeId: "ghost", enabled: true } }).error
        ?.code,
    ).toBe(ErrorCodes.notFound);

    const undone = okSnapshot(host, { type: "edit.undo" });
    expect(undone.selection?.physicsBody).toMatchObject({ friction: 0.7, collisionLayer: 5 });
    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", enabled: false },
    });
    expect(cleared.selection?.physicsBody).toBeNull();
    expect(cleared.selection?.sections.map((section) => section.title)).not.toContain("物理");
  });

  it("round-trips explicit physics body shapes and validation", () => {
    const host = new DemoHost();
    okSnapshot(host, { type: "scene.select", nodeId: "table" });
    const points = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
    const convex = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", enabled: true, motion: "dynamic", shape: "convex", params: [], points },
    });
    expect(convex.selection?.physicsBody).toMatchObject({ motion: "dynamic", shape: "convex", params: [], points });

    const merged = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", friction: 0.6 },
    });
    expect(merged.selection?.physicsBody).toMatchObject({ friction: 0.6, shape: "convex", points });
    const undoBefore = merged.history.undoCount;
    for (const badArgs of [
      {
        nodeId: "table",
        shape: "trimesh",
        motion: "dynamic",
        params: [],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 2],
      },
      { nodeId: "table", shape: "box", params: [1, 2] },
    ]) {
      expect(host.handle({ id: 1, type: "command.execute", command: "setPhysicsBody", args: badArgs }).error?.code).toBe(
        ErrorCodes.commandFailed,
      );
    }
    for (const badArgs of [
      { nodeId: "table", shape: "cone" },
      { nodeId: "table", shape: "convex", points: "nope" },
      { nodeId: "table", shape: "box", params: [1, "two", 3] },
      { nodeId: "table", shape: "trimesh", vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, "2"] },
    ]) {
      expect(host.handle({ id: 2, type: "command.execute", command: "setPhysicsBody", args: badArgs }).error?.code).toBe(
        ErrorCodes.invalidArguments,
      );
    }
    expect(okSnapshot(host, { type: "scene.snapshot" }).history.undoCount).toBe(undoBefore);

    const mesh = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: {
        nodeId: "table",
        motion: "static",
        shape: "trimesh",
        params: [],
        vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 2],
      },
    });
    expect(mesh.selection?.physicsBody).toMatchObject({
      shape: "trimesh",
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      indices: [0, 1, 2],
      params: [],
    });
    expect(mesh.selection?.physicsBody?.points).toBeUndefined();

    const box = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", shape: "box", params: [0.5, 1, 1.5] },
    });
    expect(box.selection?.physicsBody).toMatchObject({ shape: "box", params: [0.5, 1, 1.5] });
    expect(box.selection?.physicsBody?.vertices).toBeUndefined();

    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsBody",
      args: { nodeId: "table", shape: null },
    });
    expect(cleared.selection?.physicsBody?.shape).toBeUndefined();
    expect(cleared.selection?.physicsBody?.params).toBeUndefined();
    expect(cleared.selection?.physicsBody?.friction).toBe(0.6);

    const undone = okSnapshot(host, { type: "edit.undo" });
    expect(undone.selection?.physicsBody).toMatchObject({ shape: "box", params: [0.5, 1, 1.5] });
  });

  it("enables and patches physics solver settings", () => {
    const host = new DemoHost();
    expect(okSnapshot(host, { type: "scene.snapshot" }).physics.solver).toBeNull();
    expect(
      host.handle({ id: 1, type: "command.execute", command: "setPhysicsSolver", args: { enabled: true, velocitySteps: 16 } }).error
        ?.code,
    ).toBe(ErrorCodes.commandFailed);

    okSnapshot(host, { type: "command.execute", command: "setPhysics", args: { enabled: true } });
    const enabled = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsSolver",
      args: { enabled: true, velocitySteps: 16, baumgarte: 0.25, timeBeforeSleep: 1.2 },
    });
    expect(enabled.physics.hasSolver).toBe(true);
    expect(enabled.physics.solver).toEqual({
      velocitySteps: 16,
      positionSteps: 2,
      baumgarte: 0.25,
      speculativeContactDistance: 0.02,
      penetrationSlop: 0.02,
      minVelocityForRestitution: 1,
      timeBeforeSleep: 1.2,
      pointVelocitySleepThreshold: 0.03,
    });
    expect(enabled.history.undoCount).toBe(2);

    const patched = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsSolver",
      args: { positionSteps: 4 },
    });
    expect(patched.physics.solver).toMatchObject({ velocitySteps: 16, positionSteps: 4, baumgarte: 0.25, timeBeforeSleep: 1.2 });
    expect(patched.history.undoCount).toBe(3);

    for (const badArgs of [
      { velocitySteps: 0 },
      { positionSteps: 33 },
      { baumgarte: 1.5 },
      { speculativeContactDistance: -0.1 },
      { penetrationSlop: 1.2 },
      { minVelocityForRestitution: 101 },
      { timeBeforeSleep: 61 },
      { pointVelocitySleepThreshold: 11 },
    ]) {
      expect(
        host.handle({ id: 2, type: "command.execute", command: "setPhysicsSolver", args: badArgs }).error?.code,
      ).toBe(ErrorCodes.commandFailed);
    }
    for (const badArgs of [{ velocitySteps: 1.5 }, { baumgarte: "x" }, { enabled: "yes" }]) {
      expect(
        host.handle({ id: 3, type: "command.execute", command: "setPhysicsSolver", args: badArgs }).error?.code,
      ).toBe(ErrorCodes.invalidArguments);
    }
    const afterFailures = okSnapshot(host, { type: "scene.snapshot" });
    expect(afterFailures.history.undoCount).toBe(3);
    expect(afterFailures.physics.solver).toMatchObject({ velocitySteps: 16, positionSteps: 4, baumgarte: 0.25 });

    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsSolver",
      args: { enabled: false },
    });
    expect(cleared.physics.hasSolver).toBe(false);
    expect(cleared.physics.solver).toBeNull();
    const restored = okSnapshot(host, { type: "edit.undo" });
    expect(restored.physics.hasSolver).toBe(true);
    expect(restored.physics.solver).toMatchObject({ velocitySteps: 16, positionSteps: 4, baumgarte: 0.25 });
  });

  it("enables and validates physics collision matrix settings", () => {
    const host = new DemoHost();
    expect(okSnapshot(host, { type: "scene.snapshot" }).physics.collisionMatrix).toBeNull();
    expect(
      host.handle({
        id: 1,
        type: "command.execute",
        command: "setPhysicsCollisionMatrix",
        args: { enabled: true },
      }).error?.code,
    ).toBe(ErrorCodes.commandFailed);

    okSnapshot(host, { type: "command.execute", command: "setPhysics", args: { enabled: true } });
    const matrix = Array.from({ length: 32 }, () => 0xffffffff);
    matrix[0] = 0xfffffffd;
    matrix[1] = 0xfffffffe;
    const enabled = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: true, matrix },
    });
    expect(enabled.physics.hasCollisionMatrix).toBe(true);
    expect(enabled.physics.collisionMatrix).toEqual(matrix);
    expect(enabled.history.undoCount).toBe(2);

    const asymmetric = Array.from({ length: 32 }, () => 0xffffffff);
    asymmetric[0] = 0xfffffffd;
    const asymmetricResult = host.handle({
      id: 2,
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: true, matrix: asymmetric },
    });
    expect(asymmetricResult.error).toEqual({
      code: ErrorCodes.commandFailed,
      message: "场景校验失败：Collision matrix must be symmetric between layers 0 and 1.",
    });
    const outOfRange = [...matrix];
    outOfRange[3] = 0x100000000;
    const outOfRangeResult = host.handle({
      id: 3,
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: true, matrix: outOfRange },
    });
    expect(outOfRangeResult.error).toEqual({
      code: ErrorCodes.commandFailed,
      message: "场景校验失败：Collision mask must be an unsigned 32-bit integer.",
    });
    for (const badArgs of [
      { enabled: true, matrix: [1] },
      { enabled: true, matrix: [1.5, ...matrix.slice(1)] },
      { enabled: "yes" },
    ]) {
      expect(
        host.handle({
          id: 4,
          type: "command.execute",
          command: "setPhysicsCollisionMatrix",
          args: badArgs,
        }).error?.code,
      ).toBe(ErrorCodes.invalidArguments);
    }
    const afterFailures = okSnapshot(host, { type: "scene.snapshot" });
    expect(afterFailures.history.undoCount).toBe(2);
    expect(afterFailures.physics.collisionMatrix).toEqual(matrix);

    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: false },
    });
    expect(cleared.physics.hasCollisionMatrix).toBe(false);
    expect(cleared.physics.collisionMatrix).toBeNull();
    const restored = okSnapshot(host, { type: "edit.undo" });
    expect(restored.physics.hasCollisionMatrix).toBe(true);
    expect(restored.physics.collisionMatrix).toEqual(matrix);

    okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: false },
    });
    const defaultMatrix = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsCollisionMatrix",
      args: { enabled: true },
    });
    expect(defaultMatrix.physics.collisionMatrix).toEqual(Array.from({ length: 32 }, () => 0xffffffff));
  });

  it("replaces and validates physics joints", () => {
    const host = new DemoHost();
    expect(okSnapshot(host, { type: "scene.snapshot" }).physics.joints).toEqual([]);
    expect(
      host.handle({
        id: 1,
        type: "command.execute",
        command: "setPhysicsJoints",
        args: { joints: [] },
      }).error,
    ).toEqual({ code: ErrorCodes.commandFailed, message: "Physics settings are not enabled." });

    okSnapshot(host, { type: "command.execute", command: "setPhysics", args: { enabled: true } });
    const joints = [
      {
        id: "rope",
        kind: "distance",
        bodyA: "floor",
        bodyB: "table",
        pointA: [0, 1, 0],
        pointB: [0, 0, 0],
        min: 0,
        max: 2,
        springFrequency: 4,
        springDamping: 0.5,
      },
      {
        id: "arm",
        kind: "sixdof",
        bodyA: "floor",
        bodyB: "table",
        pointA: [0, 0, 0],
        pointB: [0, 0, 0],
        springFrequency: null,
        springDamping: null,
        linearLimits: [
          { mode: "fixed", min: null, max: null },
          { mode: "limited", min: -1, max: 1 },
          { mode: "free", min: null, max: null },
        ],
        angularLimits: [
          { mode: "free", min: null, max: null },
          { mode: "limited", min: -0.5, max: 0.5 },
          { mode: "fixed", min: null, max: null },
        ],
      },
    ];
    const applied = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsJoints",
      args: { joints },
    });
    expect(applied.physics.jointCount).toBe(2);
    expect(applied.physics.joints).toHaveLength(2);
    expect(applied.physics.joints[0]).toMatchObject({
      id: "rope",
      kind: "distance",
      bodyA: "floor",
      bodyB: "table",
      axis: null,
      min: 0,
      max: 2,
      springFrequency: 4,
      springDamping: 0.5,
      linearLimits: null,
      angularLimits: null,
    });
    expect(applied.physics.joints[1].kind).toBe("sixdof");
    expect(applied.physics.joints[1].angularLimits?.[1]).toEqual({ mode: "limited", min: -0.5, max: 0.5 });

    const unknownBody = host.handle({
      id: 2,
      type: "command.execute",
      command: "setPhysicsJoints",
      args: { joints: [{ ...joints[0], bodyA: "ghost" }] },
    });
    expect(unknownBody.error).toEqual({
      code: ErrorCodes.commandFailed,
      message: "场景校验失败：Joint bodyA references unknown node 'ghost'.",
    });
    const duplicate = host.handle({
      id: 3,
      type: "command.execute",
      command: "setPhysicsJoints",
      args: { joints: [joints[0], joints[0]] },
    });
    expect(duplicate.error).toEqual({
      code: ErrorCodes.commandFailed,
      message: "场景校验失败：Duplicate physics joint id 'rope'.",
    });
    const missingAxis = host.handle({
      id: 4,
      type: "command.execute",
      command: "setPhysicsJoints",
      args: {
        joints: [
          {
            id: "hinge",
            kind: "hinge",
            bodyA: "floor",
            bodyB: "table",
            pointA: [0, 0, 0],
            pointB: [0, 0, 0],
          },
        ],
      },
    });
    expect(missingAxis.error).toEqual({
      code: ErrorCodes.commandFailed,
      message: "场景校验失败：Hinge joints require an axis.",
    });
    for (const badArgs of [{ joints: "no" }, { joints: [{ ...joints[0], kind: "weld" }] }]) {
      expect(
        host.handle({
          id: 5,
          type: "command.execute",
          command: "setPhysicsJoints",
          args: badArgs,
        }).error?.code,
      ).toBe(ErrorCodes.invalidArguments);
    }
    const afterFailures = okSnapshot(host, { type: "scene.snapshot" });
    expect(afterFailures.history.undoCount).toBe(2);
    expect(afterFailures.physics.joints).toHaveLength(2);

    const cleared = okSnapshot(host, {
      type: "command.execute",
      command: "setPhysicsJoints",
      args: { joints: [] },
    });
    expect(cleared.physics.jointCount).toBe(0);
    expect(cleared.physics.joints).toEqual([]);
    const restored = okSnapshot(host, { type: "edit.undo" });
    expect(restored.physics.joints).toHaveLength(2);
    expect(restored.physics.joints[0].id).toBe("rope");
  });

  it("moves animation keyframes and trims clip ranges", () => {
    const host = new DemoHost();
    const moved = okSnapshot(host, {
      type: "command.execute",
      command: "moveAnimationKeyframe",
      args: { clipId: "lamp-pulse", trackIndex: 0, keyframeIndex: 1, newTime: 3 },
    });
    expect(moved.animations[0].tracks[0].keyframes.map((keyframe) => keyframe.time)).toEqual([0, 3, 4]);

    const badTime = host.handle({
      id: 1,
      type: "command.execute",
      command: "moveAnimationKeyframe",
      args: { clipId: "lamp-pulse", trackIndex: 0, keyframeIndex: 0, newTime: 9 },
    });
    expect(badTime.error?.code).toBe(ErrorCodes.invalidArguments);

    const trimmed = okSnapshot(host, {
      type: "command.execute",
      command: "setAnimationClipRange",
      args: { clipId: "lamp-pulse", start: 1, end: 4 },
    });
    expect(trimmed.animations[0].duration).toBe(3);
    expect(trimmed.animations[0].tracks[0].keyframes.map((keyframe) => keyframe.time)).toEqual([2, 3]);

    const badRange = host.handle({
      id: 2,
      type: "command.execute",
      command: "setAnimationClipRange",
      args: { clipId: "lamp-pulse", start: 2, end: 2 },
    });
    expect(badRange.error?.code).toBe(ErrorCodes.invalidArguments);
    expect(
      host.handle({ id: 3, type: "command.execute", command: "setAnimationClipRange", args: { clipId: "missing", start: 0, end: 1 } }).error
        ?.code,
    ).toBe(ErrorCodes.commandFailed);
  });

  it("marks saves and reports stable error codes", () => {
    const host = new DemoHost();
    okSnapshot(host, { type: "command.execute", command: "renameNode", args: { nodeId: "table", name: "desk" } });
    expect(okSnapshot(host, { type: "scene.save" }).history.dirty).toBe(false);

    expect(okSnapshot(host, { type: "scene.reload" }).history.dirty).toBe(false);
    expect(host.handle({ id: 1, type: "nope" }).error?.code).toBe(ErrorCodes.unknownRequest);
    expect(host.handle({ id: 1, type: "command.execute", command: "explode", args: {} }).error?.code).toBe(ErrorCodes.unknownCommand);
    expect(host.handle({ id: 1, type: "command.execute", command: "renameNode", args: { nodeId: "table", name: "" } }).error?.code).toBe(
      ErrorCodes.invalidArguments,
    );
    expect(host.handle("not-a-request").error?.code).toBe(ErrorCodes.invalidRequest);
  });
});
