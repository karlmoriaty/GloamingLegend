// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export type ShortcutAction =
  | "gizmo.select"
  | "gizmo.move"
  | "gizmo.rotate"
  | "gizmo.scale"
  | "focus"
  | "palette.toggle"
  | "edit.undo"
  | "edit.redo"
  | "edit.save"
  | "edit.duplicate"
  | "edit.delete"
  | "play.toggle"
  | "play.exit"
  | "viewport.maximize";

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  target?: unknown;
}

export const SHORTCUT_HELP: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: "Q / W / E / R", action: "选择 / 移动 / 旋转 / 缩放" },
  { keys: "F", action: "聚焦选中对象" },
  { keys: "Ctrl + K", action: "命令面板" },
  { keys: "Ctrl + Z / Y", action: "撤销 / 重做" },
  { keys: "Ctrl + S", action: "保存" },
  { keys: "Ctrl + D", action: "复制选中节点" },
  { keys: "Delete", action: "删除选中节点" },
  { keys: "Alt + P / Esc", action: "运行（PIE）切换 / 退出运行" },
  { keys: "Ctrl + Space", action: "最大化视口" },
];

export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  if (typeof element.tagName === "string") {
    const tag = element.tagName.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  }
  return element.isContentEditable === true;
}

export function resolveShortcut(event: KeyEventLike): ShortcutAction | null {
  if (isEditableTarget(event.target)) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
  const code = event.code ?? "";
  const ctrl = event.ctrlKey === true || event.metaKey === true;
  const shift = event.shiftKey === true;
  const alt = event.altKey === true;

  if (ctrl && !alt) {
    if (key === "k") return "palette.toggle";
    if (key === "z") return shift ? "edit.redo" : "edit.undo";
    if (key === "y") return "edit.redo";
    if (key === "s") return "edit.save";
    if (key === "d") return "edit.duplicate";
    if (key === " " || code === "Space") return "viewport.maximize";
    return null;
  }

  if (alt && !ctrl) {
    if (key === "p") return "play.toggle";
    return null;
  }

  if (alt || ctrl) return null;

  switch (key) {
    case "q":
      return "gizmo.select";
    case "w":
      return "gizmo.move";
    case "e":
      return "gizmo.rotate";
    case "r":
      return "gizmo.scale";
    case "f":
      return "focus";
    case "delete":
    case "backspace":
      return "edit.delete";
    case "escape":
      return "play.exit";
    default:
      return null;
  }
}
