// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  CameraTimeline,
  cameraKeyframeAt,
  cameraTimelineDuration,
  christmasDirectorMove,
  christmasDirectorMoves,
  craneCameraTimeline,
  dollyCameraTimeline,
  moveCameraKeyframeTime,
  neighborCameraKeyframeTime,
  orbitCameraTimeline,
  parseCameraTimelineDocument,
  pasteCameraKeyframe,
  removeCameraKeyframe,
  removeCameraKeyframes,
  reverseCameraTimeline,
  sampleCameraTimeline,
  scaleCameraTimelineDuration,
  serializeCameraTimeline,
  setCameraKeyframeEasing,
  setCameraKeyframeEasings,
  setCameraKeyframeCurve,
  setCameraKeyframeCurves,
  setCameraKeyframePose,
  setCameraKeyframePosition,
  snapCameraTimelineTime,
  upsertCameraKeyframe,
  validateCameraPose,
  type CameraKeyframe,
  type CameraPose,
} from "../../packages/runtime/src/camera-timeline";

const baseFrames: CameraKeyframe[] = [
  { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
  { time: 4, position: [10, 0, 0], target: [0, 0, 0], easing: "linear" },
];

describe("camera timeline validation", () => {
  it("rejects empty timelines, bad times, bad easing, degenerate poses and out-of-range fov", () => {
    expect(() => sampleCameraTimeline([], 0)).toThrow(/at least one keyframe/);
    expect(() => sampleCameraTimeline([{ ...baseFrames[0]!, time: -1 }], 0)).toThrow(/finite number >= 0/);
    expect(() => sampleCameraTimeline([
      baseFrames[0]!,
      { ...baseFrames[1]!, time: 0 },
    ], 0)).toThrow(/strictly increasing/);
    expect(() => sampleCameraTimeline([
      baseFrames[0]!,
      { ...baseFrames[1]!, time: Number.NaN },
    ], 0)).toThrow(/finite number >= 0/);
    expect(() => sampleCameraTimeline([
      { ...baseFrames[0]!, easing: "bounce" as never },
    ], 0)).toThrow(/easing must be/);
    expect(() => sampleCameraTimeline([
      { time: 0, position: [1, 1, 1], target: [1, 1, 1] },
    ], 0)).toThrow(/must not coincide/);
    expect(() => validateCameraPose({ position: [0, 0, 10], target: [0, 0, 0], fov: 5 })).toThrow(/fov/);
    expect(() => validateCameraPose({ position: [0, Number.POSITIVE_INFINITY, 10], target: [0, 0, 0] })).toThrow(/finite \[x, y, z\]/);
    expect(() => sampleCameraTimeline(baseFrames, Number.POSITIVE_INFINITY)).toThrow(/sample time must be finite/);
  });

  it("validateCameraPose copies tuples so external mutation cannot alter a pose", () => {
    const source = { position: [1, 2, 3] as [number, number, number], target: [4, 5, 6] as [number, number, number], fov: 45 };
    const pose = validateCameraPose(source);
    source.position[0] = 99;
    expect(pose).toEqual({ position: [1, 2, 3], target: [4, 5, 6], fov: 45 });
    expect(cameraTimelineDuration([{ time: 0, position: [0, 0, 10], target: [0, 0, 0] }])).toBe(0);
  });
});

describe("camera timeline sampling", () => {
  it("clamps outside the range and interpolates position/target linearly", () => {
    expect(sampleCameraTimeline(baseFrames, -5)).toMatchObject({ time: 0, position: [0, 0, 10], target: [0, 0, 0] });
    expect(sampleCameraTimeline(baseFrames, 99)).toMatchObject({ time: 4, position: [10, 0, 0] });
    const mid = sampleCameraTimeline(baseFrames, 2);
    expect(mid.position[0]).toBeCloseTo(5, 6);
    expect(mid.position[2]).toBeCloseTo(5, 6);
    expect(mid.target).toEqual([0, 0, 0]);
    expect("fov" in mid).toBe(false);
  });

  it("supports ease-in-out, ease-out and hold segment easing", () => {
    const frames: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "ease-in-out" },
      { time: 2, position: [10, 0, 0], target: [0, 0, 0], easing: "ease-out" },
      { time: 6, position: [20, 0, 0], target: [0, 0, 0] },
    ];
    const eased = sampleCameraTimeline(frames, 0.5).position[0]; // local t=0.25 -> smoothstep 0.15625
    expect(eased).toBeCloseTo(1.5625, 5);
    expect(sampleCameraTimeline(frames, 1).position[0]).toBeCloseTo(5, 6);
    // Second segment starts at ease-out: local 0.5 -> 0.75.
    expect(sampleCameraTimeline(frames, 4).position[0]).toBeCloseTo(17.5, 6);

    const held: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "hold" },
      { time: 2, position: [10, 0, 0], target: [0, 0, 0] },
      { time: 4, position: [20, 0, 0], target: [0, 0, 0] },
    ];
    expect(sampleCameraTimeline(held, 1.99).position[2]).toBeCloseTo(10, 6);
    expect(sampleCameraTimeline(held, 1.99).position[0]).toBeCloseTo(0, 6);
    expect(sampleCameraTimeline(held, 2).position[0]).toBeCloseTo(10, 6);
    expect(sampleCameraTimeline(held, 3).position[0]).toBeCloseTo(15, 6);
  });

  it("supports custom cubic-bezier speed curves", () => {
    const frames: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "bezier", curve: [0, 1, 0, 1] },
      { time: 4, position: [10, 0, 0], target: [0, 0, 0], easing: "linear" },
    ];
    // local t=0.125 -> x(s)=s^3=0.125 => s=0.5 -> y(s)=0.875.
    const sample = sampleCameraTimeline(frames, 0.5);
    expect(sample.position[0]).toBeCloseTo(8.75, 6);
    expect(sample.position[2]).toBeCloseTo(1.25, 6);
    const linear = sampleCameraTimeline([{ ...frames[0]!, curve: [0, 0, 1, 1] }, frames[1]!], 2);
    expect(linear.position[0]).toBeCloseTo(5, 6);
    expect(sampleCameraTimeline(frames, 0).position).toEqual([0, 0, 10]);
    expect(sampleCameraTimeline(frames, 4).position).toEqual([10, 0, 0]);
    expect(() => sampleCameraTimeline([{ ...frames[0]!, curve: undefined }], 1)).toThrow(/curve is required/);
    expect(() => sampleCameraTimeline([{ ...frames[0]!, curve: [0, 1, 2, 1] }], 1)).toThrow(/x control points/);
    expect(() => sampleCameraTimeline([{ ...frames[0]!, curve: [0, 1, 0] as never }], 1)).toThrow(/\[x1, y1, x2, y2\]/);
    expect(() => sampleCameraTimeline([{ ...frames[0]!, curve: [0, Number.NaN, 0, 1] }], 1)).toThrow(/\[x1, y1, x2, y2\]/);
    expect(() => sampleCameraTimeline([{ ...frames[0]!, easing: "linear", curve: [0, 1, 0, 1] }], 1)).toThrow(/requires easing/);
  });

  it("interpolates fov and inherits the previous keyframe fov when omitted", () => {
    const frames: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], fov: 40, easing: "linear" },
      { time: 2, position: [5, 0, 10], target: [0, 0, 0] },
      { time: 4, position: [10, 0, 10], target: [0, 0, 0], fov: 80, easing: "linear" },
    ];
    expect(sampleCameraTimeline(frames, 1).fov).toBeCloseTo(40, 6);
    expect(sampleCameraTimeline(frames, 3).fov).toBeCloseTo(60, 6);
    expect(sampleCameraTimeline(frames, 0).fov).toBe(40);
  });
});

