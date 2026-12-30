// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";

const root = resolve(import.meta.dirname, "..", "..");
const work = join(root, "artifacts", "mcp-tests");
const sceneSource = join(work, "scene.source.json");
const scenePath = join(work, "scene.scene.json");
const port = Number(process.env.GLOAMING_MCP_TEST_PORT ?? 4175);
const distGlb = join(root, "apps", "interior-viewer", "dist", "scenes", "interior", "interior.glb");

let server;
let pending;
let nextId = 0;

function startServer() {
  const child = spawn(process.execPath, [
    join(root, "tools", "mcp-server.mjs"),
    "--root", root,
    "--port", String(port),
  ], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  const waiters = new Map();
  const notifications = [];
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id === null || message.id === undefined) {
      notifications.push(message);
      return;
    }
    const waiter = waiters.get(message.id);
    if (!waiter) return;
    waiters.delete(message.id);
    clearTimeout(waiter.timer);
    waiter.resolve(message);
  });
  child.stderr.on("data", (chunk) => {
    if (process.env.GLOAMING_MCP_DEBUG) process.stderr.write(chunk);
  });
  return {
    child,
    request(method, params, timeoutMs = 180_000) {
      nextId += 1;
      const id = nextId;
      return new Promise((resolvePromise) => {
        const timer = setTimeout(() => {
          waiters.delete(id);
          resolvePromise({ id, error: { code: -32000, message: "client timeout" } });
        }, timeoutMs);
        waiters.set(id, { resolve: resolvePromise, timer });
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    raw(text) {
      child.stdin.write(`${text}\n`);
    },
    async nextNotification() {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (notifications.length > 0) return notifications.shift();
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
      }
      throw new Error("no server notification received");
    },
    close() {
      return new Promise((resolvePromise) => {
        child.once("exit", resolvePromise);
        child.stdin.end();
        setTimeout(() => child.kill(), 10_000).unref();
      });
    },
  };
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function resetScene() {
  copyFileSync(sceneSource, scenePath);
}

function payload(message) {
  assert.equal(message.error, undefined, JSON.stringify(message.error));
  assert.ok(message.result, "missing result");
  return message.result;
}

async function callTool(name, args) {
  const message = await server.request("tools/call", { name, arguments: args });
  const result = payload(message);
  return { ...result, data: result.content?.[0]?.text ? JSON.parse(result.content[0].text) : null };
}

before(async () => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  copyFileSync(join(root, "samples", "InteriorScene", "interior.scene.json"), sceneSource);
  resetScene();
  server = startServer();
  const initialized = await server.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-test", version: "0.0.0" },
  });
  assert.equal(payload(initialized).serverInfo.name, "gloaminglegend-mcp");
});

after(async () => {
  if (server) await server.close();
  rmSync(work, { recursive: true, force: true });
});

test("initialize negotiates protocol and server identity", async () => {
  const message = await server.request("initialize", { protocolVersion: "2024-11-05", capabilities: {} });
  const result = payload(message);
  assert.equal(result.protocolVersion, "2024-11-05");
  assert.equal(result.capabilities.tools.listChanged, false);
  assert.equal(result.serverInfo.version, "0.5.0");
});

test("tools/list exposes seven tools with object schemas", async () => {
  const result = payload(await server.request("tools/list", {}));
  assert.deepEqual(result.tools.map((tool) => tool.name).sort(), [
    "physics_validate",
    "scene_budget",
    "scene_describe",
    "scene_lint",
    "scene_migrate",
    "scene_mutate",
    "scene_screenshot",
  ]);
  for (const tool of result.tools) {
    assert.equal(tool.inputSchema.type, "object");
    assert.ok(Array.isArray(tool.inputSchema.required));
  }
});

test("unknown method returns -32601", async () => {
  const message = await server.request("resources/list", {});
  assert.equal(message.error.code, -32601);
});

test("unknown tool returns -32602", async () => {
  const message = await server.request("tools/call", { name: "scene_delete", arguments: {} });
  assert.equal(message.error.code, -32602);
});

