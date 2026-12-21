// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { isEditableTarget, resolveShortcut, SHORTCUT_HELP, type KeyEventLike } from "../src/state/shortcuts";

function key(partial: Partial<KeyEventLike> & { key: string }): KeyEventLike {
  return { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...partial };
}

describe("resolveShortcut", () => {
  it.each([
    ["q", "gizmo.select"],
    ["w", "gizmo.move"],
    ["e", "gizmo.rotate"],
    ["r", "gizmo.scale"],
    ["f", "focus"],
    ["Q", "gizmo.select"],
    ["Delete", "edit.delete"],
    ["Backspace", "edit.delete"],
    ["Escape", "play.exit"],
  ])("maps %s to %s", (input, expected) => {
    expect(resolveShortcut(key({ key: input }))).toBe(expected);
  });

  it("maps Alt+P to play toggle", () => {
    expect(resolveShortcut(key({ key: "p", altKey: true }))).toBe("play.toggle");
    expect(resolveShortcut(key({ key: "P", altKey: true }))).toBe("play.toggle");
  });

  it.each([
    [{ key: "k", ctrlKey: true }, "palette.toggle"],
    [{ key: "z", ctrlKey: true }, "edit.undo"],
    [{ key: "z", ctrlKey: true, shiftKey: true }, "edit.redo"],
    [{ key: "y", ctrlKey: true }, "edit.redo"],
    [{ key: "s", ctrlKey: true }, "edit.save"],
    [{ key: "d", ctrlKey: true }, "edit.duplicate"],
    [{ key: " ", ctrlKey: true, code: "Space" }, "viewport.maximize"],
    [{ key: "k", metaKey: true }, "palette.toggle"],
  ])("maps %o to %s", (partial, expected) => {
    expect(resolveShortcut(key(partial as Partial<KeyEventLike> & { key: string }))).toBe(expected);
  });

  it("ignores unmodified keys that are not shortcuts", () => {
    expect(resolveShortcut(key({ key: "a" }))).toBeNull();
    expect(resolveShortcut(key({ key: "Enter" }))).toBeNull();
    expect(resolveShortcut(key({ key: "F1" }))).toBeNull();
  });

  it("ignores modified combinations that are not shortcuts", () => {
    expect(resolveShortcut(key({ key: "a", ctrlKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "q", altKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "w", ctrlKey: true, altKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "x", altKey: true }))).toBeNull();
  });

  it("does not trigger while typing in editable targets", () => {
    expect(resolveShortcut(key({ key: "q", target: { tagName: "INPUT" } }))).toBeNull();
    expect(resolveShortcut(key({ key: "Delete", target: { tagName: "TEXTAREA" } }))).toBeNull();
    expect(resolveShortcut(key({ key: "w", target: { tagName: "SELECT" } }))).toBeNull();
    expect(resolveShortcut(key({ key: "f", target: { tagName: "DIV", isContentEditable: true } }))).toBeNull();
    expect(resolveShortcut(key({ key: "f", target: { tagName: "DIV" } }))).toBe("focus");
  });

  it("detects editable targets", () => {
    expect(isEditableTarget({ tagName: "input" })).toBe(true);
    expect(isEditableTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget("input")).toBe(false);
  });

  it("documents the workbench shortcut list", () => {
    expect(SHORTCUT_HELP.length).toBeGreaterThanOrEqual(9);
    expect(SHORTCUT_HELP.some((item) => item.keys.includes("Alt + P"))).toBe(true);
  });
});