describe("orbit camera timeline preset", () => {
  it("sweeps a horizontal arc around the target and preserves height, target and fov", () => {
    const start: CameraPose = { position: [5, 3, 0], target: [0, 1, 0], fov: 50 };
    const frames = orbitCameraTimeline(start, { duration: 4, sweepDegrees: 90, keyframes: 3 });
    expect(frames).toHaveLength(3);
    expect(frames.map((frame) => frame.time)).toEqual([0, 2, 4]);
    expect(frames.every((frame) => frame.easing === "ease-in-out")).toBe(true);
    expect(frames[0]!.position).toEqual([5, 3, 0]);
    expect(frames[1]!.position[0]).toBeCloseTo(5 * Math.SQRT1_2, 6);
    expect(frames[1]!.position[2]).toBeCloseTo(-5 * Math.SQRT1_2, 6);
    expect(frames[2]!.position[0]).toBeCloseTo(0, 6);
    expect(frames[2]!.position[1]).toBe(3);
    expect(frames[2]!.position[2]).toBeCloseTo(-5, 6);
    for (const frame of frames) {
      expect(frame.target).toEqual([0, 1, 0]);
      expect(frame.fov).toBe(50);
    }
    expect(cameraTimelineDuration(frames)).toBe(4);
  });

  it("supports negative sweeps and rejects invalid options", () => {
    const frames = orbitCameraTimeline({ position: [0, 2, 5], target: [0, 0, 0] }, { duration: 2, sweepDegrees: -90, keyframes: 2 });
    expect(frames[1]!.position[0]).toBeCloseTo(-5, 6);
    expect(frames[1]!.position[2]).toBeCloseTo(0, 6);
    expect(frames[1]!.fov).toBeUndefined();
    expect(() => orbitCameraTimeline({ position: [0, 2, 5], target: [0, 0, 0] }, { duration: 0 })).toThrow(/duration/);
    expect(() => orbitCameraTimeline({ position: [0, 2, 5], target: [0, 0, 0] }, { sweepDegrees: 0 })).toThrow(/sweepDegrees/);
    expect(() => orbitCameraTimeline({ position: [0, 2, 5], target: [0, 0, 0] }, { sweepDegrees: 361 })).toThrow(/sweepDegrees/);
    expect(() => orbitCameraTimeline({ position: [0, 2, 5], target: [0, 0, 0] }, { keyframes: 1 })).toThrow(/keyframes/);
  });
});

describe("director camera presets and keyframe editing", () => {
  it("builds dolly-in moves toward the target with fixed target and fov", () => {
    const start: CameraPose = { position: [0, 2, 10], target: [0, 1, 0], fov: 45 };
    const frames = dollyCameraTimeline(start, { duration: 4, amount: 0.4 });
    expect(frames).toHaveLength(2);
    expect(frames.map((frame) => frame.time)).toEqual([0, 4]);
    expect(frames[0]!.position).toEqual([0, 2, 10]);
    expect(frames[1]!.position[0]).toBeCloseTo(0, 6);
    expect(frames[1]!.position[1]).toBeCloseTo(1.6, 6);
    expect(frames[1]!.position[2]).toBeCloseTo(6, 6);
    expect(frames[1]!.target).toEqual([0, 1, 0]);
    expect(frames[1]!.fov).toBe(45);
    expect(sampleCameraTimeline(frames, 2).position[2]).toBeCloseTo(8, 6);
    expect(() => dollyCameraTimeline(start, { amount: 0.01 })).toThrow(/amount/);
    expect(() => dollyCameraTimeline(start, { amount: 0.96 })).toThrow(/amount/);
    expect(() => dollyCameraTimeline(start, { duration: 0 })).toThrow(/duration/);
  });

  it("builds crane moves with vertical rise and optional horizontal advance", () => {
    const frames = craneCameraTimeline({ position: [1, 2, 5], target: [0, 1, 0], fov: 50 }, { duration: 3, rise: 1.5, advance: -0.5 });
    expect(frames).toHaveLength(2);
    expect(frames[1]!.position[0]).toBeCloseTo(0.5, 6);
    expect(frames[1]!.position[1]).toBeCloseTo(3.5, 6);
    expect(frames[1]!.position[2]).toBeCloseTo(5, 6);
    expect(frames[1]!.target).toEqual([0, 1, 0]);
    expect(frames[1]!.fov).toBe(50);
    const defaultRise = craneCameraTimeline({ position: [0, 1, 4], target: [0, 1, 0] });
    expect(defaultRise[1]!.position[1]).toBeCloseTo(1.8, 6);
    expect(defaultRise[0]!.fov).toBeUndefined();
    expect(() => craneCameraTimeline({ position: [0, 1, 4], target: [0, 1, 0] }, { rise: 0 })).toThrow(/rise/);
    expect(() => craneCameraTimeline({ position: [0, 1, 4], target: [0, 1, 0] }, { advance: 51 })).toThrow(/advance/);
  });

  it("upserts and removes keyframes without mutating the source timeline", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 4, position: [10, 0, 0], target: [0, 0, 0] },
    ];
    const inserted = upsertCameraKeyframe(source, 2, { position: [5, 2, 5], target: [0, 0, 0] });
    expect(inserted.map((frame) => frame.time)).toEqual([0, 2, 4]);
    expect(inserted[1]!.position).toEqual([5, 2, 5]);
    expect(inserted[1]!.easing).toBe("ease-in-out");
    expect(source).toHaveLength(2);
    const replaced = upsertCameraKeyframe(inserted, 2.01, { position: [6, 1, 4], target: [0, 1, 0], fov: 55 }, { easing: "linear" });
    expect(replaced).toHaveLength(3);
    expect(replaced[1]).toMatchObject({ time: 2.01, position: [6, 1, 4], target: [0, 1, 0], fov: 55, easing: "linear" });
    const removed = removeCameraKeyframe(replaced, 1.99);
    expect(removed.map((frame) => frame.time)).toEqual([0, 4]);
    expect(removeCameraKeyframe(removed, 1.99).map((frame) => frame.time)).toEqual([0, 4]);
    expect(removeCameraKeyframe(removed, 4).map((frame) => frame.time)).toEqual([0]);
    expect(removeCameraKeyframe([removed[0]!], 0).map((frame) => frame.time)).toEqual([0]);
    const rebuilt = new CameraTimeline(inserted, { loop: true });
    expect(rebuilt.keyframes.map((frame) => frame.time)).toEqual([0, 2, 4]);
    expect(() => upsertCameraKeyframe(source, -1, { position: [1, 1, 1], target: [0, 0, 0] })).toThrow(/time/);
    expect(() => upsertCameraKeyframe(source, 1, { position: [0, 0, 0], target: [0, 0, 0] })).toThrow(/must not coincide/);
  });
});