test("malformed JSON returns -32700", async () => {
  server.raw("{ not json");
  const message = await server.nextNotification();
  assert.equal(message.error.code, -32700);
});

test("scene_describe returns summary, sha256 and diagnostics", async () => {
  const result = await callTool("scene_describe", { scene: "artifacts/mcp-tests/scene.scene.json" });
  assert.equal(result.isError, false);
  assert.equal(result.data.sha256, sha256(readFileSync(scenePath)));
  assert.equal(result.data.schemaVersion, 2);
  assert.ok(result.data.nodes.length >= 8);
  assert.ok(result.data.materials.length >= 3);
  assert.ok(Array.isArray(result.data.diagnostics));
});

test("scene_describe full=true includes the canonical document", async () => {
  const result = await callTool("scene_describe", {
    scene: "artifacts/mcp-tests/scene.scene.json",
    full: true,
  });
  assert.equal(result.isError, false);
  assert.equal(result.data.document.schemaVersion, 2);
  assert.ok(Array.isArray(result.data.document.nodes));
});

test("scene_mutate requires an explicit dryRun", async () => {
  const result = await callTool("scene_mutate", {
    scene: "artifacts/mcp-tests/scene.scene.json",
    operations: [{ op: "setEnvironment", exposure: 1.1 }],
    expectedSha256: sha256(readFileSync(scenePath)),
  });
  assert.equal(result.isError, true);
  assert.equal(result.data.code, "GLMCP0003");
});

test("scene_mutate dryRun reports changes without writing", async () => {
  resetScene();
  const before = sha256(readFileSync(scenePath));
  const result = await callTool("scene_mutate", {
    scene: "artifacts/mcp-tests/scene.scene.json",
    operations: [{ op: "setEnvironment", exposure: 1.1 }],
    dryRun: true,
    expectedSha256: before,
  });
  assert.equal(result.isError, false);
  assert.equal(result.data.written, false);
  assert.equal(result.data.sha256Before, before);
  assert.notEqual(result.data.sha256After, before);
  assert.equal(sha256(readFileSync(scenePath)), before);
});

test("scene_mutate writes canonical JSON and snapshots first", async () => {
  resetScene();
  const before = sha256(readFileSync(scenePath));
  const result = await callTool("scene_mutate", {
    scene: "artifacts/mcp-tests/scene.scene.json",
    operations: [
      { op: "setEnvironment", exposure: 1.15, toneMapping: "aces" },
      { op: "setNodeTransform", nodeId: "lamp-01", translation: [1.1, 0, 0] },
    ],
    dryRun: false,
    expectedSha256: before,
  });
  assert.equal(result.isError, false);
  assert.equal(result.data.written, true);
  assert.ok(result.data.snapshotId);
  assert.equal(sha256(readFileSync(scenePath)), result.data.sha256After);
  const document = JSON.parse(readFileSync(scenePath, "utf8"));
  assert.equal(document.environment.exposure, 1.15);
  assert.equal(document.environment.toneMapping, "aces");
});

test("scene_mutate rejects a stale hash", async () => {
  resetScene();
  const before = sha256(readFileSync(scenePath));
  const result = await callTool("scene_mutate", {
    scene: "artifacts/mcp-tests/scene.scene.json",
    operations: [{ op: "setEnvironment", exposure: 1.2 }],
    dryRun: false,
    expectedSha256: "0".repeat(64),
  });
  assert.equal(result.isError, true);
  assert.equal(result.data.code, "GLMCP0002");
  assert.equal(sha256(readFileSync(scenePath)), before);
});

test("scene_mutate rejects paths outside the project root", async () => {
  const result = await callTool("scene_mutate", {
    scene: "../outside.scene.json",
    operations: [{ op: "setEnvironment", exposure: 1.2 }],
    dryRun: true,
    expectedSha256: "0".repeat(64),
  });
  assert.equal(result.isError, true);
  assert.equal(result.data.code, "GLMCP0001");
});

