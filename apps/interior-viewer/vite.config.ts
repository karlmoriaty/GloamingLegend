import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    // The viewer, @gloaminglegend/runtime and @sparkjsdev/spark must share one three.js module instance:
    // Spark registers shader chunks on THREE.ShaderChunk and requires WebGLRenderer internals from the same copy.
    dedupe: ["three"],
    alias: [
      { find: /^three$/, replacement: fileURLToPath(new URL("../../node_modules/three/build/three.module.js", import.meta.url)) },
      { find: /^three\/webgpu$/, replacement: fileURLToPath(new URL("../../node_modules/three/build/three.webgpu.js", import.meta.url)) },
      { find: /^three\/tsl$/, replacement: fileURLToPath(new URL("../../node_modules/three/build/three.tsl.js", import.meta.url)) },
      { find: /^three\/addons\/(.*)$/, replacement: fileURLToPath(new URL("../../node_modules/three/examples/jsm/$1", import.meta.url)) },
      { find: /^three\/examples\/(.*)$/, replacement: fileURLToPath(new URL("../../node_modules/three/examples/$1", import.meta.url)) },
      {
        find: /^@gloaminglegend\/runtime\/physics-wasm$/,
        replacement: fileURLToPath(new URL("../../packages/runtime/src/physics-wasm.ts", import.meta.url)),
      },
      {
        find: /^@gloaminglegend\/runtime$/,
        replacement: fileURLToPath(new URL("../../packages/runtime/src/index.ts", import.meta.url)),
      },
    ],
  },
  server: { port: 4173 },
  preview: { port: 4173 },
});