describe("camera timeline document import/export", () => {
  it("round-trips keyframes, easing, fov and loop through a portable document", () => {
    const frames: CameraKeyframe[] = [
      { time: 0, position: [4, 2.5, 5], target: [0, 1.1, 0], easing: "linear", fov: 50 },
      { time: 3, position: [2.5, 2.2, 3.2], target: [0, 1.1, 0], fov: 50 },
    ];
    const document = serializeCameraTimeline(frames, { loop: true });
    expect(document).toEqual({
      version: 1,
      duration: 3,
      loop: true,
      keyframes: [
        { time: 0, position: [4, 2.5, 5], target: [0, 1.1, 0], easing: "linear", fov: 50 },
        { time: 3, position: [2.5, 2.2, 3.2], target: [0, 1.1, 0], easing: "ease-in-out", fov: 50 },
      ],
    });
    const parsed = parseCameraTimelineDocument(JSON.stringify(document));
    expect(parsed.loop).toBe(true);
    expect(parsed.keyframes).toEqual(document.keyframes);
    const rebuilt = new CameraTimeline(parsed.keyframes, { loop: parsed.loop });
    expect(rebuilt.duration).toBe(3);
    expect(rebuilt.loop).toBe(true);
    const defaultLoop = parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0] }] });
    expect(defaultLoop.loop).toBe(false);
    expect(defaultLoop.keyframes[0]!.easing).toBe("ease-in-out");
    expect("fov" in defaultLoop.keyframes[0]!).toBe(false);
  });

  it("round-trips custom cubic bezier curves and rejects malformed curves", () => {
    const frames: CameraKeyframe[] = [
      { time: 0, position: [0, 1, 10], target: [0, 1, 0], easing: "bezier", curve: [0.42, 0, 0.58, 1], fov: 50 },
      { time: 4, position: [8, 1, 10], target: [0, 1, 0], easing: "linear", fov: 50 },
    ];
    const document = serializeCameraTimeline(frames);
    expect(document.keyframes[0]).toMatchObject({ easing: "bezier", curve: [0.42, 0, 0.58, 1] });
    expect("curve" in document.keyframes[1]!).toBe(false);
    const parsed = parseCameraTimelineDocument(JSON.stringify(document));
    expect(parsed.keyframes).toEqual(document.keyframes);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0], easing: "bezier" }] })).toThrow(/curve is required/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0], easing: "bezier", curve: [0, 0, 2, 1] }] })).toThrow(/x control points/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0], easing: "linear", curve: [0, 0, 1, 1] }] })).toThrow(/requires easing/);
  });

  it("rejects malformed documents, versions, loop types, keyframes and degenerate poses", () => {
    expect(() => parseCameraTimelineDocument("{ not json")).toThrow(/not valid JSON/);
    expect(() => parseCameraTimelineDocument([])).toThrow(/must be a JSON object/);
    expect(() => parseCameraTimelineDocument(null)).toThrow(/must be a JSON object/);
    expect(() => parseCameraTimelineDocument({ version: 2, keyframes: [] })).toThrow(/version must be 1/);
    expect(() => parseCameraTimelineDocument({ version: 1 })).toThrow(/requires a 'keyframes' array/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [], loop: "yes" })).toThrow(/loop/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [null] })).toThrow(/keyframe\[0\] must be an object/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: "0", position: [0, 0, 5], target: [0, 0, 0] }] })).toThrow(/time must be finite/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 0], target: [0, 0, 0] }] })).toThrow(/must not coincide/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0], easing: "bounce" }] })).toThrow(/easing must be/);
    expect(() => parseCameraTimelineDocument({ version: 1, keyframes: [{ time: 0, position: [0, 0, 5], target: [0, 0, 0], fov: 200 }] })).toThrow(/fov/);
    expect(() => parseCameraTimelineDocument({
      version: 1,
      keyframes: [
        { time: 2, position: [0, 0, 5], target: [0, 0, 0] },
        { time: 1, position: [0, 0, 6], target: [0, 0, 0] },
      ],
    })).toThrow(/strictly increasing/);
  });
});

