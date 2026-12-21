// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Upgrades a schemaVersion 1 Kyoto Lane scene to the Gate 0 schemaVersion 2 sample
// (textured PBR material slots, HDRI environment, AgX + post chain).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const [, , inputPath, outputPath] = process.argv;
if (!inputPath || !outputPath) {
  console.error("Usage: node tools/upgrade-kyoto-v2.mjs <kyoto-lane.scene.json> <kyoto-v2.scene.json>");
  process.exit(1);
}

const MATERIAL_FAMILIES = {
  asphalt: "asphalt",
  "road-center": "asphalt",
  gutter: "asphalt",
  "stone-base": "stone",
  "stone-tan": "stone",
  "stone-gray": "stone",
  "stone-brown": "stone",
  "stone-light": "stone",
  "stone-dark": "stone",
  "hill-earth": "stone",
  "roof-tile": "roof",
  "roof-tile-light": "roof",
  "plaster-white": "plaster",
  cloud: "plaster",
  "wood-dark": "wood",
  "wood-brown": "wood",
  "wood-weathered": "wood",
  vermilion: "wood",
  "vermilion-deep": "wood",
  bark: "wood",
  bronze: "metal",
  gold: "metal",
  "metal-dark": "metal",
  wire: "metal",
  "hill-olive": "foliage",
  "foliage-dark": "foliage",
  "foliage-olive": "foliage",
  "foliage-rust": "foliage",
};

const CLEARCOAT = new Set(["roof-tile", "roof-tile-light", "bronze", "gold", "metal-dark", "vermilion", "vermilion-deep", "wood-dark"]);

const base = JSON.parse(readFileSync(resolve(inputPath), "utf8"));
if (base.schemaVersion !== 1) {
  throw new Error(`Expected a schemaVersion 1 input scene, got ${base.schemaVersion}.`);
}

const boost = (value) => Math.min(0.98, Math.round(value * 1.16 * 1000) / 1000);
const upgradedMaterials = base.materials.map((material) => {
  const family = MATERIAL_FAMILIES[material.id];
  if (!family) throw new Error(`No Gate 0 texture family mapped for material '${material.id}'.`);
  const emissive = Array.isArray(material.emissive) && material.emissive.some((component) => component > 0);
  const next = {
    id: material.id,
    name: material.name,
    baseColor: [boost(material.baseColor[0]), boost(material.baseColor[1]), boost(material.baseColor[2]), material.baseColor[3]],
  };
  if (material.metallic !== undefined) next.metallic = material.metallic;
  if (material.roughness !== undefined) next.roughness = material.roughness;
  if (Array.isArray(material.emissive)) next.emissive = material.emissive;
  if (material.doubleSided === true) next.doubleSided = true;
  if (material.alphaMode !== undefined) next.alphaMode = material.alphaMode;
  if (material.alphaCutoff !== undefined) next.alphaCutoff = material.alphaCutoff;
  if (emissive) next.emissiveStrength = material.id === "cloud" ? 1.25 : 2.4;
  if (CLEARCOAT.has(material.id)) {
    next.clearcoat = material.id.startsWith("metal") || material.id === "bronze" || material.id === "gold" ? 0.35 : 0.28;
    next.clearcoatRoughness = 0.18;
  }
  next.textures = {
    baseColor: { assetId: `gate0-${family}-albedo` },
    normal: { assetId: `gate0-${family}-normal` },
    metallicRoughness: { assetId: `gate0-${family}-orm` },
    occlusion: { assetId: `gate0-${family}-orm` },
  };
  return next;
});

const environment = {
  backgroundColor: base.environment.backgroundColor,
  ambientColor: [1, 1, 1],
  ambientIntensity: 0.2,
  toneMapping: "agx",
  exposure: 1.1,
  preset: "custom",
  hdri: "gate0-sky-hdri",
  environmentIntensity: 1.35,
  rotationY: 0.6,
  post: {
    bloom: { threshold: 0.8, strength: 0.42, radius: 0.55 },
    ao: { enabled: true, radius: 0.45, intensity: 1.15 },
    dof: { enabled: false, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 },
    smaa: true,
    vignette: 0.1,
    grain: 0.012,
  },
};

const upgraded = {
  schemaVersion: 2,
  id: "kyoto-lane-v2",
  name: "Kyoto Lane v2 · Gate 0",
  nodes: base.nodes,
  materials: upgradedMaterials,
  environment,
};
if (Array.isArray(base.animations) && base.animations.length > 0) upgraded.animations = base.animations;

const resolvedOutput = resolve(outputPath);
mkdirSync(dirname(resolvedOutput), { recursive: true });
writeFileSync(resolvedOutput, `${JSON.stringify(upgraded, null, 2)}\n`);
console.log(`Wrote ${resolvedOutput}: ${upgraded.nodes.length} nodes, ${upgraded.materials.length} textured materials`);
