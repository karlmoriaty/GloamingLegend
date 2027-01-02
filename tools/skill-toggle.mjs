#!/usr/bin/env node
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Turns project-level video skills on or off by renaming their SKILL.md out of Qoder's discovery path.
import { existsSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsRoot = resolve(root, ".qoder", "skills");
const names = ["gloaming-media", "gloaming-video"];
const activePath = (name) => resolve(skillsRoot, name, "SKILL.md");
const disabledPath = (name) => resolve(skillsRoot, name, "SKILL.disabled.md");
const rel = (path) => path.slice(root.length + 1).replaceAll("\\", "/");

function assertName(name) {
  if (!names.includes(name)) {
    throw new Error(`Unknown skill '${name}'. Choose one of: ${names.join(", ")}.`);
  }
}

function state(name) {
  assertName(name);
  const on = existsSync(activePath(name));
  const off = existsSync(disabledPath(name));
  if (on && off) return "conflict";
  if (on) return "on";
  if (off) return "off";
  return "missing";
}

function setState(name, enabled) {
  const current = state(name);
  if (current === "conflict") {
    throw new Error(`Both SKILL.md and SKILL.disabled.md exist for ${name}; resolve the duplicate first.`);
  }
  if (current === "missing") {
    throw new Error(`No skill package found for ${name} under .qoder/skills/.`);
  }
  const target = enabled ? "on" : "off";
  if (current === target) return false;
  renameSync(enabled ? disabledPath(name) : activePath(name), enabled ? activePath(name) : disabledPath(name));
  return true;
}

function printStatus() {
  for (const name of names) {
    const current = state(name);
    const file = current === "off" ? rel(disabledPath(name)) : rel(activePath(name));
    process.stdout.write(`${name.padEnd(16)} ${current.toUpperCase().padEnd(8)} ${file}\n`);
  }
}

function usage() {
  process.stdout.write(
    [
      "Usage:",
      "  node tools/skill-toggle.mjs status",
      "  node tools/skill-toggle.mjs toggle <gloaming-media|gloaming-video> <on|off>",
      "  node tools/skill-toggle.mjs enable <gloaming-media|gloaming-video>",
      "  node tools/skill-toggle.mjs disable <gloaming-media|gloaming-video>",
      "  node tools/skill-toggle.mjs mode <both|gloaming-media|gloaming-video|none>",
      "",
      "Open a new Qoder session after switching so the discovered skill list refreshes.",
      "Switching is local workspace state: do not commit SKILL.disabled.md or the removed SKILL.md.",
      "",
    ].join("\n"),
  );
}

function parseOnOff(value) {
  if (value === "on" || value === "off") return value === "on";
  throw new Error(`Expected 'on' or 'off' (got '${value ?? ""}').`);
}

const [command, first, second] = process.argv.slice(2);
try {
  if (!command || command === "help" || command === "--help" || command === "-h") {
    usage();
    process.exitCode = command ? 0 : 1;
  } else if (command === "status") {
    printStatus();
  } else if (command === "toggle") {
    assertName(first);
    const changed = setState(first, parseOnOff(second));
    process.stdout.write(`${changed ? "Updated" : "Unchanged"}: ${first} is ${state(first).toUpperCase()}.\n`);
    if (changed) printStatus();
  } else if (command === "enable" || command === "disable") {
    assertName(first);
    const enabled = command === "enable";
    const changed = setState(first, enabled);
    process.stdout.write(`${changed ? "Updated" : "Unchanged"}: ${first} is ${enabled ? "ON" : "OFF"}.\n`);
    if (changed) printStatus();
  } else if (command === "mode") {
    const modes = {
      both: ["gloaming-media", "gloaming-video"],
      "gloaming-media": ["gloaming-media"],
      "gloaming-video": ["gloaming-video"],
      none: [],
    };
    if (!Object.hasOwn(modes, first)) {
      throw new Error(`Unknown mode '${first ?? ""}'. Choose both, gloaming-media, gloaming-video or none.`);
    }
    let changed = false;
    for (const name of names) {
      changed = setState(name, modes[first].includes(name)) || changed;
    }
    process.stdout.write(`${changed ? "Updated" : "Unchanged"}: mode ${first}.\n`);
    printStatus();
  } else {
    throw new Error(`Unknown command '${command}'.`);
  }
} catch (error) {
  process.stderr.write(`error: ${error.message}\n`);
  usage();
  process.exitCode = 1;
}
