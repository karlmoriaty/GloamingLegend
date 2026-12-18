// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type SectionAxis = "x" | "y" | "z";

export interface CameraBookmark {
  slot: number;
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
}

export interface SectionState {
  enabled: boolean;
  axis: SectionAxis;
  offset: number;
  flip: boolean;
}

export interface MeasureResult {
  distance: number;
  dx: number;
  dy: number;
  dz: number;
  from: [number, number, number];
  to: [number, number, number];
}

export const MAX_BOOKMARK_SLOT = 9;
export const DEFAULT_SECTION: SectionState = { enabled: false, axis: "x", offset: 0, flip: false };

export class ViewportError extends Error {
  readonly code: "GLV1001" | "GLV1002";

  constructor(code: "GLV1001" | "GLV1002", message: string) {
    super(message);
    this.name = "ViewportError";
    this.code = code;
  }
}

function asVector(value: THREE.Vector3 | readonly [number, number, number]): THREE.Vector3 {
  if (value instanceof THREE.Vector3) return value.clone();
  return new THREE.Vector3(value[0], value[1], value[2]);
}

function asTriple(value: unknown, field: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ViewportError("GLV1001", `${field} must be an array of three numbers.`);
  }
  const numbers = value.map((item) => (typeof item === "number" ? item : Number.NaN));
  if (!numbers.every((item) => Number.isFinite(item))) {
    throw new ViewportError("GLV1001", `${field} must contain finite numbers.`);
  }
  return [numbers[0]!, numbers[1]!, numbers[2]!];
}

/** Euclidean distance plus per-axis deltas between two world-space points. */
export function measureDistance(
  from: THREE.Vector3 | readonly [number, number, number],
  to: THREE.Vector3 | readonly [number, number, number],
): MeasureResult {
  const a = asVector(from);
  const b = asVector(to);
  return {
    distance: a.distanceTo(b),
    dx: b.x - a.x,
    dy: b.y - a.y,
    dz: b.z - a.z,
    from: [a.x, a.y, a.z],
    to: [b.x, b.y, b.z],
  };
}

export function normalizeBookmark(value: unknown, expectedSlot?: number): CameraBookmark {
  if (typeof value !== "object" || value === null) {
    throw new ViewportError("GLV1001", "bookmark must be an object.");
  }
  const record = value as Record<string, unknown>;
  const slot = expectedSlot ?? record.slot;
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > MAX_BOOKMARK_SLOT) {
    throw new ViewportError("GLV1001", `bookmark slot must be an integer between 1 and ${MAX_BOOKMARK_SLOT}.`);
  }
  const bookmark: CameraBookmark = {
    slot,
    position: asTriple(record.position, "position"),
    target: asTriple(record.target, "target"),
  };
  if (record.fov !== undefined) {
    if (typeof record.fov !== "number" || !Number.isFinite(record.fov) || record.fov <= 1 || record.fov >= 179) {
      throw new ViewportError("GLV1001", "bookmark fov must be between 1 and 179 degrees.");
    }
    bookmark.fov = record.fov;
  }
  return bookmark;
}

export function normalizeSection(value: unknown): SectionState {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SECTION };
  const record = value as Record<string, unknown>;
  const axis = record.axis === "x" || record.axis === "y" || record.axis === "z" ? record.axis : "x";
  const offset = typeof record.offset === "number" && Number.isFinite(record.offset)
    ? Math.min(10, Math.max(-10, record.offset))
    : 0;
  return {
    enabled: record.enabled === true,
    axis,
    offset,
    flip: record.flip === true,
  };
}

/** Plane with the normal pointing at the removed half-space; flip reverses it. */
export function sectionPlane(state: SectionState): THREE.Plane {
  const normal = new THREE.Vector3(
    state.axis === "x" ? 1 : 0,
    state.axis === "y" ? 1 : 0,
    state.axis === "z" ? 1 : 0,
  );
  if (state.flip) {
    normal.set(-normal.x || 0, -normal.y || 0, -normal.z || 0);
  }
  const constant = state.flip ? state.offset : -state.offset;
  return new THREE.Plane(normal, constant);
}

export interface ViewportController {
  readonly measuring: boolean;
  readonly section: SectionState;
  captureBookmark(slot: number): CameraBookmark;
  applyBookmark(bookmark: unknown): CameraBookmark;
  beginMeasure(): void;
  cancelMeasure(): void;
  setSection(state: unknown): SectionState;
  dispose(): void;
}

interface ViewportControllerOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: { localClippingEnabled?: boolean };
  controls: OrbitControls | null;
  canvas: HTMLCanvasElement;
  onMeasure?: (result: MeasureResult) => void;
}

