#!/usr/bin/env node
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Captures promo footage (PNG frame sequence and optional WebM clip) from the interior viewer via Playwright.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { startPreview } from "./lib/preview.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  const value = index >= 0 ? args[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
};

const demo = opt("demo", "interior");
if (!["interior", "christmas"].includes(demo)) {
  throw new Error(`--demo must be 'interior' or 'christmas' (got '${demo}').`);
}
const physics = flag("physics");
const pie = flag("pie");
const resolution = opt("resolution", "native");
if (!["native", "720p", "1080p", "1440p"].includes(resolution)) {
  throw new Error(`--resolution must be native, 720p, 1080p or 1440p (got '${resolution}').`);
}
const frames = Number(opt("frames", "12"));
if (!Number.isInteger(frames) || frames < 2 || frames > 24) {
  throw new Error("--frames must be an integer between 2 and 24.");
}
const aspectOption = opt("aspect", "");
const aspect = aspectOption || "16:9";
if (!["auto", "16:9", "9:16", "2.39:1"].includes(aspect)) {
  throw new Error(`--aspect must be auto, 16:9, 9:16 or 2.39:1 (got '${aspect}').`);
}
const move = opt("move", "");
const moves = ["orbit-cw", "orbit-ccw", "dolly-in", "crane-up", "christmas-16x9", "christmas-9x16"];
if (move && !moves.includes(move)) {
  throw new Error(`--move must be one of ${moves.join(", ")} (got '${move}').`);
}
if (demo !== "christmas" && move.startsWith("christmas-")) {
  throw new Error("Christmas camera moves require --demo christmas.");
}
if (aspectOption && move.startsWith("christmas-") && aspectOption !== move.replace("christmas-", "")) {
  throw new Error(`--aspect ${aspectOption} conflicts with --move ${move}.`);
}
const recordWebm = flag("webm");
const outDir = resolve(root, opt("out", "artifacts/promo-footage"));
const port = Number(opt("port", "4173"));
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("--port must be a valid TCP port.");
}