describe("camera keyframe navigation", () => {
  const frames: CameraKeyframe[] = [
    { time: 0, position: [0, 0, 10], target: [0, 0, 0] },
    { time: 3, position: [3, 1, 8], target: [0, 1, 0] },
    { time: 6, position: [6, 0, 5], target: [0, 0.5, 0] },
  ];

  it("finds the nearest previous and next keyframe around a cursor time", () => {
    expect(neighborCameraKeyframeTime(frames, 1.5, "prev")).toBe(0);
    expect(neighborCameraKeyframeTime(frames, 1.5, "next")).toBe(3);
    expect(neighborCameraKeyframeTime(frames, 3, "prev")).toBe(0);
    expect(neighborCameraKeyframeTime(frames, 3, "next")).toBe(6);
    expect(neighborCameraKeyframeTime(frames, 4.5, "prev")).toBe(3);
    expect(neighborCameraKeyframeTime(frames, 4.5, "next")).toBe(6);
    expect(neighborCameraKeyframeTime(frames, 0, "prev")).toBeNull();
    expect(neighborCameraKeyframeTime(frames, 6, "next")).toBeNull();
  });

  it("treats keyframes within tolerance as the current position and honors custom tolerance", () => {
    expect(neighborCameraKeyframeTime(frames, 3.015, "prev")).toBe(0);
    expect(neighborCameraKeyframeTime(frames, 3.015, "next")).toBe(6);
    expect(neighborCameraKeyframeTime(frames, 2.985, "prev")).toBe(0);
    expect(neighborCameraKeyframeTime(frames, 2.985, "next")).toBe(6);
    expect(neighborCameraKeyframeTime(frames, 3.015, "prev", 0)).toBe(3);
    expect(neighborCameraKeyframeTime(frames, 2.5, "next", 0.2)).toBe(3);
    expect(neighborCameraKeyframeTime(frames, 2.5, "next", 1)).toBe(6);
  });

  it("rejects invalid times, directions, tolerances and timelines", () => {
    expect(() => neighborCameraKeyframeTime(frames, Number.NaN, "next")).toThrow(/time must be finite/);
    expect(() => neighborCameraKeyframeTime(frames, 1, "left" as unknown as "prev")).toThrow(/direction/);
    expect(() => neighborCameraKeyframeTime(frames, 1, "next", -1)).toThrow(/tolerance/);
    expect(() => neighborCameraKeyframeTime([], 0, "next")).toThrow(/at least one keyframe/);
  });
});

describe("camera keyframe copy and paste", () => {
  const frames: CameraKeyframe[] = [
    { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
    { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 48, easing: "bezier", curve: [0.2, 0.8, 0.4, 1] },
    { time: 6, position: [6, 0, 5], target: [0, 0.5, 0], easing: "ease-out" },
  ];

  it("reads a detached copy of the nearest keyframe including pose, fov, easing and curve", () => {
    const copied = cameraKeyframeAt(frames, 3.01);
    expect(copied).toEqual({
      time: 3,
      position: [3, 2, 8],
      target: [0, 1, 0],
      fov: 48,
      easing: "bezier",
      curve: [0.2, 0.8, 0.4, 1],
    });
    expect(copied).not.toBe(frames[1]);
    expect(copied!.position).not.toBe(frames[1]!.position);
    expect(copied!.curve).not.toBe(frames[1]!.curve);
    copied!.position[0] = 99;
    copied!.curve![0] = 0.9;
    const again = cameraKeyframeAt(frames, 3.01)!;
    expect(again.position).toEqual([3, 2, 8]);
    expect(again.curve).toEqual([0.2, 0.8, 0.4, 1]);
    expect(cameraKeyframeAt(frames, 1.5)).toBeNull();
    expect(cameraKeyframeAt(frames, 1.5, 1.5)?.time).toBe(0);
    expect(cameraKeyframeAt(frames, 3.015, 0)).toBeNull();
  });

  it("pastes a full keyframe at its time, replacing nearby keys and keeping the timeline sorted", () => {
    const copied = cameraKeyframeAt(frames, 3)!;
    const pasted = pasteCameraKeyframe(frames, { ...copied, time: 4.5 });
    expect(pasted.map((frame) => frame.time)).toEqual([0, 3, 4.5, 6]);
    expect(pasted[2]).toEqual({
      time: 4.5,
      position: [3, 2, 8],
      target: [0, 1, 0],
      fov: 48,
      easing: "bezier",
      curve: [0.2, 0.8, 0.4, 1],
    });
    copied.curve![0] = 0.7;
    copied.position[0] = 1;
    expect(pasted[2]!.curve).toEqual([0.2, 0.8, 0.4, 1]);
    expect(pasted[2]!.position).toEqual([3, 2, 8]);

    const replaced = pasteCameraKeyframe(frames, { ...cameraKeyframeAt(frames, 3)!, time: 6.01 });
    expect(replaced.map((frame) => frame.time)).toEqual([0, 3, 6.01]);
    expect(replaced[2]).toEqual({
      time: 6.01,
      position: [3, 2, 8],
      target: [0, 1, 0],
      fov: 48,
      easing: "bezier",
      curve: [0.2, 0.8, 0.4, 1],
    });

    const extended = pasteCameraKeyframe(frames, { ...cameraKeyframeAt(frames, 0)!, time: 9 });
    expect(extended.map((frame) => frame.time)).toEqual([0, 3, 6, 9]);
    expect(cameraTimelineDuration(extended)).toBe(9);
    expect(frames.map((frame) => frame.time)).toEqual([0, 3, 6]);
  });

  it("rejects invalid lookup and paste inputs", () => {
    expect(() => cameraKeyframeAt(frames, Number.NaN)).toThrow(/time must be finite/);
    expect(() => cameraKeyframeAt(frames, 3, -1)).toThrow(/tolerance/);
    expect(() => cameraKeyframeAt([], 0)).toThrow(/at least one keyframe/);
    expect(() => pasteCameraKeyframe(frames, null as never)).toThrow(/must be an object/);
    expect(() => pasteCameraKeyframe(frames, { time: -1, position: [0, 0, 10], target: [0, 0, 0] })).toThrow(/finite number >= 0/);
    expect(() => pasteCameraKeyframe(frames, { time: 2, position: [0, 0, 0], target: [0, 0, 0] })).toThrow(/must not coincide/);
    expect(() => pasteCameraKeyframe(frames, {
      time: 2,
      position: [0, 0, 10],
      target: [0, 0, 0],
      easing: "bezier",
    })).toThrow(/curve is required/);
    expect(() => pasteCameraKeyframe(frames, {
      time: 2,
      position: [0, 0, 10],
      target: [0, 0, 0],
      easing: "bounce" as never,
    })).toThrow(/easing must be/);
    expect(() => pasteCameraKeyframe(frames, { time: 2, position: [0, 0, 10], target: [0, 0, 0] }, -1)).toThrow(/tolerance/);
  });
});

describe("camera keyframe easing editing", () => {
  it("updates easing on keyframes near a time without mutating pose, timing or the source array", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55 },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0] },
    ];
    const updated = setCameraKeyframeEasing(source, 3.01, "hold");
    expect(updated.map((frame) => frame.easing)).toEqual(["linear", "hold", "ease-in-out"]);
    expect(updated[1]).toEqual({ time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "hold" });
    expect(source[1]!.easing).toBeUndefined();
    expect(updated[0]!.easing).toBe("linear");
    expect(() => setCameraKeyframeEasing(source, 1.5, "linear")).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframeEasing(source, 3, "bounce" as never)).toThrow(/easing must be/);
    expect(() => setCameraKeyframeEasing(source, Number.NaN, "linear")).toThrow(/time must be finite/);
    expect(() => setCameraKeyframeEasing(source, 3, "linear", -1)).toThrow(/tolerance/);
  });
});

