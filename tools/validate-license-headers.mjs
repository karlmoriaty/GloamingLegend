import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(resolve(root, "tools/license-header.manifest.json"), "utf8"));
const missing = [];
for (const entry of manifest.files) {
  const expected = manifest.headers[entry.kind];
  if (!expected) throw new Error(`Unknown header kind '${entry.kind}' for ${entry.path}.`);
  const content = readFileSync(resolve(root, entry.path), "utf8").replace(/^\uFEFF/, "");
  for (const line of expected) {
    if (!content.split(/\r?\n/).includes(line)) missing.push({ path: entry.path, line });
  }
}
if (missing.length > 0) {
  for (const item of missing) console.error(`MISSING ${item.path}: ${item.line}`);
  process.exit(1);
}
console.log(`License headers verified: ${manifest.files.length}/${manifest.files.length}.`);