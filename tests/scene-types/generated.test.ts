import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("generated scene types", () => {
  it("fails on duplicate node IDs without leaving generated output", () => {
    const directory = mkdtempSync(resolve(tmpdir(), "gloaming-types-"));
    try {
      const schema = read("schemas/scene.schema.json");
      const scene = JSON.parse(read("samples/InteriorScene/interior.scene.json"));
      scene.nodes.push({ ...scene.nodes[0] });
      const scenePath = resolve(directory, "scene.json");
      writeFileSync(scenePath, JSON.stringify(scene));
      const outputPath = resolve(directory, "out");
      const result = spawnSync(process.execPath, ["tools/generate-scene-types.mjs"], {
        cwd: root,
        env: {
          ...process.env,
          GLOAMING_SCENE_SCHEMA: resolve(root, "schemas/scene.schema.json"),
          GLOAMING_SCENE_SOURCE: scenePath,
          GLOAMING_SCENE_OUTPUT: outputPath,
        },
        encoding: "utf8",
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("duplicate id");
      expect(existsSync(resolve(outputPath, "interior.ts"))).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("contains the schema root and named unions", () => {
    const scene = read("packages/scene-types/src/generated/scene.ts");
    expect(scene).toContain("export interface SceneDocument");
    expect(scene).toContain("export type NodeKind");
    expect(scene).toContain("export type GeometryKind");
    expect(scene).toContain("export type LightKind");
    expect(scene).toContain("export type CameraKind");
    expect(scene).toContain("export type AlphaMode");
    expect(scene).not.toContain("\r\n");
    expect(scene.startsWith("/* AUTO-GENERATED")).toBe(true);
    expect(scene).toContain("SPDX-License-Identifier: Apache-2.0");
  });

  it("generates stable sorted interior IDs", () => {
    const source = JSON.parse(read("samples/InteriorScene/interior.scene.json"));
    const generated = read("packages/scene-types/src/generated/interior.ts");
    expect(generated).toContain("export const interiorSceneId = \"interior\" as const;");
    expect(generated).toContain("export const interiorNodeIds = {");
    expect(generated).toContain("export const interiorMaterialIds = {");
    expect(generated).not.toContain("interiorNodeIds = {\r\n");

    const nodeIds = source.nodes.map((node: { id: string }) => node.id).sort();
    const materialIds = source.materials.map((material: { id: string }) => material.id).sort();
    const generatedIds = [...generated.matchAll(/^  "([^"]+)": "[^"]+",$/gm)].map((match) => match[1]);
    expect(generatedIds).toEqual([...nodeIds, ...materialIds]);
  });

  it("can be exercised by strict TypeScript consumers", () => {
    const fixture = read("tests/scene-types/consumer.ts");
    expect(fixture).toContain("interiorNodeIds");
    expect(fixture).toContain("SceneDocument");
  });
});