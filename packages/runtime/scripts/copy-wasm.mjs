// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Copies the Emscripten-generated wasm module files next to the compiled runtime output.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src", "wasm");
const target = join(root, "dist", "wasm");
mkdirSync(target, { recursive: true });
for (const file of ["gloaming_jolt.js", "gloaming_jolt.wasm"]) {
  const from = join(source, file);
  if (!existsSync(from)) {
    throw new Error(`Missing WASM runtime file: ${from}. Run tools/build-jolt-wasm.ps1 first.`);
  }
  copyFileSync(from, join(target, file));
}
console.log("Copied gloaming_jolt.js and gloaming_jolt.wasm to packages/runtime/dist/wasm");
