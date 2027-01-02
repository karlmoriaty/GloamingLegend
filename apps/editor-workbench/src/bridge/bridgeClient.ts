// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { isHostEvent, isWorkbenchResponse, type HelloResult, type HostEvent, type WorkbenchRequestPayload, type WorkbenchResponse } from "./protocol";

export interface HostTransport {
  readonly kind: "webview2" | "demo";
  send(message: unknown): void;
  subscribe(handler: (message: unknown) => void): () => void;
}

export class BridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class WorkbenchClient {
  private readonly transport: HostTransport;
  private readonly timeoutMs: number;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly eventListeners = new Set<(event: HostEvent) => void>();
  private nextId = 1;
  private closed = false;
  private readonly unsubscribe: () => void;

  constructor(transport: HostTransport, timeoutMs = 15000) {
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.unsubscribe = transport.subscribe((message) => this.handleMessage(message));
  }

  onEvent(listener: (event: HostEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  request<T>(payload: WorkbenchRequestPayload, timeoutMs = this.timeoutMs): Promise<T> {
    if (this.closed) return Promise.reject(new BridgeError("GLW0001", "The bridge client is closed."));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError("GLW0002", `Host request '${payload.type}' timed out after ${timeoutMs} ms.`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      try {
        this.transport.send({ id, ...payload });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new BridgeError("GLW0003", error instanceof Error ? error.message : String(error)));
      }
    });
  }

  hello(): Promise<HelloResult> {
    return this.request<HelloResult>({ type: "workbench.hello", protocolVersion: 1 });
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe();
    this.eventListeners.clear();
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new BridgeError("GLW0001", "The bridge client was disposed."));
      this.pending.delete(id);
    }
  }

  private handleMessage(message: unknown): void {
    if (isHostEvent(message)) {
      for (const listener of this.eventListeners) listener(message);
      return;
    }
    if (!isWorkbenchResponse(message)) return;
    const response = message as WorkbenchResponse;
    const entry = this.pending.get(response.id);
    if (!entry) return;
    this.pending.delete(response.id);
    clearTimeout(entry.timer);
    if (response.ok) {
      entry.resolve(response.result);
    } else {
      entry.reject(new BridgeError(response.error?.code ?? "GLW0000", response.error?.message ?? "Host request failed."));
    }
  }
}

interface WebView2Host {
  postMessage(message: unknown): void;
  addEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
}

function readWebView2(): WebView2Host | null {
  const candidate = (globalThis as { chrome?: { webview?: WebView2Host } }).chrome?.webview;
  return candidate && typeof candidate.postMessage === "function" ? candidate : null;
}

export function createWebView2Transport(): HostTransport | null {
  const webview = readWebView2();
  if (!webview) return null;
  return {
    kind: "webview2",
    send: (message) => webview.postMessage(message),
    subscribe: (handler) => {
      const listener = (event: { data: unknown }) => handler(event.data);
      if (webview.addEventListener) {
        webview.addEventListener("message", listener);
        return () => webview.removeEventListener?.("message", listener);
      }
      const domListener = (event: MessageEvent) => handler(event.data);
      window.addEventListener("message", domListener);
      return () => window.removeEventListener("message", domListener);
    },
  };
}
