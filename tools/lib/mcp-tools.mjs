// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { captureScene } from "./capture.mjs";
import { compareScreenshots, decodePng } from "./png-compare.mjs";
import { startPreview } from "./preview.mjs";

const CLI_TIMEOUT_MS = 180_000;
const LINT_CODES = new Set(["GLMCP0001", "GLMCP0002", "GLMCP0003", "GLMCP0004", "GLMCP0005"]);
const TOOL_SCHEMA_MUTATE = {
  type: "object",
  properties: {
    op: {
      type: "string",
      enum: ["setNodeTransform", "setLight", "setMaterial", "setEnvironment"],
    },
    nodeId: { type: "string" },
    materialId: { type: "string" },
    translation: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
    rotation: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
    scale: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
    color: { type: "array", items: { type: "number" } },
    intensity: { type: "number" },
    range: { type: "number" },
    innerConeAngle: { type: "number" },
    outerConeAngle: { type: "number" },
    baseColor: { type: "array", items: { type: "number" } },
    metallic: { type: "number" },
    roughness: { type: "number" },
    emissive: { type: "array", items: { type: "number" } },
    doubleSided: { type: "boolean" },
    alphaMode: { type: "string", enum: ["opaque", "mask", "blend"] },
    alphaCutoff: { type: "number" },
    backgroundColor: { type: "array", items: { type: "number" } },
    ambientColor: { type: "array", items: { type: "number" } },
    ambientIntensity: { type: "number" },
    toneMapping: { type: "string", enum: ["linear", "aces", "agx", "reinhard"] },
    exposure: { type: "number" },
    preset: { type: "string" },
  },
  required: ["op"],
};

export const TOOLS = [
  {
    name: "scene_describe",
    description:
      "Describe a scene: schema version, nodes, materials, environment, SHA-256 and diagnostics.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        full: { type: "boolean", description: "Include the full canonical document." },
      },
      required: ["scene"],
      additionalProperties: false,
    },
  },
  {
    name: "scene_mutate",
    description:
      "Apply operations and write canonical JSON. dryRun and expectedSha256 are mandatory.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        operations: { type: "array", items: TOOL_SCHEMA_MUTATE, minItems: 1, maxItems: 32 },
        dryRun: { type: "boolean", description: "Compute changes without writing." },
        expectedSha256: { type: "string", description: "SHA-256 of the scene before editing." },
      },
      required: ["scene", "operations", "dryRun", "expectedSha256"],
      additionalProperties: false,
    },
  },
  {
    name: "scene_lint",
    description: "Run scene lint rules (GL9001-GL9005) and return structured diagnostics.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        budget: { type: "string", description: "Optional built GLB for budget lint." },
      },
      required: ["scene"],
      additionalProperties: false,
    },
  },
  {
    name: "scene_screenshot",
    description:
      "Build or light a scene, render a 1280x720 WebGL2 screenshot, optionally compare a baseline.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        glb: { type: "string", description: "Built GLB path; mutually exclusive with scene." },
        preset: {
          type: "string",
          enum: ["default", "studio", "sunset", "night"],
          description: "Lighting preset; only valid with scene.",
        },
        output: { type: "string", description: "Output PNG path relative to the project root." },
        compareTo: { type: "string", description: "Optional baseline PNG path." },
        threshold: { type: "number", description: "Optional diff threshold percent.", default: 2 },
      },
      required: ["output"],
      additionalProperties: false,
    },
  },
  {
    name: "scene_budget",
    description: "Analyze a built GLB against draw-call, triangle and texture budgets.",
    inputSchema: {
      type: "object",
      properties: {
        glb: { type: "string", description: "Built GLB path relative to the project root." },
        maxDrawCalls: { type: "integer", minimum: 0 },
        maxTriangles: { type: "integer", minimum: 0 },
        maxTextureMib: { type: "number", minimum: 0 },
        maxFirstFrameMs: { type: "number", minimum: 0 },
        profile: { type: "string", enum: ["interactive", "low", "cinematic"] },
      },
      required: ["glb"],
      additionalProperties: false,
    },
  },
  {
    name: "scene_migrate",
    description:
      "Migrate a legacy scene document to the current schema version in canonical JSON. expectedSha256 is mandatory.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        output: { type: "string", description: "Optional output path relative to the project root." },
        inPlace: { type: "boolean", description: "Rewrite the scene in place and keep a .bak backup." },
        expectedSha256: { type: "string", description: "SHA-256 of the scene before migrating." },
      },
      required: ["scene", "expectedSha256"],
      additionalProperties: false,
    },
  },
  {
    name: "physics_validate",
    description:
      "Map a scene's physics bodies and joints to a deterministic Jolt replay, simulate it twice and return steps, body count, commands, state hash, trigger events and contact events.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene path relative to the project root." },
        steps: { type: "integer", minimum: 1, maximum: 100000, default: 60, description: "Fixed steps to simulate." },
      },
      required: ["scene"],
      additionalProperties: false,
    },
  },
];

