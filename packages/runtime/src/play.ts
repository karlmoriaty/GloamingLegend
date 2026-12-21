// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import * as THREE from "three";

export const PLAY_LOOK_SENSITIVITY = 0.0025;
export const PLAY_PITCH_LIMIT = Math.PI / 2 - 0.05;

export interface LookAngles {
  yaw: number;
  pitch: number;
}

export function applyLookDelta(
  current: LookAngles,
  dx: number,
  dy: number,
  sensitivity: number = PLAY_LOOK_SENSITIVITY,
): LookAngles {
  const yaw = current.yaw - dx * sensitivity;
  const rawPitch = current.pitch - dy * sensitivity;
  const pitch = Math.max(-PLAY_PITCH_LIMIT, Math.min(PLAY_PITCH_LIMIT, rawPitch));
  return { yaw, pitch };
}

export function applyLookAngles(camera: THREE.Object3D, angles: LookAngles): void {
  camera.quaternion.setFromEuler(new THREE.Euler(angles.pitch, angles.yaw, 0, "YXZ"));
}

export function anglesFromCamera(camera: THREE.Object3D): LookAngles {
  const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
  return { yaw: euler.y, pitch: euler.x };
}
