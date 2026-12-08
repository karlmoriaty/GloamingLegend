/* AUTO-GENERATED — DO NOT EDIT. Run npm run generate:types. */
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0

export const interiorSceneId = "interior" as const;

export const interiorNodeIds = {
  "camera-main": "camera-main",
  "camera-plan": "camera-plan",
  "fill": "fill",
  "floor": "floor",
  "lamp-01": "lamp-01",
  "reading-spot": "reading-spot",
  "room": "room",
  "sofa-01": "sofa-01",
  "sofa-01-trigger": "sofa-01-trigger",
  "sun": "sun",
} as const;
export type InteriorNodeId = typeof interiorNodeIds[keyof typeof interiorNodeIds];

export const interiorMaterialIds = {
  "dark-metal": "dark-metal",
  "lamp-glow": "lamp-glow",
  "linen": "linen",
} as const;
export type InteriorMaterialId = typeof interiorMaterialIds[keyof typeof interiorMaterialIds];
