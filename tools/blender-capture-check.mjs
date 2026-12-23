// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Runs the M12 capture recipes (hdri-export, nerf-capture) through the real Blender worker with a tiny deterministic fixture.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

function readZipEntry(zip, wanted) {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("zip has no EOCD");
  let offset = zip.readUInt32LE(eocd + 16);
  const count = zip.readUInt16LE(eocd + 10);
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error("bad central directory");
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name === wanted) {
      const localNameLength = zip.readUInt16LE(localOffset + 26);
      const localExtraLength = zip.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const data = zip.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`unsupported zip method ${method}`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`zip is missing '${wanted}'`);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const work = resolve(root, "artifacts/m12/capture-check");
const profile = resolve(root, "artifacts/m12/blender-profile");
const worker = resolve(root, "tools/blender-worker.py");
const fixture = resolve(root, "tests/blender-fixtures/normalize.glb");

function findBlender() {
  if (process.env.GLOAMING_BLENDER) return process.env.GLOAMING_BLENDER;
  if (process.platform !== "win32") return null;
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const base = join(programFiles, "Blender Foundation");
  if (!existsSync(base)) return null;
  return [join(base, "Blender 4.5", "blender.exe"), join(base, "Blender 4.5.10", "blender.exe")].find((item) => existsSync(item)) ?? null;
}

const blender = findBlender();
if (!blender) {
  console.error("BL7003 Blender was not found. Set GLOAMING_BLENDER to blender.exe.");
  process.exit(2);
}

rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "out"), { recursive: true });
for (const name of ["scripts", "config", "extensions", "datafiles"]) mkdirSync(join(profile, name), { recursive: true });
copyFileSync(fixture, join(work, "input.glb"));
const environment = {
  ...process.env,
  BLENDER_USER_SCRIPTS: join(profile, "scripts"),
  BLENDER_USER_CONFIG: join(profile, "config"),
  BLENDER_USER_EXTENSIONS: join(profile, "extensions"),
  BLENDER_USER_DATAFILES: join(profile, "datafiles"),
};

function runJob(name, recipe, params, output, sourceFixture = fixture) {
  const jobPath = join(work, `${name}.job.json`);
  const resultPath = join(work, `${name}.result.json`);
  copyFileSync(sourceFixture, join(work, "input.glb"));
  writeFileSync(jobPath, `${JSON.stringify({ version: 1, id: `${name}-check`, input: "./input.glb", output, recipe, params }, null, 2)}\n`);
  execFileSync(blender, ["--background", "--factory-startup", "--python", worker, "--", "--job", jobPath, "--result", resultPath], {
    stdio: "pipe",
    timeout: 300_000,
    env: environment,
  });
  const result = JSON.parse(readFileSync(resultPath, "utf8"));
  if (result.status !== "ok") throw new Error(`${name}: ${result.error?.code} ${result.error?.message}`);
  return result;
}

