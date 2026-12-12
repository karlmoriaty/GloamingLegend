// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { execFileSync, spawn } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

export function isPortInUse(port) {
  return new Promise((resolveProbe) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      resolveProbe(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolveProbe(true);
    });
    socket.once("error", () => resolveProbe(false));
  });
}

async function waitUntilReady(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // preview is still starting
    }
    await delay(100);
  }
  throw new Error(`Vite preview did not start at ${url} within ${timeoutMs / 1000} seconds.`);
}

/**
 * Start a vite preview server for the interior viewer on a fixed port.
 * A stale server on the same port would silently serve an old dist, so refuse to start.
 */
export async function startPreview({ root, port = 4173, readyTimeoutMs = 15_000 }) {
  if (await isPortInUse(port)) {
    throw new Error(`Port ${port} is already in use. Stop the stale preview server before running this check.`);
  }
  const server = spawn(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["--prefix", "apps/interior-viewer", "run", "preview", "--", "--host", "127.0.0.1", "--port", String(port)],
    { cwd: root, stdio: "ignore", shell: process.platform === "win32" },
  );
  const url = `http://127.0.0.1:${port}`;
  try {
    await waitUntilReady(url, readyTimeoutMs);
  } catch (error) {
    stopPreview(server);
    throw error;
  }
  return { server, url, stop: () => stopPreview(server) };
}

function stopPreview(server) {
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(server.pid)], { stdio: "ignore" });
    } else {
      server.kill("SIGKILL");
    }
  } catch {
    // Preview may already have exited.
  }
}