describe("camera keyframe batch editing", () => {
  it("updates easing on multiple selected keyframes without mutating the source", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55 },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0], easing: "ease-out" },
    ];
    const updated = setCameraKeyframeEasings(source, [0, 5.99], "hold");
    expect(updated.map((frame) => frame.easing)).toEqual(["hold", "ease-in-out", "hold"]);
    expect(updated[1]).toEqual({ time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "ease-in-out" });
    expect(source[0]!.easing).toBe("linear");
    expect(source[2]!.easing).toBe("ease-out");
    expect(() => setCameraKeyframeEasings(source, [], "linear")).toThrow(/non-empty array/);
    expect(() => setCameraKeyframeEasings(source, [0, 1.5], "linear")).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframeEasings(source, [0], "bounce" as never)).toThrow(/easing must be/);
    expect(() => setCameraKeyframeEasings(source, [Number.NaN], "linear")).toThrow(/non-empty array/);
    expect(() => setCameraKeyframeEasings(source, [0], "linear", -1)).toThrow(/tolerance/);
  });

  it("removes multiple selected keyframes, preserving ordering and refusing to remove every keyframe", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55 },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0] },
    ];
    const removed = removeCameraKeyframes(source, [0, 3.01]);
    expect(removed.map((frame) => frame.time)).toEqual([6]);
    expect(removed[0]).toEqual({ time: 6, position: [6, 0, 5], target: [0, 1, 0], fov: 55, easing: "ease-in-out" });
    expect(source).toHaveLength(3);
    expect(() => removeCameraKeyframes(source, [0, 3, 6])).toThrow(/Cannot remove all/);
    expect(() => removeCameraKeyframes(source, [])).toThrow(/non-empty array/);
    expect(() => removeCameraKeyframes(source, [1.5])).toThrow(/No camera keyframe exists within/);
    expect(() => removeCameraKeyframes(source, [0], -1)).toThrow(/tolerance/);
  });
});

describe("camera keyframe speed curve editing", () => {
  it("sets and batch-sets cubic bezier curves without mutating the source and clears them when switching to presets", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55 },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0], easing: "ease-out" },
    ];
    const updated = setCameraKeyframeCurve(source, 3.01, [0, 1, 0, 1]);
    expect(updated[1]).toEqual({ time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "bezier", curve: [0, 1, 0, 1] });
    expect(source[1]!.easing).toBeUndefined();
    expect(source[1]!.curve).toBeUndefined();
    const batch = setCameraKeyframeCurves(source, [0, 6], [0.42, 0, 0.58, 1]);
    expect(batch.map((frame) => frame.easing)).toEqual(["bezier", "ease-in-out", "bezier"]);
    expect(batch[0]!.curve).toEqual([0.42, 0, 0.58, 1]);
    expect(batch[2]!.curve).toEqual([0.42, 0, 0.58, 1]);
    expect(source[0]!.easing).toBe("linear");
    expect(source[2]!.curve).toBeUndefined();
    const cleared = setCameraKeyframeEasing(updated, 3, "hold");
    expect(cleared[1]).toEqual({ time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "hold" });
    const clearedBatch = setCameraKeyframeEasings(batch, [0, 6], "linear");
    expect(clearedBatch.every((frame) => frame.curve === undefined)).toBe(true);
    const moved = setCameraKeyframePose(updated, 3, { position: [4, 3, 7], target: [0, 1, 0] });
    expect(moved[1]).toMatchObject({ easing: "bezier", curve: [0, 1, 0, 1], position: [4, 3, 7] });
    const retimed = moveCameraKeyframeTime(updated, 3, 4);
    expect(retimed[1]).toMatchObject({ time: 4, easing: "bezier", curve: [0, 1, 0, 1] });
    expect(retimed[2]).toMatchObject({ time: 6, easing: "ease-out" });
    expect(() => setCameraKeyframeCurve(source, 1.5, [0, 1, 0, 1])).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframeCurve(source, 3, [0, 1, 0, 1], -1)).toThrow(/tolerance/);
    expect(() => setCameraKeyframeCurve(source, Number.NaN, [0, 1, 0, 1])).toThrow(/time must be finite/);
    expect(() => setCameraKeyframeCurve(source, 3, [0, 1, 2, 1])).toThrow(/x control points/);
    expect(() => setCameraKeyframeCurve(source, 3, [0, 1, 0] as never)).toThrow(/\[x1, y1, x2, y2\]/);
    expect(() => setCameraKeyframeCurve(source, 3, [0, Number.NaN, 0, 1])).toThrow(/\[x1, y1, x2, y2\]/);
    expect(() => setCameraKeyframeCurves(source, [], [0, 1, 0, 1])).toThrow(/non-empty array/);
    expect(() => setCameraKeyframeCurves(source, [0, 1.5], [0, 1, 0, 1])).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframeCurves(source, [0], [0, 1, 0, 1], -1)).toThrow(/tolerance/);
    expect(() => setCameraKeyframeEasing(updated, 3, "bezier")).toThrow(/easing must be/);
  });
});

