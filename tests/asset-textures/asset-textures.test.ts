import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const textureTool = resolve(root, "tools/asset-textures.mjs");
const optimizeTool = resolve(root, "tools/asset-optimize.mjs");

async function writeTexturedGlb(path: string, width: number, height: number, copies: number) {
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      raw[offset] = x % 256;
      raw[offset + 1] = y % 256;
      raw[offset + 2] = (x ^ y) % 256;
      raw[offset + 3] = 255;
    }
  }
  const image = await sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const accessor = document.createAccessor("pos").setType("VEC3").setArray(positions).setBuffer(buffer);
  const scene = document.createScene("scene");
  const rootNode = document.createNode("root");
  scene.addChild(rootNode);
  for (let index = 0; index < copies; index += 1) {
    const texture = document.createTexture(`texture-${index}`).setImage(image).setMimeType("image/png");
    const material = document.createMaterial(`material-${index}`).setBaseColorTexture(texture);
    const primitive = document.createPrimitive().setAttribute("POSITION", accessor).setMaterial(material);
    const mesh = document.createMesh(`mesh-${index}`).addPrimitive(primitive);
    rootNode.addChild(document.createNode(`node-${index}`).setMesh(mesh));
  }
  await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(path, document);
}

function run(args: string[], cwd: string) {
  return execFileSync(process.execPath, args, { cwd, stdio: "pipe" }).toString("utf8");
}

describe("asset-textures", () => {
  it("reports duplicate texture groups and oversize warnings", async () => {
    const directory = mkdtempSync(join(tmpdir(), "gloaming-asset-textures-"));
    try {
      const source = join(directory, "duplicate.glb");
      await writeTexturedGlb(source, 64, 64, 2);
      const reportPath = join(directory, "report.json");
      run([textureTool, "--input", source, "--max-size", "64", "--report", reportPath], root);
      const report = JSON.parse(readFileSync(reportPath, "utf8"));

      expect(report.summary.count).toBe(2);
      expect(report.summary.duplicateGroups).toBe(1);
      expect(report.warnings.map((warning: { code: string }) => warning.code)).toEqual(
        expect.arrayContaining(["GL8001", "GL8002"]),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("resizes and converts textures to webp with explicit options", async () => {
    const directory = mkdtempSync(join(tmpdir(), "gloaming-asset-textures-"));
    try {
      const source = join(directory, "gradient.glb");
      await writeTexturedGlb(source, 64, 64, 1);
      const optimized = join(directory, "web.glb");
      run(
        [optimizeTool, "--input", source, "--output", optimized, "--texture-max", "32", "--texture-format", "webp"],
        root,
      );
      const reportPath = join(directory, "report.json");
      run([textureTool, "--input", optimized, "--report", reportPath], root);
      const report = JSON.parse(readFileSync(reportPath, "utf8"));

      expect(report.textures[0].width).toBe(32);
      expect(report.textures[0].height).toBe(32);
      expect(report.textures[0].mimeType).toBe("image/webp");
      expect(report.warnings).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects unsupported texture formats", async () => {
    const directory = mkdtempSync(join(tmpdir(), "gloaming-asset-textures-"));
    try {
      const source = join(directory, "gradient.glb");
      await writeTexturedGlb(source, 32, 32, 1);
      expect(() =>
        run([optimizeTool, "--input", source, "--output", join(directory, "bad.glb"), "--texture-format", "ktx2"], root),
      ).toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});