// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { SCENE_ASSET_URLS } from "./generatedAssets";

/** Resolves schema v2 texture / HDRI asset IDs against the viewer's public assets directory. */
export function resolveSceneAssetUrl(assetId: string): string | undefined {
  const relative = SCENE_ASSET_URLS[assetId];
  return relative ? new URL(relative, document.baseURI).href : undefined;
}
