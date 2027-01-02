import { test, expect } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** Re-encodes a GLB with a minimal `gloamingLegend.assets` splat registry in the scene extras. */
function withSplatAssetRegistry(glb: Buffer): Buffer {
  const jsonLength = glb.readUInt32LE(12);
  if (glb.readUInt32LE(16) !== 0x4e4f534a) throw new Error("GLB JSON chunk is missing.");
  const json = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)) as {
    scene?: number;
    scenes?: Array<{ extras?: { gloamingLegend?: Record<string, unknown> } }>;
  };
  const scene = json.scenes?.[json.scene ?? 0];
  if (!scene) throw new Error("GLB scene is missing.");
  scene.extras ??= {};
  scene.extras.gloamingLegend ??= {};
  scene.extras.gloamingLegend.assets = [
    {
      id: "sample-lobby",
      kind: "splat",
      uri: "scenes/interior/sample-splat.ply",
      format: "ply",
      gaussianCount: 48,
      shDegree: 0,
      runtimeBytes: 2688,
    },
  ];
  const jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const paddedLength = Math.ceil(jsonBytes.length / 4) * 4;
  const padded = Buffer.alloc(paddedLength, 0x20);
  jsonBytes.copy(padded);
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + paddedLength + rest.length, 8);
  header.writeUInt32LE(paddedLength, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, padded, rest]);
}

/** Re-encodes a GLB with scene physics settings and a static floor + dynamic sofa collider. */
function withScenePhysics(glb: Buffer, options?: { kinematicFloor?: boolean }): Buffer {
  const jsonLength = glb.readUInt32LE(12);
  if (glb.readUInt32LE(16) !== 0x4e4f534a) throw new Error("GLB JSON chunk is missing.");
  const json = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)) as {
    scene?: number;
    scenes?: Array<{ extras?: { gloamingLegend?: Record<string, unknown> } }>;
    nodes?: Array<{
      name?: string;
      translation?: number[];
      extras?: { gloamingLegend?: Record<string, unknown> };
    }>;
  };
  const scene = json.scenes?.[json.scene ?? 0];
  if (!scene) throw new Error("GLB scene is missing.");
  scene.extras ??= {};
  scene.extras.gloamingLegend ??= {};
  scene.extras.gloamingLegend.physics = {
    gravity: [0, -9.81, 0],
    fixedDeltaSeconds: 1 / 60,
    solver: { velocitySteps: 12 },
  };
  const floor = json.nodes?.find((node) => node.extras?.gloamingLegend?.id === "floor");
  const sofa = json.nodes?.find((node) => node.extras?.gloamingLegend?.id === "sofa-01");
  if (!floor || !sofa) throw new Error("Physics fixture nodes are missing.");
  floor.extras ??= {};
  floor.extras.gloamingLegend ??= {};
  floor.extras.gloamingLegend.physicsBody = options?.kinematicFloor
    ? { motion: "kinematic", shape: "box", params: [6, 0.1, 6] }
    : { motion: "static", shape: "plane", params: [] };
  sofa.translation = [0, 1.5, -2.4];
  sofa.extras ??= {};
  sofa.extras.gloamingLegend ??= {};
  sofa.extras.gloamingLegend.physicsBody = {
    motion: "dynamic",
    shape: "box",
    params: [0.7, 0.45, 0.5],
    friction: 0.5,
    restitution: 0.1,
  };
  const jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const paddedLength = Math.ceil(jsonBytes.length / 4) * 4;
  const padded = Buffer.alloc(paddedLength, 0x20);
  jsonBytes.copy(padded);
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + paddedLength + rest.length, 8);
  header.writeUInt32LE(paddedLength, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, padded, rest]);
}

/** Re-encodes a GLB with a 1s vertical nod animation on the Sofa node. */
function withSofaAnimation(glb: Buffer): Buffer {
  const jsonLength = glb.readUInt32LE(12);
  if (glb.readUInt32LE(16) !== 0x4e4f534a) throw new Error("GLB JSON chunk is missing.");
  const binHeader = 20 + jsonLength;
  if (glb.readUInt32LE(binHeader + 4) !== 0x004e4942) throw new Error("GLB BIN chunk is missing.");
  const binLength = glb.readUInt32LE(binHeader);
  const bin = glb.subarray(binHeader + 8, binHeader + 8 + binLength);
  const json = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)) as {
    buffers?: Array<{ byteLength: number }>;
    bufferViews?: Array<{ buffer: number; byteOffset: number; byteLength: number }>;
    accessors?: Array<Record<string, unknown>>;
    animations?: unknown[];
    nodes?: Array<{ name?: string; translation?: number[] }>;
  };
  const nodeIndex = json.nodes?.findIndex((node) => node.name === "Sofa") ?? -1;
  const baseTranslation = nodeIndex >= 0 ? json.nodes?.[nodeIndex]?.translation ?? [0, 0, 0] : null;
  if (nodeIndex < 0 || !baseTranslation || !json.buffers || !json.bufferViews || !json.accessors) {
    throw new Error("Animation fixture node is missing.");
  }
  const timeOffset = binLength;
  const translationOffset = binLength + 8;
  const append = Buffer.alloc(32);
  append.writeFloatLE(0, 0);
  append.writeFloatLE(1, 4);
  for (let index = 0; index < 2; index += 1) {
    const offset = 8 + index * 12;
    append.writeFloatLE(baseTranslation[0] ?? 0, offset);
    append.writeFloatLE((baseTranslation[1] ?? 0) + index, offset + 4);
    append.writeFloatLE(baseTranslation[2] ?? 0, offset + 8);
  }
  const timeView = json.bufferViews.length;
  json.bufferViews.push({ buffer: 0, byteOffset: timeOffset, byteLength: 8 });
  json.bufferViews.push({ buffer: 0, byteOffset: translationOffset, byteLength: 24 });
  const timeAccessor = json.accessors.length;
  json.accessors.push({
    bufferView: timeView,
    componentType: 5126,
    count: 2,
    type: "SCALAR",
    min: [0],
    max: [1],
  });
  json.accessors.push({
    bufferView: timeView + 1,
    componentType: 5126,
    count: 2,
    type: "VEC3",
  });
  json.animations = [
    {
      name: "sofa-bob",
      samplers: [{ input: timeAccessor, output: timeAccessor + 1, interpolation: "LINEAR" }],
      channels: [{ sampler: 0, target: { node: nodeIndex, path: "translation" } }],
    },
  ];
  json.buffers[0]!.byteLength = binLength + append.length;
  const jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const paddedJson = Buffer.alloc(paddedJsonLength, 0x20);
  jsonBytes.copy(paddedJson);
  const newBin = Buffer.concat([bin, append]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + paddedJsonLength + 8 + newBin.length, 8);
  header.writeUInt32LE(paddedJsonLength, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(newBin.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, paddedJson, binChunkHeader, newBin]);
}

test("renders the deterministic interior GLB through WebGL2", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("runtime-error")).toHaveCount(0);

  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(300);
  expect(box?.height ?? 0).toBeGreaterThan(300);
  expect(await canvas.locator("canvas").count()).toBe(1);

  await page.waitForFunction(() => Number(document.querySelector("[data-testid='stat-draw-calls']")?.textContent) > 0);
  const drawCalls = Number(await page.getByTestId("stat-draw-calls").textContent());
  expect(drawCalls).toBeGreaterThan(0);
  const triangles = Number((await page.getByTestId("stat-triangles").textContent())?.replaceAll(",", ""));
  expect(triangles).toBeGreaterThan(0);

  const readShadowTier = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        renderer: { shadowMap?: { enabled: boolean; type?: number } };
        scene: { traverse(callback: (object: {
          isDirectionalLight?: boolean;
          isSpotLight?: boolean;
          castShadow?: boolean;
          shadow?: { mapSize: { x: number; y: number }; radius?: number };
        }) => void): void };
      };
    };
    const instance = host.__gloamingExperience;
    const casters: Array<{ castShadow: boolean; width: number; height: number; radius: number }> = [];
    instance?.scene.traverse((object) => {
      if (object.isDirectionalLight || object.isSpotLight) {
        casters.push({
          castShadow: Boolean(object.castShadow),
          width: object.shadow?.mapSize.x ?? 0,
          height: object.shadow?.mapSize.y ?? 0,
          radius: object.shadow?.radius ?? -1,
        });
      }
    });
    return {
      enabled: Boolean(instance?.renderer.shadowMap?.enabled),
      type: instance?.renderer.shadowMap?.type ?? -1,
      casters,
    };
  });

  const qualityLow = page.getByTestId("quality-low");
  await qualityLow.click();
  await expect(qualityLow).toHaveAttribute("aria-pressed", "true");
  await expect.poll(readShadowTier).toMatchObject({ enabled: false });
  const lowShadows = await readShadowTier();
  expect(lowShadows.casters.length).toBeGreaterThan(0);
  expect(lowShadows.casters.every((caster) => !caster.castShadow && caster.radius === 0)).toBe(true);

  await page.getByTestId("quality-medium").click();
  await expect(page.getByTestId("quality-medium")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(readShadowTier).toMatchObject({ enabled: true, type: 1 });
  const mediumShadows = await readShadowTier();
  expect(mediumShadows.casters.every((caster) => caster.castShadow && caster.width === 1024 && caster.height === 1024 && caster.radius === 1)).toBe(true);

  await page.getByTestId("quality-high").click();
  await expect(page.getByTestId("quality-high")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(readShadowTier).toMatchObject({ enabled: true, type: 2 });
  const highShadows = await readShadowTier();
  expect(highShadows.casters.every((caster) => caster.castShadow && caster.width === 2048 && caster.height === 2048 && caster.radius === 6)).toBe(true);
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='stat-fps']")?.textContent) > 0);
  await page.waitForFunction(() => Number(document.querySelector("[data-testid='scene-canvas']")?.getAttribute("data-first-frame-ms")) > 0);
  const measurements = await page.evaluate(() => {
    const text = (id: string) => document.querySelector(`[data-testid='${id}']`)?.textContent ?? "0";
    const canvasHost = document.querySelector("[data-testid='scene-canvas']");
    return {
      drawCalls: Number(text("stat-draw-calls")),
      triangles: Number(text("stat-triangles").replaceAll(",", "")),
      fps: Number(text("stat-fps")),
      frameTimeMs: Number(text("stat-frame").replace(" ms", "")),
      firstFrameMs: Number(canvasHost?.getAttribute("data-first-frame-ms") ?? 0),
      textureBytes: Number(canvasHost?.getAttribute("data-texture-bytes") ?? 0),
    };
  });

  mkdirSync("artifacts/m1-e", { recursive: true });
  const stats = { ...measurements, consoleErrors };
  writeFileSync("artifacts/m1-e/runtime-stats.json", `${JSON.stringify(stats, null, 2)}\n`);
  expect(stats.consoleErrors).toEqual([]);
  expect(stats.firstFrameMs).toBeGreaterThan(0);
  expect(stats.triangles).toBeGreaterThan(0);

  // Director controls: 9:16 frames the canvas host as portrait and Auto restores the full viewport.
  await page.getByTestId("aspect-9:16").click();
  await expect(page.getByTestId("aspect-9:16")).toHaveAttribute("aria-pressed", "true");
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && Math.abs(rect.width / rect.height - 9 / 16) < 0.05;
  });
  const portrait = await canvas.boundingBox();
  expect(Math.abs((portrait?.width ?? 0) / (portrait?.height ?? 1) - 9 / 16)).toBeLessThan(0.05);
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "9:16");
  await expect(page.getByTestId("clip-empty")).toBeVisible();
  await page.getByTestId("aspect-auto").click();
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && rect.width / rect.height > 1;
  });
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "auto");

  // Director capture: downloads a real PNG of the current frame.
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("capture-frame").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gloaming-\d+\.png$/);
  const capturePath = await download.path();
  expect(capturePath).toBeTruthy();
  const png = readFileSync(capturePath as string);
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  expect(png.length).toBeGreaterThan(1000);
  await expect(page.getByTestId("capture-note")).toContainText("SAVED");

  // Director frame sequence: six PNG frames plus sequence.json packaged as a real ZIP download.
  const sequencePromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const sequenceDownload = await sequencePromise;
  expect(sequenceDownload.suggestedFilename()).toMatch(/^gloaming-\d+\.zip$/);
  const sequencePath = await sequenceDownload.path();
  expect(sequencePath).toBeTruthy();
  const zipBytes = readFileSync(sequencePath as string);
  expect(zipBytes.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(zipBytes.subarray(zipBytes.length - 22, zipBytes.length - 18).toString("hex")).toBe("504b0506");
  const zipText = zipBytes.toString("latin1");
  for (const name of ["frames/frame_000.png", "frames/frame_005.png", "sequence.json"]) {
    expect(zipText).toContain(name);
  }
  expect(zipBytes.length).toBeGreaterThan(10000);
  mkdirSync("artifacts/m12", { recursive: true });
  copyFileSync(sequencePath as string, "artifacts/m12/sequence-check.zip");
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 6 FRAMES");
  expect(zipText).toContain('"cameraTimeline"');
  expect(zipText).toContain('"sweepDegrees":60');

  // Director camera move timeline: play/pause, scrub, timeline-stepped ZIP capture, stop resets to start.
  type PoseProbe = { position: number[]; target: number[] };
  const readPose = () => page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getCameraPose(): PoseProbe } };
    return host.__gloamingExperience?.getCameraPose() ?? null;
  });
  const poseDistance = (left: PoseProbe | null, right: PoseProbe | null) => {
    if (!left || !right) return Number.POSITIVE_INFINITY;
    return Math.hypot(
      left.position[0]! - right.position[0]!,
      left.position[1]! - right.position[1]!,
      left.position[2]! - right.position[2]!,
    );
  };
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  const startPose = await readPose();
  expect(startPose).not.toBeNull();
  await page.getByTestId("timeline-toggle").click();
  await expect(page.getByTestId("timeline-toggle")).toContainText("PAUSE MOVE");
  await page.waitForFunction((origin) => {
    const host = window as unknown as { __gloamingExperience?: { getCameraPose(): PoseProbe } };
    const pose = host.__gloamingExperience?.getCameraPose();
    if (!pose || !origin) return false;
    return Math.hypot(pose.position[0]! - origin.position[0]!, pose.position[2]! - origin.position[2]!) > 0.15;
  }, startPose);
  await page.getByTestId("timeline-toggle").click();
  await expect(page.getByTestId("timeline-toggle")).toContainText("PLAY MOVE");
  const pausedA = await readPose();
  await page.waitForTimeout(350);
  const pausedB = await readPose();
  expect(poseDistance(pausedA, pausedB)).toBeLessThan(1e-3);

  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  const midPose = await readPose();
  expect(poseDistance(startPose, midPose)).toBeGreaterThan(0.5);

  const timelineZipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const timelineZipDownload = await timelineZipPromise;
  const timelineZipPath = await timelineZipDownload.path();
  expect(timelineZipPath).toBeTruthy();
  const timelineZipBytes = readFileSync(timelineZipPath as string);
  const timelineZipText = timelineZipBytes.toString("latin1");
  expect(timelineZipText).toContain('"cameraTimeline"');
  expect(timelineZipText).toContain('"sweepDegrees":60');
  expect(timelineZipText).toContain('"time":6');
  expect(timelineZipBytes.length).toBeGreaterThan(10000);
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 6 FRAMES");
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  const restoredPose = await readPose();
  expect(poseDistance(midPose, restoredPose)).toBeLessThan(1e-3);

  await page.getByTestId("timeline-stop").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  const stoppedPose = await readPose();
  expect(poseDistance(startPose, stoppedPose)).toBeLessThan(0.02);

  // Director presets and keyframe editing: dolly-in, scrub, insert/remove a keyframe, manifest captures preset + keys.
  await page.getByTestId("timeline-preset").selectOption("dolly-in");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  const dollyStart = await readPose();
  expect(poseDistance(startPose, dollyStart)).toBeLessThan(0.02);
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  const dollyMid = await readPose();
  expect(poseDistance(dollyStart, dollyMid)).toBeGreaterThan(0.5);
  await page.getByTestId("timeline-add-key").click();
  await expect(page.getByTestId("timeline-key-count")).toHaveText("3");
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  expect(poseDistance(dollyMid, await readPose())).toBeLessThan(0.02);
  const dollyZipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const dollyZipDownload = await dollyZipPromise;
  const dollyZipPath = await dollyZipDownload.path();
  expect(dollyZipPath).toBeTruthy();
  const dollyZipText = readFileSync(dollyZipPath as string).toString("latin1");
  expect(dollyZipText).toContain('"preset":"dolly-in"');
  expect(dollyZipText).toContain('"keyframes":[');
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await page.getByTestId("timeline-remove-key").click();
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  await page.getByTestId("timeline-preset").selectOption("crane-up");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await page.getByTestId("timeline-preset").selectOption("orbit-cw");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("3");
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  expect(poseDistance(startPose, await readPose())).toBeLessThan(0.02);

  // Director move JSON I/O: import a custom two-key move, export it back, reject malformed JSON.
  const importedMove = {
    version: 1,
    duration: 3,
    loop: false,
    keyframes: [
      { time: 0, position: [4, 2.5, 5], target: [0, 1.1, 0], easing: "linear" },
      { time: 3, position: [2.5, 2.2, 3.2], target: [0, 1.1, 0], easing: "linear" },
    ],
  };
  await page.getByTestId("timeline-import").setInputFiles({
    name: "move.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(importedMove)),
  });
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  await expect(page.getByTestId("timeline-preset")).toHaveValue("custom");
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("MOVE LOADED");
  expect(poseDistance(await readPose(), { position: [4, 2.5, 5], target: [0, 1.1, 0] })).toBeLessThan(0.05);
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  expect(poseDistance(await readPose(), { position: [2.5, 2.2, 3.2], target: [0, 1.1, 0] })).toBeLessThan(0.05);
  const moveExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const moveExport = await moveExportPromise;
  expect(moveExport.suggestedFilename()).toMatch(/^gloaming-move-\d+\.json$/);
  const moveExportPath = await moveExport.path();
  expect(moveExportPath).toBeTruthy();
  const exportedMove = JSON.parse(readFileSync(moveExportPath as string, "utf8"));
  expect(exportedMove.version).toBe(1);
  expect(exportedMove.loop).toBe(false);
  expect(exportedMove.duration).toBe(3);
  expect(exportedMove.keyframes).toHaveLength(2);
  expect(exportedMove.keyframes[0].easing).toBe("linear");
  await expect(page.getByTestId("timeline-note")).toContainText("MOVE EXPORTED");
  await page.getByTestId("timeline-import").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ not json"),
  });
  await expect(page.getByTestId("timeline-note")).toContainText("MOVE IMPORT FAILED");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");

  // Per-keyframe easing editing: APPLY EASE retags the key at the cursor; SET KEY uses the selected easing.
  await page.getByTestId("timeline-easing").selectOption("hold");
  await page.getByTestId("timeline-apply-easing").click();
  await expect(page.getByTestId("timeline-note")).toContainText("EASE hold");
  const holdExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const holdExport = await holdExportPromise;
  const holdPath = await holdExport.path();
  const holdDoc = JSON.parse(readFileSync(holdPath as string, "utf8"));
  expect(holdDoc.keyframes[1].easing).toBe("hold");
  await page.getByTestId("timeline-easing").selectOption("ease-out");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 1.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await page.getByTestId("timeline-add-key").click();
  await expect(page.getByTestId("timeline-key-count")).toHaveText("3");
  await expect(page.getByTestId("timeline-note")).toContainText("KEY ease-out");
  const easedExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const easedExport = await easedExportPromise;
  const easedPath = await easedExport.path();
  const easedDoc = JSON.parse(readFileSync(easedPath as string, "utf8"));
  expect(easedDoc.keyframes).toHaveLength(3);
  expect(easedDoc.keyframes[1].time).toBeCloseTo(1.5, 5);
  expect(easedDoc.keyframes[1].easing).toBe("ease-out");
  await page.getByTestId("timeline-remove-key").click();
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");

  // RETIME KEY moves the key at the cursor to the entered time and rejects collisions.
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await page.getByTestId("timeline-new-time").fill("4.5");
  await page.getByTestId("timeline-retime-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("RETIME");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");
  expect(poseDistance(await readPose(), { position: [2.5, 2.2, 3.2], target: [0, 1.1, 0] })).toBeLessThan(0.05);
  const retimeExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const retimeExport = await retimeExportPromise;
  const retimePath = await retimeExport.path();
  const retimeDoc = JSON.parse(readFileSync(retimePath as string, "utf8"));
  expect(retimeDoc.duration).toBe(4.5);
  expect(retimeDoc.keyframes).toHaveLength(2);
  expect(retimeDoc.keyframes[1].time).toBe(4.5);
  expect(retimeDoc.keyframes[1].position).toEqual([2.5, 2.2, 3.2]);
  await page.getByTestId("timeline-new-time").fill("0");
  await page.getByTestId("timeline-retime-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("RETIME FAILED");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("2");

  // APPLY POSE edits position/target of the key at the cursor and is persisted by export.
  await page.getByTestId("timeline-px").fill("3");
  await page.getByTestId("timeline-py").fill("2.4");
  await page.getByTestId("timeline-pz").fill("4");
  await page.getByTestId("timeline-tx").fill("0.5");
  await page.getByTestId("timeline-ty").fill("1.2");
  await page.getByTestId("timeline-tz").fill("0.2");
  await page.getByTestId("timeline-apply-pose").click();
  await expect(page.getByTestId("timeline-note")).toContainText("POSE");
  const posedPose = await readPose();
  expect(poseDistance(posedPose, { position: [3, 2.4, 4], target: [0.5, 1.2, 0.2] })).toBeLessThan(0.05);
  expect(Math.hypot(
    posedPose!.target[0]! - 0.5,
    posedPose!.target[1]! - 1.2,
    posedPose!.target[2]! - 0.2,
  )).toBeLessThan(0.05);
  const poseExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const poseExport = await poseExportPromise;
  const posePath = await poseExport.path();
  const poseDoc = JSON.parse(readFileSync(posePath as string, "utf8"));
  expect(poseDoc.keyframes[1].position).toEqual([3, 2.4, 4]);
  expect(poseDoc.keyframes[1].target).toEqual([0.5, 1.2, 0.2]);
  expect(poseDoc.keyframes[1].time).toBe(4.5);

  // Physics PIE: live Jolt WASM world steps in real time, burst/zero-G commands apply, stop cleans up meshes.
  await expect(page.getByTestId("pie-status")).toContainText("WASM PHYSICS PIE");
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("STOP PIE", { timeout: 30_000 });
  await expect(page.getByTestId("pie-status")).toContainText("PIE · 22 BODIES");
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingPie?: {
        status?: string;
        stepIndex?: number;
        contactEventCount?: number;
        contactSolveCount?: number;
        triggerEventCount?: number;
        triggerEnterCount?: number;
        triggerStayCount?: number;
        triggerExitCount?: number;
        activeContactMarkers?: number;
        activeContactVectors?: number;
        maxContactImpulse?: number;
        constraintCount?: number;
        maxPendulumSwing?: number;
      };
    };
    return host.__gloamingPie?.status === "running"
      && (host.__gloamingPie.stepIndex ?? 0) >= 10
      && (host.__gloamingPie.contactSolveCount ?? 0) > 0
      && (host.__gloamingPie.triggerEnterCount ?? 0) > 0
      && (host.__gloamingPie.triggerStayCount ?? 0) > 0
      && (host.__gloamingPie.triggerExitCount ?? 0) > 0
      && (host.__gloamingPie.activeContactMarkers ?? 0) > 0
      && (host.__gloamingPie.activeContactVectors ?? 0) > 0
      && (host.__gloamingPie.maxContactImpulse ?? 0) > 0
      && (host.__gloamingPie.constraintCount ?? 0) >= 1
      && (host.__gloamingPie.maxPendulumSwing ?? 0) > 0.1;
  }, undefined, { timeout: 30_000 });
  const pieEvents = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingPie?: {
        contactEventCount?: number;
        contactSolveCount?: number;
        triggerEventCount?: number;
        triggerEnterCount?: number;
        triggerStayCount?: number;
        triggerExitCount?: number;
        activeContactMarkers?: number;
        activeContactVectors?: number;
        maxContactImpulse?: number;
        constraintCount?: number;
        maxPendulumSwing?: number;
      };
    };
    return {
      events: host.__gloamingPie?.contactEventCount ?? 0,
      solves: host.__gloamingPie?.contactSolveCount ?? 0,
      triggers: host.__gloamingPie?.triggerEventCount ?? 0,
      triggerEnter: host.__gloamingPie?.triggerEnterCount ?? 0,
      triggerStay: host.__gloamingPie?.triggerStayCount ?? 0,
      triggerExit: host.__gloamingPie?.triggerExitCount ?? 0,
      markers: host.__gloamingPie?.activeContactMarkers ?? 0,
      vectors: host.__gloamingPie?.activeContactVectors ?? 0,
      maxImpulse: host.__gloamingPie?.maxContactImpulse ?? 0,
      constraints: host.__gloamingPie?.constraintCount ?? 0,
      maxSwing: host.__gloamingPie?.maxPendulumSwing ?? 0,
    };
  });
  expect(pieEvents.events).toBeGreaterThan(0);
  expect(pieEvents.solves).toBeGreaterThan(0);
  expect(pieEvents.triggers).toBeGreaterThan(0);
  expect(pieEvents.triggerEnter).toBeGreaterThan(0);
  expect(pieEvents.triggerStay).toBeGreaterThan(0);
  expect(pieEvents.triggerExit).toBeGreaterThan(0);
  expect(pieEvents.markers).toBeGreaterThan(0);
  expect(pieEvents.vectors).toBeGreaterThan(0);
  expect(pieEvents.maxImpulse).toBeGreaterThan(0);
  expect(pieEvents.constraints).toBeGreaterThanOrEqual(1);
  expect(pieEvents.maxSwing).toBeGreaterThan(0.1);
  const pieVectors = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): { visible?: boolean } | null | undefined;
          traverse(callback: (object: { name?: string; visible?: boolean }) => void): void;
        };
      };
    };
    let visibleMarkers = 0;
    let visibleNormals = 0;
    let visibleImpulses = 0;
    host.__gloamingExperience?.scene.traverse((object) => {
      if (!object.visible) return;
      if (object.name?.startsWith("pie-contact-marker-")) visibleMarkers += 1;
      else if (object.name?.startsWith("pie-contact-normal-")) visibleNormals += 1;
      else if (object.name?.startsWith("pie-contact-impulse-")) visibleImpulses += 1;
    });
    return { visibleMarkers, visibleNormals, visibleImpulses };
  });
  expect(pieVectors.visibleMarkers).toBeGreaterThan(0);
  expect(pieVectors.visibleNormals).toBeGreaterThan(0);
  expect(pieVectors.visibleImpulses).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { scene: { getObjectByName(name: string): { visible?: boolean } | null | undefined } } };
    return host.__gloamingExperience?.scene.getObjectByName("pie-trigger-zone")?.visible === true
      && host.__gloamingExperience?.scene.getObjectByName("pie-hinge-anchor")?.visible === true
      && host.__gloamingExperience?.scene.getObjectByName("pie-hinge-rod")?.visible === true;
  })).toBe(true);
  await page.getByTestId("pie-wire").click();
  await expect(page.getByTestId("pie-wire")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pie-status")).toContainText("WIRE");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingPie?: { wireframe?: boolean; wireframeBodyCount?: number } };
    return host.__gloamingPie?.wireframe === true && (host.__gloamingPie.wireframeBodyCount ?? 0) >= 21;
  }, undefined, { timeout: 10_000 });
  const wireCounts = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingPie?: { wireframe?: boolean; wireframeBodyCount?: number };
      __gloamingExperience?: { scene: { traverse(callback: (object: { name?: string; visible?: boolean }) => void): void } };
    };
    let visibleWires = 0;
    host.__gloamingExperience?.scene.traverse((object) => {
      if (object.visible && object.name?.startsWith("pie-wire-")) visibleWires += 1;
    });
    return { enabled: host.__gloamingPie?.wireframe === true, bodies: host.__gloamingPie?.wireframeBodyCount ?? 0, visibleWires };
  });
  expect(wireCounts.enabled).toBe(true);
  expect(wireCounts.bodies).toBe(21);
  expect(wireCounts.visibleWires).toBeGreaterThanOrEqual(21);
  await page.getByTestId("pie-wire").click();
  await expect(page.getByTestId("pie-wire")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("pie-status")).not.toContainText("WIRE");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingPie?: { wireframe?: boolean; wireframeBodyCount?: number } };
    return host.__gloamingPie?.wireframe === false && (host.__gloamingPie.wireframeBodyCount ?? -1) === 0;
  }, undefined, { timeout: 10_000 });
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { scene: { traverse(callback: (object: { name?: string; visible?: boolean }) => void): void } } };
    let visibleWires = 0;
    host.__gloamingExperience?.scene.traverse((object) => {
      if (object.visible && object.name?.startsWith("pie-wire-")) visibleWires += 1;
    });
    return visibleWires;
  })).toBe(0);
  expect(await page.getByTestId("pie-status").textContent()).toMatch(/[1-9]\d* CONTACTS \([1-9]\d* SOLVED\)/);
  expect(await page.getByTestId("pie-status").textContent()).toMatch(/[1-9]\d* TRIGGERS \([1-9]\d* STAY\)/);
  await page.getByTestId("pie-pause").click();
  await expect(page.getByTestId("pie-pause")).toContainText("RESUME");
  await expect(page.getByTestId("pie-status")).toContainText("PAUSED");
  await page.waitForTimeout(250);
  const pausedStep = await page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { stepIndex?: number; paused?: boolean } };
    return { step: host.__gloamingPie?.stepIndex ?? 0, paused: host.__gloamingPie?.paused === true };
  });
  expect(pausedStep.paused).toBe(true);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { stepIndex?: number } };
    return host.__gloamingPie?.stepIndex ?? 0;
  })).toBe(pausedStep.step);
  await expect(page.getByTestId("pie-step")).toBeEnabled();
  await page.getByTestId("pie-step").click();
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { stepIndex?: number } };
    return host.__gloamingPie?.stepIndex ?? 0;
  })).toBe(pausedStep.step + 1);
  await page.getByTestId("pie-pause").click();
  await expect(page.getByTestId("pie-pause")).toContainText("PAUSE");
  await expect(page.getByTestId("pie-status")).not.toContainText("PAUSED");
  await expect(page.getByTestId("pie-step")).toBeDisabled();
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { stepIndex?: number } };
    return host.__gloamingPie?.stepIndex ?? 0;
  })).toBeGreaterThan(pausedStep.step + 1);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } } };
    return Boolean(host.__gloamingExperience?.scene.getObjectByName("gloaming-pie-root"));
  })).toBe(true);
  await page.getByTestId("pie-burst").click();
  await page.getByTestId("pie-zero-g").click();
  await expect(page.getByTestId("pie-zero-g")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pie-status")).toContainText("ZERO-G");
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("START PIE");
  await expect(page.getByTestId("pie-status")).toContainText("WASM PHYSICS PIE");
  await expect(page.getByTestId("pie-zero-g")).toBeDisabled();
  expect(await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } };
      __gloamingPie?: { status?: string };
    };
    return Boolean(host.__gloamingExperience?.scene.getObjectByName("gloaming-pie-root")) || host.__gloamingPie?.status !== "idle";
  })).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("adjusts tone mapping exposure from the Director controls", async ({ page }) => {
  await page.goto("/?backend=webgl2");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("director-exposure-readout")).toHaveText("EV 1.00");
  const slider = page.getByTestId("director-exposure");
  await expect(slider).toBeEnabled();
  const setExposure = async (value: number) => {
    await slider.evaluate((element, next) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(next));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  };
  await setExposure(1.75);
  await expect(page.getByTestId("director-exposure-readout")).toHaveText("EV 1.75");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { renderer: { toneMappingExposure: number } } };
    return host.__gloamingExperience?.renderer.toneMappingExposure;
  })).toBeCloseTo(1.75, 5);
  expect(await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { setExposure(value: number): boolean; getExposure(): number };
    };
    const instance = host.__gloamingExperience;
    if (!instance) return null;
    return {
      zero: instance.setExposure(0),
      negative: instance.setExposure(-1),
      huge: instance.setExposure(11),
      nan: instance.setExposure(Number.NaN),
      current: instance.getExposure(),
    };
  })).toEqual({ zero: false, negative: false, huge: false, nan: false, current: 1.75 });
  await setExposure(0.45);
  await expect(page.getByTestId("director-exposure-readout")).toHaveText("EV 0.45");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getExposure(): number } };
    return host.__gloamingExperience?.getExposure();
  })).toBeCloseTo(0.45, 5);
  await setExposure(3);
  await expect(page.getByTestId("director-exposure-readout")).toHaveText("EV 3.00");
});