type ClippableMaterial = THREE.Material & { clippingPlanes?: THREE.Plane[] | null };

export function createViewportController(options: ViewportControllerOptions): ViewportController {
  const { scene, camera, renderer, controls, canvas, onMeasure } = options;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const originalClipping = new WeakMap<THREE.Material, THREE.Plane[] | null>();
  const clippingEnabled = new WeakMap<THREE.Material, boolean>();
  let measuring = false;
  let firstPoint: THREE.Vector3 | null = null;
  let section: SectionState = { ...DEFAULT_SECTION };
  let disposed = false;
  let downX = 0;
  let downY = 0;

  const onPointerDown = (event: PointerEvent) => {
    downX = event.clientX;
    downY = event.clientY;
  };

  const pick = (event: PointerEvent): THREE.Vector3 | null => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    raycaster.setFromCamera(pointer, camera);
    for (const hit of raycaster.intersectObjects(scene.children, true)) {
      if (hit.object instanceof THREE.Mesh) return hit.point.clone();
    }
    return null;
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!measuring || disposed) return;
    const dx = event.clientX - downX;
    const dy = event.clientY - downY;
    if (dx * dx + dy * dy > 16) return;
    const point = pick(event);
    if (!point) return;
    if (!firstPoint) {
      firstPoint = point;
      return;
    }
    const result = measureDistance(firstPoint, point);
    firstPoint = null;
    measuring = false;
    onMeasure?.(result);
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);

  const applyClipping = (material: ClippableMaterial) => {
    if (!originalClipping.has(material)) {
      originalClipping.set(material, material.clippingPlanes ?? null);
      clippingEnabled.set(material, (material.clippingPlanes?.length ?? 0) > 0);
    }
    const wasEnabled = clippingEnabled.get(material) ?? false;
    material.clippingPlanes = section.enabled ? [sectionPlane(section)] : originalClipping.get(material) ?? null;
    // Only a 0 <-> 1 plane-count change needs a shader rebuild; moving the plane does not.
    if (wasEnabled !== section.enabled) {
      material.needsUpdate = true;
      clippingEnabled.set(material, section.enabled);
    }
  };

  const traverseMaterials = (visit: (material: ClippableMaterial) => void) => {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = object.material;
      if (Array.isArray(material)) {
        for (const item of material) visit(item as ClippableMaterial);
      } else {
        visit(material as ClippableMaterial);
      }
    });
  };

  return {
    get measuring() {
      return measuring;
    },
    get section() {
      return { ...section };
    },
    captureBookmark(slot: number) {
      if (!Number.isInteger(slot) || slot < 1 || slot > MAX_BOOKMARK_SLOT) {
        throw new ViewportError("GLV1001", `bookmark slot must be between 1 and ${MAX_BOOKMARK_SLOT}.`);
      }
      const position = camera.position;
      let target: THREE.Vector3;
      if (controls) {
        target = controls.target;
      } else {
        const direction = new THREE.Vector3();
        camera.getWorldDirection(direction);
        target = position.clone().add(direction.multiplyScalar(10));
      }
      const bookmark: CameraBookmark = {
        slot,
        position: [position.x, position.y, position.z],
        target: [target.x, target.y, target.z],
      };
      if (camera instanceof THREE.PerspectiveCamera) bookmark.fov = camera.fov;
      return bookmark;
    },
    applyBookmark(value: unknown) {
      const bookmark = normalizeBookmark(value);
      camera.position.set(...bookmark.position);
      if (controls) {
        controls.target.set(...bookmark.target);
        controls.update();
      } else {
        camera.lookAt(new THREE.Vector3(...bookmark.target));
      }
      if (camera instanceof THREE.PerspectiveCamera && bookmark.fov !== undefined) {
        camera.fov = bookmark.fov;
        camera.updateProjectionMatrix();
      }
      return bookmark;
    },
    beginMeasure() {
      measuring = true;
      firstPoint = null;
    },
    cancelMeasure() {
      measuring = false;
      firstPoint = null;
    },
    setSection(value: unknown) {
      const next = normalizeSection(value);
      try {
        renderer.localClippingEnabled = next.enabled;
        section = next;
        traverseMaterials(applyClipping);
      } catch (error) {
        throw new ViewportError(
          "GLV1002",
          `section plane is not supported by this renderer: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return { ...section };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      measuring = false;
      firstPoint = null;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      section = { ...DEFAULT_SECTION };
      traverseMaterials((material) => {
        material.clippingPlanes = originalClipping.get(material) ?? null;
        material.needsUpdate = true;
      });
    },
  };
}