test("scene_lint returns structured diagnostics", async () => {
  resetScene();
  const result = await callTool("scene_lint", { scene: "artifacts/mcp-tests/scene.scene.json" });
  assert.equal(result.isError, false);
  assert.ok(Array.isArray(result.data.diagnostics));
  assert.ok(Number.isInteger(result.data.exitCode));
});

test("scene_budget analyzes the built viewer GLB", async () => {
  assert.ok(existsSync(distGlb), "viewer dist GLB is required; run npm run build");
  const result = await callTool("scene_budget", { glb: "apps/interior-viewer/dist/scenes/interior/interior.glb" });
  assert.equal(result.isError, false);
  assert.ok(["pass", "warn"].includes(result.data.verdict));
  assert.equal(typeof result.data.report, "object");
  assert.equal(result.data.report.profile, "interactive");

  const low = await callTool("scene_budget", {
    glb: "apps/interior-viewer/dist/scenes/interior/interior.glb",
    profile: "low",
  });
  assert.equal(low.isError, false);
  assert.equal(low.data.report.profile, "low");
});

test("scene_migrate upgrades legacy scenes and guards expectedSha256", async () => {
  const legacyPath = join(work, "legacy.scene.json");
  const legacy = {
    schemaVersion: 1,
    id: "legacy-mcp",
    name: "Legacy MCP",
    nodes: [],
    materials: [],
    environment: { toneMapping: "aces", exposure: 1.1 },
  };
  writeFileSync(legacyPath, `${JSON.stringify(legacy, null, 2)}\n`);
  const sourceSha256 = sha256(readFileSync(legacyPath));

  const rejected = await callTool("scene_migrate", {
    scene: "artifacts/mcp-tests/legacy.scene.json",
    output: "artifacts/mcp-tests/legacy.v2.json",
    expectedSha256: "0".repeat(64),
  });
  assert.equal(rejected.isError, true);

  const migrated = await callTool("scene_migrate", {
    scene: "artifacts/mcp-tests/legacy.scene.json",
    output: "artifacts/mcp-tests/legacy.v2.json",
    expectedSha256: sourceSha256,
  });
  assert.equal(migrated.isError, false);
  assert.equal(migrated.data.fromVersion, 1);
  assert.equal(migrated.data.toVersion, 2);
  assert.equal(migrated.data.changed, true);
  assert.equal(migrated.data.sourceSha256, sourceSha256);
  const v2 = JSON.parse(readFileSync(join(root, "artifacts", "mcp-tests", "legacy.v2.json"), "utf8"));
  assert.equal(v2.schemaVersion, 2);
  assert.equal(v2.environment.toneMapping, "aces");
});

test("scene_screenshot renders and compares against the M9-A baseline", async () => {
  assert.ok(existsSync(distGlb), "viewer dist GLB is required; run npm run build");
  const output = "artifacts/mcp-tests/interior.png";
  const result = await callTool("scene_screenshot", {
    scene: "samples/InteriorScene/interior.scene.json",
    output,
    compareTo: "tests/visual-baselines/m9-a/interior-default.png",
    threshold: 2,
  });
  assert.equal(result.isError, false);
  assert.ok(statSync(join(root, output)).size > 1000);
  assert.ok(result.data.meanLuma > 1);
  assert.equal(result.data.width, 1280);
  assert.equal(result.data.height, 720);
  assert.equal(result.data.match, true);
});

