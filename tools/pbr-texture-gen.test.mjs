// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decodePng } from "./lib/png-compare.mjs";
import {
  encodePng,
  evaluatePbrBudget,
  generateMaterial,
  MAP_CHANNELS,
  MAP_NAMES,
  MATERIAL_IDS,
  MATERIAL_SPECS,
  PBR_BUDGET_PROFILES,
  RUNTIME_MAPS_PER_MATERIAL,
} from "./pbr-texture-gen.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const work = join(root, "artifacts/m12/pbr-tests");

test("generates all map types deterministically with expected channel layouts", () => {
  assert.equal(MATERIAL_IDS.length, 18);
  assert.deepEqual(MATERIAL_IDS, [
    "oak", "pine", "brass", "marble", "velvet", "gift-red", "gift-green", "plaster", "stone", "terracotta", "linen",
    "walnut", "leather", "ceramic", "knit", "brick", "snow", "frost",
  ]);
  assert.deepEqual(MATERIAL_IDS, MATERIAL_SPECS.map((spec) => spec.id));
  const first = generateMaterial("oak", 64);
  const second = generateMaterial("oak", 64);
  for (const name of MAP_NAMES) {
    assert.equal(first.maps[name].width, 64);
    assert.equal(first.maps[name].height, 64);
    assert.equal(first.maps[name].channels, MAP_CHANNELS[name]);
    assert.equal(first.maps[name].data.length, 64 * 64 * MAP_CHANNELS[name]);
    assert.deepEqual(first.maps[name].data, second.maps[name].data);
  }
  const other = generateMaterial("pine", 64);
  assert.notDeepEqual(first.maps.albedo.data, other.maps.albedo.data);
  assert.notDeepEqual(first.maps.normal.data, other.maps.normal.data);
  for (const id of MATERIAL_IDS) {
    const generated = generateMaterial(id, 32);
    assert.equal(Object.keys(generated.maps).length, MAP_NAMES.length, id);
  }
  assert.throws(() => generateMaterial("unknown", 64), /Unknown procedural material/);
  assert.throws(() => generateMaterial("oak", 16), /32\.\.1024/);
});

test("PNG encoder produces valid 8-bit grayscale/RGB files that decode back identically", () => {
  const material = generateMaterial("gift-red", 64);
  const albedoPng = encodePng(64, 64, 3, material.maps.albedo.data);
  assert.deepEqual([...albedoPng.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(albedoPng.toString("ascii", 12, 16), "IHDR");
  assert.equal(albedoPng.readUInt32BE(16), 64);
  assert.equal(albedoPng.readUInt32BE(20), 64);
  assert.equal(albedoPng[24], 8);
  assert.equal(albedoPng[25], 2);
  const decodedAlbedo = decodePng(albedoPng);
  assert.equal(decodedAlbedo.width, 64);
  assert.equal(decodedAlbedo.height, 64);
  assert.equal(decodedAlbedo.channels, 3);
  assert.deepEqual(Buffer.from(decodedAlbedo.data), material.maps.albedo.data);

  const heightPng = encodePng(64, 64, 1, material.maps.height.data);
  assert.equal(heightPng[25], 0);
  const decodedHeight = decodePng(heightPng);
  assert.equal(decodedHeight.channels, 1);
  assert.deepEqual(Buffer.from(decodedHeight.data), material.maps.height.data);
  assert.throws(() => encodePng(64, 64, 2, Buffer.alloc(64 * 64 * 2)), /1 or 3 channels/);
  assert.throws(() => encodePng(64, 64, 1, Buffer.alloc(10)), /does not match/);
});

test("generated maps tile seamlessly and data maps satisfy material semantics", () => {
  const size = 64;
  for (const id of MATERIAL_IDS) {
    const material = generateMaterial(id, size);
    const albedo = material.maps.albedo.data;
    const height = material.maps.height.data;
    for (const [data, channels, label] of [[albedo, 3, "albedo"], [height, 1, "height"]]) {
      let seamX = 0;
      let innerX = 0;
      let seamY = 0;
      let innerY = 0;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const nextX = (x + 1) % size;
          const nextY = (y + 1) % size;
          const a = (y * size + x) * channels;
          const bx = (y * size + nextX) * channels;
          const by = (nextY * size + x) * channels;
          const dx = Math.abs(data[a] - data[bx]);
          const dy = Math.abs(data[a] - data[by]);
          if (x === size - 1) seamX += dx;
          else innerX += dx;
          if (y === size - 1) seamY += dy;
          else innerY += dy;
        }
      }
      const seamAvgX = seamX / size / channels;
      const innerAvgX = innerX / (size * (size - 1)) / channels;
      const seamAvgY = seamY / size / channels;
      const innerAvgY = innerY / (size * (size - 1)) / channels;
      assert.ok(seamAvgX <= innerAvgX * 2.2 + 1.5, `${id}.${label} x seam ${seamAvgX} vs ${innerAvgX}`);
      assert.ok(seamAvgY <= innerAvgY * 2.2 + 1.5, `${id}.${label} y seam ${seamAvgY} vs ${innerAvgY}`);
    }
    const normal = material.maps.normal.data;
    let lengthSum = 0;
    let zSum = 0;
    for (let index = 0; index < size * size; index += 1) {
      const nx = normal[index * 3] / 127.5 - 1;
      const ny = normal[index * 3 + 1] / 127.5 - 1;
      const nz = normal[index * 3 + 2] / 127.5 - 1;
      lengthSum += Math.hypot(nx, ny, nz);
      zSum += nz;
    }
    const count = size * size;
    assert.ok(lengthSum / count > 0.96 && lengthSum / count < 1.05, `${id} normal length ${lengthSum / count}`);
    assert.ok(zSum / count > 0.45, `${id} normal tilt too strong: ${zSum / count}`);
  }

  const mean = (buffer) => {
    let sum = 0;
    for (const value of buffer) sum += value;
    return sum / buffer.length / 255;
  };
  assert.ok(mean(generateMaterial("brass", size).maps.metallic.data) > 0.9, "brass should be metallic");
  assert.ok(mean(generateMaterial("oak", size).maps.metallic.data) < 0.02, "oak should be dielectric");
  assert.ok(mean(generateMaterial("marble", size).maps.roughness.data) < 0.45, "marble should be polished");
  assert.ok(mean(generateMaterial("velvet", size).maps.roughness.data) > 0.65, "velvet should be rough");
  const giftMetallic = mean(generateMaterial("gift-red", size).maps.metallic.data);
  assert.ok(giftMetallic > 0.03 && giftMetallic < 0.3, `gift metallic mean ${giftMetallic}`);

  // ORM packing: R = AO, G = roughness, B = metallic, byte-identical to the standalone maps.
  assert.equal(MAP_CHANNELS.orm, 3);
  assert.equal(RUNTIME_MAPS_PER_MATERIAL, 3);
  for (const id of ["oak", "brass", "linen"]) {
    const material = generateMaterial(id, size);
    for (let index = 0; index < size * size; index += 1) {
      assert.equal(material.maps.orm.data[index * 3], material.maps.ao.data[index], `${id} orm.R`);
      assert.equal(material.maps.orm.data[index * 3 + 1], material.maps.roughness.data[index], `${id} orm.G`);
      assert.equal(material.maps.orm.data[index * 3 + 2], material.maps.metallic.data[index], `${id} orm.B`);
    }
  }
});

