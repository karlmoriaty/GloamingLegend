// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import * as THREE from "three";

export type GizmoMode = "select" | "translate" | "rotate" | "scale";
export type GizmoSpace = "local" | "world";

export interface TransformCommit {
  nodeId: string;
  translation: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

export interface TransformSnap {
  translation: number | null;
  rotation: number | null;
  scale: number | null;
}

export interface FramedView {
  position: [number, number, number];
  target: [number, number, number];
}

export function normalizeGizmoMode(value: unknown): GizmoMode {
  return value === "translate" || value === "rotate" || value === "scale" || value === "select"
    ? value
    : "select";
}

export function normalizeGizmoSpace(value: unknown): GizmoSpace {
  return value === "local" ? "local" : "world";
}

export function normalizeGizmoSnap(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function resolveGizmoSnap(snap: number | null): TransformSnap {
  const step = normalizeGizmoSnap(snap);
  return { translation: step, rotation: step, scale: step };
}

export function frameSelection(camera: THREE.Camera, box: THREE.Box3): FramedView {
  const center = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  box.getCenter(center);
  box.getBoundingSphere(sphere);
  const radius = Math.max(sphere.radius, 0.1);
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  const distance =
    camera instanceof THREE.PerspectiveCamera
      ? (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.15
      : radius * 3;
  const position = center.clone().addScaledVector(direction, -distance);
  return {
    position: [position.x, position.y, position.z],
    target: [center.x, center.y, center.z],
  };
}