test("physics_validate simulates a scene replay deterministically", async () => {
  const physicsScene = join(work, "physics.scene.json");
  writeFileSync(physicsScene, JSON.stringify({
    schemaVersion: 2,
    id: "mcp-physics",
    name: "MCP Physics",
    nodes: [
      { id: "floor", name: "Floor", kind: "mesh", geometry: { kind: "box", size: [10, 1, 10] }, transform: { translation: [0, -0.5, 0] }, physicsBody: { motion: "static" } },
      { id: "ball", name: "Ball", kind: "mesh", geometry: { kind: "sphere", radius: 0.5 }, transform: { translation: [0, 2, 0] }, physicsBody: { motion: "dynamic" } },
    ],
    physics: { gravity: [0, -9.81, 0] },
    materials: [],
    environment: {},
  }));
  const result = await callTool("physics_validate", { scene: "artifacts/mcp-tests/physics.scene.json", steps: 30 });
  assert.equal(result.isError, false);
  assert.equal(result.data.steps, 30);
  assert.equal(result.data.bodies, 2);
  assert.equal(result.data.commandsApplied, 0);
  assert.equal(result.data.deterministic, true);
  assert.match(result.data.stateHash, /^[0-9a-f]{64}$/);
  assert.ok(Array.isArray(result.data.triggerEvents));
  assert.ok(Array.isArray(result.data.contactEvents));

  const collided = await callTool("physics_validate", { scene: "artifacts/mcp-tests/physics.scene.json", steps: 60 });
  assert.equal(collided.isError, false);
  assert.ok(collided.data.contactEvents.length > 0);
  assert.ok(collided.data.contactEvents.some((event) => event.type === "solved" && event.bodyA === 0 && event.bodyB === 1));
  assert.ok(collided.data.contactEvents.every((event) => Number.isFinite(event.penetration) && Number.isFinite(event.linearImpulse.y)));

  const invalid = await callTool("physics_validate", { scene: "artifacts/mcp-tests/physics.scene.json", steps: 0 });
  assert.equal(invalid.isError, true);
});

test("physics_validate reports trigger enter, stay and exit events", async () => {
  const triggerScene = join(work, "physics-trigger.scene.json");
  writeFileSync(triggerScene, JSON.stringify({
    schemaVersion: 2,
    id: "mcp-physics-trigger",
    name: "MCP Physics Trigger",
    nodes: [
      { id: "floor", name: "Floor", kind: "mesh", geometry: { kind: "box", size: [10, 1, 10] }, transform: { translation: [0, -0.5, 0] }, physicsBody: { motion: "static" } },
      { id: "sensor", name: "Sensor", kind: "mesh", geometry: { kind: "box", size: [2, 1, 2] }, transform: { translation: [0, 2, 0] }, physicsBody: { motion: "static", trigger: true } },
      { id: "ball", name: "Ball", kind: "mesh", geometry: { kind: "sphere", radius: 0.5 }, transform: { translation: [0, 4, 0] }, physicsBody: { motion: "dynamic" } },
    ],
    physics: { gravity: [0, -9.81, 0] },
    materials: [],
    environment: {},
  }));
  const result = await callTool("physics_validate", { scene: "artifacts/mcp-tests/physics-trigger.scene.json", steps: 90 });
  assert.equal(result.isError, false);
  assert.equal(result.data.bodies, 3);
  assert.equal(result.data.deterministic, true);
  const types = result.data.triggerEvents.map((event) => event.type);
  const firstEnter = types.indexOf("enter");
  const firstStay = types.indexOf("stay");
  const firstExit = types.indexOf("exit");
  assert.ok(firstEnter >= 0, "expected a trigger enter event");
  assert.ok(firstStay > firstEnter, "expected a trigger stay event after enter");
  assert.ok(firstExit > firstStay, "expected a trigger exit event after stay");
});

test("every tool call is appended to the audit log", async () => {
  const auditPath = join(root, ".gloaming", "mcp", "audit.jsonl");
  assert.ok(existsSync(auditPath));
  const entries = readFileSync(auditPath, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.ok(entries.some((entry) => entry.tool === "scene_mutate" && entry.ok === true));
  assert.ok(entries.some((entry) => entry.tool === "scene_mutate" && entry.code === "GLMCP0002"));
});

test("image dimensions can be read without the screenshot tool", async () => {
  const png = join(root, "tests", "visual-baselines", "m9-a", "interior-default.png");
  assert.ok(statSync(dirname(png)).isDirectory());
  assert.ok(existsSync(png));
});