const report = [];
let failed = false;
function check(name, callback) {
  try {
    report.push({ name, ...callback() });
    console.log(`PASS ${name}`);
  } catch (error) {
    failed = true;
    report.push({ name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : error}`);
  }
}

check("hdri-export", () => {
  const result = runJob("hdri", "hdri-export", { width: 128, height: 64, samples: 1 }, "out/sky.hdr");
  const file = join(work, "out", "sky.hdr");
  if (!existsSync(file)) throw new Error("hdri-export produced no file");
  const header = readFileSync(file).subarray(0, 10).toString("ascii");
  if (!header.startsWith("#?RADIANCE")) throw new Error(`unexpected HDR header '${header}'`);
  if (result.metrics.width !== 128 || result.metrics.height !== 64 || result.metrics.engine !== "CYCLES") {
    throw new Error(`unexpected metrics ${JSON.stringify(result.metrics)}`);
  }
  return { status: "ok", bytes: result.metrics.hdriBytes, blenderVersion: result.metrics.blenderVersion };
});

check("nerf-capture", () => {
  const result = runJob("nerf", "nerf-capture", { frames: 4, width: 64, height: 64, samples: 1, testEvery: 4 }, "out/nerf.zip");
  const file = join(work, "out", "nerf.zip");
  if (!existsSync(file)) throw new Error("nerf-capture produced no zip");
  const zip = readFileSync(file);
  for (const name of ["transforms_train.json", "transforms_test.json", "points3d.ply", "images/frame_000.png", "images/frame_003.png"]) {
    if (!zip.includes(Buffer.from(name))) throw new Error(`zip is missing '${name}'`);
  }
  const pointsPly = readZipEntry(zip, "points3d.ply");
  if (!pointsPly.subarray(0, 64).toString("ascii").startsWith("ply\nformat binary_little_endian 1.0")) {
    throw new Error("points3d.ply is not binary little-endian PLY");
  }
  const headerText = pointsPly.subarray(0, 512).toString("latin1");
  const vertexMatch = headerText.match(/element vertex (\d+)\r?\nproperty float x/);
  if (!vertexMatch || Number(vertexMatch[1]) <= 0) throw new Error("points3d.ply has no vertices");
  const headerEnd = pointsPly.indexOf(Buffer.from("end_header\n"));
  const expectedBytes = headerEnd + "end_header\n".length + Number(vertexMatch[1]) * 27;
  if (headerEnd < 0 || pointsPly.length !== expectedBytes) {
    throw new Error(`points3d.ply payload size mismatch: ${pointsPly.length} bytes, expected ${expectedBytes}`);
  }
  if (result.metrics.trainFrames !== 3 || result.metrics.testFrames !== 1 || result.metrics.frames !== 4) {
    throw new Error(`unexpected metrics ${JSON.stringify(result.metrics)}`);
  }
  if (!(result.metrics.focalPx > 0)) throw new Error("missing focal length");
  if (result.metrics.pointsFile !== "points3d.ply" || !(result.metrics.points > 0) || result.metrics.points !== Number(vertexMatch[1])) {
    throw new Error(`unexpected point cloud metrics ${JSON.stringify(result.metrics)}`);
  }
  return {
    status: "ok",
    trainFrames: result.metrics.trainFrames,
    testFrames: result.metrics.testFrames,
    points: result.metrics.points,
    pointsBytes: result.metrics.pointsBytes,
    zipBytes: result.metrics.zipBytes,
  };
});

check("pbr-bake", () => {
  const result = runJob("pbr", "pbr-bake", { size: 64 }, "out/pbr.zip", resolve(root, "tests/blender-fixtures/pbr-maps.glb"));
  const file = join(work, "out", "pbr.zip");
  if (!existsSync(file)) throw new Error("pbr-bake produced no zip");
  const zip = readFileSync(file);
  for (const name of ["albedo.png", "normal.png", "roughness.png", "ao.png", "metallic.png", "emissive.png", "pbr-bake.json"]) {
    if (!zip.includes(Buffer.from(name))) throw new Error(`zip is missing '${name}'`);
  }
  if (result.metrics.mapCount !== 6 || result.metrics.bakeSize !== 64 || result.metrics.maps.join(",") !== "albedo,normal,roughness,ao,metallic,emissive") {
    throw new Error(`unexpected metrics ${JSON.stringify(result.metrics)}`);
  }
  for (const [map, stats] of Object.entries(result.metrics.bakes ?? {})) {
    if (!(stats.bytes > 0) || !Number.isFinite(stats.mean)) throw new Error(`bake '${map}' has no pixels`);
  }
  // The pbr-maps fixture has metallic=0.8 and an orange emission; both maps must carry non-zero data.
  if (!(result.metrics.bakes.metallic.mean > 0.05) || !(result.metrics.bakes.emissive.mean > 0.05)) {
    throw new Error(`metallic/emissive bakes are empty: ${JSON.stringify(result.metrics.bakes)}`);
  }
  const maps = result.metrics.maps;
  return { status: "ok", bakeSize: result.metrics.bakeSize, maps, zipBytes: result.metrics.zipBytes, bakes: result.metrics.bakes };
});

writeFileSync(join(work, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.exit(failed ? 1 : 0);