function extractStoredZip(bytes) {
  const entries = [];
  let offset = 0;
  while (offset + 30 <= bytes.length && bytes.readUInt32LE(offset) === 0x04034b50) {
    const method = bytes.readUInt16LE(offset + 8);
    if (method !== 0) throw new Error(`Unsupported ZIP compression method ${method}.`);
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = bytes.toString("utf8", nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    entries.push({ name, data: bytes.subarray(dataStart, dataStart + size) });
    offset = dataStart + size;
  }
  if (entries.length === 0) throw new Error("ZIP archive contains no stored entries.");
  return entries;
}

function writeSequenceZip(zipBytes, destination) {
  const entries = extractStoredZip(zipBytes);
  let manifest = null;
  for (const entry of entries) {
    const normalized = entry.name.replaceAll("\\", "/");
    const safeRelative = normalized === "sequence.json" || /^frames\/frame_\d{3}\.png$/.test(normalized);
    if (!safeRelative) {
      throw new Error(`Unexpected ZIP entry '${entry.name}'.`);
    }
    const target = resolve(destination, ...normalized.split("/"));
    if (!target.startsWith(`${resolve(destination)}${sep}`)) {
      throw new Error(`ZIP entry escapes output directory: '${entry.name}'.`);
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, entry.data);
    if (normalized === "sequence.json") manifest = JSON.parse(entry.data.toString("utf8"));
  }
  return { entries: entries.map((entry) => entry.name), manifest };
}

mkdirSync(outDir, { recursive: true });
const query = new URLSearchParams({ backend: "webgl2" });
if (demo === "christmas") query.set("demo", "christmas");
if (physics) query.set("physics", "1");

const preview = await startPreview({ root, port });
const browser = await chromium.launch({
  headless: !flag("headed"),
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const consoleErrors = [];
const summary = {
  capturedAt: new Date().toISOString(),
  demo,
  physics,
  pie,
  resolution,
  aspect,
  move: move || "default",
  query: `?${query.toString()}`,
  outDir,
  frames: null,
  webm: null,
  consoleErrors,
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.goto(`${preview.url}/${summary.query}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-scene-ready") === "true",
    null,
    { timeout: 90_000 },
  );
  if (demo === "christmas") {
    await page.waitForFunction(
      () => {
        const xmas = window.__gloamingXmas;
        if (xmas?.status === "error") throw new Error(`Christmas demo failed: ${xmas.message ?? "unknown error"}`);
        return xmas?.status === "running";
      },
      null,
      { timeout: 90_000 },
    );
  }
  await page.waitForFunction(
    () => {
      const button = document.querySelector("[data-testid='sequence-capture']");
      return Boolean(button) && !button.disabled;
    },
    null,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(500);
  if (pie) {
    await page.getByTestId("pie-toggle").click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='pie-toggle']")?.textContent?.includes("STOP PIE"),
      null,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(300);
  }
  const pieBefore = pie
    ? await page.evaluate(() => window.__gloamingPie?.stepIndex ?? null)
    : null;

  await page.getByTestId("sequence-resolution").selectOption(resolution);
  await page.getByTestId(`aspect-${aspect}`).click();
  if (move) await page.getByTestId("timeline-preset").selectOption(move);

  const framesDir = resolve(outDir, "frames");
  const framesZip = resolve(outDir, "sequence.zip");
  if (existsSync(framesDir)) throw new Error(`Output directory already has frames/: ${framesDir}`);
  await page.getByTestId("sequence-frames").fill(String(frames));
  await page.getByTestId("sequence-frames").blur();
  const zipPromise = page.waitForEvent("download", { timeout: 240_000 });
  await page.getByTestId("sequence-capture").click();
  const zipDownload = await zipPromise;
  const zipBytes = readFileSync(await zipDownload.path());
  writeFileSync(framesZip, zipBytes);
  const extracted = writeSequenceZip(zipBytes, outDir);
  if (pie && extracted.manifest && !extracted.manifest.physics) {
    throw new Error("Physics PIE was active but the sequence manifest has no physics timeline.");
  }
  if (pie && pieBefore !== null) summary.pie = { stepBefore: pieBefore };
  summary.frames = {
    zip: "sequence.zip",
    count: extracted.manifest?.frames ?? frames,
    width: extracted.manifest?.width ?? null,
    height: extracted.manifest?.height ?? null,
    fps: extracted.manifest?.fps ?? null,
    manifest: extracted.manifest,
  };
  await page.getByTestId("sequence-note").waitFor();
  process.stdout.write(`Saved ${frames} frames (${summary.frames.width ?? "?"}x${summary.frames.height ?? "?"}) -> ${outDir}\n`);

  if (recordWebm) {
    const clipPath = resolve(outDir, "clip.webm");
    if (existsSync(clipPath)) throw new Error(`Output directory already has clip.webm: ${clipPath}`);
    const webmPromise = page.waitForEvent("download", { timeout: 300_000 });
    await page.getByTestId("timeline-record").click();
    const webmDownload = await webmPromise;
    const webmBytes = readFileSync(await webmDownload.path());
    writeFileSync(clipPath, webmBytes);
    summary.webm = { file: "clip.webm", bytes: webmBytes.length };
    process.stdout.write(`Saved WebM clip (${webmBytes.length} bytes) -> ${clipPath}\n`);
  }

  writeFileSync(resolve(outDir, "capture.json"), `${JSON.stringify(summary, null, 2)}\n`);
  if (consoleErrors.length > 0) {
    process.stdout.write(`Viewer reported ${consoleErrors.length} console error(s); see capture.json.\n`);
  }
  process.stdout.write(`Capture metadata -> ${resolve(outDir, "capture.json")}\n`);
} finally {
  await browser.close();
  await preview.stop();
}