test("records GLB animation clip frames in the sequence ZIP capture and restores time", async ({ page }) => {
  const patchedGlb = withSofaAnimation(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });
  await page.goto("/?backend=webgl2");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const clipSelect = page.getByTestId("clip-select");
  await expect(clipSelect).toBeVisible();
  await clipSelect.selectOption("sofa-bob");
  await expect(page.getByTestId("clip-time")).toHaveText("0.00s");
  await expect(page.getByTestId("clip-toggle")).toContainText("PLAY");
  const seek = page.getByTestId("clip-seek");
  await seek.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 0.4);
  await expect(page.getByTestId("clip-time")).toHaveText("0.40s");
  const sofaY = async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { scene: { getObjectByName(name: string): { position: { y: number } } | null } };
    };
    return host.__gloamingExperience?.scene.getObjectByName("Sofa")?.position.y ?? null;
  });
  await expect.poll(sofaY).toBeCloseTo(0.85, 2);

  const zipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const zipDownload = await zipPromise;
  const zipPath = await zipDownload.path();
  expect(zipPath).toBeTruthy();
  const zipText = readFileSync(zipPath as string).toString("latin1");
  expect(zipText).toContain('"animation":{"clip":"sofa-bob","frames":[0,0.2,0.4,0.6,0.8,1]}');
  expect(zipText).toContain("frames/frame_005.png");
  await expect(page.getByTestId("clip-time")).toHaveText("0.40s");
  await expect(page.getByTestId("clip-toggle")).toContainText("PLAY");
  await expect.poll(sofaY).toBeCloseTo(0.85, 2);
});
test("runs physics PIE from GLB scene physics metadata", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("STOP PIE", { timeout: 30_000 });
  await expect(page.getByTestId("pie-status")).toContainText("PIE · SCENE · 2 BODIES");
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingExperience?: { scene: { traverse(callback: (object: unknown) => void): void } };
      __gloamingPie?: { status?: string; mode?: string; stepIndex?: number; contactSolveCount?: number };
    };
    const pie = host.__gloamingPie;
    if (pie?.status !== "running" || pie.mode !== "scene" || (pie.stepIndex ?? 0) < 90 || (pie.contactSolveCount ?? 0) <= 0) {
      return false;
    }
    let sofaY: number | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      const node = object as { userData?: { gloamingLegend?: { id?: string } }; position?: { y: number } };
      if (node.userData?.gloamingLegend?.id === "sofa-01" && node.position) sofaY = node.position.y;
    });
    return sofaY !== null && sofaY < 0.9 && sofaY > 0.3;
  }, undefined, { timeout: 30_000 });
  const snapshot = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { scene: { traverse(callback: (object: unknown) => void): void } };
      __gloamingPie?: { mode?: string; bodyCount?: number; contactSolveCount?: number };
    };
    let sofaY: number | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      const node = object as { userData?: { gloamingLegend?: { id?: string } }; position?: { y: number } };
      if (node.userData?.gloamingLegend?.id === "sofa-01" && node.position) sofaY = node.position.y;
    });
    return {
      mode: host.__gloamingPie?.mode,
      bodyCount: host.__gloamingPie?.bodyCount ?? 0,
      solves: host.__gloamingPie?.contactSolveCount ?? 0,
      sofaY,
    };
  });
  expect(snapshot.mode).toBe("scene");
  expect(snapshot.bodyCount).toBe(2);
  expect(snapshot.solves).toBeGreaterThan(0);
  expect(snapshot.sofaY).not.toBeNull();
  expect(snapshot.sofaY!).toBeLessThan(0.9);
  expect(snapshot.sofaY!).toBeGreaterThan(0.3);

  await page.getByTestId("pie-wire").click();
  await expect(page.getByTestId("pie-wire")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { wireframe?: boolean; wireframeBodyCount?: number } };
    return { enabled: host.__gloamingPie?.wireframe === true, count: host.__gloamingPie?.wireframeBodyCount ?? 0 };
  })).toEqual({ enabled: true, count: 1 });
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("START PIE");
  await expect(page.getByTestId("pie-status")).toContainText("WASM PHYSICS PIE");
});
test("advances physics PIE across frames in the sequence ZIP capture", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("STOP PIE", { timeout: 30_000 });
  await expect(page.getByTestId("pie-status")).toContainText("PIE · SCENE · 2 BODIES");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingPie?: { status?: string; stepIndex?: number } };
    return host.__gloamingPie?.status === "running" && (host.__gloamingPie.stepIndex ?? 0) >= 20;
  }, undefined, { timeout: 30_000 });
  const before = await page.evaluate(() => {
    const host = window as unknown as { __gloamingPie?: { stepIndex?: number } };
    return host.__gloamingPie?.stepIndex ?? 0;
  });

  const zipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const zipDownload = await zipPromise;
  const zipPath = await zipDownload.path();
  expect(zipPath).toBeTruthy();
  const zipText = readFileSync(zipPath as string).toString("latin1");
  expect(zipText).toContain('"physics":{"mode":"scene","bodyCount":2,"stepsPerFrame":6,"frames":[');
  expect(zipText).toContain("frames/frame_005.png");
  const physicsFrames = [...zipText.matchAll(/"step":(\d+),"elapsedSeconds":([\d.]+)/g)].map((match) => ({
    step: Number(match[1]),
    elapsedSeconds: Number(match[2]),
  }));
  expect(physicsFrames).toHaveLength(6);
  expect(physicsFrames[0]!.step).toBeGreaterThanOrEqual(before);
  for (let index = 1; index < physicsFrames.length; index += 1) {
    expect(physicsFrames[index]!.step - physicsFrames[index - 1]!.step).toBe(6);
    expect(physicsFrames[index]!.elapsedSeconds - physicsFrames[index - 1]!.elapsedSeconds).toBeCloseTo(0.1, 3);
  }

  await page.waitForFunction((lastStep) => {
    const host = window as unknown as { __gloamingPie?: { paused?: boolean; stepIndex?: number } };
    return host.__gloamingPie?.paused === false && (host.__gloamingPie.stepIndex ?? 0) > lastStep;
  }, physicsFrames[5]!.step, { timeout: 5000 });
  await page.getByTestId("pie-toggle").click();
  await expect(page.getByTestId("pie-toggle")).toContainText("START PIE");
});

