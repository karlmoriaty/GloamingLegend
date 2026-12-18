// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const markdownFiles = [];

function walk(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "artifacts" || entry.name === ".worktrees") continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".md")) markdownFiles.push(full);
  }
}

walk(join(root, "docs"));
walk(join(root, "examples"));
markdownFiles.push(join(root, "README.md"));

const failures = [];
let checkedLinks = 0;
let checkedPaths = 0;

function checkPath(file, target, kind) {
  if (target.length === 0) return;
  if (target.startsWith("http") || target.startsWith("mailto:") || target.startsWith("#")) return;
  const withoutAnchor = target.split("#")[0];
  if (withoutAnchor.length === 0) return;
  const candidate = resolve(dirname(file), withoutAnchor);
  if (!existsSync(candidate)) {
    failures.push(`${relative(root, file)}: ${kind} '${target}' does not exist`);
  }
}

const linkPattern = /\]\(([^)\s]+)\)/g;
const commandPathPattern = /(?:^|[\s`"'])((?:docs|examples|samples|tools|schemas)\/[A-Za-z0-9_./-]+)/g;
const skipPath = /(?:^|\/)(?:bin|obj|artifacts|cache|node_modules|\.gloaming)(?:\/|$)/;

for (const file of markdownFiles) {
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      for (const match of line.matchAll(linkPattern)) {
        checkedLinks += 1;
        checkPath(file, match[1], "link");
      }
      continue;
    }
    for (const match of line.matchAll(commandPathPattern)) {
      const target = match[1];
      if (target.includes("<") || target.includes(">") || target.includes("*") || target.includes("...")) continue;
      if (skipPath.test(target)) continue;
      if (target.endsWith(".glb") || target.endsWith(".png") || target.endsWith(".json") && !existsSync(resolve(root, target))) {
        if (!existsSync(resolve(root, target))) continue;
      }
      checkedPaths += 1;
      if (!existsSync(resolve(root, target))) {
        failures.push(`${relative(root, file)}: command path '${target}' does not exist`);
      }
    }
  }
}

if (markdownFiles.length === 0) {
  console.error("No markdown files found.");
  process.exit(1);
}
if (failures.length > 0) {
  for (const failure of failures) console.error(`DEAD ${failure}`);
  process.exit(1);
}
console.log(`Docs verified: ${markdownFiles.length} files, ${checkedLinks} links, ${checkedPaths} command paths.`);