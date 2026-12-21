// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  PLAY_LOOK_SENSITIVITY,
  PLAY_PITCH_LIMIT,
  anglesFromCamera,
  applyLookAngles,
  applyLookDelta,
} from "../../packages/runtime/src/index";

describe("play look constants", () => {
  it("exposes the documented sensitivity and pitch limit", () => {
    expect(PLAY_LOOK_SENSITIVITY).toBe(0.0025);
    expect(PLAY_PITCH_LIMIT).toBeCloseTo(Math.PI / 2 - 0.05, 12);
    expect(PLAY_PITCH_LIMIT).toBeLessThan(Math.PI / 2);
  });
});

describe("applyLookDelta", () => {
  it("turns yaw left when the pointer moves right and keeps yaw unbounded", () => {
    const next = applyLookDelta({ yaw: 0, pitch: 0 }, 400, 0);
    expect(next.yaw).toBeCloseTo(-1, 10);
    expect(next.pitch).toBe(0);

    const wrapped = applyLookDelta({ yaw: 0, pitch: 0 }, 40000, 0);
    expect(wrapped.yaw).toBeCloseTo(-100, 8);
  });

  it("lowers pitch when the pointer moves down", () => {
    const next = applyLookDelta({ yaw: 0.2, pitch: 0 }, 0, 400);
    expect(next.yaw).toBeCloseTo(0.2, 10);
    expect(next.pitch).toBeCloseTo(-1, 10);
  });

  it("clamps pitch to the documented limit in both directions", () => {
    const down = applyLookDelta({ yaw: 0, pitch: 0 }, 0, 100000);
    expect(down.pitch).toBe(-PLAY_PITCH_LIMIT);

    const up = applyLookDelta({ yaw: 0, pitch: 0 }, 0, -100000);
    expect(up.pitch).toBe(PLAY_PITCH_LIMIT);
  });

  it("accepts a custom sensitivity and does not mutate the input", () => {
    const current = { yaw: 0.1, pitch: -0.1 };
    const next = applyLookDelta(current, 20, -10, 0.01);
    expect(next.yaw).toBeCloseTo(-0.1, 10);
    expect(next.pitch).toBeCloseTo(0, 10);
    expect(current).toEqual({ yaw: 0.1, pitch: -0.1 });
  });
});

describe("applyLookAngles and anglesFromCamera", () => {
  it("writes a YXZ euler onto the camera quaternion", () => {
    const camera = new THREE.PerspectiveCamera();
    applyLookAngles(camera, { yaw: 0.6, pitch: -0.3 });
    const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0.6, 0, "YXZ"));
    expect(camera.quaternion.x).toBeCloseTo(expected.x, 10);
    expect(camera.quaternion.y).toBeCloseTo(expected.y, 10);
    expect(camera.quaternion.z).toBeCloseTo(expected.z, 10);
    expect(camera.quaternion.w).toBeCloseTo(expected.w, 10);
  });

  it("round-trips yaw and pitch through the camera quaternion", () => {
    const camera = new THREE.PerspectiveCamera();
    const angles = { yaw: 1.2, pitch: 0.45 };
    applyLookAngles(camera, angles);
    const read = anglesFromCamera(camera);
    expect(read.yaw).toBeCloseTo(angles.yaw, 10);
    expect(read.pitch).toBeCloseTo(angles.pitch, 10);
  });

  it("reads zero angles from an identity camera and preserves clamped pitch", () => {
    const fresh = new THREE.PerspectiveCamera();
    const identity = anglesFromCamera(fresh);
    expect(identity.yaw).toBeCloseTo(0, 12);
    expect(identity.pitch).toBeCloseTo(0, 12);

    const clamped = applyLookDelta({ yaw: 0, pitch: 0 }, 0, -99999);
    applyLookAngles(fresh, clamped);
    const read = anglesFromCamera(fresh);
    expect(read.pitch).toBeCloseTo(PLAY_PITCH_LIMIT, 6);
    expect(read.yaw).toBeCloseTo(0, 12);
  });
});
