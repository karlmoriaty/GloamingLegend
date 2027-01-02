// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Measures live Jolt WASM step throughput for the Merry Christmas world and a synthetic box pile.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildChristmasPhysicsDescriptors } from "../apps/interior-viewer/src/xmasPhysicsScene.ts";
import { createPhysicsSession } from "../packages/runtime/src/physics-wasm.ts";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const readOption = (flag) => {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
  return value;
};
const readInteger = (flag, fallback, minimum) => {
  const raw = readOption(flag);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum) throw new Error(`${flag} requires an integer >= ${minimum}.`);
  return value;
};
const readNumber = (flag, fallback) => {
  const raw = readOption(flag);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} requires a positive number.`);
  return value;
};

let config;
try {
  for (let index = 0; index < args.length; index += 1) {
    if (!args[index].startsWith("--")) continue;
    if (!["--steps", "--warmup", "--repeats", "--bodies", "--budget-ms", "--output"].includes(args[index])) {
      throw new Error(`Unknown option '${args[index]}'.`);
    }
  }
  const outputRaw = readOption("--output");
  config = {
    steps: readInteger("--steps", 300, 1),
    warmup: readInteger("--warmup", 30, 0),
    repeats: readInteger("--repeats", 3, 1),
    stressBodies: readInteger("--bodies", 300, 1),
    budgetMs: readNumber("--budget-ms", 16.67),
    output: resolve(root, outputRaw ?? "artifacts/physics/bench.json"),
  };
  if (config.stressBodies > 1024) throw new Error("--bodies must be <= 1024.");
} catch (error) {
  console.error(`Physics bench failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

function buildStressBodies(count) {
  const bodies = [
    {
      shape: "plane",
      motion: "static",
      params: [],
      position: { x: 0, y: 0, z: 0 },
      friction: 0.6,
      restitution: 0.1,
    },
  ];
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  for (let index = 0; index < count; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const half = 0.16 + (index % 5) * 0.025;
    bodies.push({
      shape: index % 4 === 0 ? "sphere" : "box",
      motion: "dynamic",
      params: index % 4 === 0 ? [half] : [half, half * 0.8, half * 1.1],
      position: {
        x: Number((column - columns / 2) * 0.9),
        y: Number(0.5 + (index % 6) * 0.42),
        z: Number((row - columns / 2) * 0.9),
      },
      friction: 0.5,
      restitution: 0.15,
    });
  }
  return bodies;
}

const christmasBodies = buildChristmasPhysicsDescriptors().map((body) => ({
  shape: body.shape,
  motion: body.motion,
  params: body.params,
  position: body.position,
  rotation: body.rotation,
  friction: body.friction,
  restitution: body.restitution,
  linearDamping: body.linearDamping,
  angularDamping: body.angularDamping,
  collisionLayer: body.collisionLayer,
  trigger: body.trigger,
}));

const scenarios = [
  { id: "christmas-28", bodies: christmasBodies },
  { id: `stress-${config.stressBodies}`, bodies: buildStressBodies(config.stressBodies) },
];

function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

function round(value, digits) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

async function runOnce(bodies) {
  const session = await createPhysicsSession({
    fixedDeltaSeconds: 1 / 60,
    gravity: { x: 0, y: -9.81, z: 0 },
    bodies,
  });
  try {
    for (let step = 0; step < config.warmup; step += 1) session.step();
    const samples = [];
    let contactEvents = 0;
    let triggerEvents = 0;
    const started = performance.now();
    let previous = started;
    for (let step = 0; step < config.steps; step += 1) {
      const result = session.step();
      contactEvents += result.contactEvents.length;
      triggerEvents += result.triggerEvents.length;
      const now = performance.now();
      samples.push(now - previous);
      previous = now;
    }
    const totalMs = performance.now() - started;
    const sorted = [...samples].sort((left, right) => left - right);
    return {
      version: session.version,
      bodyCount: session.bodyCount,
      totalMs,
      msPerStep: totalMs / config.steps,
      stepsPerSecond: (config.steps / totalMs) * 1000,
      realtimeRatio: ((config.steps / totalMs) * 1000) / 60,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      p99Ms: percentile(sorted, 0.99),
      maxMs: sorted[sorted.length - 1] ?? 0,
      contactEvents,
      triggerEvents,
    };
  } finally {
    session.dispose();
  }
}

const report = {
  schemaVersion: 1,
  engine: "jolt-wasm",
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  config: {
    steps: config.steps,
    warmup: config.warmup,
    repeats: config.repeats,
    budgetMs: config.budgetMs,
  },
  scenarios: [],
  pass: true,
};
let engineVersion = 0;
for (const scenario of scenarios) {
  const runs = [];
  for (let repeat = 0; repeat < config.repeats; repeat += 1) {
    const run = await runOnce(scenario.bodies);
    engineVersion = run.version;
    runs.push(run);
  }
  const ordered = [...runs].sort((left, right) => left.msPerStep - right.msPerStep);
  const medianRun = ordered[Math.floor((ordered.length - 1) / 2)];
  const summary = {
    msPerStepMedian: round(medianRun.msPerStep, 4),
    msPerStepBest: round(ordered[0].msPerStep, 4),
    stepsPerSecondMedian: round(medianRun.stepsPerSecond, 1),
    realtimeRatioMedian: round(medianRun.realtimeRatio, 1),
    p50MsMedian: round(medianRun.p50Ms, 4),
    p95MsMedian: round(medianRun.p95Ms, 4),
    p99MsMedian: round(medianRun.p99Ms, 4),
    maxMsWorst: round(Math.max(...runs.map((run) => run.maxMs)), 4),
    pass: medianRun.msPerStep <= config.budgetMs,
  };
  report.pass = report.pass && summary.pass;
  report.scenarios.push({
    id: scenario.id,
    bodyCount: scenario.bodies.length,
    steps: config.steps,
    runs: runs.map((run) => ({
      totalMs: round(run.totalMs, 3),
      msPerStep: round(run.msPerStep, 4),
      stepsPerSecond: round(run.stepsPerSecond, 1),
      realtimeRatio: round(run.realtimeRatio, 1),
      p50Ms: round(run.p50Ms, 4),
      p95Ms: round(run.p95Ms, 4),
      p99Ms: round(run.p99Ms, 4),
      maxMs: round(run.maxMs, 4),
      contactEvents: run.contactEvents,
      triggerEvents: run.triggerEvents,
    })),
    summary,
  });
}
report.engineVersion = engineVersion;

mkdirSync(dirname(config.output), { recursive: true });
writeFileSync(config.output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
if (!report.pass) {
  console.error(`Physics bench failed: median ms/step exceeded ${config.budgetMs} ms budget.`);
  process.exit(1);
}