describe("camera keyframe retiming", () => {
  it("moves a keyframe to a new time, re-sorts and preserves pose metadata without mutating the source", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55 },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0] },
    ];
    const moved = moveCameraKeyframeTime(source, 3.01, 4.5);
    expect(moved.map((frame) => frame.time)).toEqual([0, 4.5, 6]);
    expect(moved[1]).toEqual({ time: 4.5, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "ease-in-out" });
    expect(source[1]!.time).toBe(3);
    const movedPast = moveCameraKeyframeTime(source, 3, 7.25);
    expect(movedPast.map((frame) => frame.time)).toEqual([0, 6, 7.25]);
    expect(movedPast[2]!.position).toEqual([3, 2, 8]);
    expect(movedPast[2]!.fov).toBe(55);
    expect(() => moveCameraKeyframeTime(source, 3, 6)).toThrow(/collides/);
    expect(() => moveCameraKeyframeTime(source, 0, 3)).toThrow(/collides/);
    expect(() => moveCameraKeyframeTime(source, 1.5, 2)).toThrow(/No camera keyframe exists within/);
    expect(() => moveCameraKeyframeTime(source, 3, -1)).toThrow(/newTime/);
    expect(() => moveCameraKeyframeTime(source, Number.NaN, 2)).toThrow(/time must be finite/);
    expect(() => moveCameraKeyframeTime(source, 3, 2, -0.1)).toThrow(/tolerance/);
  });
});

describe("camera keyframe pose editing", () => {
  it("replaces position/target near a time while preserving time, easing and existing fov", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "hold" },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0] },
    ];
    const moved = setCameraKeyframePose(source, 3.01, { position: [4, 3, 7], target: [1, 1.5, 0.5] });
    expect(moved[1]).toEqual({ time: 3, position: [4, 3, 7], target: [1, 1.5, 0.5], fov: 55, easing: "hold" });
    expect(source[1]!.position).toEqual([3, 2, 8]);
    const withFov = setCameraKeyframePose(source, 0, { position: [0, 1, 9], target: [0, 1, 0], fov: 70 });
    expect(withFov[0]).toEqual({ time: 0, position: [0, 1, 9], target: [0, 1, 0], fov: 70, easing: "linear" });
    expect(moved[2]).toEqual({ time: 6, position: [6, 0, 5], target: [0, 1, 0], fov: 55, easing: "ease-in-out" });
    expect(() => setCameraKeyframePose(source, 1.5, { position: [1, 1, 5], target: [0, 0, 0] })).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframePose(source, 3, { position: [0, 0, 0], target: [0, 0, 0] })).toThrow(/must not coincide/);
    expect(() => setCameraKeyframePose(source, Number.NaN, { position: [1, 1, 5], target: [0, 0, 0] })).toThrow(/time must be finite/);
    expect(() => setCameraKeyframePose(source, 3, { position: [1, 1, 5], target: [0, 0, 0] }, -1)).toThrow(/tolerance/);
  });
});

describe("camera keyframe position editing", () => {
  it("moves only the position near a time while preserving target, fov, easing and source", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], fov: 45, easing: "linear" },
      { time: 3, position: [3, 2, 8], target: [0, 1, 0], fov: 55, easing: "hold" },
      { time: 6, position: [6, 0, 5], target: [0, 1, 0], easing: "ease-out" },
    ];
    const moved = setCameraKeyframePosition(source, 3.01, [4, 3, 7]);
    expect(moved[1]).toEqual({ time: 3, position: [4, 3, 7], target: [0, 1, 0], fov: 55, easing: "hold" });
    expect(moved[0]).toEqual(source[0]);
    expect(moved[2]).toEqual({ time: 6, position: [6, 0, 5], target: [0, 1, 0], fov: 55, easing: "ease-out" });
    expect(source[1]!.position).toEqual([3, 2, 8]);
    expect(() => setCameraKeyframePosition(source, 1.5, [4, 3, 7])).toThrow(/No camera keyframe exists within/);
    expect(() => setCameraKeyframePosition(source, 3, [0, 1, 0])).toThrow(/must not coincide/);
    expect(() => setCameraKeyframePosition(source, 3, [Number.NaN, 1, 2])).toThrow(/finite \[x, y, z\]/);
    expect(() => setCameraKeyframePosition(source, Number.NaN, [4, 3, 7])).toThrow(/time must be finite/);
    expect(() => setCameraKeyframePosition(source, 3, [4, 3, 7], -1)).toThrow(/tolerance/);
  });
});