test("captures a configurable frame count in the sequence ZIP", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const framesInput = page.getByTestId("sequence-frames");
  const captureButton = page.getByTestId("sequence-capture");
  await expect(framesInput).toHaveValue("6");
  await expect(captureButton).toHaveText("CAPTURE 6 FRAMES ZIP");

  await framesInput.fill("4");
  await expect(captureButton).toHaveText("CAPTURE 4 FRAMES ZIP");
  const zipPromise = page.waitForEvent("download");
  await captureButton.click();
  const zipPath = await (await zipPromise).path();
  expect(zipPath).toBeTruthy();
  const zipText = readFileSync(zipPath as string).toString("latin1");
  expect(zipText).toContain("frames/frame_000.png");
  expect(zipText).toContain("frames/frame_003.png");
  expect(zipText).not.toContain("frames/frame_004.png");
  expect(zipText).toContain('"frames":4,"fps":0.5');
  expect(zipText).toContain('"time":6,');
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 4 FRAMES");

  await framesInput.fill("1");
  await expect(captureButton).toHaveText("CAPTURE 2 FRAMES ZIP");
  await framesInput.blur();
  await expect(framesInput).toHaveValue("2");
  await framesInput.fill("99");
  await expect(captureButton).toHaveText("CAPTURE 24 FRAMES ZIP");
  await framesInput.blur();
  await expect(framesInput).toHaveValue("24");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("captures sequence frames at a selected resolution", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const canvasSize = () => page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { renderer: { domElement: HTMLCanvasElement } } };
    const canvas = host.__gloamingExperience?.renderer.domElement;
    return { width: canvas?.width ?? 0, height: canvas?.height ?? 0 };
  });
  const resolution = page.getByTestId("sequence-resolution");
  await expect(resolution).toHaveValue("native");
  await page.getByTestId("aspect-16:9").click();
  await expect.poll(async () => {
    const size = await canvasSize();
    return size.height > 0 ? size.width / size.height : 0;
  }).toBeGreaterThan(1.7);
  await resolution.selectOption("720p");
  await page.getByTestId("sequence-frames").fill("2");
  const nativeSize = await canvasSize();
  expect(nativeSize.height).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { captureFrame(options?: { width?: number; height?: number }): string | null };
    };
    return [
      host.__gloamingExperience?.captureFrame({ width: 640 }),
      host.__gloamingExperience?.captureFrame({ width: 0, height: 720 }),
      host.__gloamingExperience?.captureFrame({ width: 5000, height: 5000 }),
    ];
  })).toEqual([null, null, null]);

  const zipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const zipPath = await (await zipPromise).path();
  expect(zipPath).toBeTruthy();
  const zipBuffer = readFileSync(zipPath as string);
  const zipText = zipBuffer.toString("latin1");
  const sizeMatch = /"width":(\d+),"height":(\d+)/.exec(zipText);
  expect(sizeMatch).not.toBeNull();
  const width = Number(sizeMatch![1]);
  const height = Number(sizeMatch![2]);
  expect(height).toBe(720);
  expect(width % 2).toBe(0);
  expect(Math.abs(width / height - nativeSize.width / nativeSize.height)).toBeLessThan(0.02);
  const pngStart = zipBuffer.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngStart).toBeGreaterThan(-1);
  expect(zipBuffer.readUInt32BE(pngStart + 16)).toBe(width);
  expect(zipBuffer.readUInt32BE(pngStart + 20)).toBe(height);
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 2 FRAMES");
  expect(await canvasSize()).toEqual(nativeSize);

  const pngPromise = page.waitForEvent("download");
  await page.getByTestId("capture-frame").click();
  const pngPath = await (await pngPromise).path();
  expect(pngPath).toBeTruthy();
  const pngBuffer = readFileSync(pngPath as string);
  expect(pngBuffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngBuffer.readUInt32BE(16)).toBe(width);
  expect(pngBuffer.readUInt32BE(20)).toBe(height);
  await expect(page.getByTestId("capture-note")).toContainText("SAVED");
  expect(await canvasSize()).toEqual(nativeSize);
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("edits camera keyframe field of view from the Director key pose controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await page.getByTestId("timeline-px").fill("3");
  await page.getByTestId("timeline-py").fill("2.4");
  await page.getByTestId("timeline-pz").fill("4");
  await page.getByTestId("timeline-tx").fill("0.5");
  await page.getByTestId("timeline-ty").fill("1.2");
  await page.getByTestId("timeline-tz").fill("0.2");
  await page.getByTestId("timeline-fov").fill("70");
  await page.getByTestId("timeline-apply-pose").click();
  await expect(page.getByTestId("timeline-note")).toContainText("POSE + FOV · 3.00s");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getCameraPose(): { fov?: number } } };
    return host.__gloamingExperience?.getCameraPose().fov;
  })).toBeCloseTo(70, 3);

  const poseExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const poseExport = await poseExportPromise;
  const posePath = await poseExport.path();
  expect(posePath).toBeTruthy();
  const poseDoc = JSON.parse(readFileSync(posePath as string, "utf8"));
  expect(poseDoc.keyframes[1].time).toBe(3);
  expect(poseDoc.keyframes[1].position).toEqual([3, 2.4, 4]);
  expect(poseDoc.keyframes[1].target).toEqual([0.5, 1.2, 0.2]);
  expect(poseDoc.keyframes[1].fov).toBe(70);

  await page.getByTestId("timeline-fov").fill("130");
  await page.getByTestId("timeline-apply-pose").click();
  await expect(page.getByTestId("timeline-note")).toContainText("POSE FAILED");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getCameraPose(): { fov?: number } } };
    return host.__gloamingExperience?.getCameraPose().fov;
  })).toBeCloseTo(70, 3);

  await page.getByTestId("timeline-fov").fill("");
  await page.getByTestId("timeline-px").fill("3.2");
  await page.getByTestId("timeline-apply-pose").click();
  await expect(page.getByTestId("timeline-note")).toContainText("POSE · 3.00s");
  const keepExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const keepExport = await keepExportPromise;
  const keepPath = await keepExport.path();
  expect(keepPath).toBeTruthy();
  const keepDoc = JSON.parse(readFileSync(keepPath as string, "utf8"));
  expect(keepDoc.keyframes[1].position).toEqual([3.2, 2.4, 4]);
  expect(keepDoc.keyframes[1].fov).toBe(70);
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("loads selected keyframe pose into the Director key pose inputs", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("timeline-key-1").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");

  const exportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const exportPath = await (await exportPromise).path();
  expect(exportPath).toBeTruthy();
  const doc = JSON.parse(readFileSync(exportPath as string, "utf8"));

  const readInput = async (field: string) => Number(await page.getByTestId(`timeline-${field}`).inputValue());
  const expectPoseInputs = async (key: {
    position: [number, number, number];
    target: [number, number, number];
    fov?: number;
  }) => {
    expect(await readInput("px")).toBeCloseTo(key.position[0], 2);
    expect(await readInput("py")).toBeCloseTo(key.position[1], 2);
    expect(await readInput("pz")).toBeCloseTo(key.position[2], 2);
    expect(await readInput("tx")).toBeCloseTo(key.target[0], 2);
    expect(await readInput("ty")).toBeCloseTo(key.target[1], 2);
    expect(await readInput("tz")).toBeCloseTo(key.target[2], 2);
    const fovValue = await page.getByTestId("timeline-fov").inputValue();
    if (key.fov === undefined) {
      expect(fovValue).toBe("");
    } else {
      expect(Number(fovValue)).toBeCloseTo(key.fov, 2);
    }
  };

  await expectPoseInputs(doc.keyframes[1]);
  await page.getByTestId("timeline-key-0").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await expectPoseInputs(doc.keyframes[0]);
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("rescales the camera timeline duration from the Director controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const durationInput = page.getByTestId("timeline-duration-input");
  await expect(durationInput).toHaveValue("6");
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("6.00s");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");

  await durationInput.fill("3");
  await page.getByTestId("timeline-apply-duration").click();
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("3.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("DURATION → 3.00s");
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "1.50");
  await expect(page.getByTestId("timeline-key-2")).toHaveAttribute("data-time", "3.00");

  const zipPromise = page.waitForEvent("download");
  await page.getByTestId("sequence-capture").click();
  const zipPath = await (await zipPromise).path();
  expect(zipPath).toBeTruthy();
  const zipText = readFileSync(zipPath as string).toString("latin1");
  expect(zipText).toContain('"duration":3,');
  expect(zipText).toContain('"fps":1.667');
  expect(zipText).toContain('"keyframes":[{"time":0,');
  expect(zipText).toContain('"time":1.5,');
  expect(zipText).toContain('"time":3,');
  await expect(page.getByTestId("sequence-note")).toContainText("SAVED 6 FRAMES");

  await durationInput.fill("0");
  await page.getByTestId("timeline-apply-duration").click();
  await expect(page.getByTestId("timeline-note")).toContainText("DURATION FAILED");
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("3.00s");
  await page.getByTestId("timeline-preset").selectOption("dolly-in");
  await expect(durationInput).toHaveValue("6");
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("6.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("steps the Director cursor between camera keyframes", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const seek = async (value: number) => {
    await page.getByTestId("timeline-seek").evaluate((element, next) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(next));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  };
  await seek(1.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await expect(page.getByTestId("timeline-prev-key")).toBeEnabled();
  await expect(page.getByTestId("timeline-next-key")).toBeEnabled();

  await page.getByTestId("timeline-prev-key").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("KEY 1/3 · 0.00s");
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("timeline-prev-key")).toBeDisabled();
  await expect(page.getByTestId("timeline-next-key")).toBeEnabled();

  await page.getByTestId("timeline-next-key").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("KEY 2/3 · 3.00s");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-active", "true");
  const exportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const doc = JSON.parse(readFileSync(await (await exportPromise).path() as string, "utf8"));
  const readInput = async (field: string) => Number(await page.getByTestId(`timeline-${field}`).inputValue());
  for (let axis = 0; axis < 3; axis += 1) {
    expect(await readInput(["px", "py", "pz"][axis]!)).toBeCloseTo(doc.keyframes[1].position[axis], 2);
    expect(await readInput(["tx", "ty", "tz"][axis]!)).toBeCloseTo(doc.keyframes[1].target[axis], 2);
  }

  await page.getByTestId("timeline-next-key").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("6.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("KEY 3/3 · 6.00s");
  await expect(page.getByTestId("timeline-next-key")).toBeDisabled();
  await expect(page.getByTestId("timeline-prev-key")).toBeEnabled();

  await seek(4.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await page.getByTestId("timeline-prev-key").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await expect(page.getByTestId("timeline-note")).toContainText("KEY 2/3 · 3.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("copies and pastes full camera keyframes from the Director controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const seek = async (value: number) => {
    await page.getByTestId("timeline-seek").evaluate((element, next) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(next));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  };
  const readKeyframes = async () => {
    const exportedPromise = page.waitForEvent("download");
    await page.getByTestId("timeline-export").click();
    const exportedDoc = JSON.parse(readFileSync((await (await exportedPromise).path())!, "utf8")) as {
      keyframes: Array<{
        time: number;
        position: number[];
        target: number[];
        fov?: number;
        easing: string;
        curve?: number[];
      }>;
    };
    return exportedDoc.keyframes;
  };
  const readPose = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { getCameraPose(): { position: number[]; target: number[]; fov?: number } };
    };
    return host.__gloamingExperience?.getCameraPose();
  });

  await expect(page.getByTestId("timeline-clipboard")).toHaveText("CLIP EMPTY");
  await expect(page.getByTestId("timeline-paste-key")).toBeDisabled();

  await page.getByTestId("timeline-key-1").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  const curveFields = ["x1", "y1", "x2", "y2"] as const;
  const curveValues = ["0.2", "0.8", "0.4", "1"] as const;
  for (let index = 0; index < curveFields.length; index += 1) {
    await page.getByTestId(`timeline-curve-${curveFields[index]}`).fill(curveValues[index]!);
  }
  await page.getByTestId("timeline-apply-curve").click();
  await expect(page.getByTestId("timeline-note")).toHaveText("CURVE · 3.00s");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "bezier");
  await page.getByTestId("timeline-fov").fill("70");
  await page.getByTestId("timeline-apply-pose").click();
  await expect(page.getByTestId("timeline-note")).toContainText("POSE + FOV · 3.00s");

  await page.getByTestId("timeline-copy-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("KEY COPIED · 3.00s");
  await expect(page.getByTestId("timeline-clipboard")).toHaveText("CLIP 3.00s");
  await expect(page.getByTestId("timeline-paste-key")).toBeEnabled();

  await seek(4.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await page.getByTestId("timeline-paste-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("KEY PASTED · 4.50s");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("4");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("6.00s");
  await expect(page.getByTestId("timeline-new-time")).toHaveValue("4.50");
  await expect(page.getByTestId("timeline-clipboard")).toHaveText("CLIP 3.00s");
  await expect(page.getByTestId("timeline-key-2")).toHaveAttribute("data-time", "4.50");
  await expect(page.getByTestId("timeline-key-2")).toHaveAttribute("data-easing", "bezier");
  await expect(page.getByTestId("timeline-key-2")).toHaveAttribute("data-selected", "true");

  let frames = await readKeyframes();
  expect(frames.map((frame) => frame.time)).toEqual([0, 3, 4.5, 6]);
  expect(frames[2]!.position).toEqual(frames[1]!.position);
  expect(frames[2]!.target).toEqual(frames[1]!.target);
  expect(frames[2]!.fov).toBe(70);
  expect(frames[2]!.easing).toBe("bezier");
  expect(frames[2]!.curve).toEqual([0.2, 0.8, 0.4, 1]);
  const poseAfterPaste = await readPose();
  for (let axis = 0; axis < 3; axis += 1) {
    expect(poseAfterPaste!.position[axis]!).toBeCloseTo(frames[1]!.position[axis]!, 3);
    expect(poseAfterPaste!.target[axis]!).toBeCloseTo(frames[1]!.target[axis]!, 3);
  }
  expect(poseAfterPaste!.fov).toBeCloseTo(70, 3);

  await seek(0);
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await page.getByTestId("timeline-paste-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("KEY PASTED · 0.00s");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("4");
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-easing", "bezier");
  frames = await readKeyframes();
  expect(frames.map((frame) => frame.time)).toEqual([0, 3, 4.5, 6]);
  expect(frames[0]!.position).toEqual(frames[1]!.position);
  expect(frames[0]!.target).toEqual(frames[1]!.target);
  expect(frames[0]!.fov).toBe(70);
  expect(frames[0]!.curve).toEqual([0.2, 0.8, 0.4, 1]);

  await page.getByTestId("timeline-clear-selection").click();
  await expect(page.getByTestId("timeline-selection-count")).toHaveText("0 SEL");
  await seek(1.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await page.getByTestId("timeline-copy-key").click();
  await expect(page.getByTestId("timeline-note")).toContainText("NO KEY TO COPY");
  await expect(page.getByTestId("timeline-clipboard")).toHaveText("CLIP 3.00s");
  await expect(page.getByTestId("timeline-paste-key")).toBeEnabled();
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("reverses the camera move timeline from the Director controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 3);
  await expect(page.getByTestId("timeline-time")).toHaveText("3.00s");
  await page.getByTestId("timeline-new-time").fill("2");
  await page.getByTestId("timeline-retime-key").click();
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "2.00");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 1.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  const readPose = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { getCameraPose(): { position: number[]; target: number[]; fov?: number } };
    };
    return host.__gloamingExperience?.getCameraPose();
  });
  const originalExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const originalDoc = JSON.parse(readFileSync(await (await originalExportPromise).path() as string, "utf8"));
  const poseBefore = await readPose();

  await page.getByTestId("timeline-reverse").click();
  await expect(page.getByTestId("timeline-note")).toContainText("REVERSED · 3 KEYS");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("6.00s");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "4.00");
  await expect(page.getByTestId("timeline-new-time")).toHaveValue("4.50");
  const poseAfter = await readPose();
  for (let axis = 0; axis < 3; axis += 1) {
    expect(poseAfter!.position[axis]!).toBeCloseTo(poseBefore!.position[axis]!, 3);
    expect(poseAfter!.target[axis]!).toBeCloseTo(poseBefore!.target[axis]!, 3);
  }
  expect(poseAfter!.fov).toBeCloseTo(poseBefore!.fov!, 3);

  const reversedExportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const reversedDoc = JSON.parse(readFileSync(await (await reversedExportPromise).path() as string, "utf8"));
  expect(reversedDoc.keyframes.map((frame: { time: number }) => frame.time)).toEqual([0, 4, 6]);
  expect(reversedDoc.keyframes[0].position).toEqual(originalDoc.keyframes[2].position);
  expect(reversedDoc.keyframes[0].target).toEqual(originalDoc.keyframes[2].target);
  expect(reversedDoc.keyframes[0].fov).toBe(originalDoc.keyframes[2].fov);
  expect(reversedDoc.keyframes[1].position).toEqual(originalDoc.keyframes[1].position);
  expect(reversedDoc.keyframes[2].position).toEqual(originalDoc.keyframes[0].position);
  expect(reversedDoc.keyframes[2].target).toEqual(originalDoc.keyframes[0].target);

  await page.getByTestId("timeline-reverse").click();
  await expect(page.getByTestId("timeline-note")).toContainText("REVERSED · 3 KEYS");
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "2.00");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("toggles camera timeline looping from the Director controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const loopButton = page.getByTestId("timeline-loop");
  const toggle = page.getByTestId("timeline-toggle");
  const time = page.getByTestId("timeline-time");
  await expect(loopButton).toHaveText("LOOP ON");
  await expect(loopButton).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("timeline-duration-input").fill("1");
  await page.getByTestId("timeline-apply-duration").click();
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("1.00s");

  await loopButton.click();
  await expect(loopButton).toHaveText("LOOP OFF");
  await expect(loopButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("timeline-note")).toContainText("LOOP OFF");

  const exportPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const exportPath = await (await exportPromise).path();
  expect(exportPath).toBeTruthy();
  const exported = JSON.parse(readFileSync(exportPath as string, "utf8"));
  expect(exported.loop).toBe(false);

  await toggle.click();
  await expect(toggle).toHaveText("PAUSE MOVE");
  await expect(toggle).toHaveText("PLAY MOVE", { timeout: 5000 });
  await expect(time).toHaveText("1.00s");

  await loopButton.click();
  await expect(loopButton).toHaveText("LOOP ON");
  await expect(loopButton).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 0.8);
  await expect(time).toHaveText("0.80s");
  await toggle.click();
  await expect(toggle).toHaveText("PAUSE MOVE");
  await expect.poll(async () => Number((await time.textContent())?.replace("s", "") ?? "9")).toBeLessThan(0.7);
  await page.getByTestId("timeline-stop").click();
  await expect(time).toHaveText("0.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("scales camera move playback speed from the Director controls", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const speed = page.getByTestId("timeline-speed");
  const toggle = page.getByTestId("timeline-toggle");
  const time = page.getByTestId("timeline-time");
  await expect(speed).toHaveValue("1");
  await expect(speed.locator("option")).toHaveText(["0.25x", "0.5x", "1x", "1.5x", "2x"]);

  await speed.selectOption("0.25");
  await expect(speed).toHaveValue("0.25");
  await expect(page.getByTestId("timeline-note")).toContainText("SPEED 0.25x");
  await toggle.click();
  await expect(toggle).toHaveText("PAUSE MOVE");
  await page.waitForTimeout(600);
  await toggle.click();
  await expect(toggle).toHaveText("PLAY MOVE");
  const slowTime = Number((await time.textContent())?.replace("s", "") ?? "0");
  expect(slowTime).toBeGreaterThan(0.02);
  expect(slowTime).toBeLessThan(0.6);
  await page.getByTestId("timeline-stop").click();
  await expect(time).toHaveText("0.00s");

  await page.getByTestId("timeline-loop").click();
  await page.getByTestId("timeline-duration-input").fill("1");
  await page.getByTestId("timeline-apply-duration").click();
  await expect(page.getByTestId("timeline-duration-readout")).toHaveText("1.00s");
  await expect(speed).toHaveValue("0.25");
  await speed.selectOption("2");
  await expect(speed).toHaveValue("2");
  await expect(page.getByTestId("timeline-note")).toContainText("SPEED 2x");
  await toggle.click();
  await expect(toggle).toHaveText("PLAY MOVE", { timeout: 2500 });
  await expect(time).toHaveText("1.00s");

  await page.getByTestId("timeline-preset").selectOption("dolly-in");
  await expect(speed).toHaveValue("2");
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("undoes and redoes Director timeline edits with coalesced drags", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const track = page.getByTestId("timeline-track");
  const undoButton = page.getByTestId("timeline-undo");
  const redoButton = page.getByTestId("timeline-redo");
  const history = page.getByTestId("timeline-history");
  const keyCount = page.getByTestId("timeline-key-count");
  const note = page.getByTestId("timeline-note");
  await expect(history).toHaveText("0U · 0R");
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();

  // A full key drag records a single undo entry, not one per pointer move.
  await track.scrollIntoViewIfNeeded();
  const middleKey = page.getByTestId("timeline-key-1");
  await expect(middleKey).toHaveAttribute("data-time", "3.00");
  const trackBox = await track.boundingBox();
  const keyBox = await middleKey.boundingBox();
  if (!trackBox || !keyBox) throw new Error("timeline track or key is not visible");
  const y = keyBox.y + keyBox.height / 2;
  await page.mouse.move(keyBox.x + keyBox.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width * 0.75, y, { steps: 10 });
  await page.mouse.up();
  await expect(middleKey).toHaveAttribute("data-time", "4.50");
  await expect(history).toHaveText("1U · 0R");
  await expect(undoButton).toBeEnabled();

  await undoButton.click();
  await expect(middleKey).toHaveAttribute("data-time", "3.00");
  await expect(note).toHaveText("UNDO");
  await expect(history).toHaveText("0U · 1R");
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeEnabled();

  await redoButton.click();
  await expect(middleKey).toHaveAttribute("data-time", "4.50");
  await expect(note).toHaveText("REDO");
  await expect(history).toHaveText("1U · 0R");

  await undoButton.click();
  await expect(middleKey).toHaveAttribute("data-time", "3.00");
  await expect(history).toHaveText("0U · 1R");

  // Adding a key and changing its easing each record one undo step.
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 1.5);
  await expect(page.getByTestId("timeline-time")).toHaveText("1.50s");
  await page.getByTestId("timeline-add-key").click();
  await expect(keyCount).toHaveText("4");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "1.50");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "ease-in-out");
  await expect(note).toHaveText("KEY ease-in-out · 1.50s");
  await expect(history).toHaveText("1U · 0R");
  await expect(redoButton).toBeDisabled();

  await page.getByTestId("timeline-easing").selectOption("hold");
  await page.getByTestId("timeline-apply-easing").click();
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "hold");
  await expect(note).toHaveText("EASE hold · 1.50s");
  await expect(history).toHaveText("2U · 0R");

  await undoButton.click();
  await expect(keyCount).toHaveText("4");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "ease-in-out");
  await expect(note).toHaveText("UNDO");
  await expect(history).toHaveText("1U · 1R");

  await redoButton.click();
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "hold");
  await expect(note).toHaveText("REDO");
  await expect(history).toHaveText("2U · 0R");

  await undoButton.click();
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-easing", "ease-in-out");
  await undoButton.click();
  await expect(keyCount).toHaveText("3");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "3.00");
  await expect(history).toHaveText("0U · 2R");
  await expect(undoButton).toBeDisabled();

  await redoButton.click();
  await expect(keyCount).toHaveText("4");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-time", "1.50");
  await expect(history).toHaveText("1U · 1R");

  // A new edit clears the redo stack.
  await page.getByTestId("timeline-seek").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 4.5);
  await page.getByTestId("timeline-add-key").click();
  await expect(keyCount).toHaveText("5");
  await expect(history).toHaveText("2U · 0R");
  await expect(redoButton).toBeDisabled();

  // Switching presets resets history.
  await page.getByTestId("timeline-preset").selectOption("dolly-in");
  await expect(keyCount).toHaveText("2");
  await expect(history).toHaveText("0U · 0R");
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
test("toggles edit-mode collider preview from scene physics metadata", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  const toggle = page.getByTestId("collider-preview-toggle");
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("collider-preview-status")).toHaveText("2 COLLIDERS");

  const previewSnapshot = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } };
      __gloamingColliderPreview?: { count?: number; wireCount?: number; visible?: boolean };
    };
    const group = host.__gloamingExperience?.scene.getObjectByName("gloaming-collider-preview") as {
      visible?: boolean;
      children?: Array<{ name?: string; position?: { y: number }; userData?: { nodeId?: string; shape?: string } }>;
    } | undefined;
    return {
      preview: host.__gloamingColliderPreview,
      groupVisible: group?.visible === true,
      wires: (group?.children ?? []).map((child) => ({
        name: child.name,
        nodeId: child.userData?.nodeId,
        shape: child.userData?.shape,
        y: child.position?.y,
      })),
    };
  });

  await expect.poll(previewSnapshot).toEqual({
    preview: { count: 2, wireCount: 1, visible: false },
    groupVisible: false,
    wires: [{ name: "collider-preview-1", nodeId: "sofa-01", shape: "box", y: 1.5 }],
  });

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toContainText("COLLIDERS ON");
  await expect.poll(previewSnapshot).toEqual({
    preview: { count: 2, wireCount: 1, visible: true },
    groupVisible: true,
    wires: [{ name: "collider-preview-1", nodeId: "sofa-01", shape: "box", y: 1.5 }],
  });

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toContainText("COLLIDERS");
  await expect.poll(async () => {
    const snapshot = await previewSnapshot();
    return { visible: snapshot.preview?.visible, groupVisible: snapshot.groupVisible };
  }).toEqual({ visible: false, groupVisible: false });
});
test("runs scene physics playback through createExperience", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&physics=1");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number; stepIndex?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1, stepIndex: physics?.stepIndex ?? -1 };
  })).toEqual({ active: true, bodyCount: 2, stepIndex: 0 });

  await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { setPlayMode(playing: boolean): void } };
    host.__gloamingExperience?.setPlayMode(true);
  });
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: { stepIndex?: number };
        scene: { traverse(callback: (object: unknown) => void): void };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics || (physics.stepIndex ?? 0) < 90) return false;
    let sofaY: number | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      const node = object as { userData?: { gloamingLegend?: { id?: string } }; position?: { y: number } };
      if (node.userData?.gloamingLegend?.id === "sofa-01" && node.position) sofaY = node.position.y;
    });
    return sofaY !== null && sofaY < 0.9 && sofaY > 0.3;
  }, undefined, { timeout: 30_000 });

  await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { setPlayMode(playing: boolean): void } };
    host.__gloamingExperience?.setPlayMode(false);
  });
  const snapshot = () => page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { physics?: { stepIndex?: number; active?: boolean } } };
    return { active: host.__gloamingExperience?.physics?.active === true, stepIndex: host.__gloamingExperience?.physics?.stepIndex ?? -1 };
  });
  const before = await snapshot();
  await page.waitForTimeout(250);
  const after = await snapshot();
  expect(after).toEqual(before);
  expect(after.stepIndex).toBeGreaterThanOrEqual(90);
});
test("casts rays and sets velocities through createExperience physics", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&physics=1");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1 };
  })).toEqual({ active: true, bodyCount: 2 });

  const ray = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: {
          castRay(
            origin: { x: number; y: number; z: number },
            direction: { x: number; y: number; z: number },
            maxDistance?: number,
            layerMask?: number,
          ): { nodeId: string; distance: number; point: { x: number; y: number; z: number } } | null;
        };
      };
    };
    return host.__gloamingExperience?.physics?.castRay(
      { x: 0, y: 3, z: -2.4 },
      { x: 0, y: -1, z: 0 },
      20,
    ) ?? null;
  });
  expect(ray).not.toBeNull();
  expect(ray!.nodeId).toBe("sofa-01");
  expect(ray!.distance).toBeGreaterThan(0.8);
  expect(ray!.distance).toBeLessThan(1.3);
  expect(ray!.point.x).toBeCloseTo(0, 5);
  expect(ray!.point.y).toBeCloseTo(1.95, 1);
  expect(ray!.point.z).toBeCloseTo(-2.4, 5);

  const controls = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: {
          applyImpulse(nodeId: string, impulse: { x: number; y: number; z: number }): boolean;
          setVelocity(nodeId: string, velocity: { x: number; y: number; z: number }): boolean;
        };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics) return null;
    return {
      unknown: physics.setVelocity("missing", { x: 1, y: 0, z: 0 }),
      staticBody: physics.applyImpulse("floor", { x: 1, y: 0, z: 0 }),
      applied: physics.setVelocity("sofa-01", { x: 2, y: 0, z: 0 }),
    };
  });
  expect(controls).toEqual({ unknown: false, staticBody: false, applied: true });

  await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { setPlayMode(playing: boolean): void } };
    host.__gloamingExperience?.setPlayMode(true);
  });
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: { stepIndex?: number };
        scene: { traverse(callback: (object: unknown) => void): void };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics || (physics.stepIndex ?? 0) < 8) return false;
    let sofaX: number | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      const node = object as { userData?: { gloamingLegend?: { id?: string } }; position?: { x: number } };
      if (node.userData?.gloamingLegend?.id === "sofa-01" && node.position) sofaX = node.position.x;
    });
    return sofaX !== null && sofaX > 0.1;
  }, undefined, { timeout: 15_000 });
  await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { setPlayMode(playing: boolean): void } };
    host.__gloamingExperience?.setPlayMode(false);
  });
});
test("sets angular controls and gravity through createExperience physics", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&physics=1");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1 };
  })).toEqual({ active: true, bodyCount: 2 });

  const controls = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: {
          setAngularVelocity(nodeId: string, angularVelocity: { x: number; y: number; z: number }): boolean;
          applyTorque(nodeId: string, torque: { x: number; y: number; z: number }): boolean;
          setGravity(gravity: { x: number; y: number; z: number }): boolean;
        };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics) return null;
    return {
      unknownAngular: physics.setAngularVelocity("missing", { x: 0, y: 1, z: 0 }),
      staticTorque: physics.applyTorque("floor", { x: 1, y: 0, z: 0 }),
      appliedAngular: physics.setAngularVelocity("sofa-01", { x: 0, y: 1.5, z: 0 }),
      appliedTorque: physics.applyTorque("sofa-01", { x: 100, y: 0, z: 0 }),
      gravity: physics.setGravity({ x: 0, y: -9.81, z: 0 }),
    };
  });
  expect(controls).toEqual({
    unknownAngular: false,
    staticTorque: false,
    appliedAngular: true,
    appliedTorque: true,
    gravity: true,
  });
});
test("moves kinematic nodes and removes bodies through createExperience physics", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"), {
    kinematicFloor: true,
  });
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&physics=1");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1 };
  })).toEqual({ active: true, bodyCount: 2 });

  const controls = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: {
          moveKinematic(
            nodeId: string,
            position: { x: number; y: number; z: number },
            rotation?: { x: number; y: number; z: number; w: number },
          ): boolean;
          removeBody(nodeId: string): boolean;
          setVelocity(nodeId: string, velocity: { x: number; y: number; z: number }): boolean;
        };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics) return null;
    return {
      unknownMove: physics.moveKinematic("missing", { x: 0, y: 1, z: 0 }),
      dynamicMove: physics.moveKinematic("sofa-01", { x: 0, y: 1, z: 0 }),
      movedKinematic: physics.moveKinematic("floor", { x: 0, y: 0.5, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }),
      unknownRemove: physics.removeBody("missing"),
      removed: physics.removeBody("sofa-01"),
      removedAgain: physics.removeBody("sofa-01"),
      removedVelocity: physics.setVelocity("sofa-01", { x: 1, y: 0, z: 0 }),
    };
  });
  expect(controls).toEqual({
    unknownMove: false,
    dynamicMove: false,
    movedKinematic: true,
    unknownRemove: false,
    removed: true,
    removedAgain: false,
    removedVelocity: false,
  });
});
test("adds and removes physics constraints through createExperience physics", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&physics=1");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1 };
  })).toEqual({ active: true, bodyCount: 2 });

  const controls = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: {
          addPointConstraint(
            nodeA: string,
            nodeB: string,
            worldPointA: { x: number; y: number; z: number },
            worldPointB: { x: number; y: number; z: number },
          ): number | null;
          addDistanceConstraint(
            nodeA: string,
            nodeB: string,
            worldPointA: { x: number; y: number; z: number },
            worldPointB: { x: number; y: number; z: number },
            minDistance: number,
            maxDistance: number,
            spring?: { frequency: number; damping: number },
          ): number | null;
          addHingeConstraint(
            nodeA: string,
            nodeB: string,
            worldPointA: { x: number; y: number; z: number },
            worldPointB: { x: number; y: number; z: number },
            axis: { x: number; y: number; z: number },
            limits?: { min: number; max: number },
          ): number | null;
          addSliderConstraint(
            nodeA: string,
            nodeB: string,
            worldPointA: { x: number; y: number; z: number },
            worldPointB: { x: number; y: number; z: number },
            axis: { x: number; y: number; z: number },
            limits?: { min: number; max: number },
          ): number | null;
          addSixDofConstraint(
            nodeA: string,
            nodeB: string,
            worldPointA: { x: number; y: number; z: number },
            worldPointB: { x: number; y: number; z: number },
            options: {
              axisX?: { x: number; y: number; z: number };
              axisY?: { x: number; y: number; z: number };
              linearLimits: Array<{ mode: "fixed" | "free" | "limited"; min?: number; max?: number }>;
              angularLimits: Array<{ mode: "fixed" | "free" | "limited"; min?: number; max?: number }>;
            },
          ): number | null;
          removeConstraint(constraintId: number): boolean;
        };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics) return null;
    const anchor = { x: 0, y: 1.95, z: -2.4 };
    const upper = { x: 0, y: 3, z: -2.4 };
    const pointId = physics.addPointConstraint("floor", "sofa-01", anchor, anchor);
    const distanceId = physics.addDistanceConstraint("floor", "sofa-01", upper, anchor, 0.5, 2.5, {
      frequency: 3,
      damping: 0.5,
    });
    const hingeId = physics.addHingeConstraint("floor", "sofa-01", anchor, upper, { x: 0, y: 0, z: 1 }, {
      min: -Math.PI / 4,
      max: Math.PI / 4,
    });
    const sliderId = physics.addSliderConstraint("floor", "sofa-01", anchor, upper, { x: 0, y: 1, z: 0 });
    const sixDofId = physics.addSixDofConstraint("floor", "sofa-01", anchor, upper, {
      linearLimits: [{ mode: "limited", min: -0.5, max: 0.5 }, { mode: "fixed" }, { mode: "fixed" }],
      angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
    });
    let invalidDistance = "";
    try {
      physics.addDistanceConstraint("floor", "sofa-01", anchor, anchor, 2, 1);
    } catch (error) {
      invalidDistance = error instanceof Error ? error.message : String(error);
    }
    let invalidSlider = "";
    try {
      physics.addSliderConstraint("floor", "sofa-01", anchor, upper, { x: 0, y: 1, z: 0 }, { min: 1, max: 2 });
    } catch (error) {
      invalidSlider = error instanceof Error ? error.message : String(error);
    }
    let invalidSixDof = "";
    try {
      physics.addSixDofConstraint("floor", "sofa-01", anchor, upper, {
        axisX: { x: 1, y: 0, z: 0 },
        axisY: { x: 2, y: 0, z: 0 },
        linearLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
        angularLimits: [{ mode: "fixed" }, { mode: "fixed" }, { mode: "fixed" }],
      });
    } catch (error) {
      invalidSixDof = error instanceof Error ? error.message : String(error);
    }
    return {
      unknownPoint: physics.addPointConstraint("missing", "sofa-01", anchor, anchor),
      samePoint: physics.addPointConstraint("sofa-01", "sofa-01", anchor, anchor),
      pointId,
      distanceId,
      hingeId,
      sliderId,
      sixDofId,
      invalidDistance,
      invalidSlider,
      invalidSixDof,
      removedPoint: pointId === null ? false : physics.removeConstraint(pointId),
      removedPointAgain: pointId === null ? true : physics.removeConstraint(pointId),
      removedDistance: distanceId === null ? false : physics.removeConstraint(distanceId),
      removedHinge: hingeId === null ? false : physics.removeConstraint(hingeId),
      removedSlider: sliderId === null ? false : physics.removeConstraint(sliderId),
      removedSixDof: sixDofId === null ? false : physics.removeConstraint(sixDofId),
    };
  });
  expect(controls).not.toBeNull();
  expect(controls!.unknownPoint).toBeNull();
  expect(controls!.samePoint).toBeNull();
  expect(controls!.pointId).toBeGreaterThan(0);
  expect(controls!.distanceId).toBeGreaterThan(0);
  expect(controls!.distanceId).not.toBe(controls!.pointId);
  expect(controls!.hingeId).toBeGreaterThan(0);
  expect(controls!.sliderId).toBeGreaterThan(0);
  expect(controls!.sixDofId).toBeGreaterThan(0);
  expect(controls!.invalidDistance).toMatch(/minDistance/);
  expect(controls!.invalidSlider).toMatch(/limits require/);
  expect(controls!.invalidSixDof).toMatch(/frame axes/);
  expect(controls!.removedPoint).toBe(true);
  expect(controls!.removedPointAgain).toBe(false);
  expect(controls!.removedDistance).toBe(true);
  expect(controls!.removedHinge).toBe(true);
  expect(controls!.removedSlider).toBe(true);
  expect(controls!.removedSixDof).toBe(true);
});
test("captures embedded frames through host command", async ({ page }) => {
  await page.route("**/embed-capture-host.html", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: '<!doctype html><html><body style="margin:0"><iframe id="viewer" src="/?backend=webgl2&embed=1" style="width:1280px;height:720px;border:0"></iframe></body></html>',
    });
  });
  await page.goto("/embed-capture-host.html");
  const frame = page.frameLocator("#viewer");
  await expect(frame.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");

  const capture = await page.evaluate(() => new Promise<Record<string, unknown>>((resolve) => {
    const target = document.querySelector("#viewer") as HTMLIFrameElement;
    const requestId = 77;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> | null;
      if (!data || data.source !== "gloaming-viewer" || data.type !== "capture-frame" || data.requestId !== requestId) return;
      window.removeEventListener("message", onMessage);
      resolve({
        dataUrlPrefix: typeof data.dataUrl === "string" ? data.dataUrl.slice(0, 22) : null,
        width: data.width,
        height: data.height,
        error: data.error ?? null,
      });
    };
    window.addEventListener("message", onMessage);
    target.contentWindow?.postMessage(
      { source: "gloaming-workbench", command: "capture-frame", requestId, width: 640, height: 360 },
      "*",
    );
  }));
  expect(capture).toEqual({ dataUrlPrefix: "data:image/png;base64,", width: 640, height: 360, error: null });

  const invalid = await page.evaluate(() => new Promise<Record<string, unknown>>((resolve) => {
    const target = document.querySelector("#viewer") as HTMLIFrameElement;
    const requestId = 78;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> | null;
      if (!data || data.source !== "gloaming-viewer" || data.type !== "capture-frame" || data.requestId !== requestId) return;
      window.removeEventListener("message", onMessage);
      resolve({ error: typeof data.error === "string" ? data.error : null });
    };
    window.addEventListener("message", onMessage);
    target.contentWindow?.postMessage(
      { source: "gloaming-workbench", command: "capture-frame", requestId, width: 0, height: 360 },
      "*",
    );
  }));
  expect(String(invalid.error)).toContain("捕获尺寸无效");
});
test("drags the embedded transform gizmo and right-drag looks in play mode", async ({ page }) => {
  await page.route("**/embed-gizmo-host.html", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: [
        "<!doctype html><html><body style=\"margin:0;overflow:hidden\">",
        "<iframe id=\"viewer\" src=\"/?backend=webgl2&embed=1\" style=\"position:fixed;inset:0;width:100vw;height:100vh;border:0\"></iframe>",
        "<script>",
        "window.__gizmoCommits = [];",
        "window.addEventListener('message', (event) => {",
        "  const data = event.data;",
        "  if (data && data.source === 'gloaming-viewer' && data.type === 'transform-commit') window.__gizmoCommits.push(data.commit);",
        "});",
        "window.postToViewer = (payload) => document.querySelector('#viewer').contentWindow.postMessage(payload, '*');",
        "</script></body></html>",
      ].join(""),
    });
  });
  await page.goto("/embed-gizmo-host.html");
  const viewer = page.frameLocator("#viewer");
  await expect(viewer.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(() => page.frames().some((frame) => frame.url().includes("embed=1"))).toBe(true);
  const child = page.frames().find((frame) => frame.url().includes("embed=1"))!;

  const readPose = () => child.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getCameraPose(): unknown } };
    return host.__gloamingExperience?.getCameraPose() ?? null;
  });
  const readSofaPosition = () => child.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: { traverse(callback: (object: { userData?: { gloamingLegend?: { id?: string } }; position?: { x: number; y: number; z: number } }) => void): void };
      };
    };
    let position: [number, number, number] | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      if (object.userData?.gloamingLegend?.id === "sofa-01" && object.position) {
        position = [object.position.x, object.position.y, object.position.z];
      }
    });
    return position;
  });

  const poseBeforeFocus = await readPose();
  await page.evaluate(() => {
    const host = window as unknown as { postToViewer(payload: unknown): void };
    host.postToViewer({ source: "gloaming-workbench", command: "set-selection", nodeIds: ["sofa-01"] });
    host.postToViewer({ source: "gloaming-workbench", command: "set-gizmo-mode", mode: "translate" });
    host.postToViewer({ source: "gloaming-workbench", command: "focus-selection" });
  });
  await expect.poll(readPose).not.toEqual(poseBeforeFocus);
  await child.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

  const geometry = await child.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        camera: { project(vector: { x: number; y: number; z: number }): { x: number; y: number; z: number } };
        renderer: { domElement: HTMLCanvasElement };
        scene: {
          traverse(callback: (object: {
            userData?: { gloamingLegend?: { id?: string } };
            position?: { clone(): { set(x: number, y: number, z: number): { x: number; y: number; z: number }; add(v: unknown): { x: number; y: number; z: number }; project(camera: unknown): { x: number; y: number; z: number }; x: number; y: number; z: number } };
            getWorldPosition(target: unknown): { clone(): { set(x: number, y: number, z: number): unknown; add(v: unknown): unknown; project(camera: unknown): { x: number; y: number; z: number } } };
          }) => void): void;
        };
      };
    };
    const instance = host.__gloamingExperience;
    if (!instance) return null;
    let target: {
      position: { clone(): { set(x: number, y: number, z: number): unknown; add(v: unknown): unknown; project(camera: unknown): { x: number; y: number; z: number } } };
      getWorldPosition(target: unknown): { clone(): { set(x: number, y: number, z: number): unknown; add(v: unknown): unknown; project(camera: unknown): { x: number; y: number; z: number } } };
    } | null = null;
    instance.scene.traverse((object) => {
      if (object.userData?.gloamingLegend?.id === "sofa-01" && object.getWorldPosition && object.position) {
        target = object as typeof target;
      }
    });
    if (!target) return null;
    const rect = instance.renderer.domElement.getBoundingClientRect();
    const origin = target.getWorldPosition(target.position.clone());
    const center = origin.clone().project(instance.camera);
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([x, y, z]) => {
      const endpoint = origin.clone().add(origin.clone().set(x!, y!, z!)).project(instance.camera);
      return { dx: ((endpoint.x - center.x) * rect.width) / 2, dy: (-(endpoint.y - center.y) * rect.height) / 2 };
    });
    axes.sort((a, b) => Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy));
    return {
      origin: { x: rect.left + ((center.x + 1) * rect.width) / 2, y: rect.top + ((1 - center.y) * rect.height) / 2 },
      axis: axes[0]!,
      canvasCenter: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    };
  });
  expect(geometry).not.toBeNull();
  const axisLength = Math.hypot(geometry!.axis.dx, geometry!.axis.dy);
  expect(axisLength).toBeGreaterThan(5);
  const direction = { x: geometry!.axis.dx / axisLength, y: geometry!.axis.dy / axisLength };
  const dragStart = { x: geometry!.origin.x + direction.x * 50, y: geometry!.origin.y + direction.y * 50 };
  const beforeDrag = await readSofaPosition();
  expect(beforeDrag).not.toBeNull();

  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + direction.x * 70, dragStart.y + direction.y * 70, { steps: 8 });
  await page.mouse.up();

  await expect.poll(() => page.evaluate(() => {
    const host = window as unknown as { __gizmoCommits?: Array<{ nodeId?: string; translation?: number[] }> };
    return host.__gizmoCommits?.some((commit) => commit.nodeId === "sofa-01") ?? false;
  })).toBe(true);
  const afterDrag = await readSofaPosition();
  expect(afterDrag).not.toBeNull();
  expect(Math.hypot(
    afterDrag![0] - beforeDrag![0],
    afterDrag![1] - beforeDrag![1],
    afterDrag![2] - beforeDrag![2],
  )).toBeGreaterThan(0.01);

  await page.evaluate(() => {
    const host = window as unknown as { postToViewer(payload: unknown): void };
    host.postToViewer({ source: "gloaming-workbench", command: "set-play-mode", playing: true });
  });
  await expect.poll(() => child.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { playing?: boolean } };
    return host.__gloamingExperience?.playing ?? false;
  })).toBe(true);
  const readCameraOrientation = () => child.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        camera: {
          position: { x: number; y: number; z: number };
          quaternion: { x: number; y: number; z: number; w: number };
        };
      };
    };
    const camera = host.__gloamingExperience?.camera;
    if (!camera) return null;
    return {
      position: [camera.position.x, camera.position.y, camera.position.z],
      quaternion: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
    };
  });
  const lookStart = await readCameraOrientation();
  expect(lookStart).not.toBeNull();
  await page.mouse.move(geometry!.canvasCenter.x, geometry!.canvasCenter.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(geometry!.canvasCenter.x + 160, geometry!.canvasCenter.y + 40, { steps: 6 });
  await page.mouse.up({ button: "right" });
  const lookEnd = await readCameraOrientation();
  expect(lookEnd).not.toBeNull();
  expect(Math.hypot(
    lookEnd!.position[0]! - lookStart!.position[0]!,
    lookEnd!.position[1]! - lookStart!.position[1]!,
    lookEnd!.position[2]! - lookStart!.position[2]!,
  )).toBeLessThan(0.02);
  const quaternionDot = Math.abs(
    lookStart!.quaternion[0]! * lookEnd!.quaternion[0]! +
    lookStart!.quaternion[1]! * lookEnd!.quaternion[1]! +
    lookStart!.quaternion[2]! * lookEnd!.quaternion[2]! +
    lookStart!.quaternion[3]! * lookEnd!.quaternion[3]!,
  );
  expect(2 * Math.acos(Math.min(1, quaternionDot))).toBeGreaterThan(0.1);
});
test("toggles scene physics preview through embedded host command", async ({ page }) => {
  const patchedGlb = withScenePhysics(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&embed=1");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await page.evaluate(() => {
    window.postMessage({ source: "gloaming-workbench", command: "set-physics-preview", enabled: true }, "*");
  });
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { physics?: { active?: boolean; bodyCount?: number; stepIndex?: number } };
    };
    const physics = host.__gloamingExperience?.physics;
    return { active: physics?.active === true, bodyCount: physics?.bodyCount ?? -1, stepIndex: physics?.stepIndex ?? -1 };
  }), { timeout: 30_000 }).toMatchObject({ active: true, bodyCount: 2 });
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        physics?: { stepIndex?: number };
        scene: { traverse(callback: (object: unknown) => void): void };
      };
    };
    const physics = host.__gloamingExperience?.physics;
    if (!physics || (physics.stepIndex ?? 0) < 90) return false;
    let sofaY: number | null = null;
    host.__gloamingExperience?.scene.traverse((object) => {
      const node = object as { userData?: { gloamingLegend?: { id?: string } }; position?: { y: number } };
      if (node.userData?.gloamingLegend?.id === "sofa-01" && node.position) sofaY = node.position.y;
    });
    return sofaY !== null && sofaY < 0.9 && sofaY > 0.3;
  }, undefined, { timeout: 30_000 });

  await page.evaluate(() => {
    window.postMessage({ source: "gloaming-workbench", command: "set-physics-preview", enabled: false }, "*");
  });
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { physics?: { active?: boolean } } };
    return host.__gloamingExperience?.physics?.active === true;
  })).toBe(false);
});
test("runs the interactive Merry Christmas WASM demo", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/?demo=christmas&backend=webgl2");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("xmas-hud")).toBeVisible();
  await expect(page.getByTestId("xmas-hud")).toHaveAttribute("data-status", "running", { timeout: 30_000 });
  const stats = page.getByTestId("xmas-stats");
  await expect(stats).toContainText("GIFTS 12");
  await expect(stats).toContainText("/14");
  await expect(stats).toContainText("PBR 18");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { materials?: string[] } };
    return host.__gloamingXmas?.materials ?? [];
  })).toEqual(["oak", "pine", "brass", "marble", "velvet", "gift-red", "gift-green", "plaster", "stone", "terracotta", "linen", "walnut", "leather", "ceramic", "knit", "brick", "snow", "frost"]);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } } };
    return Boolean(host.__gloamingExperience?.scene.getObjectByName("gloaming-xmas-root"));
  })).toBe(true);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } } };
    const scene = host.__gloamingExperience?.scene;
    return ["xmas-desk-top", "xmas-drawer-face-0", "xmas-drawer-face-1", "xmas-drawer-face-2", "xmas-drawer-polaroid", "xmas-drawer-candy-cane", "xmas-drawer-mini-gift", "xmas-brick-fireplace", "xmas-snow-drift-0", "xmas-snow-drift-1", "xmas-frost-window"]
      .every((name) => Boolean(scene?.getObjectByName(name)));
  })).toBe(true);
  expect(await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            type?: string;
            material?: { map?: unknown };
            geometry?: { getAttribute?(name: string): { count?: number } | undefined };
          } | undefined;
        };
      };
    };
    const scene = host.__gloamingExperience?.scene;
    const earth = scene?.getObjectByName("xmas-space-earth");
    const moon = scene?.getObjectByName("xmas-space-moon");
    const clouds = scene?.getObjectByName("xmas-space-clouds");
    const stars = scene?.getObjectByName("xmas-space-stars");
    return {
      earth: Boolean(earth?.material?.map) && earth?.type === "Mesh",
      moon: Boolean(moon?.material?.map) && moon?.type === "Mesh",
      clouds: Boolean(clouds?.material?.map) && clouds?.type === "Mesh",
      stars: stars?.type === "Points",
      starCount: stars?.geometry?.getAttribute?.("position")?.count ?? 0,
    };
  })).toEqual({ earth: true, moon: true, clouds: true, stars: true, starCount: 1600 });
  const bedParts = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            geometry?: { getAttribute?(name: string): { count?: number } | undefined };
          } | undefined;
        };
      };
    };
    const scene = host.__gloamingExperience?.scene;
    const names = ["xmas-bed-frame", "xmas-bed-headboard", "xmas-bed-mattress", "xmas-bed-blanket", "xmas-bed-flap", "xmas-postcard"];
    return {
      parts: names.every((name) => Boolean(scene?.getObjectByName(name))),
      blanketVertices: scene?.getObjectByName("xmas-bed-blanket")?.geometry?.getAttribute?.("position")?.count ?? 0,
    };
  });
  expect(bedParts.parts).toBe(true);
  expect(bedParts.blanketVertices).toBeGreaterThan(100);
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { status?: string; stepIndex?: number; candiesHit?: number } };
    return host.__gloamingXmas?.status === "running" && (host.__gloamingXmas.stepIndex ?? 0) > 30;
  });
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { candiesHit?: number; triggerEnterCount?: number; triggerStayCount?: number; triggerExitCount?: number };
    };
    return (host.__gloamingXmas?.candiesHit ?? 0) > 0
      && (host.__gloamingXmas?.triggerEnterCount ?? 0) > 0
      && (host.__gloamingXmas?.triggerStayCount ?? 0) > 0
      && (host.__gloamingXmas?.triggerExitCount ?? 0) > 0;
  }, null, { timeout: 15_000 });
  const xmasTriggerCounts = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingXmas?: { triggerEnterCount?: number; triggerStayCount?: number; triggerExitCount?: number };
    };
    return {
      enter: host.__gloamingXmas?.triggerEnterCount ?? 0,
      stay: host.__gloamingXmas?.triggerStayCount ?? 0,
      exit: host.__gloamingXmas?.triggerExitCount ?? 0,
    };
  });
  expect(xmasTriggerCounts.enter).toBeGreaterThan(0);
  expect(xmasTriggerCounts.stay).toBeGreaterThan(0);
  expect(xmasTriggerCounts.exit).toBeGreaterThan(0);

  await page.keyboard.press("b");
  await expect(stats).toContainText("BURSTS 1");
  await page.keyboard.press("g");
  await expect(stats).toContainText("ZERO-G");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { zeroGravity?: boolean } };
    return host.__gloamingXmas?.zeroGravity;
  })).toBe(true);
  await page.keyboard.press("e");
  await expect(stats).toContainText("WIREFRAME");
  const readPointCloud = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            type?: string;
            visible?: boolean;
            geometry?: { getAttribute?(name: string): { count?: number } | undefined };
          } | undefined;
        };
      };
    };
    const cloud = host.__gloamingExperience?.scene.getObjectByName("xmas-point-cloud");
    return {
      type: cloud?.type,
      visible: cloud?.visible,
      count: cloud?.geometry?.getAttribute?.("position")?.count ?? 0,
    };
  });
  const cloudOn = await readPointCloud();
  expect(cloudOn.type).toBe("Points");
  expect(cloudOn.visible).toBe(true);
  expect(cloudOn.count).toBeGreaterThan(300);
  await page.keyboard.press("e");
  await expect(stats).not.toContainText("WIREFRAME");
  expect((await readPointCloud()).visible).toBe(false);
  await page.keyboard.press("e");
  await expect(stats).toContainText("WIREFRAME");
  expect((await readPointCloud()).visible).toBe(true);
  await page.keyboard.press("h");
  await expect(page.getByTestId("xmas-hud")).toBeHidden();
  await expect(page.getByTestId("xmas-hud")).toHaveAttribute("data-hidden", "true");
  await page.keyboard.press("h");
  await expect(page.getByTestId("xmas-hud")).toBeVisible();

  const beforeReset = await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { stepIndex?: number } };
    return host.__gloamingXmas?.stepIndex ?? 0;
  });
  await page.keyboard.press("r");
  await expect(stats).toContainText("BURSTS 0");
  await expect(stats).not.toContainText("ZERO-G");
  await page.waitForFunction((previous) => {
    const host = window as unknown as { __gloamingXmas?: { status?: string; stepIndex?: number; burstCount?: number; zeroGravity?: boolean } };
    const state = host.__gloamingXmas;
    return state?.status === "running" && state.burstCount === 0 && state.zeroGravity === false && (state.stepIndex ?? Number.POSITIVE_INFINITY) < previous;
  }, beforeReset, { timeout: 15_000 });

  // Pointer picking: clicking a projected gift mesh bursts it and records the hit label.
  await page.keyboard.press("Escape");
  await expect(stats).toContainText("PAUSED");
  const pickPoint = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: { getObjectByName(name: string): { position: { clone(): { project(camera: unknown): { x: number; y: number } } } } | undefined };
        camera: unknown;
        renderer: { domElement: HTMLCanvasElement };
      };
    };
    const exp = host.__gloamingExperience;
    const gift = exp?.scene.getObjectByName("xmas-gift-2");
    if (!exp || !gift) return null;
    const projected = gift.position.clone().project(exp.camera);
    const rect = exp.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
  });
  expect(pickPoint).not.toBeNull();
  await page.mouse.click(pickPoint!.x, pickPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { burstCount?: number; lastHit?: string | null } };
    return host.__gloamingXmas?.burstCount === 1 && typeof host.__gloamingXmas.lastHit === "string";
  });
  await expect(stats).toContainText("BURSTS 1");
  await expect(stats).toContainText("LAST gift-");
  await page.keyboard.press("Escape");
  await expect(stats).not.toContainText("PAUSED");

  // Bed nook: clicking the projected blanket flap lifts it to reveal the postcard without bursting.
  const flapPoint = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            matrixWorld: { elements: ArrayLike<number> };
            position: { clone(): { set(x: number, y: number, z: number): { project(camera: unknown): { x: number; y: number } } } };
          } | undefined;
        };
        camera: unknown;
        renderer: { domElement: HTMLCanvasElement };
      };
    };
    const exp = host.__gloamingExperience;
    const flap = exp?.scene.getObjectByName("xmas-bed-flap");
    if (!exp || !flap) return null;
    const elements = flap.matrixWorld.elements;
    const projected = flap.position.clone().set(elements[12]!, elements[13]!, elements[14]!).project(exp.camera);
    const rect = exp.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
  });
  expect(flapPoint).not.toBeNull();
  await page.mouse.click(flapPoint!.x, flapPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { burstCount?: number; lastHit?: string | null; postcardRevealed?: boolean };
      __gloamingExperience?: { scene: { getObjectByName(name: string): { rotation: { x: number } } | undefined } };
    };
    const pivot = host.__gloamingExperience?.scene.getObjectByName("xmas-bed-flap-pivot");
    return host.__gloamingXmas?.lastHit === "bed-cover"
      && host.__gloamingXmas?.postcardRevealed === true
      && (pivot?.rotation.x ?? 0) < -0.5;
  });
  await expect(stats).toContainText("BURSTS 1");
  await expect(stats).toContainText("LAST bed-cover");
  await expect(stats).toContainText("POSTCARD");

  // Drawer desk: clicking a projected drawer face toggles it and damped spring slides it open without bursting.
  const drawerPoint = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            matrixWorld: { elements: ArrayLike<number> };
            position: { clone(): { set(x: number, y: number, z: number): { project(camera: unknown): { x: number; y: number } } } };
          } | undefined;
        };
        camera: unknown;
        renderer: { domElement: HTMLCanvasElement };
      };
    };
    const exp = host.__gloamingExperience;
    const face = exp?.scene.getObjectByName("xmas-drawer-face-1");
    if (!exp || !face) return null;
    const elements = face.matrixWorld.elements;
    const projected = face.position.clone().set(elements[12]!, elements[13]!, elements[14]!).project(exp.camera);
    const rect = exp.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
  });
  expect(drawerPoint).not.toBeNull();
  await page.mouse.click(drawerPoint!.x, drawerPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { burstCount?: number; lastHit?: string | null; drawers?: boolean[] };
      __gloamingExperience?: { scene: { getObjectByName(name: string): { position: { z: number } } | undefined } };
    };
    const group = host.__gloamingExperience?.scene.getObjectByName("xmas-drawer-group-1");
    return host.__gloamingXmas?.lastHit === "drawer-1"
      && host.__gloamingXmas?.drawers?.[1] === true
      && (group?.position.z ?? 0) > 0.2;
  });
  await expect(stats).toContainText("BURSTS 1");
  await expect(stats).toContainText("LAST drawer-1");
  await expect(stats).toContainText("DRAWERS 1/3");

  // Vinyl player and aft-cabin airlock handwheel: P-07 interactive props.
  const p07Parts = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            material?: { map?: unknown };
          } | undefined;
        };
      };
    };
    const scene = host.__gloamingExperience?.scene;
    const names = [
      "xmas-vinyl-cabinet",
      "xmas-vinyl-top",
      "xmas-vinyl-deck",
      "xmas-vinyl-platter",
      "xmas-vinyl-record",
      "xmas-vinyl-grooves",
      "xmas-vinyl-tonearm",
      "xmas-vinyl-arm",
      "xmas-airlock-bulkhead",
      "xmas-airlock-frame",
      "xmas-airlock-door",
      "xmas-airlock-wheel",
      "xmas-airlock-hub",
      "xmas-airlock-lamp",
    ];
    return {
      parts: names.every((name) => Boolean(scene?.getObjectByName(name))),
      vinylFace: Boolean(scene?.getObjectByName("xmas-vinyl-grooves")?.material?.map),
    };
  });
  expect(p07Parts).toEqual({ parts: true, vinylFace: true });
  const projectXmasObject = (name: string) => page.evaluate((objectName) => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            matrixWorld: { elements: ArrayLike<number> };
            position: { clone(): { set(x: number, y: number, z: number): { project(camera: unknown): { x: number; y: number } } } };
          } | undefined;
        };
        camera: unknown;
        renderer: { domElement: HTMLCanvasElement };
      };
    };
    const exp = host.__gloamingExperience;
    const object = exp?.scene.getObjectByName(objectName);
    if (!exp || !object) return null;
    const elements = object.matrixWorld.elements;
    const projected = object.position.clone().set(elements[12]!, elements[13]!, elements[14]!).project(exp.camera);
    const rect = exp.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
  }, name);
  const vinylPoint = await projectXmasObject("xmas-vinyl-record");
  expect(vinylPoint).not.toBeNull();
  await page.mouse.click(vinylPoint!.x, vinylPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { lastHit?: string | null; vinylPlaying?: boolean };
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): { rotation?: { y: number } } | undefined;
        };
      };
    };
    const platter = host.__gloamingExperience?.scene.getObjectByName("xmas-vinyl-platter");
    const tonearm = host.__gloamingExperience?.scene.getObjectByName("xmas-vinyl-tonearm");
    return host.__gloamingXmas?.lastHit === "vinyl"
      && host.__gloamingXmas?.vinylPlaying === true
      && (platter?.rotation?.y ?? 0) > 0.15
      && (tonearm?.rotation?.y ?? 0) < -0.6;
  });
  await expect(stats).toContainText("BURSTS 1");
  await expect(stats).toContainText("· VINYL");
  await expect(stats).toContainText("LAST vinyl");
  const vinylStopPoint = await projectXmasObject("xmas-vinyl-record");
  expect(vinylStopPoint).not.toBeNull();
  await page.mouse.click(vinylStopPoint!.x, vinylStopPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { vinylPlaying?: boolean } };
    return host.__gloamingXmas?.vinylPlaying === false;
  });
  await expect(stats).not.toContainText("· VINYL");
  await expect(stats).toContainText("BURSTS 1");

  const airlockWheelPoint = await projectXmasObject("xmas-airlock-hub");
  expect(airlockWheelPoint).not.toBeNull();
  await page.mouse.click(airlockWheelPoint!.x, airlockWheelPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { airlockTurns?: number; airlockOpen?: boolean; lastHit?: string | null };
      __gloamingExperience?: { scene: { getObjectByName(name: string): { rotation?: { z: number } } | undefined } };
    };
    const wheel = host.__gloamingExperience?.scene.getObjectByName("xmas-airlock-wheel");
    return host.__gloamingXmas?.airlockTurns === 1
      && host.__gloamingXmas?.airlockOpen === false
      && host.__gloamingXmas?.lastHit === "airlock"
      && (wheel?.rotation?.z ?? 0) > 1;
  });
  await expect(stats).toContainText("AIRLOCK 1/3");
  await page.mouse.click(airlockWheelPoint!.x, airlockWheelPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { airlockTurns?: number; airlockOpen?: boolean } };
    return host.__gloamingXmas?.airlockTurns === 2 && host.__gloamingXmas?.airlockOpen === false;
  });
  await expect(stats).toContainText("AIRLOCK 2/3");
  await page.mouse.click(airlockWheelPoint!.x, airlockWheelPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { airlockTurns?: number; airlockOpen?: boolean };
      __gloamingExperience?: {
        scene: { getObjectByName(name: string): { rotation?: { y: number } } | undefined };
      };
    };
    const hinge = host.__gloamingExperience?.scene.getObjectByName("xmas-airlock-hinge");
    return host.__gloamingXmas?.airlockTurns === 3
      && host.__gloamingXmas?.airlockOpen === true
      && (hinge?.rotation?.y ?? 0) < -1.1;
  });
  await expect(stats).toContainText("AIRLOCK OPEN");
  expect(await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): {
            material?: { color?: { getHexString(): string }; emissive?: { getHexString(): string } };
          } | undefined;
        };
      };
    };
    const material = host.__gloamingExperience?.scene.getObjectByName("xmas-airlock-lamp")?.material;
    return { color: material?.color?.getHexString(), emissive: material?.emissive?.getHexString() };
  })).toEqual({ color: "45d483", emissive: "2ecc71" });
  const airlockOpenPoint = await projectXmasObject("xmas-airlock-hub");
  expect(airlockOpenPoint).not.toBeNull();
  await page.mouse.click(airlockOpenPoint!.x, airlockOpenPoint!.y);
  await page.waitForFunction(() => {
    const host = window as unknown as {
      __gloamingXmas?: { airlockTurns?: number; airlockOpen?: boolean };
      __gloamingExperience?: {
        scene: { getObjectByName(name: string): { rotation?: { y: number } } | undefined };
      };
    };
    const hinge = host.__gloamingExperience?.scene.getObjectByName("xmas-airlock-hinge");
    return host.__gloamingXmas?.airlockOpen === false
      && host.__gloamingXmas?.airlockTurns === 0
      && (hinge?.rotation?.y ?? -1) > -0.15;
  });
  await expect(stats).not.toContainText("AIRLOCK OPEN");
  await expect(stats).toContainText("BURSTS 1");

  // WASD navigation: holding W moves the camera and its look target together without changing orientation.
  const readXmasPose = () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { getCameraPose(): { position: number[]; target: number[] } };
    };
    return host.__gloamingExperience?.getCameraPose() ?? null;
  });
  const setXmasPose = (position: [number, number, number], target: [number, number, number]) => page.evaluate(({ nextPosition, nextTarget }) => {
    const host = window as unknown as {
      __gloamingExperience?: { setCameraPose(pose: { position: number[]; target: number[] }): void };
    };
    host.__gloamingExperience?.setCameraPose({ position: nextPosition, target: nextTarget });
  }, { nextPosition: position, nextTarget: target });
  const beforeCollisionWalk = await readXmasPose();
  expect(beforeCollisionWalk).not.toBeNull();
  await setXmasPose([-1.55, 1.6, 1.25], [-1.55, 1.6, -0.45]);
  await page.keyboard.down("w");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { blockedBy?: string | null } };
    return host.__gloamingXmas?.blockedBy === "tree-hearth";
  });
  await expect(stats).toContainText("BLOCKED tree-hearth");
  await page.waitForTimeout(300);
  const blockedTreePose = (await readXmasPose())!;
  expect(blockedTreePose.position[2]!).toBeGreaterThan(1.1);
  expect(blockedTreePose.position[2]!).toBeLessThan(1.2);
  await page.keyboard.up("w");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { blockedBy?: string | null } };
    return host.__gloamingXmas?.blockedBy === null;
  });
  await setXmasPose([3.9, 1.6, 3], [4.9, 1.6, 3]);
  await page.keyboard.down("w");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { blockedBy?: string | null } };
    return host.__gloamingXmas?.blockedBy === "wall";
  });
  await expect(stats).toContainText("BLOCKED wall");
  await page.waitForTimeout(300);
  const blockedWallPose = (await readXmasPose())!;
  expect(blockedWallPose.position[0]!).toBeLessThanOrEqual(4.2001);
  expect(blockedWallPose.position[0]!).toBeGreaterThan(4.19);
  await page.keyboard.up("w");
  await page.waitForFunction(() => {
    const host = window as unknown as { __gloamingXmas?: { blockedBy?: string | null } };
    return host.__gloamingXmas?.blockedBy === null;
  });
  await page.evaluate((pose) => {
    const host = window as unknown as {
      __gloamingExperience?: { setCameraPose(next: { position: number[]; target: number[] }): void };
    };
    host.__gloamingExperience?.setCameraPose({ position: pose.position, target: pose.target });
  }, beforeCollisionWalk!);
  const beforeWalk = await readXmasPose();
  await page.keyboard.down("w");
  await page.waitForTimeout(450);
  await page.keyboard.up("w");
  const afterWalk = await readXmasPose();
  expect(beforeWalk).not.toBeNull();
  expect(afterWalk).not.toBeNull();
  const walkDistance = Math.hypot(
    afterWalk!.position[0]! - beforeWalk!.position[0]!,
    afterWalk!.position[2]! - beforeWalk!.position[2]!,
  );
  expect(walkDistance).toBeGreaterThan(0.2);
  const walkX = afterWalk!.position[0]! - beforeWalk!.position[0]!;
  const walkZ = afterWalk!.position[2]! - beforeWalk!.position[2]!;
  expect(Math.abs((afterWalk!.target[0]! - beforeWalk!.target[0]!) - walkX)).toBeLessThan(0.02);
  expect(Math.abs((afterWalk!.target[2]! - beforeWalk!.target[2]!) - walkZ)).toBeLessThan(0.02);

  // Right-button drag orbits the view in place without moving the camera or triggering OrbitControls pan.
  const lookStart = (await readXmasPose())!;
  const canvasCenter = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingExperience?: { renderer: { domElement: HTMLCanvasElement } };
    };
    const rect = host.__gloamingExperience?.renderer.domElement.getBoundingClientRect();
    if (!rect) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  expect(canvasCenter).not.toBeNull();
  await page.mouse.move(canvasCenter!.x, canvasCenter!.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(canvasCenter!.x + 160, canvasCenter!.y + 40, { steps: 6 });
  await page.mouse.up({ button: "right" });
  const lookEnd = (await readXmasPose())!;
  expect(Math.hypot(
    lookEnd.position[0] - lookStart.position[0],
    lookEnd.position[1] - lookStart.position[1],
    lookEnd.position[2] - lookStart.position[2],
  )).toBeLessThan(0.02);
  expect(Math.hypot(
    lookEnd.target[0] - lookStart.target[0],
    lookEnd.target[1] - lookStart.target[1],
    lookEnd.target[2] - lookStart.target[2],
  )).toBeGreaterThan(0.5);
  const lookRadius = (pose: { position: number[]; target: number[] }) => Math.hypot(
    pose.target[0]! - pose.position[0]!,
    pose.target[1]! - pose.position[1]!,
    pose.target[2]! - pose.position[2]!,
  );
  expect(Math.abs(lookRadius(lookEnd) - lookRadius(lookStart))).toBeLessThan(0.05);

  // V flies the camera out into deep space for a 360° orbit and toggles back to the saved pose.
  const flightStart = (await readXmasPose())!;
  await page.keyboard.press("v");
  await expect(stats).toContainText("SPACE FLIGHT");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { spaceFlight?: boolean } };
    return host.__gloamingXmas?.spaceFlight;
  })).toBe(true);
  await page.waitForTimeout(1900);
  const flightPose = (await readXmasPose())!;
  expect(Math.hypot(
    flightPose.position[0]! - flightStart.position[0]!,
    flightPose.position[1]! - flightStart.position[1]!,
    flightPose.position[2]! - flightStart.position[2]!,
  )).toBeGreaterThan(3);
  expect(Math.hypot(flightPose.position[0]!, flightPose.position[2]!)).toBeGreaterThan(12);
  expect(Math.hypot(
    flightPose.target[0]! - 0,
    flightPose.target[1]! - 2,
    flightPose.target[2]! + 1,
  )).toBeLessThan(0.6);
  await page.keyboard.press("v");
  await expect(stats).not.toContainText("SPACE FLIGHT");
  const flightRestored = (await readXmasPose())!;
  expect(Math.hypot(
    flightRestored.position[0]! - flightStart.position[0]!,
    flightRestored.position[1]! - flightStart.position[1]!,
    flightRestored.position[2]! - flightStart.position[2]!,
  )).toBeLessThan(0.05);
  expect(Math.hypot(
    flightRestored.target[0]! - flightStart.target[0]!,
    flightRestored.target[1]! - flightStart.target[1]!,
    flightRestored.target[2]! - flightStart.target[2]!,
  )).toBeLessThan(0.05);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { spaceFlight?: boolean } };
    return host.__gloamingXmas?.spaceFlight;
  })).toBe(false);

  // F toggles pointer lock; Escape leaves pointer lock without pausing the simulation.
  await page.keyboard.press("f");
  await expect(stats).toContainText("POINTER LOCK");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { pointerLocked?: boolean } };
    return host.__gloamingXmas?.pointerLocked;
  })).toBe(true);
  await page.keyboard.press("Escape");
  await expect(stats).not.toContainText("POINTER LOCK");
  await expect(stats).not.toContainText("PAUSED");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { pointerLocked?: boolean; paused?: boolean } };
    return { locked: host.__gloamingXmas?.pointerLocked, paused: host.__gloamingXmas?.paused };
  })).toEqual({ locked: false, paused: false });

  // C crouches/restores the camera, Esc pauses/resumes simulation stepping, L toggles the fairy lights.
  const standingY = (await readXmasPose())!.position[1]!;
  await page.keyboard.press("c");
  await expect(stats).toContainText("CROUCH");
  const crouchedY = (await readXmasPose())!.position[1]!;
  expect(standingY - crouchedY).toBeGreaterThan(0.3);
  expect(standingY - crouchedY).toBeLessThan(0.8);
  await page.keyboard.press("c");
  await expect(stats).not.toContainText("CROUCH");
  expect(Math.abs((await readXmasPose())!.position[1]! - standingY)).toBeLessThan(0.02);

  await page.keyboard.press("Escape");
  await expect(stats).toContainText("PAUSED");
  const pausedStep = await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { stepIndex?: number } };
    return host.__gloamingXmas?.stepIndex ?? 0;
  });
  await page.waitForTimeout(350);
  const stillPausedStep = await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { stepIndex?: number } };
    return host.__gloamingXmas?.stepIndex ?? -1;
  });
  expect(stillPausedStep).toBe(pausedStep);
  await page.keyboard.press("Escape");
  await expect(stats).not.toContainText("PAUSED");
  await page.waitForFunction((previous) => {
    const host = window as unknown as { __gloamingXmas?: { paused?: boolean; stepIndex?: number } };
    return host.__gloamingXmas?.paused === false && (host.__gloamingXmas.stepIndex ?? 0) > previous;
  }, pausedStep, { timeout: 10_000 });

  await page.keyboard.press("l");
  await expect(stats).toContainText("LIGHTS OFF");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { lightsOn?: boolean } };
    return host.__gloamingXmas?.lightsOn;
  })).toBe(false);
  await page.keyboard.press("l");
  await expect(stats).not.toContainText("LIGHTS OFF");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { lightsOn?: boolean } };
    return host.__gloamingXmas?.lightsOn;
  })).toBe(true);

  // T shakes the tree/bells and jolts gifts, M toggles the procedural Jingle Bells loop.
  await page.keyboard.press("t");
  await expect(stats).toContainText("BELLS 1");
  await page.keyboard.press("t");
  await expect(stats).toContainText("BELLS 2");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { bellsRung?: number } };
    return host.__gloamingXmas?.bellsRung;
  })).toBe(2);
  await page.keyboard.press("m");
  await expect(stats).toContainText("MUSIC Jingle Bells");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { musicOn?: boolean; musicTrack?: number; musicTrackName?: string } };
    return [host.__gloamingXmas?.musicOn, host.__gloamingXmas?.musicTrack, host.__gloamingXmas?.musicTrackName];
  })).toEqual([true, 0, "Jingle Bells"]);
  await page.keyboard.press("n");
  await expect(stats).toContainText("MUSIC Silent Night");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { musicOn?: boolean; musicTrack?: number } };
    return [host.__gloamingXmas?.musicOn, host.__gloamingXmas?.musicTrack];
  })).toEqual([true, 1]);
  await page.keyboard.press("n");
  await expect(stats).toContainText("MUSIC Deck the Halls");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { musicOn?: boolean; musicTrack?: number } };
    return [host.__gloamingXmas?.musicOn, host.__gloamingXmas?.musicTrack];
  })).toEqual([true, 2]);
  await page.keyboard.press("n");
  await expect(stats).toContainText("MUSIC Jingle Bells");
  await page.keyboard.press("m");
  await expect(stats).not.toContainText("MUSIC");
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { musicOn?: boolean } };
    return host.__gloamingXmas?.musicOn;
  })).toBe(false);

  // B-06 accessibility: high-contrast HUD toggle and remappable action keys.
  const xmasHud = page.getByTestId("xmas-hud");
  await page.getByTestId("xmas-bindings").locator("summary").click();
  await page.getByTestId("xmas-contrast-toggle").click();
  await expect(xmasHud).toHaveAttribute("data-contrast", "high");
  await expect(stats).toContainText("HIGH CONTRAST");
  await page.getByTestId("xmas-contrast-toggle").click();
  await expect(xmasHud).toHaveAttribute("data-contrast", "normal");
  await expect(stats).not.toContainText("HIGH CONTRAST");
  const readBurstCount = () => page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { burstCount?: number } };
    return host.__gloamingXmas?.burstCount ?? 0;
  });
  const beforeRemapBurst = await readBurstCount();
  await page.getByTestId("xmas-bind-burst").click();
  await expect(page.getByTestId("xmas-rebind-status")).toContainText("PRESS A KEY FOR BURST");
  await page.keyboard.press("q");
  await expect(page.getByTestId("xmas-rebind-status")).toHaveCount(0);
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { keyBindings?: Record<string, string>; rebindAction?: string | null } };
    return [host.__gloamingXmas?.keyBindings?.burst, host.__gloamingXmas?.rebindAction];
  })).toEqual(["q", null]);
  await page.keyboard.press("b");
  await page.waitForTimeout(300);
  expect(await readBurstCount()).toBe(beforeRemapBurst);
  await page.keyboard.press("q");
  await expect(stats).toContainText(`BURSTS ${beforeRemapBurst + 1}`);
  await page.getByTestId("xmas-bindings-reset").click();
  expect(await page.evaluate(() => {
    const host = window as unknown as { __gloamingXmas?: { keyBindings?: Record<string, string> } };
    return host.__gloamingXmas?.keyBindings?.burst;
  })).toBe("b");
  await page.keyboard.press("b");
  await expect(stats).toContainText(`BURSTS ${beforeRemapBurst + 2}`);
  await page.getByTestId("xmas-bindings").locator("summary").click();

  // P-12 produced director moves: one click switches aspect and plays a baked 10s five-key move.
  const xmasPoseError = (
    pose: { position: number[]; target: number[] },
    expected: { position: number[]; target: number[] },
  ) => Math.hypot(
    pose.position[0]! - expected.position[0]!,
    pose.position[1]! - expected.position[1]!,
    pose.position[2]! - expected.position[2]!,
    pose.target[0]! - expected.target[0]!,
    pose.target[1]! - expected.target[1]!,
    pose.target[2]! - expected.target[2]!,
  );
  const seekTimelineTo = async (value: number) => {
    await page.getByTestId("timeline-seek").evaluate((element, target) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(target));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  };
  await page.getByTestId("director-move-16x9").click();
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "16:9");
  await expect(page.getByTestId("timeline-preset")).toHaveValue("christmas-16x9");
  await expect(page.getByTestId("director-move-16x9")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("5");
  await expect(page.getByTestId("timeline-toggle")).toHaveText("PAUSE MOVE");
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && Math.abs(rect.width / rect.height - 16 / 9) < 0.05;
  });
  await page.waitForFunction(() => Number.parseFloat(document.querySelector("[data-testid='timeline-time']")?.textContent ?? "0") > 0.2);
  const wideMovePose = (await readXmasPose())!;
  expect(Math.hypot(
    wideMovePose.position[0]! - 0.6,
    wideMovePose.position[1]! - 1.9,
    wideMovePose.position[2]! - 4.15,
  )).toBeGreaterThan(0.02);
  await page.getByTestId("timeline-stop").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await expect(page.getByTestId("timeline-toggle")).toHaveText("PLAY MOVE");
  const wideStartPose = (await readXmasPose())!;
  expect(Math.hypot(
    wideStartPose.position[0]! - 0.6,
    wideStartPose.position[1]! - 1.9,
    wideStartPose.position[2]! - 4.15,
  )).toBeLessThan(0.02);
  await expect(page.getByTestId("timeline-seek")).toHaveAttribute("max", "10");
  await seekTimelineTo(10);
  await expect(page.getByTestId("timeline-time")).toHaveText("10.00s");
  expect(xmasPoseError((await readXmasPose())!, { position: [2.15, 1.4, 3.05], target: [0.7, 1.1, -0.1] })).toBeLessThan(0.02);

  await page.getByTestId("director-move-9x16").click();
  await expect(page.getByTestId("viewport-shell")).toHaveAttribute("data-aspect", "9:16");
  await expect(page.getByTestId("timeline-preset")).toHaveValue("christmas-9x16");
  await expect(page.getByTestId("director-move-9x16")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("5");
  await expect(page.getByTestId("timeline-toggle")).toHaveText("PAUSE MOVE");
  await page.waitForFunction(() => {
    const host = document.querySelector("[data-testid='scene-canvas']");
    if (!host) return false;
    const rect = host.getBoundingClientRect();
    return rect.height > 0 && Math.abs(rect.width / rect.height - 9 / 16) < 0.05;
  });
  await page.waitForFunction(() => Number.parseFloat(document.querySelector("[data-testid='timeline-time']")?.textContent ?? "0") > 0.2);
  await page.getByTestId("timeline-stop").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  const tallStartPose = (await readXmasPose())!;
  expect(Math.hypot(
    tallStartPose.position[0]! - 0.55,
    tallStartPose.position[1]! - 1.05,
    tallStartPose.position[2]! - 4.05,
  )).toBeLessThan(0.02);
  await seekTimelineTo(10);
  await expect(page.getByTestId("timeline-time")).toHaveText("10.00s");
  expect(xmasPoseError((await readXmasPose())!, { position: [-0.5, 2.2, 3.6], target: [-1.5, 2.05, -0.45] })).toBeLessThan(0.02);
  await page.getByTestId("timeline-stop").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("applies clean-room cinematic post effects through WebGL2", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/?backend=webgl2");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("fx-status")).toHaveText("FX OFF");
  const canvasLocator = page.locator("[data-testid='scene-canvas'] canvas");
  await page.waitForTimeout(450);
  const baselineBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const readPost = () => page.evaluate(() => {
    const host = window as unknown as { __gloamingExperience?: { getPostSettings(): unknown } };
    return host.__gloamingExperience?.getPostSettings() ?? null;
  });
  expect(await readPost()).toBeNull();

  await page.getByTestId("fx-preset").selectOption("volumetric");
  await expect(page.getByTestId("fx-status")).toHaveText("FX VOLUMETRIC");
  const settings = await readPost() as {
    grade?: { preset?: string; intensity?: number };
    volumetric?: { enabled?: boolean; intensity?: number; samples?: number; center?: number[] };
    bloom?: { strength?: number };
    vignette?: number;
    grain?: number;
  } | null;
  expect(settings?.grade).toEqual({ preset: "warm", intensity: 0.75 });
  expect(settings?.volumetric).toMatchObject({ enabled: true, intensity: 0.55, samples: 24, center: [0.5, 0.55] });
  expect(settings?.bloom?.strength).toBeCloseTo(0.36, 5);
  expect(settings?.vignette).toBeCloseTo(0.28, 5);
  expect(settings?.grain).toBeCloseTo(0.035, 5);
  await page.waitForTimeout(500);
  const fxBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const { decodePng, compareScreenshots } = await import("../../tools/lib/png-compare.mjs");
  const diff = compareScreenshots(decodePng(baselineBuffer), decodePng(fxBuffer));
  expect(diff.meanPercent).toBeGreaterThan(0.8);
  expect(diff.over2PercentRatio).toBeGreaterThan(0.01);

  await page.getByTestId("fx-preset").selectOption("noir");
  await expect(page.getByTestId("fx-status")).toHaveText("FX NOIR");
  const noir = await readPost() as { grade?: { preset?: string; intensity?: number }; volumetric?: unknown } | null;
  expect(noir?.grade).toEqual({ preset: "noir", intensity: 1 });
  expect(noir?.volumetric).toBeUndefined();

  // Atmosphere preset enables the depth-aware raymarched volumetric fog pass.
  await page.getByTestId("fx-preset").selectOption("atmosphere");
  await expect(page.getByTestId("fx-status")).toHaveText("FX ATMOSPHERE");
  const atmosphere = await readPost() as {
    fog?: { enabled?: boolean; density?: number; steps?: number; maxDistance?: number };
    grade?: { preset?: string; intensity?: number };
    volumetric?: unknown;
  } | null;
  expect(atmosphere?.fog).toMatchObject({ enabled: true, density: 0.09, steps: 16, maxDistance: 14 });
  expect(atmosphere?.grade).toEqual({ preset: "warm", intensity: 0.7 });
  expect(atmosphere?.volumetric).toBeUndefined();
  await page.waitForTimeout(450);
  const atmosphereBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const fogDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(atmosphereBuffer));
  expect(fogDiff.meanPercent).toBeGreaterThan(0.5);
  expect(fogDiff.over2PercentRatio).toBeGreaterThan(0.005);

  // Anamorphic preset adds the horizontal lens-streak pass after bloom.
  await page.getByTestId("fx-preset").selectOption("anamorphic");
  await expect(page.getByTestId("fx-status")).toHaveText("FX ANAMORPHIC");
  const anamorphic = await readPost() as {
    anamorphic?: { enabled?: boolean; strength?: number; threshold?: number; tint?: number[]; stretch?: number };
    grade?: { preset?: string; intensity?: number };
    fog?: unknown;
    volumetric?: unknown;
  } | null;
  expect(anamorphic?.anamorphic).toEqual({
    enabled: true,
    strength: 0.9,
    threshold: 0.95,
    tint: [0.35, 0.55, 1],
    stretch: 0.4,
  });
  expect(anamorphic?.grade).toEqual({ preset: "cool", intensity: 0.55 });
  expect(anamorphic?.fog).toBeUndefined();
  expect(anamorphic?.volumetric).toBeUndefined();
  await page.waitForTimeout(450);
  const anamorphicBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const anamorphicDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(anamorphicBuffer));
  expect(anamorphicDiff.meanPercent).toBeGreaterThan(0.8);
  expect(anamorphicDiff.over2PercentRatio).toBeGreaterThan(0.008);

  // Fisheye preset enables the radial lens distortion + chromatic aberration pass.
  await page.getByTestId("fx-preset").selectOption("fisheye");
  await expect(page.getByTestId("fx-status")).toHaveText("FX FISHEYE");
  const fisheye = await readPost() as {
    lens?: { enabled?: boolean; distortion?: number; chromatic?: number; center?: number[] };
    grade?: { preset?: string; intensity?: number };
    anamorphic?: unknown;
    fog?: unknown;
  } | null;
  expect(fisheye?.lens).toEqual({ enabled: true, distortion: 0.55, chromatic: 0.012, center: [0.5, 0.5] });
  expect(fisheye?.grade).toEqual({ preset: "warm", intensity: 0.7 });
  expect(fisheye?.anamorphic).toBeUndefined();
  expect(fisheye?.fog).toBeUndefined();
  await page.waitForTimeout(450);
  const fisheyeBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const fisheyeDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(fisheyeBuffer));
  expect(fisheyeDiff.meanPercent).toBeGreaterThan(0.8);
  expect(fisheyeDiff.over2PercentRatio).toBeGreaterThan(0.008);

  // Halation preset adds the warm highlight-bleed pass after bloom.
  await page.getByTestId("fx-preset").selectOption("halation");
  await expect(page.getByTestId("fx-status")).toHaveText("FX HALATION");
  const halation = await readPost() as {
    halation?: { enabled?: boolean; strength?: number; threshold?: number; radius?: number; tint?: number[] };
    grade?: { preset?: string; intensity?: number };
    grain?: number;
    lens?: unknown;
    anamorphic?: unknown;
  } | null;
  expect(halation?.halation).toEqual({ enabled: true, strength: 0.85, threshold: 0.9, radius: 0.035, tint: [1, 0.36, 0.16] });
  expect(halation?.grade).toEqual({ preset: "teal-orange", intensity: 0.6 });
  expect(halation?.grain).toBeCloseTo(0.05, 5);
  expect(halation?.lens).toBeUndefined();
  expect(halation?.anamorphic).toBeUndefined();
  await page.waitForTimeout(450);
  const halationBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const halationDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(halationBuffer));
  expect(halationDiff.meanPercent).toBeGreaterThan(0.8);
  expect(halationDiff.over2PercentRatio).toBeGreaterThan(0.008);

  // Widescreen preset adds 2.39:1 matte bars (view aspect 16:9 -> ~25.6% of the frame is masked).
  await page.getByTestId("fx-preset").selectOption("widescreen");
  await expect(page.getByTestId("fx-status")).toHaveText("FX WIDESCREEN");
  const widescreen = await readPost() as {
    matte?: { enabled?: boolean; aspect?: number; feather?: number; opacity?: number };
    grade?: { preset?: string; intensity?: number };
    halation?: unknown;
    lens?: unknown;
  } | null;
  expect(widescreen?.matte).toEqual({ enabled: true, aspect: 2.39, feather: 0.004, opacity: 1 });
  expect(widescreen?.grade).toEqual({ preset: "warm", intensity: 0.75 });
  expect(widescreen?.halation).toBeUndefined();
  expect(widescreen?.lens).toBeUndefined();
  await page.waitForTimeout(450);
  const widescreenBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const widescreenDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(widescreenBuffer));
  expect(widescreenDiff.meanPercent).toBeGreaterThan(2);
  expect(widescreenDiff.over2PercentRatio).toBeGreaterThan(0.1);

  // Bleach-bypass preset runs the baked 17^3 color LUT pass after ColorGrade.
  await page.getByTestId("fx-preset").selectOption("bleach-bypass");
  await expect(page.getByTestId("fx-status")).toHaveText("FX BLEACH-BYPASS");
  const bleach = await readPost() as {
    lut?: { preset?: string; intensity?: number };
    grade?: { preset?: string; intensity?: number };
    grain?: number;
    matte?: unknown;
    lens?: unknown;
  } | null;
  expect(bleach?.lut).toEqual({ preset: "bleach-bypass", intensity: 1 });
  expect(bleach?.grade).toEqual({ preset: "warm", intensity: 0.35 });
  expect(bleach?.grain).toBeCloseTo(0.045, 5);
  expect(bleach?.matte).toBeUndefined();
  expect(bleach?.lens).toBeUndefined();
  await page.waitForTimeout(450);
  const bleachBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const bleachDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(bleachBuffer));
  expect(bleachDiff.meanPercent).toBeGreaterThan(0.8);
  expect(bleachDiff.over2PercentRatio).toBeGreaterThan(0.008);

  // Export the active procedural LUT as .cube, reject malformed imports, then round-trip a custom 2^3 cube.
  const [presetDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("fx-lut-export").click(),
  ]);
  expect(presetDownload.suggestedFilename()).toMatch(/^gloaming-bleach-bypass-.*\.cube$/);
  const presetCube = readFileSync((await presetDownload.path())!, "utf8");
  expect(presetCube).toContain('TITLE "bleach-bypass (GloamingLegend procedural LUT)"');
  expect(presetCube).toContain("LUT_3D_SIZE 17");
  await expect(page.getByTestId("fx-lut-note")).toHaveText("LUT EXPORTED · 17³");

  await page.getByTestId("fx-lut-file").setInputFiles({
    name: "broken.cube",
    mimeType: "text/plain",
    buffer: Buffer.from("LUT_3D_SIZE 2\n0 0 0\n"),
  });
  await expect(page.getByTestId("fx-lut-note")).toHaveText("LUT IMPORT FAILED");
  const afterBroken = await readPost() as { lut?: { preset?: string; custom?: unknown } } | null;
  expect(afterBroken?.lut?.preset).toBe("bleach-bypass");
  expect(afterBroken?.lut?.custom).toBeUndefined();

  const swapValues = [0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1];
  const customCube = [
    'TITLE "Channel Swap"',
    "LUT_3D_SIZE 2",
    "DOMAIN_MIN 0 0 0",
    "DOMAIN_MAX 1 1 1",
    "0 0 0", "0 0 1", "0 1 0", "0 1 1", "1 0 0", "1 0 1", "1 1 0", "1 1 1",
  ].join("\n") + "\n";
  await page.getByTestId("fx-lut-file").setInputFiles({
    name: "channel-swap.cube",
    mimeType: "text/plain",
    buffer: Buffer.from(customCube),
  });
  await expect(page.getByTestId("fx-lut-note")).toHaveText("LUT LOADED · 2³");
  await expect(page.getByTestId("fx-status")).toHaveText("FX CUSTOM LUT");
  await expect(page.getByTestId("fx-preset")).toHaveValue("custom");
  const custom = await readPost() as {
    lut?: { custom?: { size?: number; title?: string; values?: number[] }; preset?: string; intensity?: number };
    grade?: { preset?: string; intensity?: number };
  } | null;
  expect(custom?.lut?.preset).toBeUndefined();
  expect(custom?.lut?.intensity).toBe(1);
  expect(custom?.lut?.custom).toEqual({ size: 2, title: "Channel Swap", values: swapValues });
  expect(custom?.grade).toEqual({ preset: "warm", intensity: 0.35 });
  await page.waitForTimeout(450);
  const customBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const customDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(customBuffer));
  expect(customDiff.meanPercent).toBeGreaterThan(0.8);
  expect(customDiff.over2PercentRatio).toBeGreaterThan(0.008);

  const [customDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("fx-lut-export").click(),
  ]);
  expect(customDownload.suggestedFilename()).toMatch(/^gloaming-custom-.*\.cube$/);
  const exportedCustom = readFileSync((await customDownload.path())!, "utf8");
  expect(exportedCustom).toContain('TITLE "Channel Swap"');
  expect(exportedCustom).toContain("LUT_3D_SIZE 2");
  await expect(page.getByTestId("fx-lut-note")).toHaveText("LUT EXPORTED · 2³");

  // Motion-blur preset keeps static frames sharp and blurs while the camera move timeline drives the camera.
  await page.getByTestId("fx-preset").selectOption("motion-blur");
  await expect(page.getByTestId("fx-status")).toHaveText("FX MOTION-BLUR");
  const motion = await readPost() as {
    motionBlur?: { enabled?: boolean; strength?: number; samples?: number; maxBlur?: number; depthParallax?: number };
    grade?: { preset?: string; intensity?: number };
    lut?: unknown;
  } | null;
  expect(motion?.motionBlur).toEqual({ enabled: true, strength: 1.25, samples: 12, maxBlur: 0.035, depthParallax: 0.65 });
  expect(motion?.grade).toEqual({ preset: "warm", intensity: 0.7 });
  expect(motion?.lut).toBeUndefined();
  await page.waitForTimeout(450);
  const motionStaticBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  await page.getByTestId("timeline-toggle").click();
  await expect(page.getByTestId("timeline-toggle")).toContainText("PAUSE MOVE");
  await page.waitForTimeout(500);
  const motionMovingBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const motionDiff = compareScreenshots(decodePng(motionStaticBuffer), decodePng(motionMovingBuffer));
  expect(motionDiff.meanPercent).toBeGreaterThan(0.5);
  expect(motionDiff.over2PercentRatio).toBeGreaterThan(0.005);
  await page.getByTestId("timeline-toggle").click();
  await expect(page.getByTestId("timeline-toggle")).toContainText("PLAY MOVE");
  await page.getByTestId("timeline-stop").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");

  // Sky preset replaces far background pixels with a raymarched scattering gradient and cloud slab.
  await page.getByTestId("fx-preset").selectOption("sky");
  await expect(page.getByTestId("fx-status")).toHaveText("FX SKY");
  const sky = await readPost() as {
    sky?: {
      enabled?: boolean;
      intensity?: number;
      coverage?: number;
      density?: number;
      speed?: number;
      steps?: number;
      sunDirection?: number[];
      zenithColor?: number[];
      horizonColor?: number[];
      sunColor?: number[];
      cloudColor?: number[];
    };
    grade?: { preset?: string; intensity?: number };
    motionBlur?: unknown;
  } | null;
  expect(sky?.sky).toMatchObject({
    enabled: true,
    intensity: 1.05,
    coverage: 0.52,
    density: 0.6,
    speed: 0.14,
    steps: 12,
    zenithColor: [0.14, 0.3, 0.65],
    horizonColor: [0.86, 0.6, 0.42],
    sunColor: [1, 0.78, 0.5],
    cloudColor: [1, 0.97, 0.92],
  });
  expect(sky?.sky?.sunDirection?.[0]).toBeCloseTo(0.32075, 4);
  expect(sky?.sky?.sunDirection?.[1]).toBeCloseTo(0.83395, 4);
  expect(sky?.sky?.sunDirection?.[2]).toBeCloseTo(0.44905, 4);
  expect(sky?.grade).toEqual({ preset: "warm", intensity: 0.6 });
  expect(sky?.motionBlur).toBeUndefined();
  await page.waitForTimeout(450);
  const skyBuffer = await canvasLocator.screenshot({ timeout: 60_000 });
  const skyDiff = compareScreenshots(decodePng(baselineBuffer), decodePng(skyBuffer));
  expect(skyDiff.meanPercent).toBeGreaterThan(0.5);
  expect(skyDiff.over2PercentRatio).toBeGreaterThan(0.005);

  await page.getByTestId("fx-preset").selectOption("off");
  await expect(page.getByTestId("fx-status")).toHaveText("FX OFF");
  expect(await readPost()).toBeNull();
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("loads a splat through the scene asset registry via ?splatAsset=<id>", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  const patchedGlb = withSplatAssetRegistry(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?backend=webgl2&splatAsset=sample-lobby&splatScale=0.75&splatX=0.25");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingSplat?: { status?: string; assetId?: string; source?: string; splatCount?: number; url?: string };
    };
    return host.__gloamingSplat ?? null;
  }), { timeout: 90_000 }).toMatchObject({
    status: "ready",
    assetId: "sample-lobby",
    source: "registry",
    splatCount: 48,
  });
  const ready = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingSplat?: { status?: string; assetId?: string; source?: string; splatCount?: number; url?: string };
    };
    return host.__gloamingSplat ?? null;
  });
  expect(ready?.url).toMatch(/scenes\/interior\/sample-splat\.ply$/);
  const badge = page.getByTestId("splat-status");
  await expect(badge).toHaveAttribute("data-state", "ready");
  await expect(badge).toContainText("3DGS READY");
  await expect(badge).toContainText("48 SPLATS");

  // Unknown registry ids fail locally with a clear badge instead of downloading Spark or throwing console errors.
  await page.goto("/?backend=webgl2&splatAsset=missing-splat");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as { __gloamingSplat?: { status?: string } };
    return host.__gloamingSplat?.status ?? "";
  })).toBe("error");
  const missing = await page.evaluate(() => {
    const host = window as unknown as { __gloamingSplat?: Record<string, unknown> };
    return host.__gloamingSplat ?? null;
  });
  expect(missing).toMatchObject({ status: "error", assetId: "missing-splat", source: "registry" });
  expect(String(missing?.message)).toContain("was not found in the scene asset registry");
  const missingBadge = page.getByTestId("splat-status");
  await expect(missingBadge).toHaveAttribute("data-state", "error");
  await expect(missingBadge).toContainText("3DGS ERROR");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("renders a mixed PBR Christmas diorama with a 3DGS splat layer", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  const patchedGlb = withSplatAssetRegistry(readFileSync("apps/interior-viewer/public/scenes/interior/interior.glb"));
  await page.route("**/scenes/interior/interior.glb", async (route) => {
    await route.fulfill({ status: 200, contentType: "model/gltf-binary", body: patchedGlb });
  });

  await page.goto("/?demo=christmas&backend=webgl2&splatAsset=sample-lobby&splatScale=0.5&splatX=2.6&splatZ=-2.2");
  const canvas = page.getByTestId("scene-canvas");
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
  await expect(page.getByTestId("xmas-hud")).toHaveAttribute("data-status", "running", { timeout: 30_000 });
  await expect(page.getByTestId("xmas-stats")).toContainText("PBR 18");
  await expect.poll(async () => page.evaluate(() => {
    const host = window as unknown as {
      __gloamingSplat?: { status?: string; assetId?: string; source?: string; splatCount?: number };
    };
    return host.__gloamingSplat ?? null;
  }), { timeout: 90_000 }).toMatchObject({
    status: "ready",
    assetId: "sample-lobby",
    source: "registry",
    splatCount: 48,
  });
  const mixed = await page.evaluate(() => {
    const host = window as unknown as {
      __gloamingXmas?: { status?: string; materials?: string[] };
      __gloamingExperience?: {
        scene: {
          getObjectByName(name: string): { material?: { map?: unknown } } | undefined;
          children: unknown[];
        };
      };
    };
    const scene = host.__gloamingExperience?.scene;
    const fireplace = scene?.getObjectByName("xmas-brick-fireplace");
    return {
      xmasStatus: host.__gloamingXmas?.status,
      materials: host.__gloamingXmas?.materials?.length ?? 0,
      rootPresent: Boolean(scene?.getObjectByName("gloaming-xmas-root")),
      sceneryPresent: Boolean(scene?.getObjectByName("xmas-snow-drift-0")),
      pbrMapped: Boolean(fireplace?.material?.map),
      splatLayerChildren: scene?.children.length ?? 0,
    };
  });
  expect(mixed).toMatchObject({
    xmasStatus: "running",
    materials: 18,
    rootPresent: true,
    sceneryPresent: true,
    pbrMapped: true,
  });
  expect(mixed.splatLayerChildren).toBeGreaterThan(0);
  await expect(page.getByTestId("splat-status")).toHaveAttribute("data-state", "ready");
  await expect(page.getByTestId("splat-status")).toContainText("48 SPLATS");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("records the camera move timeline as downloadable WebM clips", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("sequence-resolution").selectOption("720p");
  const expectedSize = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="scene-canvas"]');
    const canvas = (host instanceof HTMLCanvasElement ? host : host?.querySelector("canvas")) as HTMLCanvasElement | null;
    if (!canvas) throw new Error("scene canvas not found");
    const aspect = canvas.width / canvas.height;
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    let width = aspect >= 1 ? even(720 * aspect) : 720;
    let height = aspect >= 1 ? 720 : even(720 / aspect);
    const longest = Math.max(width, height);
    if (longest > 4096) {
      const scale = 4096 / longest;
      width = even(width * scale);
      height = even(height * scale);
    }
    return `${width}x${height}`;
  });
  const record = page.getByTestId("timeline-record");
  const note = page.getByTestId("timeline-record-note");

  // Full timeline playback auto-stops at the end of the move and downloads a VP9/VP8 WebM (EBML magic).
  const autoDownload = page.waitForEvent("download", { timeout: 30_000 });
  await record.click();
  await expect(note).toContainText("RECORDING");
  await expect(note).toContainText(expectedSize);
  await expect(record).toContainText("STOP REC");
  const first = await autoDownload;
  expect(first.suggestedFilename()).toMatch(/^gloaming-move-.*\.webm$/);
  const firstBytes = readFileSync((await first.path())!);
  expect(firstBytes.length).toBeGreaterThan(1000);
  expect([...firstBytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  await expect(note).toContainText("WEBM SAVED");
  await expect(note).toContainText(expectedSize);
  await expect(record).toContainText("REC WEBM");
  await expect(page.getByTestId("timeline-toggle")).toContainText("PLAY MOVE");

  // Manual stop finalizes the current clip without waiting for the timeline to finish.
  const manualDownload = page.waitForEvent("download", { timeout: 15_000 });
  await record.click();
  await expect(note).toContainText("RECORDING");
  await page.waitForTimeout(700);
  await record.click();
  const second = await manualDownload;
  expect(second.suggestedFilename()).toMatch(/^gloaming-move-.*\.webm$/);
  const secondBytes = readFileSync((await second.path())!);
  expect(secondBytes.length).toBeGreaterThan(500);
  expect([...secondBytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  await expect(note).toContainText("WEBM SAVED");
  expect(consoleErrors).toEqual([]);
  await page.getByTestId("timeline-stop").click();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("drags and nudges camera keyframes on the editable timeline track", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const track = page.getByTestId("timeline-track");
  const middleKey = page.getByTestId("timeline-key-1");
  await expect(track).toBeVisible();
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-time", "0.00");
  await expect(middleKey).toHaveAttribute("data-time", "3.00");
  await expect(page.getByTestId("timeline-key-2")).toHaveAttribute("data-time", "6.00");

  // Drag the middle key from 3.00s to 75% of the 6s track -> 4.50s.
  await track.scrollIntoViewIfNeeded();
  const trackBox = await track.boundingBox();
  const keyBox = await middleKey.boundingBox();
  if (!trackBox || !keyBox) throw new Error("timeline track or key is not visible");
  const y = keyBox.y + keyBox.height / 2;
  await page.mouse.move(keyBox.x + keyBox.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width * 0.75, y, { steps: 10 });
  await page.mouse.up();
  await expect(middleKey).toHaveAttribute("data-time", "4.50");
  await expect(middleKey).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.50s");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY DRAGGED → 4.50s");
  await expect(page.getByTestId("timeline-new-time")).toHaveValue("4.50");
  await expect(page.getByTestId("timeline-key-count")).toHaveText("3");

  const exportedPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const exportedDoc = JSON.parse(readFileSync((await (await exportedPromise).path())!, "utf8")) as {
    duration: number;
    keyframes: Array<{ time: number }>;
  };
  expect(exportedDoc.duration).toBeCloseTo(6, 5);
  expect(exportedDoc.keyframes.map((frame) => frame.time)).toEqual([0, 4.5, 6]);

  // Keyboard nudge moves the focused key by +0.1s.
  await middleKey.focus();
  await page.keyboard.press("ArrowRight");
  await expect(middleKey).toHaveAttribute("data-time", "4.60");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.60s");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY NUDGED → 4.60s");

  // A plain click selects the first key and seeks the timeline to its time.
  await page.getByTestId("timeline-key-0").click();
  await expect(page.getByTestId("timeline-time")).toHaveText("0.00s");
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY SELECTED · 0.00s");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("snaps dragged camera keyframes to the selected timeline grid", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const track = page.getByTestId("timeline-track");
  const snap = page.getByTestId("timeline-snap");
  const middleKey = page.getByTestId("timeline-key-1");
  await expect(snap).toHaveValue("0");
  await expect(snap.locator("option")).toHaveText(["OFF", "0.1s", "0.25s", "0.5s", "1s"]);
  await track.scrollIntoViewIfNeeded();

  const dragMiddleTo = async (ratio: number) => {
    const trackBox = await track.boundingBox();
    const keyBox = await middleKey.boundingBox();
    if (!trackBox || !keyBox) throw new Error("timeline track or key is not visible");
    const y = keyBox.y + keyBox.height / 2;
    await page.mouse.move(keyBox.x + keyBox.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * ratio, y, { steps: 10 });
    await page.mouse.up();
  };

  await snap.selectOption("1");
  await expect(snap).toHaveValue("1");
  await expect(page.getByTestId("timeline-note")).toHaveText("SNAP 1s");
  await dragMiddleTo(0.7);
  await expect(middleKey).toHaveAttribute("data-time", "4.00");
  await expect(page.getByTestId("timeline-time")).toHaveText("4.00s");
  await expect(page.getByTestId("timeline-new-time")).toHaveValue("4.00");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY DRAGGED → 4.00s");

  await snap.selectOption("0.5");
  await expect(page.getByTestId("timeline-note")).toHaveText("SNAP 0.5s");
  await dragMiddleTo(0.72);
  await expect(middleKey).toHaveAttribute("data-time", "4.50");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY DRAGGED → 4.50s");

  await snap.selectOption("0");
  await expect(page.getByTestId("timeline-note")).toHaveText("SNAP OFF");
  await dragMiddleTo(0.7);
  await expect(middleKey).toHaveAttribute("data-time", "4.20");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("batch selects, eases and removes camera keyframes", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const key0 = page.getByTestId("timeline-key-0");
  const key1 = page.getByTestId("timeline-key-1");
  const key2 = page.getByTestId("timeline-key-2");
  const selectionCount = page.getByTestId("timeline-selection-count");
  await page.getByTestId("timeline-track").scrollIntoViewIfNeeded();
  await expect(selectionCount).toHaveText("0 SEL");
  await expect(page.getByTestId("timeline-apply-selected-easing")).toBeDisabled();
  await expect(page.getByTestId("timeline-remove-selected")).toBeDisabled();

  await key0.click({ modifiers: ["Control"] });
  await key2.click({ modifiers: ["Shift"] });
  await expect(key0).toHaveAttribute("data-selected", "true");
  await expect(key1).toHaveAttribute("data-selected", "false");
  await expect(key2).toHaveAttribute("data-selected", "true");
  await expect(selectionCount).toHaveText("2 SEL");
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY ADDED · 2 SEL");

  await page.getByTestId("timeline-easing").selectOption("hold");
  await page.getByTestId("timeline-apply-selected-easing").click();
  await expect(page.getByTestId("timeline-note")).toHaveText("EASE hold · 2 SEL");
  await expect(key0).toHaveAttribute("data-easing", "hold");
  await expect(key1).toHaveAttribute("data-easing", "ease-in-out");
  await expect(key2).toHaveAttribute("data-easing", "hold");

  const exportedPromise = page.waitForEvent("download");
  await page.getByTestId("timeline-export").click();
  const exportedDoc = JSON.parse(readFileSync((await (await exportedPromise).path())!, "utf8")) as {
    keyframes: Array<{ time: number; easing: string }>;
  };
  expect(exportedDoc.keyframes.map((frame) => frame.time)).toEqual([0, 3, 6]);
  expect(exportedDoc.keyframes.map((frame) => frame.easing)).toEqual(["hold", "ease-in-out", "hold"]);

  await page.getByTestId("timeline-remove-selected").click();
  await expect(page.getByTestId("timeline-key-count")).toHaveText("1");
  await expect(selectionCount).toHaveText("0 SEL");
  await expect(page.getByTestId("timeline-note")).toHaveText("REMOVED 2 KEYS");
  await expect(page.getByTestId("timeline-remove-selected")).toBeDisabled();

  await page.getByTestId("timeline-select-all").click();
  await expect(selectionCount).toHaveText("1 SEL");
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("timeline-remove-selected")).toBeDisabled();
  await page.getByTestId("timeline-clear-selection").click();
  await expect(selectionCount).toHaveText("0 SEL");
  await expect(page.getByTestId("timeline-key-0")).toHaveAttribute("data-selected", "false");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("shows and drags the 3D camera keyframe path", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  await page.getByTestId("timeline-track").scrollIntoViewIfNeeded();
  const pathToggle = page.getByTestId("timeline-path-toggle");
  await expect(pathToggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("timeline-path-status")).toHaveText("PATH OFF");

  const readKeyframes = async () => {
    const exportedPromise = page.waitForEvent("download");
    await page.getByTestId("timeline-export").click();
    const exportedDoc = JSON.parse(readFileSync((await (await exportedPromise).path())!, "utf8")) as {
      keyframes: Array<{ time: number; position: number[]; target: number[] }>;
    };
    return exportedDoc.keyframes;
  };
  const beforeFrames = await readKeyframes();

  await pathToggle.click();
  await expect(pathToggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("timeline-path-status")).toHaveText("DRAG HANDLE");
  await expect(page.getByTestId("timeline-note")).toHaveText("3D PATH ON");
  await expect.poll(() => page.evaluate(() => {
    const status = (window as unknown as {
      __gloamingTimelinePath?: { visible: boolean; keyCount: number; selectedCount: number };
    }).__gloamingTimelinePath;
    return status ? `${status.visible}:${status.keyCount}:${status.selectedCount}` : "missing";
  })).toBe("true:3:0");
  expect(await page.evaluate(() => {
    const win = window as unknown as {
      __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } };
    };
    return Boolean(win.__gloamingExperience?.scene.getObjectByName("gloaming-timeline-path-root"));
  })).toBe(true);

  // Step back from the anchor pose so all three orbit keyframes and the connecting path fit in view.
  expect(await page.evaluate(() => {
    const win = window as unknown as {
      __gloamingExperience?: {
        getCameraPose(): { position: number[]; target: number[]; fov?: number };
        setCameraPose(pose: { position: number[]; target: number[]; fov?: number }): boolean;
      };
    };
    const exp = win.__gloamingExperience;
    if (!exp) return false;
    const pose = exp.getCameraPose();
    const position = [
      pose.target[0]! + (pose.position[0]! - pose.target[0]!) * 2.4,
      pose.target[1]! + (pose.position[1]! - pose.target[1]!) * 2.4 + 2.5,
      pose.target[2]! + (pose.position[2]! - pose.target[2]!) * 2.4,
    ];
    return exp.setCameraPose({
      position,
      target: pose.target,
      ...(pose.fov !== undefined ? { fov: pose.fov } : {}),
    });
  })).toBe(true);

  const start = await page.evaluate(() => {
    const status = (window as unknown as {
      __gloamingTimelinePath?: { project(time: number): { x: number; y: number } | null };
    }).__gloamingTimelinePath;
    return status?.project(3) ?? null;
  });
  expect(start).toBeTruthy();
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? null, start!)).toBe("CANVAS");
  const canvasBox = await page.getByTestId("scene-canvas").boundingBox();
  const centerX = (canvasBox?.x ?? 0) + (canvasBox?.width ?? 0) / 2;
  const dragX = start!.x + (start!.x > centerX ? -45 : 45);
  const dragY = start!.y + 20;

  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => {
    const status = (window as unknown as {
      __gloamingTimelinePath?: { dragging: boolean; draggingTime: number | null; selectedCount: number };
    }).__gloamingTimelinePath;
    return status ? `${status.dragging}:${status.draggingTime}:${status.selectedCount}` : "missing";
  })).toBe("true:3:1");
  await expect(page.getByTestId("timeline-key-1")).toHaveAttribute("data-selected", "true");
  await page.mouse.move(dragX, dragY, { steps: 8 });
  await expect(page.getByTestId("timeline-note")).toHaveText("PATH POSE · 3.00s");
  await page.mouse.up();
  await expect(page.getByTestId("timeline-note")).toHaveText("PATH KEY · 3.00s");
  await expect.poll(() => page.evaluate(() => {
    const status = (window as unknown as { __gloamingTimelinePath?: { dragging: boolean } }).__gloamingTimelinePath;
    return status?.dragging ?? null;
  })).toBe(false);

  const afterFrames = await readKeyframes();
  expect(afterFrames.map((frame) => frame.time)).toEqual(beforeFrames.map((frame) => frame.time));
  expect(afterFrames[0]!.position).toEqual(beforeFrames[0]!.position);
  const moved = Math.hypot(
    afterFrames[1]!.position[0]! - beforeFrames[1]!.position[0]!,
    afterFrames[1]!.position[1]! - beforeFrames[1]!.position[1]!,
    afterFrames[1]!.position[2]! - beforeFrames[1]!.position[2]!,
  );
  expect(moved).toBeGreaterThan(0.05);

  await pathToggle.click();
  await expect(pathToggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("timeline-path-status")).toHaveText("PATH OFF");
  await expect(page.getByTestId("timeline-note")).toHaveText("3D PATH OFF");
  expect(await page.evaluate(() => {
    const win = window as unknown as {
      __gloamingTimelinePath?: unknown;
      __gloamingExperience?: { scene: { getObjectByName(name: string): unknown } };
    };
    return {
      status: win.__gloamingTimelinePath ?? null,
      root: Boolean(win.__gloamingExperience?.scene.getObjectByName("gloaming-timeline-path-root")),
    };
  })).toEqual({ status: null, root: false });
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("marquee selects camera keyframes on the timeline track", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const track = page.getByTestId("timeline-track");
  const key0 = page.getByTestId("timeline-key-0");
  const key1 = page.getByTestId("timeline-key-1");
  const key2 = page.getByTestId("timeline-key-2");
  await track.scrollIntoViewIfNeeded();
  await expect(page.getByTestId("timeline-selection-count")).toHaveText("0 SEL");
  const box = await track.boundingBox();
  expect(box).toBeTruthy();
  const y = box!.y + box!.height / 2;

  await page.mouse.move(box!.x + box!.width * 0.45, y);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.95, y, { steps: 6 });
  await expect(page.getByTestId("timeline-marquee")).toBeVisible();
  await expect(key1).toHaveAttribute("data-selected", "true");
  await expect(key0).toHaveAttribute("data-selected", "false");
  await expect(key2).toHaveAttribute("data-selected", "false");
  await expect(page.getByTestId("timeline-selection-count")).toHaveText("1 SEL");
  await page.mouse.up();
  await expect(page.getByTestId("timeline-marquee")).toHaveCount(0);
  await expect(page.getByTestId("timeline-note")).toHaveText("MARQUEE · 1 SEL");

  await page.keyboard.down("Control");
  await page.mouse.move(box!.x + box!.width * 0.95, y);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width + 20, y, { steps: 6 });
  await expect(page.getByTestId("timeline-marquee")).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up("Control");
  await expect(key0).toHaveAttribute("data-selected", "false");
  await expect(key1).toHaveAttribute("data-selected", "true");
  await expect(key2).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("timeline-selection-count")).toHaveText("2 SEL");
  await expect(page.getByTestId("timeline-note")).toHaveText("MARQUEE · 2 SEL");

  await page.getByTestId("timeline-clear-selection").click();
  await expect(page.getByTestId("timeline-selection-count")).toHaveText("0 SEL");
  await expect(key1).toHaveAttribute("data-selected", "false");
  await expect(key2).toHaveAttribute("data-selected", "false");
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});