export class McpError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.code = LINT_CODES.has(code) ? code : "GLMCP0005";
    this.details = details;
  }
}

export function createContext(options = {}) {
  const root = resolve(options.root ?? process.cwd());
  return {
    root,
    cli: options.cli ?? null,
    port: Number(options.port ?? 4174),
    viewerScene: resolve(root, options.viewerScene ?? "apps/interior-viewer/dist/scenes/interior/interior.glb"),
    cliPath: null,
    preview: null,
    browser: null,
  };
}

export async function closeContext(context) {
  if (context.preview) {
    try {
      context.preview.stop();
    } catch {
      // preview may already be stopped
    }
    context.preview = null;
  }
  if (context.browser) {
    try {
      await Promise.race([context.browser.close(), delay(3000)]);
    } catch {
      // browser may already be closed
    }
    context.browser = null;
  }
}

export async function callTool(context, name, args) {
  const started = Date.now();
  let result;
  try {
    result = await dispatch(context, name, args);
  } catch (error) {
    const failure = error instanceof McpError
      ? error
      : new McpError("GLMCP0005", error instanceof Error ? error.message : String(error));
    appendAudit(context, { tool: name, args, ok: false, code: failure.code, durationMs: Date.now() - started });
    throw failure;
  }
  appendAudit(context, {
    tool: name,
    args,
    ok: true,
    durationMs: Date.now() - started,
    ...pickAudit(result),
  });
  return result;
}

async function dispatch(context, name, args) {
  switch (name) {
    case "scene_describe":
      return sceneDescribe(context, args);
    case "scene_mutate":
      return sceneMutate(context, args);
    case "scene_lint":
      return sceneLint(context, args);
    case "scene_screenshot":
      return sceneScreenshot(context, args);
    case "scene_budget":
      return sceneBudget(context, args);
    case "scene_migrate":
      return sceneMigrate(context, args);
    case "physics_validate":
      return scenePhysicsValidate(context, args);
    default:
      throw new McpError("GLMCP0004", `unknown tool '${name}'.`);
  }
}