describe("Christmas director moves", () => {
  it("produces fresh 10s five-key moves for 16:9 and 9:16 with distinct framing", () => {
    const moves = christmasDirectorMoves();
    expect(moves.map((move) => [move.id, move.aspect, move.duration, move.keyframes.length])).toEqual([
      ["christmas-16x9", "16:9", 10, 5],
      ["christmas-9x16", "9:16", 10, 5],
    ]);
    for (const move of moves) {
      expect(move.loop).toBe(true);
      expect(move.keyframes.map((frame) => frame.time)).toEqual([0, 2.5, 5, 7.5, 10]);
      expect(cameraTimelineDuration(move.keyframes)).toBe(10);
      expect(move.keyframes.every((frame) => frame.easing === "ease-in-out" || frame.easing === "ease-out")).toBe(true);
      for (const frame of move.keyframes) {
        validateCameraPose(frame, `${move.id}@${frame.time}`);
        expect(Math.abs(frame.position[0])).toBeLessThan(4.2);
        expect(Math.abs(frame.position[2])).toBeLessThan(4.2);
        expect(frame.position[1]).toBeGreaterThan(0.5);
      }
      const sampled = sampleCameraTimeline(move.keyframes, 5);
      expect(sampled.position).toEqual(move.keyframes[2]!.position);
      expect(sampled.fov).toBe(move.keyframes[2]!.fov);
      const parsed = parseCameraTimelineDocument(serializeCameraTimeline(move.keyframes, { loop: move.loop }));
      expect(parsed.loop).toBe(true);
      expect(parsed.keyframes).toEqual(move.keyframes);
    }
    const wide = moves[0]!;
    const tall = moves[1]!;
    expect(wide.keyframes[0]!.fov).toBeGreaterThan(wide.keyframes[4]!.fov ?? 0);
    expect(tall.keyframes[0]!.fov).toBeGreaterThan(tall.keyframes[4]!.fov ?? 0);
    expect(tall.keyframes[0]!.position[1]).toBeLessThan(wide.keyframes[0]!.position[1]);
    expect(tall.keyframes[4]!.position[1]).toBeGreaterThan(tall.keyframes[0]!.position[1]);
    expect(tall.keyframes[0]!.target[0]).toBeLessThan(wide.keyframes[0]!.target[0]);
  });

  it("returns defensive copies and rejects unknown move ids", () => {
    const first = christmasDirectorMove("christmas-16x9");
    first.keyframes[0]!.position[0] = 99;
    first.keyframes[0]!.fov = 99;
    const second = christmasDirectorMove("christmas-16x9");
    expect(second.keyframes[0]!.position[0]).toBe(0.6);
    expect(second.keyframes[0]!.fov).toBe(46);
    expect(() => christmasDirectorMove("christmas-1x1" as never)).toThrow(/Unknown Christmas director move/);
  });
});

describe("camera timeline duration scaling", () => {
  it("scales keyframe times proportionally while preserving poses, easing, curves and source", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], fov: 45, easing: "hold" },
      { time: 2, position: [2, 1, 8], target: [0, 0.5, 0], fov: 50, easing: "bezier", curve: [0.2, 0.8, 0.4, 1] },
      { time: 6, position: [4, 0, 5], target: [0, 0.5, 0], fov: 55, easing: "ease-out" },
    ];
    const scaled = scaleCameraTimelineDuration(source, 3);
    expect(scaled.map((frame) => frame.time)).toEqual([0, 1, 3]);
    expect(scaled[0]).toEqual(source[0]);
    expect(scaled[1]).toEqual({ ...source[1], time: 1 });
    expect(scaled[2]).toEqual({ ...source[2], time: 3 });
    expect(scaled[1]!.curve).not.toBe(source[1]!.curve);
    expect(source[1]!.time).toBe(2);
    expect(cameraTimelineDuration(scaled)).toBe(3);
    expect(sampleCameraTimeline(scaled, 1.5).position[0]).toBeCloseTo(
      sampleCameraTimeline(source, 3).position[0],
      6,
    );
  });

  it("rejects invalid durations, single-keyframe timelines and zero-duration timelines", () => {
    expect(() => scaleCameraTimelineDuration(baseFrames, 0)).toThrow(/duration/);
    expect(() => scaleCameraTimelineDuration(baseFrames, -2)).toThrow(/duration/);
    expect(() => scaleCameraTimelineDuration(baseFrames, Number.NaN)).toThrow(/duration/);
    expect(() => scaleCameraTimelineDuration(baseFrames, 3601)).toThrow(/duration/);
    expect(() => scaleCameraTimelineDuration([{ time: 0, position: [0, 0, 10], target: [0, 0, 0] }], 3)).toThrow(/at least two keyframes/);
    expect(() => scaleCameraTimelineDuration([
      { time: 1, position: [0, 0, 10], target: [0, 0, 0] },
      { time: 1.0001, position: [1, 0, 10], target: [0, 0, 0] },
    ], 1)).not.toThrow();
    expect(() => scaleCameraTimelineDuration([
      { time: 0, position: [0, 0, 10], target: [0, 0, 0] },
      { time: 0, position: [1, 0, 10], target: [0, 0, 0] },
    ], 3)).toThrow(/strictly increasing/);
  });
});

describe("camera timeline reversal", () => {
  it("mirrors keyframe times and order while carrying segment easing, curves, poses and source safety", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], fov: 45, easing: "hold" },
      { time: 2, position: [2, 1, 8], target: [0, 0.5, 0], fov: 50, easing: "bezier", curve: [0.2, 0.8, 0.4, 1] },
      { time: 6, position: [4, 0, 5], target: [0, 0.5, 0], fov: 55, easing: "ease-out" },
    ];
    const reversed = reverseCameraTimeline(source);
    expect(reversed.map((frame) => frame.time)).toEqual([0, 4, 6]);
    expect(reversed[0]).toMatchObject({
      position: [4, 0, 5],
      target: [0, 0.5, 0],
      fov: 55,
      easing: "bezier",
      curve: [0.2, 0.8, 0.4, 1],
    });
    expect(reversed[1]).toMatchObject({
      position: [2, 1, 8],
      target: [0, 0.5, 0],
      fov: 50,
      easing: "hold",
    });
    expect(reversed[2]).toMatchObject({
      position: [0, 0, 10],
      target: [0, 0, 0],
      fov: 45,
      easing: "ease-in-out",
    });
    expect(reversed[2]!.curve).toBeUndefined();
    expect(reversed[0]!.curve).not.toBe(source[1]!.curve);
    expect(source.map((frame) => frame.time)).toEqual([0, 2, 6]);
    expect(cameraTimelineDuration(reversed)).toBe(6);
  });

  it("samples the reversed move as the time-mirrored original pose", () => {
    const source: CameraKeyframe[] = [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "ease-in-out" },
      { time: 2, position: [2, 1, 8], target: [0, 0.5, 0], easing: "linear" },
      { time: 6, position: [4, 0, 5], target: [0, 0.5, 0], easing: "ease-out" },
    ];
    const reversed = reverseCameraTimeline(source);
    for (const time of [0, 0.75, 1, 2.5, 4, 5.25, 6]) {
      const original = sampleCameraTimeline(source, 6 - time);
      const mirrored = sampleCameraTimeline(reversed, time);
      expect(mirrored.position[0]).toBeCloseTo(original.position[0], 6);
      expect(mirrored.position[1]).toBeCloseTo(original.position[1], 6);
      expect(mirrored.position[2]).toBeCloseTo(original.position[2], 6);
      expect(mirrored.target[0]).toBeCloseTo(original.target[0], 6);
      expect(mirrored.target[1]).toBeCloseTo(original.target[1], 6);
      expect(mirrored.target[2]).toBeCloseTo(original.target[2], 6);
    }
  });

  it("rejects single-keyframe and malformed timelines", () => {
    expect(() => reverseCameraTimeline([{ time: 0, position: [0, 0, 10], target: [0, 0, 0] }])).toThrow(/at least two keyframes/);
    expect(() => reverseCameraTimeline([])).toThrow(/at least one keyframe/);
    expect(() => reverseCameraTimeline([
      { time: 1, position: [0, 0, 10], target: [0, 0, 0] },
      { time: 1, position: [1, 0, 10], target: [0, 0, 0] },
    ])).toThrow(/strictly increasing/);
    expect(() => reverseCameraTimeline([
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], easing: "bezier" },
      { time: 1, position: [1, 0, 10], target: [0, 0, 0] },
    ])).toThrow(/curve is required/);
  });
});

