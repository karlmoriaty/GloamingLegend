// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Raycaster,
  SphereGeometry,
  Vector2,
  Vector3,
  type CameraKeyframe,
  type CameraVector3,
  type Experience,
} from "@gloaminglegend/runtime";

const ROOT_NAME = "gloaming-timeline-path-root";
const LINE_NAME = "gloaming-timeline-path-line";
const HANDLE_NAME = "gloaming-timeline-path-handle";
const HANDLE_RADIUS = 0.1;
const SELECTED_HANDLE_SCALE = 1.4;
const MATCH_TOLERANCE = 0.02;

export interface TimelinePathCallbacks {
  onSelectKeyframe(time: number): void;
  onMoveKeyframe(time: number, position: CameraVector3): void;
  onDragState?(dragging: boolean, time: number | null): void;
}

export interface TimelinePathStatus {
  dragging: boolean;
  draggingTime: number | null;
  keyCount: number;
}

export interface TimelinePathHandle {
  update(keyframes: readonly CameraKeyframe[], selectedTimes?: readonly number[]): void;
  status(): TimelinePathStatus;
  project(time: number): { x: number; y: number } | null;
  dispose(): void;
}

interface DragState {
  pointerId: number;
  time: number;
  startPosition: Vector3;
  plane: Plane;
  planePoint: Vector3;
}

export function attachTimelinePathOverlay(experience: Experience, callbacks: TimelinePathCallbacks): TimelinePathHandle {
  const canvas = experience.renderer.domElement;
  const root = new Group();
  root.name = ROOT_NAME;
  experience.scene.add(root);

  const lineGeometry = new BufferGeometry();
  const lineMaterial = new LineBasicMaterial({
    color: 0xd9a35d,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    depthWrite: false,
  });
  const line = new Line(lineGeometry, lineMaterial);
  line.name = LINE_NAME;
  line.frustumCulled = false;
  line.renderOrder = 1000;
  root.add(line);

  const handleGeometry = new SphereGeometry(HANDLE_RADIUS, 12, 8);
  const normalMaterial = new MeshBasicMaterial({
    color: 0xd9a35d,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const selectedMaterial = new MeshBasicMaterial({
    color: 0xffe4a8,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
  });
  const handleGroup = new Group();
  handleGroup.name = `${ROOT_NAME}-handles`;
  root.add(handleGroup);

  const raycaster = new Raycaster();
  const pointerNdc = new Vector2();
  const direction = new Vector3();
  const pointOnRay = new Vector3();
  const handleOffset = new Vector3();
  const projected = new Vector3();
  let frames: CameraKeyframe[] = [];
  let selected: number[] = [];
  let drag: DragState | null = null;
  let disposed = false;

  const setPointerFromEvent = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointerNdc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    return true;
  };

  const updateRaycaster = () => {
    experience.camera.updateMatrixWorld();
    raycaster.setFromCamera(pointerNdc, experience.camera);
  };

  const removeDragListeners = () => {
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
  };

  const finishDrag = (event: PointerEvent) => {
    const active = drag;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    drag = null;
    removeDragListeners();
    try {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support pointer capture.
    }
    callbacks.onDragState?.(false, active.time);
  };

  function onPointerMove(event: PointerEvent) {
    const active = drag;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (!setPointerFromEvent(event)) return;
    updateRaycaster();
    if (!raycaster.ray.intersectPlane(active.plane, pointOnRay)) return;
    handleOffset.copy(pointOnRay).sub(active.planePoint);
    const next: CameraVector3 = [
      active.startPosition.x + handleOffset.x,
      active.startPosition.y + handleOffset.y,
      active.startPosition.z + handleOffset.z,
    ];
    if (!next.every((value) => Number.isFinite(value))) return;
    callbacks.onMoveKeyframe(active.time, next);
  }

  function onPointerUp(event: PointerEvent) {
    finishDrag(event);
  }

  function onPointerCancel(event: PointerEvent) {
    finishDrag(event);
  }

  const onPointerDown = (event: PointerEvent) => {
    if (disposed || drag) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target !== canvas) return;
    if (frames.length === 0) return;
    if (!setPointerFromEvent(event)) return;
    updateRaycaster();
    const hits = raycaster.intersectObjects(handleGroup.children, false);
    if (hits.length === 0) return;
    const hit = hits[0]!;
    const time = (hit.object.userData as { time?: number }).time;
    if (typeof time !== "number") return;
    const frame = frames.find((entry) => Math.abs(entry.time - time) <= MATCH_TOLERANCE);
    if (!frame) return;
    event.preventDefault();
    event.stopPropagation();
    callbacks.onSelectKeyframe(frame.time);
    const startPosition = new Vector3(...frame.position);
    experience.camera.getWorldDirection(direction);
    const plane = new Plane().setFromNormalAndCoplanarPoint(direction.clone(), startPosition);
    if (!setPointerFromEvent(event)) return;
    updateRaycaster();
    if (!raycaster.ray.intersectPlane(plane, pointOnRay)) return;
    const planePoint = pointOnRay.clone();
    drag = {
      pointerId: event.pointerId,
      time: frame.time,
      startPosition,
      plane,
      planePoint,
    };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort for synthetic pointer events.
    }
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    callbacks.onDragState?.(true, frame.time);
  };

  window.addEventListener("pointerdown", onPointerDown, true);

  const update = (keyframes: readonly CameraKeyframe[], selectedTimes: readonly number[] = []) => {
    if (disposed) return;
    frames = keyframes.map((frame) => ({
      ...frame,
      position: [frame.position[0], frame.position[1], frame.position[2]],
      target: [frame.target[0], frame.target[1], frame.target[2]],
    }));
    selected = [...selectedTimes];
    const positions: number[] = [];
    for (const frame of frames) positions.push(frame.position[0], frame.position[1], frame.position[2]);
    lineGeometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    lineGeometry.computeBoundingSphere();
    line.visible = frames.length > 1;
    for (const child of [...handleGroup.children]) handleGroup.remove(child);
    for (const frame of frames) {
      const isSelected = selected.some((time) => Math.abs(time - frame.time) <= MATCH_TOLERANCE);
      const mesh = new Mesh(handleGeometry, isSelected ? selectedMaterial : normalMaterial);
      mesh.name = HANDLE_NAME;
      mesh.position.set(frame.position[0], frame.position[1], frame.position[2]);
      mesh.scale.setScalar(isSelected ? SELECTED_HANDLE_SCALE : 1);
      mesh.renderOrder = 1001;
      mesh.userData = { time: frame.time, selected: isSelected };
      handleGroup.add(mesh);
    }
  };

  return {
    update,
    status() {
      return { dragging: drag !== null, draggingTime: drag?.time ?? null, keyCount: frames.length };
    },
    project(time: number) {
      const frame = frames.find((entry) => Math.abs(entry.time - time) <= MATCH_TOLERANCE);
      if (!frame) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const camera = experience.camera;
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      projected.set(frame.position[0], frame.position[1], frame.position[2]).project(camera);
      return {
        x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
        y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (drag) {
        drag = null;
        removeDragListeners();
      }
      window.removeEventListener("pointerdown", onPointerDown, true);
      experience.scene.remove(root);
      for (const child of [...handleGroup.children]) handleGroup.remove(child);
      handleGeometry.dispose();
      normalMaterial.dispose();
      selectedMaterial.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
    },
  };
}
