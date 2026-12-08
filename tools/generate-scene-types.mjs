// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { compile } from "json-schema-to-typescript";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const schemaPath = resolve(root, process.env.GLOAMING_SCENE_SCHEMA ?? "schemas/scene.schema.json");
const scenePath = resolve(root, process.env.GLOAMING_SCENE_SOURCE ?? "samples/InteriorScene/interior.scene.json");
const outputDirectory = resolve(root,
  process.env.GLOAMING_SCENE_OUTPUT ?? "packages/scene-types/src/generated");

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Cannot parse ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeAtomic(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, content, "utf8");
  renameSync(temporary, path);
}

function assertUniqueIds(items, kind) {
  const seen = new Set();
  for (const item of items) {
    if (typeof item?.id !== "string" || item.id.length === 0) {
      throw new Error(`${kind} contains an empty id.`);
    }
    if (seen.has(item.id)) throw new Error(`${kind} contains duplicate id '${item.id}'.`);
    seen.add(item.id);
  }
}

function literalKeys(ids) {
  return [...ids].sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
    .map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(id)},`)
    .join("\n");
}

function pascalCase(id) {
  return id.split(/[^a-zA-Z0-9]+/).filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

function lowerCamel(id) {
  const pascal = pascalCase(id);
  return pascal.length === 0 ? pascal : pascal[0].toLowerCase() + pascal.slice(1);
}

async function main() {
  const schema = readJson(schemaPath);
  schema.title = "SceneDocument";
  const generatedTypes = await compile(schema, "SceneDocument", {
    bannerComment: "/* AUTO-GENERATED — DO NOT EDIT. Run npm run generate:types. */\n// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>\n// SPDX-License-Identifier: Apache-2.0",
    format: true,
    style: { singleQuote: false, semi: true, tabWidth: 2, printWidth: 120 },
  });
  if (!generatedTypes.includes("export interface SceneDocument")) {
    throw new Error("Generated output does not contain the SceneDocument root type.");
  }
  const aliases = [
    "",
    'export type NodeKind = SceneNode["kind"];',
    'export type GeometryKind = Geometry["kind"];',
    'export type LightKind = Light["kind"];',
    'export type CameraKind = Camera["kind"];',
    'export type AlphaMode = NonNullable<Material["alphaMode"]>;',
    "",
  ].join("\n");
  writeAtomic(resolve(outputDirectory, "scene.ts"), `${generatedTypes.trimEnd()}\n${aliases}\n`);

  const scene = readJson(scenePath);
  assertUniqueIds(scene.nodes, "nodes");
  assertUniqueIds(scene.materials ?? [], "materials");
  const typePrefix = pascalCase(scene.id);
  const valuePrefix = lowerCamel(scene.id);
  const nodeIds = literalKeys(scene.nodes.map((node) => node.id));
  const materialIds = literalKeys((scene.materials ?? []).map((material) => material.id));
  const constants = [
    "/* AUTO-GENERATED — DO NOT EDIT. Run npm run generate:types. */",
    "// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>",
    "// SPDX-License-Identifier: Apache-2.0",
    "",
    `export const ${valuePrefix}SceneId = ${JSON.stringify(scene.id)} as const;`,
    "",
    `export const ${valuePrefix}NodeIds = {`,
    nodeIds,
    "} as const;",
    `export type ${typePrefix}NodeId = typeof ${valuePrefix}NodeIds[keyof typeof ${valuePrefix}NodeIds];`,
    "",
    `export const ${valuePrefix}MaterialIds = {`,
    materialIds,
    "} as const;",
    `export type ${typePrefix}MaterialId = typeof ${valuePrefix}MaterialIds[keyof typeof ${valuePrefix}MaterialIds];`,
    "",
  ].join("\n");
  writeAtomic(resolve(outputDirectory, "interior.ts"), constants);
  console.log(`Generated ${outputDirectory}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});