describe("camera timeline snapping", () => {
  it("snaps keyframe drag targets to a grid step and clamps to the timeline range", () => {
    expect(snapCameraTimelineTime(4.2, 1, { min: 0, max: 6 })).toBe(4);
    expect(snapCameraTimelineTime(4.6, 0.5, { min: 0, max: 6 })).toBe(4.5);
    expect(snapCameraTimelineTime(2.34, 0.25)).toBe(2.25);
    expect(snapCameraTimelineTime(1.26, 0.25)).toBe(1.25);
    expect(snapCameraTimelineTime(7.4, 1, { min: 0, max: 6 })).toBe(6);
    expect(snapCameraTimelineTime(-0.4, 1, { min: 0, max: 6 })).toBe(0);
    expect(() => snapCameraTimelineTime(Number.NaN, 1)).toThrow(/time must be finite/);
    expect(() => snapCameraTimelineTime(1, 0)).toThrow(/snap step must be a finite number > 0/);
    expect(() => snapCameraTimelineTime(1, Number.POSITIVE_INFINITY)).toThrow(/snap step must be a finite number > 0/);
    expect(() => snapCameraTimelineTime(1, 1, { min: 2, max: 1 })).toThrow(/range min must be <= max/);
    expect(() => snapCameraTimelineTime(1, 1, { min: Number.NaN })).toThrow(/range must be finite/);
  });
});

describe("CameraTimeline playback", () => {
  it("plays, pauses, seeks, stops and reaches the end without looping", () => {
    const timeline = new CameraTimeline(baseFrames);
    expect(timeline.duration).toBe(4);
    expect(timeline.isPlaying).toBe(false);
    expect(timeline.loop).toBe(false);
    timeline.play();
    expect(timeline.isPlaying).toBe(true);
    let sample = timeline.advance(1);
    expect(timeline.time).toBeCloseTo(1, 6);
    expect(sample.position[0]).toBeCloseTo(2.5, 6);
    timeline.pause();
    sample = timeline.advance(2);
    expect(timeline.time).toBeCloseTo(1, 6);
    expect(sample.time).toBeCloseTo(1, 6);
    expect(timeline.seek(2.5).position[0]).toBeCloseTo(6.25, 6);
    expect(timeline.seek(99).time).toBe(4);
    timeline.play();
    expect(timeline.time).toBe(0);
    timeline.advance(10);
    expect(timeline.time).toBe(4);
    expect(timeline.isPlaying).toBe(false);
    timeline.stop();
    expect(timeline.time).toBe(0);
    expect(timeline.isPlaying).toBe(false);
  });

  it("wraps while looping and can toggle looping at runtime", () => {
    const timeline = new CameraTimeline(baseFrames, { loop: true });
    expect(timeline.loop).toBe(true);
    timeline.play();
    const sample = timeline.advance(5.5);
    expect(timeline.time).toBeCloseTo(1.5, 6);
    expect(timeline.isPlaying).toBe(true);
    expect(sample.time).toBeCloseTo(1.5, 6);
    timeline.setLoop(false);
    timeline.advance(3);
    expect(timeline.time).toBe(4);
    expect(timeline.isPlaying).toBe(false);
  });

  it("scales playback with playbackRate and updates it at runtime", () => {
    const timeline = new CameraTimeline(baseFrames, { playbackRate: 2 });
    expect(timeline.playbackRate).toBe(2);
    timeline.play();
    let sample = timeline.advance(1);
    expect(timeline.time).toBeCloseTo(2, 6);
    expect(sample.time).toBeCloseTo(2, 6);
    timeline.setPlaybackRate(0.25);
    expect(timeline.playbackRate).toBe(0.25);
    sample = timeline.advance(2);
    expect(timeline.time).toBeCloseTo(2.5, 6);
    expect(sample.position[0]).toBeCloseTo(6.25, 6);
    timeline.setPlaybackRate(4);
    timeline.advance(1);
    expect(timeline.time).toBe(4);
    expect(timeline.isPlaying).toBe(false);
    const defaultRate = new CameraTimeline(baseFrames);
    expect(defaultRate.playbackRate).toBe(1);
    for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new CameraTimeline(baseFrames, { playbackRate: invalid })).toThrow(/playback rate must be a finite number > 0/);
    }
    expect(() => timeline.setPlaybackRate(0)).toThrow(/playback rate must be a finite number > 0/);
    expect(timeline.playbackRate).toBe(4);
  });

  it("handles a single-keyframe zero-duration timeline and invalid deltas", () => {
    const single = new CameraTimeline([{ time: 0, position: [1, 2, 3], target: [0, 0, 0] }]);
    single.play();
    expect(single.isPlaying).toBe(false);
    expect(single.advance(1)).toEqual({ time: 0, position: [1, 2, 3], target: [0, 0, 0] });
    expect(() => single.advance(-1)).toThrow(/finite number >= 0/);
    expect(() => single.advance(Number.NaN)).toThrow(/finite number >= 0/);
    expect(() => single.seek(Number.POSITIVE_INFINITY)).toThrow(/seek time must be finite/);
  });
});
