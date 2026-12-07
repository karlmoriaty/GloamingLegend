import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "apps/interior-viewer/public/scenes/interior/interior.glb");
mkdirSync(resolve(output, ".."), { recursive: true });
const result = spawnSync("dotnet", [
  "exec",
  "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll",
  "build",
  "samples/InteriorScene/interior.scene.cs",
  "--output",
  output,
], { cwd: root, stdio: "inherit" });
if (result.status !== 0) {
  console.error(`Interior GLB preparation failed with exit code ${result.status}.`);
  process.exit(result.status ?? 1);
}
console.log(`Prepared ${output}`);