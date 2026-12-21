// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export type PlaceActorKind =
  | "group"
  | "box"
  | "plane"
  | "sphere"
  | "directional-light"
  | "point-light"
  | "spot-light"
  | "perspective-camera"
  | "orthographic-camera"
  | "anchor";

export interface PlaceActorDescriptor {
  kind: PlaceActorKind;
  label: string;
  glyph: string;
  idPrefix: string;
}

export const PLACE_ACTORS: readonly PlaceActorDescriptor[] = [
  { kind: "group", label: "空组", glyph: "GRP", idPrefix: "group" },
  { kind: "box", label: "立方体", glyph: "BOX", idPrefix: "box" },
  { kind: "plane", label: "平面", glyph: "PLN", idPrefix: "plane" },
  { kind: "sphere", label: "球体", glyph: "SPH", idPrefix: "sphere" },
  { kind: "directional-light", label: "平行光", glyph: "SUN", idPrefix: "sun" },
  { kind: "point-light", label: "点光", glyph: "PNT", idPrefix: "lamp" },
  { kind: "spot-light", label: "聚光", glyph: "SPT", idPrefix: "spot" },
  { kind: "perspective-camera", label: "透视相机", glyph: "CAM", idPrefix: "camera" },
  { kind: "orthographic-camera", label: "正交相机", glyph: "ORT", idPrefix: "camera-ortho" },
  { kind: "anchor", label: "锚点", glyph: "ANC", idPrefix: "anchor" },
];

export interface PrimitiveNodePayload {
  node: Record<string, unknown>;
  parentId: string | null;
}

export function nextNodeId(prefix: string, existing: ReadonlySet<string>): string {
  for (let index = 1; index < 100000; index++) {
    const candidate = `${prefix}-${index}`;
    if (!existing.has(candidate)) return candidate;
  }
  throw new Error("Unable to allocate a unique node id.");
}

export function buildPrimitiveNode(kind: PlaceActorKind, id: string, parentId: string | null): PrimitiveNodePayload {
  const node: Record<string, unknown> = { id, name: id };
  switch (kind) {
    case "group":
      node.kind = "group";
      break;
    case "box":
      node.kind = "mesh";
      node.geometry = { kind: "box", size: [1, 1, 1] };
      break;
    case "plane":
      node.kind = "mesh";
      node.geometry = { kind: "plane", size: [2, 2] };
      break;
    case "sphere":
      node.kind = "mesh";
      node.geometry = { kind: "sphere", radius: 0.5, segments: 32 };
      break;
    case "directional-light":
      node.kind = "light";
      node.light = { kind: "directional", color: [1, 0.96, 0.9], intensity: 2 };
      break;
    case "point-light":
      node.kind = "light";
      node.light = { kind: "point", color: [1, 0.86, 0.68], intensity: 20, range: 8 };
      break;
    case "spot-light":
      node.kind = "light";
      node.light = { kind: "spot", color: [1, 0.95, 0.85], intensity: 60, range: 8, innerConeAngle: 0.2, outerConeAngle: 0.45 };
      break;
    case "perspective-camera":
      node.kind = "camera";
      node.camera = { kind: "perspective", yfov: 0.8, znear: 0.1, zfar: 100 };
      break;
    case "orthographic-camera":
      node.kind = "camera";
      node.camera = { kind: "orthographic", xmag: 3, ymag: 3, znear: 0.1, zfar: 100 };
      break;
    case "anchor":
      node.kind = "anchor";
      break;
  }
  return { node, parentId };
}

export function collectNodeIds(tree: ReadonlyArray<{ id: string; children: ReadonlyArray<{ id: string; children: unknown[] }> }>): Set<string> {
  const ids = new Set<string>();
  const visit = (entries: ReadonlyArray<{ id: string; children: ReadonlyArray<unknown> }>): void => {
    for (const entry of entries) {
      ids.add(entry.id);
      visit(entry.children as ReadonlyArray<{ id: string; children: ReadonlyArray<unknown> }>);
    }
  };
  visit(tree);
  return ids;
}
