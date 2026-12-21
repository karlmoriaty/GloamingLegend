// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { BridgeError, WorkbenchClient, type HostTransport } from "../src/bridge/bridgeClient";
import {
  ErrorCodes,
  VIEWER_SOURCE,
  isHostEvent,
  isViewerMessage,
  isWorkbenchResponse,
  viewerCommand,
  WORKBENCH_PROTOCOL_VERSION,
} from "../src/bridge/protocol";

type Handler = (message: Record<string, unknown>) => unknown;

function createFakeTransport(handler: Handler): HostTransport {
  const listeners = new Set<(message: unknown) => void>();
  return {
    kind: "demo",
    send: (message) => {
      const response = handler(message as Record<string, unknown>);
      if (response === undefined) return;
      queueMicrotask(() => {
        for (const listener of listeners) listener(response);
      });
    },
    subscribe: (handlerMessage) => {
      listeners.add(handlerMessage);
      return () => listeners.delete(handlerMessage);
    },
  };
}

describe("workbench protocol guards", () => {
  it("recognizes viewer messages by source and type", () => {
    expect(isViewerMessage({ source: VIEWER_SOURCE, type: "viewer-ready" })).toBe(true);
    expect(isViewerMessage({ source: "something-else", type: "viewer-ready" })).toBe(false);
    expect(isViewerMessage({ source: VIEWER_SOURCE })).toBe(false);
    expect(isViewerMessage(null)).toBe(false);
    expect(isViewerMessage("text")).toBe(false);
  });

  it("builds viewer commands with the workbench source", () => {
    expect(viewerCommand("set-gizmo-mode", { mode: "translate" })).toEqual({
      source: "gloaming-workbench",
      command: "set-gizmo-mode",
      mode: "translate",
    });
  });

  it("recognizes host responses", () => {
    expect(isWorkbenchResponse({ id: 1, ok: true, result: {} })).toBe(true);
    expect(isWorkbenchResponse({ id: "1", ok: true })).toBe(false);
    expect(isWorkbenchResponse({ id: 1 })).toBe(false);
    expect(isWorkbenchResponse(undefined)).toBe(false);
  });

  it("keeps the protocol version constant", () => {
    expect(WORKBENCH_PROTOCOL_VERSION).toBe(1);
  });

  it("recognizes host push events", () => {
    expect(isHostEvent({ type: "event", event: "scene.loaded" })).toBe(true);
    expect(isHostEvent({ type: "event" })).toBe(false);
    expect(isHostEvent({ id: 1, ok: true })).toBe(false);
    expect(isHostEvent(null)).toBe(false);
  });
});

describe("WorkbenchClient", () => {
  it("sends requests with incrementing ids and resolves matching results", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const transport = createFakeTransport((message) => {
      sent.push(message);
      return { id: message.id, ok: true, result: { echoed: message.type } };
    });
    const client = new WorkbenchClient(transport);
    const first = await client.request<{ echoed: string }>({ type: "workbench.hello", protocolVersion: 1 });
    const second = await client.request<{ echoed: string }>({ type: "scene.snapshot" });
    expect(first.echoed).toBe("workbench.hello");
    expect(second.echoed).toBe("scene.snapshot");
    expect(sent.map((item) => item.id)).toEqual([1, 2]);
    client.dispose();
  });

  it("rejects with BridgeError when the host returns ok=false", async () => {
    const transport = createFakeTransport((message) => ({
      id: message.id,
      ok: false,
      error: { code: ErrorCodes.notFound, message: "节点不存在" },
    }));
    const client = new WorkbenchClient(transport);
    await expect(client.request({ type: "scene.select", nodeId: "missing" })).rejects.toMatchObject({
      name: "BridgeError",
      code: ErrorCodes.notFound,
      message: "节点不存在",
    });
    client.dispose();
  });

  it("ignores malformed and unrelated messages", async () => {
    const listeners = new Set<(message: unknown) => void>();
    const transport: HostTransport = {
      kind: "demo",
      send: (message) => {
        const id = (message as { id: number }).id;
        queueMicrotask(() => {
          const noise: unknown[] = [null, "garbage", { foo: 1 }, { id: 999, ok: true, result: "stale" }, { id, ok: true, result: "fresh" }];
          for (const item of noise) {
            for (const listener of listeners) listener(item);
          }
        });
      },
      subscribe: (handler) => {
        listeners.add(handler);
        return () => listeners.delete(handler);
      },
    };
    const client = new WorkbenchClient(transport);
    await expect(client.request({ type: "scene.snapshot" })).resolves.toBe("fresh");
    client.dispose();
  });

  it("delivers host events to listeners without resolving pending requests", async () => {
    const listeners = new Set<(message: unknown) => void>();
    const transport: HostTransport = {
      kind: "demo",
      send: (message) => {
        const id = (message as { id: number }).id;
        queueMicrotask(() => {
          for (const listener of listeners) listener({ type: "event", event: "scene.loaded" });
          for (const listener of listeners) listener({ id, ok: true, result: "done" });
        });
      },
      subscribe: (handler) => {
        listeners.add(handler);
        return () => listeners.delete(handler);
      },
    };
    const client = new WorkbenchClient(transport);
    const events: string[] = [];
    const stop = client.onEvent((event) => events.push(event.event));
    await expect(client.request({ type: "scene.snapshot" })).resolves.toBe("done");
    expect(events).toEqual(["scene.loaded"]);
    stop();
    client.dispose();
  });

  it("times out when the host never answers", async () => {
    const transport = createFakeTransport(() => undefined);
    const client = new WorkbenchClient(transport, 15);
    await expect(client.request({ type: "scene.snapshot" })).rejects.toMatchObject({ code: "GLW0002" });
    client.dispose();
  });

  it("rejects pending requests when disposed", async () => {
    const transport = createFakeTransport(() => undefined);
    const client = new WorkbenchClient(transport, 5000);
    const pending = client.request({ type: "scene.snapshot" });
    client.dispose();
    await expect(pending).rejects.toBeInstanceOf(BridgeError);
    await expect(client.request({ type: "scene.snapshot" })).rejects.toMatchObject({ code: "GLW0001" });
  });
});
