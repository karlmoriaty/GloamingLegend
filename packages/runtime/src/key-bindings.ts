// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export type XmasInputAction =
  | "burst"
  | "zeroGravity"
  | "wireframe"
  | "lights"
  | "music"
  | "nextTrack"
  | "shake"
  | "crouch"
  | "spaceFlight"
  | "reset"
  | "hud"
  | "contrast";

export const XMAS_INPUT_ACTIONS: readonly XmasInputAction[] = [
  "burst",
  "zeroGravity",
  "wireframe",
  "lights",
  "music",
  "nextTrack",
  "shake",
  "crouch",
  "spaceFlight",
  "reset",
  "hud",
  "contrast",
];

export const DEFAULT_XMAS_KEY_BINDINGS: Readonly<Record<XmasInputAction, string>> = {
  burst: "b",
  zeroGravity: "g",
  wireframe: "e",
  lights: "l",
  music: "m",
  nextTrack: "n",
  shake: "t",
  crouch: "c",
  spaceFlight: "v",
  reset: "r",
  hud: "h",
  contrast: "u",
};

const RESERVED_KEYS = new Set(["escape", "w", "a", "s", "d", "shift", "f", "space", "control", "alt", "meta"]);

function isInputAction(value: string): value is XmasInputAction {
  return (XMAS_INPUT_ACTIONS as readonly string[]).includes(value);
}

/** Maps raw `KeyboardEvent.key` values (e.g. `" "`, `"Spacebar"`, `"Q"`) to canonical lowercase binding names. */
export function normalizeKeyBindingKey(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (input === " " || trimmed === "space" || trimmed === "spacebar") return "space";
  return trimmed;
}

/** Returns an independent copy of the default bindings. */
export function defaultXmasKeyBindings(): Record<XmasInputAction, string> {
  return { ...DEFAULT_XMAS_KEY_BINDINGS };
}

/** Sanitizes a persisted/partial binding map, filling gaps with defaults and rejecting reserved/duplicate keys. */
export function normalizeKeyBindings(input: unknown): Record<XmasInputAction, string> {
  const result = defaultXmasKeyBindings();
  if (!input || typeof input !== "object") return result;
  const record = input as Record<string, unknown>;
  const claimed = new Set(Object.values(result));
  for (const action of XMAS_INPUT_ACTIONS) {
    const raw = record[action];
    if (typeof raw !== "string") continue;
    const key = normalizeKeyBindingKey(raw);
    if (!key || RESERVED_KEYS.has(key) || key === result[action] || claimed.has(key)) continue;
    claimed.delete(result[action]!);
    result[action] = key;
    claimed.add(key);
  }
  return result;
}

/** Remaps one action to `rawKey`; if another action already uses that key, the two bindings swap. */
export function remapKeyBinding(
  bindings: Readonly<Record<XmasInputAction, string>>,
  action: string,
  rawKey: string,
): Record<XmasInputAction, string> {
  if (!isInputAction(action)) throw new RangeError(`Unknown input action: ${action}`);
  const key = normalizeKeyBindingKey(rawKey);
  if (!key) throw new RangeError("Key binding cannot be empty.");
  if (RESERVED_KEYS.has(key)) throw new RangeError(`Key '${key}' is reserved for movement/modal controls.`);
  const next = { ...DEFAULT_XMAS_KEY_BINDINGS, ...bindings };
  const previous = next[action];
  if (previous === key) return next;
  const conflict = XMAS_INPUT_ACTIONS.find((candidate) => candidate !== action && next[candidate] === key);
  next[action] = key;
  if (conflict) next[conflict] = previous;
  return next;
}

/** Resolves a raw keyboard key to the action currently bound to it, or null. */
export function resolveKeyAction(
  bindings: Readonly<Record<XmasInputAction, string>>,
  rawKey: string,
): XmasInputAction | null {
  const key = normalizeKeyBindingKey(rawKey);
  if (!key) return null;
  for (const action of XMAS_INPUT_ACTIONS) {
    if (bindings[action] === key) return action;
  }
  return null;
}