test("CLI writes manifest, verifies generated files and reports tampering", () => {
  mkdirSync(work, { recursive: true });
  const out = join(work, "cli-out");
  const generated = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--out", out, "--size", "64"], { cwd: root, encoding: "utf8" });
  assert.equal(generated.status, 0, generated.stderr);
  assert.match(generated.stdout, /pbr-textures: ok mode=write materials=18 maps=126 resolution=64/);
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.origin, "procedural-original");
  assert.equal(manifest.resolution, 64);
  assert.equal(manifest.materials.length, 18);
  assert.deepEqual(manifest.maps, MAP_NAMES);
  assert.equal(manifest.materials[0].pixelHash.length, 64);
  const verified = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--out", out, "--size", "64", "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(verified.status, 0, verified.stderr);
  assert.match(verified.stdout, /mode=check/);
  writeFileSync(join(out, "brass", "albedo.png"), Buffer.from("corrupted"));
  const corrupted = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--out", out, "--size", "64", "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(corrupted.status, 1);
  assert.match(corrupted.stderr, /PBRT1001/);
  const unknown = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--bogus"], { cwd: root, encoding: "utf8" });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown option/);
});

test("PBR budget profiles accept desktop/cinematic and reject oversized or mobile libraries", () => {
  assert.deepEqual(Object.keys(PBR_BUDGET_PROFILES), ["mobile", "desktop", "cinematic"]);
  const ok = evaluatePbrBudget({ resolution: 256, materials: 18, bytes: 5_750_000, gpuBytes: 14_155_776 }, "desktop");
  assert.equal(ok.profile, "desktop");
  assert.equal(ok.status, "ok");
  assert.deepEqual(ok.checks.map((check) => check.name), ["resolution", "materials", "fileBytes", "gpuBytes"]);
  assert.ok(ok.checks.every((check) => check.ok));
  const fail = evaluatePbrBudget({ resolution: 512, materials: 24, bytes: 9_000_000, gpuBytes: 30_000_000 }, "desktop");
  assert.equal(fail.status, "fail");
  assert.ok(fail.checks.every((check) => !check.ok));
  assert.throws(() => evaluatePbrBudget({ resolution: 64, materials: 1, bytes: 1, gpuBytes: 1 }, "bogus"), /Unknown PBR budget profile/);

  const desktop = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--check", "--budget-profile", "desktop"], { cwd: root, encoding: "utf8" });
  assert.equal(desktop.status, 0, desktop.stderr);
  assert.match(desktop.stdout, /mode=check materials=18 maps=126 resolution=256 .*budget=desktop:ok/);
  const mobile = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--check", "--budget-profile", "mobile"], { cwd: root, encoding: "utf8" });
  assert.equal(mobile.status, 1);
  assert.match(mobile.stderr, /PBRT1002: PBR budget 'mobile' exceeded/);
  assert.match(mobile.stderr, /resolution|materials|fileBytes|gpuBytes/);
  const cinematic = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--check", "--budget-profile", "cinematic"], { cwd: root, encoding: "utf8" });
  assert.equal(cinematic.status, 0, cinematic.stderr);
  assert.match(cinematic.stdout, /budget=cinematic:ok/);
  const bogus = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--check", "--budget-profile", "bogus"], { cwd: root, encoding: "utf8" });
  assert.equal(bogus.status, 1);
  assert.match(bogus.stderr, /Unknown PBR budget profile/);
  const missing = spawnSync(process.execPath, ["tools/pbr-texture-gen.mjs", "--budget-profile"], { cwd: root, encoding: "utf8" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /--budget-profile requires/);
});