test("applies custom cubic bezier speed curves to camera keyframes", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("scene-canvas")).toHaveAttribute("data-scene-ready", "true");
  const key0 = page.getByTestId("timeline-key-0");
  const key1 = page.getByTestId("timeline-key-1");
  const key2 = page.getByTestId("timeline-key-2");
  await page.getByTestId("timeline-track").scrollIntoViewIfNeeded();
  const readKeyframes = async () => {
    const exportedPromise = page.waitForEvent("download");
    await page.getByTestId("timeline-export").click();
    const exportedDoc = JSON.parse(readFileSync((await (await exportedPromise).path())!, "utf8")) as {
      keyframes: Array<{ time: number; easing: string; curve?: number[] }>;
    };
    return exportedDoc.keyframes;
  };
  const setCurve = async (values: [string, string, string, string]) => {
    const fields = ["x1", "y1", "x2", "y2"] as const;
    for (let index = 0; index < fields.length; index += 1) {
      await page.getByTestId(`timeline-curve-${fields[index]}`).fill(values[index]!);
    }
  };

  await key1.click({ modifiers: ["Control"] });
  await expect(page.getByTestId("timeline-select-all")).toBeEnabled();
  await setCurve(["0", "1", "0", "1"]);
  await page.getByTestId("timeline-apply-selected-curve").click();
  await expect(page.getByTestId("timeline-note")).toHaveText("CURVE · 1 SEL");
  await expect(key0).toHaveAttribute("data-easing", "ease-in-out");
  await expect(key1).toHaveAttribute("data-easing", "bezier");
  await expect(key2).toHaveAttribute("data-easing", "ease-in-out");
  let frames = await readKeyframes();
  expect(frames.map((frame) => frame.time)).toEqual([0, 3, 6]);
  expect(frames[1]!.easing).toBe("bezier");
  expect(frames[1]!.curve).toEqual([0, 1, 0, 1]);
  expect(frames[0]!.curve).toBeUndefined();
  expect(frames[2]!.curve).toBeUndefined();

  await key0.click();
  await expect(page.getByTestId("timeline-note")).toHaveText("KEY SELECTED · 0.00s");
  await setCurve(["0.2", "0.8", "0.4", "1"]);
  await page.getByTestId("timeline-apply-curve").click();
  await expect(page.getByTestId("timeline-note")).toHaveText("CURVE · 0.00s");
  await expect(key0).toHaveAttribute("data-easing", "bezier");
  frames = await readKeyframes();
  expect(frames[0]!.curve).toEqual([0.2, 0.8, 0.4, 1]);
  expect(frames[1]!.curve).toEqual([0, 1, 0, 1]);

  await key1.click({ modifiers: ["Control"] });
  await page.getByTestId("timeline-easing").selectOption("linear");
  await page.getByTestId("timeline-apply-selected-easing").click();
  await expect(page.getByTestId("timeline-note")).toHaveText("EASE linear · 1 SEL");
  await expect(key1).toHaveAttribute("data-easing", "linear");
  frames = await readKeyframes();
  expect(frames[1]!.easing).toBe("linear");
  expect(frames[1]!.curve).toBeUndefined();
  expect(frames[0]!.easing).toBe("bezier");
  expect(frames[0]!.curve).toEqual([0.2, 0.8, 0.4, 1]);
  expect(consoleErrors).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
});