async function sceneDescribe(context, args) {
  const scene = resolveInput(context, args?.scene, "scene");
  ensureFile(scene, "scene");
  const sha256 = sha256File(scene);
  const temporary = temporaryPath(context, "describe", ".json");
  try {
    await runCli(context, ["inspect", scene, "--output", temporary]);
    const document = JSON.parse(readFileSync(temporary, "utf8"));
    const diagnostics = await readDiagnostics(context, scene);
    const result = {
      scene: relativePath(context, scene),
      sha256,
      schemaVersion: document.schemaVersion,
      id: document.id,
      name: document.name,
      nodes: document.nodes.map((node) => ({
        id: node.id,
        name: node.name,
        kind: node.kind,
        parentId: node.parentId ?? null,
      })),
      materials: document.materials.map((material) => ({ id: material.id, name: material.name })),
      environment: document.environment,
      diagnostics,
    };
    if (args?.full === true) result.document = document;
    return result;
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function sceneMutate(context, args) {
  const scene = resolveInput(context, args?.scene, "scene");
  ensureFile(scene, "scene");
  if (typeof args?.dryRun !== "boolean") {
    throw new McpError("GLMCP0003", "dryRun must be provided as a boolean.");
  }
  if (!Array.isArray(args.operations) || args.operations.length === 0) {
    throw new McpError("GLMCP0004", "operations must be a non-empty array.");
  }
  const expected = typeof args.expectedSha256 === "string" ? args.expectedSha256.trim() : "";
  if (!/^[0-9a-f]{64}$/i.test(expected)) {
    throw new McpError("GLMCP0002", "expectedSha256 must be a 64-character SHA-256 hex string.");
  }
  const temporary = temporaryPath(context, "operations", ".json");
  try {
    writeFileSync(temporary, JSON.stringify(args.operations));
    const { code, stdout, stderr } = await runCli(
      context,
      [
        "edit",
        scene,
        "--ops",
        temporary,
        "--expected-sha256",
        expected,
        "--json",
        "--snapshot-dir",
        join(context.root, ".gloaming", "snapshots"),
        ...(args.dryRun ? ["--dry-run"] : []),
      ],
      { allowNonZero: true },
    );
    if (code !== 0) throw cliError(code, stdout, stderr);
    const payload = JSON.parse(stdout);
    return { ...payload, scene: relativePath(context, scene) };
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function sceneLint(context, args) {
  const scene = resolveInput(context, args?.scene, "scene");
  ensureFile(scene, "scene");
  const command = ["lint", scene, "--json"];
  if (args?.budget !== undefined) {
    const budget = resolveInput(context, args.budget, "budget");
    ensureFile(budget, "budget");
    command.push("--budget", budget);
  }
  const { code, stdout, stderr } = await runCli(context, command, { allowNonZero: true });
  if (code > 3) throw cliError(code, stdout, stderr);
  return { scene: relativePath(context, scene), exitCode: code, diagnostics: JSON.parse(stdout) };
}

async function sceneScreenshot(context, args) {
  if (args?.scene !== undefined && args?.glb !== undefined) {
    throw new McpError("GLMCP0004", "scene and glb are mutually exclusive.");
  }
  const preset = args?.preset ?? "default";
  if (!["default", "studio", "sunset", "night"].includes(preset)) {
    throw new McpError("GLMCP0004", "preset must be default, studio, sunset or night.");
  }
  if (args?.glb !== undefined && preset !== "default") {
    throw new McpError("GLMCP0004", "preset is only valid with scene input.");
  }
  const output = resolveInput(context, args?.output, "output");
  if (!output.toLowerCase().endsWith(".png")) {
    throw new McpError("GLMCP0004", "output must use the .png extension.");
  }
  const temporary = temporaryPath(context, "screenshot", ".glb");
  let glb;
  try {
    if (args?.glb !== undefined) {
      glb = resolveInput(context, args.glb, "glb");
      ensureFile(glb, "glb");
    } else {
      const scene = resolveInput(context, args?.scene, "scene");
      ensureFile(scene, "scene");
      const command = preset === "default"
        ? ["build", scene, "--output", temporary]
        : ["lighting", "preset", scene, "--preset", preset, "--output", temporary];
      await runCli(context, command);
      glb = temporary;
    }
    const capture = await capturePng(context, glb);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, capture.png);
    const image = decodePng(capture.png);
    const meanLuma = meanLumaOf(image);
    if (meanLuma <= 1) throw new McpError("GLMCP0005", "screenshot appears blank or black.");
    const result = {
      png: relativePath(context, output),
      width: image.width,
      height: image.height,
      meanLuma: Number(meanLuma.toFixed(3)),
      sha256: sha256Buffer(capture.png),
    };
    if (args?.compareTo !== undefined) {
      const baselinePath = resolveInput(context, args.compareTo, "compareTo");
      ensureFile(baselinePath, "compareTo");
      const diff = compareScreenshots(decodePng(readFileSync(baselinePath)), image);
      const threshold = Number(args.threshold ?? 2);
      if (!Number.isFinite(threshold) || threshold < 0) {
        throw new McpError("GLMCP0004", "threshold must be a non-negative number.");
      }
      result.diffPercent = diff.meanPercent;
      result.thresholdPercent = threshold;
      result.match = diff.meanPercent <= threshold;
    }
    return result;
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function sceneBudget(context, args) {
  const glb = resolveInput(context, args?.glb, "glb");
  ensureFile(glb, "glb");
  const temporary = temporaryPath(context, "budget", ".json");
  try {
    const command = ["budget", glb, "--output", temporary];
    if (args?.profile !== undefined) {
      if (!["interactive", "low", "cinematic"].includes(args.profile)) {
        throw new McpError("GLMCP0004", "profile must be interactive, low or cinematic.");
      }
      command.push("--profile", args.profile);
    }
    for (const [key, option] of [
      ["maxDrawCalls", "--max-draw-calls"],
      ["maxTriangles", "--max-triangles"],
      ["maxTextureMib", "--max-texture-mib"],
      ["maxFirstFrameMs", "--max-first-frame-ms"],
    ]) {
      if (args?.[key] !== undefined) {
        if (typeof args[key] !== "number" || !Number.isFinite(args[key]) || args[key] < 0) {
          throw new McpError("GLMCP0004", `${key} must be a non-negative number.`);
        }
        command.push(option, String(args[key]));
      }
    }
    const { code, stdout, stderr } = await runCli(context, command, { allowNonZero: true });
    if (code !== 0 && code !== 3) throw cliError(code, stdout, stderr);
    const report = JSON.parse(readFileSync(temporary, "utf8"));
    return {
      glb: relativePath(context, glb),
      verdict: code === 3 ? "warn" : "pass",
      exitCode: code,
      report,
    };
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function sceneMigrate(context, args) {
  const scene = resolveInput(context, args?.scene, "scene");
  ensureFile(scene, "scene");
  const sourceSha256 = sha256File(scene);
  if (typeof args?.expectedSha256 !== "string" || args.expectedSha256.toLowerCase() !== sourceSha256) {
    throw new McpError("GLMCP0004", "expectedSha256 does not match the current scene SHA-256.");
  }
  const inPlace = args?.inPlace === true;
  if (inPlace && args?.output !== undefined) {
    throw new McpError("GLMCP0004", "inPlace and output are mutually exclusive.");
  }
  const output = inPlace
    ? scene
    : args?.output !== undefined
      ? resolveInput(context, args.output, "output")
      : resolve(dirname(scene), `${relativePath(context, scene).slice(relativePath(context, scene).lastIndexOf("/") + 1).replace(/\.json$/i, "")}.migrated.json`);
  const command = ["migrate", scene, "--json"];
  if (inPlace) command.push("--in-place", "--force-backup");
  else command.push("--output", output, "--force");
  const { code, stdout, stderr } = await runCli(context, command, { allowNonZero: true });
  if (code !== 0) {
    throw new McpError("GLMCP0005", stdout.trim() || stderr.trim() || `gloaming migrate exited with code ${code}.`);
  }
  const result = JSON.parse(stdout.trim());
  return {
    scene: relativePath(context, scene),
    sourceSha256,
    output: relativePath(context, result.output ?? output),
    backup: result.backup ? relativePath(context, result.backup) : null,
    fromVersion: result.fromVersion,
    toVersion: result.toVersion,
    changed: result.changed,
  };
}

async function capturePng(context, glb) {
  ensureFile(context.viewerScene, "viewer scene");
  if (!context.browser) {
    context.browser = await chromium.launch({
      headless: true,
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
  }
  if (!context.preview) {
    context.preview = await startPreview({ root: context.root, port: context.port });
  }
  return { png: await captureScene(context.browser, context.preview.url, context.viewerScene, glb, {
    backupSuffix: ".mcp.bak",
  }) };
}

async function readDiagnostics(context, scene) {
  try {
    const { stdout } = await runCli(context, ["validate", scene, "--format", "json"], { allowNonZero: true });
    return JSON.parse(stdout || "[]");
  } catch {
    return [];
  }
}

async function scenePhysicsValidate(context, args) {
  const scene = resolveInput(context, args?.scene, "scene");
  ensureFile(scene, "scene");
  const steps = args?.steps ?? 60;
  if (!Number.isInteger(steps) || steps < 1 || steps > 100000) {
    throw new McpError("GLMCP0003", "steps must be an integer within 1..100000.");
  }
  const temporary = temporaryPath(context, "physics-replay", ".json");
  try {
    await runCli(context, ["physics", "scene", scene, "--emit-replay", temporary, "--steps", String(steps), "--json"]);
    const { stdout } = await runCli(context, ["physics", "simulate", temporary, "--json"]);
    const simulation = JSON.parse(stdout);
    return {
      scene: relativePath(context, scene),
      sha256: sha256File(scene),
      steps: simulation.steps,
      bodies: Array.isArray(simulation.bodies) ? simulation.bodies.length : 0,
      commandsApplied: simulation.commandsApplied,
      deterministic: simulation.deterministic,
      stateHash: simulation.stateHash,
      triggerEvents: Array.isArray(simulation.triggerEvents) ? simulation.triggerEvents : [],
      contactEvents: Array.isArray(simulation.contactEvents) ? simulation.contactEvents : [],
    };
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function runCli(context, args, options = {}) {
  const cli = resolveCli(context);
  return await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("dotnet", ["exec", cli, ...args], { cwd: context.root, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new McpError("GLMCP0005", `gloaming ${args[0]} timed out after ${CLI_TIMEOUT_MS / 1000}s.`));
    }, CLI_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      rejectPromise(new McpError("GLMCP0005", `cannot start dotnet: ${error.message}`));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (options.allowNonZero || code === 0) {
        resolvePromise({ code, stdout, stderr });
      } else {
        rejectPromise(cliError(code, stdout, stderr));
      }
    });
  });
}

function cliError(code, stdout, stderr) {
  const text = `${stdout}\n${stderr}`.trim();
  const match = /GLMCP\d{4}/.exec(text);
  return new McpError(match ? match[0] : "GLMCP0005", text || `gloaming exited with code ${code}.`);
}

function resolveCli(context) {
  if (context.cliPath) return context.cliPath;
  const candidates = [
    context.cli,
    "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll",
    "src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll",
  ].filter((item) => typeof item === "string");
  for (const candidate of candidates) {
    const full = resolve(context.root, candidate);
    if (existsSync(full)) {
      context.cliPath = full;
      return full;
    }
  }
  throw new McpError("GLMCP0005", "gloaming CLI was not found. Run dotnet build -c Release first.");
}

function resolveInput(context, value, field) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new McpError("GLMCP0004", `${field} must be a non-empty string.`);
  }
  const candidate = isAbsolute(value) ? resolve(value) : resolve(context.root, value);
  const root = context.root.toLowerCase();
  const lower = candidate.toLowerCase();
  if (lower !== root && !lower.startsWith(root + sep)) {
    throw new McpError("GLMCP0001", `${field} must stay inside the project root.`);
  }
  return candidate;
}

function ensureFile(path, field) {
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new McpError("GLMCP0001", `${field} file '${path}' does not exist.`);
  }
}

function temporaryPath(context, name, extension) {
  const directory = join(context.root, ".gloaming", "tmp");
  mkdirSync(directory, { recursive: true });
  return join(directory, `${name}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}${extension}`);
}

function relativePath(context, path) {
  const value = relative(context.root, path);
  return value.split(sep).join("/");
}

function sha256File(path) {
  return sha256Buffer(readFileSync(path));
}

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function meanLumaOf(image) {
  const { width, height, channels, data } = image;
  let sum = 0;
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * channels;
    sum += (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
  }
  return sum / (width * height);
}

function pickAudit(result) {
  if (!result || typeof result !== "object") return {};
  return {
    sha256Before: result.sha256Before,
    sha256After: result.sha256After,
    snapshotId: result.snapshotId,
    written: result.written,
  };
}

function appendAudit(context, entry) {
  const directory = join(context.root, ".gloaming", "mcp");
  try {
    mkdirSync(directory, { recursive: true });
    appendFileSync(join(directory, "audit.jsonl"), `${JSON.stringify({
      at: new Date().toISOString(),
      pid: process.pid,
      ...entry,
      args: summarize(entry.args),
    })}\n`);
  } catch (error) {
    throw new McpError("GLMCP0005", `audit write failed: ${error instanceof Error ? error.message : error}`);
  }
}

function summarize(value) {
  const text = JSON.stringify(value ?? null);
  return text.length > 800 ? `${text.slice(0, 800)}...` : text;
}