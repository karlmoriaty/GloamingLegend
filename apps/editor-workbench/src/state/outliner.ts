// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { NodeKind, WorkbenchTreeNode } from "../bridge/protocol";

const KIND_GLYPHS: Record<NodeKind, string> = {
  group: "GRP",
  mesh: "MSH",
  light: "LGT",
  camera: "CAM",
  anchor: "ANC",
};

export function kindGlyph(kind: NodeKind): string {
  return KIND_GLYPHS[kind] ?? "NOD";
}

export function filterTree(nodes: WorkbenchTreeNode[], query: string): WorkbenchTreeNode[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return nodes;
  const visit = (node: WorkbenchTreeNode): WorkbenchTreeNode | null => {
    const children = node.children.map(visit).filter((child): child is WorkbenchTreeNode => child !== null);
    const matches = node.name.toLowerCase().includes(needle) || node.id.toLowerCase().includes(needle);
    if (!matches && children.length === 0) return null;
    return { ...node, children };
  };
  return nodes.map(visit).filter((node): node is WorkbenchTreeNode => node !== null);
}

export function countTree(nodes: WorkbenchTreeNode[]): number {
  let total = 0;
  for (const node of nodes) total += 1 + countTree(node.children);
  return total;
}
