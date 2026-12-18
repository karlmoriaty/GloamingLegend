// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { createInterface } from "node:readline";
import { McpError, TOOLS, callTool, closeContext, createContext } from "./lib/mcp-tools.mjs";

const PROTOCOL_VERSION = "2025-06-18";
const SUPPORTED_VERSIONS = new Set([PROTOCOL_VERSION, "2025-03-26", "2024-11-05"]);
const SERVER_INFO = { name: "gloaminglegend-mcp", version: "0.5.0" };
const INSTRUCTIONS =
  "GloamingLegend scene tools. Describe before mutating, pass the exact expectedSha256, " +
  "and use dryRun=true to preview changes. Screenshots require a built viewer (npm run build).";

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function parseOptions(argv) {
  const options = {};
  for (let index = 2; index < argv.length; index += 1) {
    const key = argv[index];
    const value = argv[index + 1];
    switch (key) {
      case "--root": options.root = value; index += 1; break;
      case "--cli": options.cli = value; index += 1; break;
      case "--port": options.port = Number(value); index += 1; break;
      case "--viewer-scene": options.viewerScene = value; index += 1; break;
      case "--help": case "-h":
        process.stderr.write(
          "Usage: node tools/mcp-server.mjs [--root <dir>] [--cli <gloaming.dll>] " +
            "[--port 4174] [--viewer-scene <glb>]\n",
        );
        process.exit(0);
        break;
      default:
        process.stderr.write(`[gloaming-mcp] unknown option '${key}'\n`);
        process.exit(2);
    }
  }
  return options;
}

const context = createContext(parseOptions(process.argv));
let shuttingDown = false;

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  await closeContext(context);
  process.exit(code);
}

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function sendError(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handleRequest(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: SUPPORTED_VERSIONS.has(params?.protocolVersion)
          ? params.protocolVersion
          : PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call":
      return await handleToolCall(params);
    default:
      throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

async function handleToolCall(params) {
  const name = params?.name;
  if (typeof name !== "string" || name.length === 0) {
    throw new RpcError(-32602, "tools/call requires a tool name.");
  }
  if (!TOOLS.some((tool) => tool.name === name)) {
    throw new RpcError(-32602, `Unknown tool '${name}'.`);
  }
  const args = params?.arguments ?? {};
  try {
    const result = await callTool(context, name, args);
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: false };
  } catch (error) {
    if (error instanceof McpError) {
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            code: error.code,
            message: error.message,
            details: error.details ?? null,
          }),
        }],
        isError: true,
      };
    }
    throw error;
  }
}

async function handleLine(line) {
  const text = line.trim();
  if (text.length === 0) return;
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    sendError(null, -32700, "Parse error");
    return;
  }
  if (Array.isArray(message) || typeof message !== "object" || message === null
      || typeof message.method !== "string") {
    if (message && Object.hasOwn(message, "id")) sendError(message.id, -32600, "Invalid request");
    return;
  }
  const { id, method, params } = message;
  if (id === undefined) return;
  try {
    const result = await handleRequest(method, params);
    send({ jsonrpc: "2.0", id, result });
  } catch (error) {
    if (error instanceof RpcError) {
      sendError(id, error.code, error.message);
      return;
    }
    const detail = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[gloaming-mcp] ${method} failed: ${detail}\n`);
    sendError(id, -32603, `Internal error: ${detail}`);
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue = Promise.resolve();
lines.on("line", (line) => {
  queue = queue.then(() => handleLine(line)).catch((error) => {
    process.stderr.write(`[gloaming-mcp] unhandled: ${error instanceof Error ? error.stack : error}\n`);
  });
});
lines.on("close", () => {
  queue.finally(() => shutdown(0));
});
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("uncaughtException", (error) => {
  process.stderr.write(`[gloaming-mcp] fatal: ${error instanceof Error ? error.stack : error}\n`);
  process.exit(1);
});
process.stderr.write(
  `[gloaming-mcp] listening on stdio (root: ${context.root}, port: ${context.port})\n`,
);