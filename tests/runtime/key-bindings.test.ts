// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  DEFAULT_XMAS_KEY_BINDINGS,
  defaultXmasKeyBindings,
  normalizeKeyBindingKey,
  normalizeKeyBindings,
  remapKeyBinding,
  resolveKeyAction,
} from "../../packages/runtime/src/key-bindings";

describe("xmas key bindings", () => {
  it("resolves default action keys and ignores unbound keys", () => {
    expect(resolveKeyAction(DEFAULT_XMAS_KEY_BINDINGS, "b")).toBe("burst");
    expect(resolveKeyAction(DEFAULT_XMAS_KEY_BINDINGS, "G")).toBe("zeroGravity");
    expect(resolveKeyAction(DEFAULT_XMAS_KEY_BINDINGS, "u")).toBe("contrast");
    expect(resolveKeyAction(DEFAULT_XMAS_KEY_BINDINGS, "z")).toBeNull();
  });

  it("normalizes raw key values", () => {
    expect(normalizeKeyBindingKey(" ")).toBe("space");
    expect(normalizeKeyBindingKey("Spacebar")).toBe("space");
    expect(normalizeKeyBindingKey(" Q ")).toBe("q");
  });

  it("remaps an action without changing other actions", () => {
    const next = remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", "Q");
    expect(next.burst).toBe("q");
    expect(next.zeroGravity).toBe("g");
    expect(DEFAULT_XMAS_KEY_BINDINGS.burst).toBe("b");
    expect(resolveKeyAction(next, "b")).toBeNull();
    expect(resolveKeyAction(next, "q")).toBe("burst");
  });

  it("swaps bindings when the target key is already assigned", () => {
    const next = remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", "g");
    expect(next.burst).toBe("g");
    expect(next.zeroGravity).toBe("b");
    expect(new Set(Object.values(next)).size).toBe(Object.keys(next).length);
  });

  it("rejects unknown actions, empty keys and reserved controls", () => {
    expect(() => remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "unknown", "q")).toThrow(RangeError);
    expect(() => remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", " ")).toThrow(RangeError);
    expect(() => remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", "escape")).toThrow(RangeError);
    expect(() => remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", "w")).toThrow(RangeError);
    expect(() => remapKeyBinding(DEFAULT_XMAS_KEY_BINDINGS, "burst", "shift")).toThrow(RangeError);
  });

  it("sanitizes persisted binding maps", () => {
    const sanitized = normalizeKeyBindings({ burst: "q", zeroGravity: "q", wireframe: "escape", lights: 42, music: "k" });
    expect(sanitized.burst).toBe("q");
    expect(sanitized.zeroGravity).toBe("g");
    expect(sanitized.wireframe).toBe("e");
    expect(sanitized.lights).toBe("l");
    expect(sanitized.music).toBe("k");
    expect(normalizeKeyBindings(null)).toEqual(defaultXmasKeyBindings());
    expect(defaultXmasKeyBindings()).not.toBe(DEFAULT_XMAS_KEY_BINDINGS);
  });
});
