// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
/**
 * Pure camera-move timeline for the director/cinematography mode.
 *
 * Keyframes use plain numeric tuples so they can be serialized, diffed and tested without a
 * renderer. The runtime applies sampled poses to the live camera; the viewer drives playback and
 * uses deterministic timeline stepping to record orbit frame sequences.
 */

export type CameraVector3 = [number, number, number];

export type CameraEasing = "linear" | "ease-in-out" | "ease-out" | "hold";

export interface CameraPose {
  position: CameraVector3;
  target: CameraVector3;
  fov?: number;
}

export interface CameraKeyframe extends CameraPose {
  /** Seconds from the start of the timeline. */
  time: number;
  /** Easing applied on the segment that starts at this keyframe (default ease-in-out). */
  easing?: CameraEasing;
}

export interface CameraTimelineSample {
  time: number;
  position: CameraVector3;
  target: CameraVector3;
  fov?: number;
}

export interface CameraTimelineOptions {
  loop?: boolean;
}

export interface OrbitCameraTimelineOptions {
  /** Total move length in seconds (default 6). */
  duration?: number;
  /** Horizontal sweep around the target in degrees (default 60, range -360..360, non-zero). */
  sweepDegrees?: number;
  /** Number of keyframes including start and end (default 3, range 2..12). */
  keyframes?: number;
}

const EASINGS = new Set<CameraEasing>(["linear", "ease-in-out", "ease-out", "hold"]);
const MIN_DISTANCE = 1e-6;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readVector(value: unknown, label: string): CameraVector3 {
  if (
    !Array.isArray(value)
    || value.length !== 3
    || !isFiniteNumber(value[0])
    || !isFiniteNumber(value[1])
    || !isFiniteNumber(value[2])
  ) {
    throw new Error(`${label} must be a finite [x, y, z] tuple.`);
  }
  return [value[0], value[1], value[2]];
}

function normalizePose(pose: CameraPose, label: string): { position: CameraVector3; target: CameraVector3; fov: number | undefined } {
  if (!pose || typeof pose !== "object") throw new Error(`${label} must be an object.`);
  const position = readVector(pose.position, `${label}.position`);
  const target = readVector(pose.target, `${label}.target`);
  const distance = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
  if (!(distance > MIN_DISTANCE)) throw new Error(`${label}.position must not coincide with ${label}.target.`);
  if (pose.fov !== undefined) {
    if (!isFiniteNumber(pose.fov) || pose.fov < 10 || pose.fov > 120) {
      throw new Error(`${label}.fov must be a finite number in 10..120.`);
    }
  }
  return { position, target, fov: pose.fov };
}

/** Validates and copies a camera pose; throws on non-finite values, degenerate look-at or out-of-range fov. */
export function validateCameraPose(pose: CameraPose, label = "cameraPose"): CameraPose {
  const normalized = normalizePose(pose, label);
  const result: CameraPose = { position: normalized.position, target: normalized.target };
  if (normalized.fov !== undefined) result.fov = normalized.fov;
  return result;
}

function normalizeKeyframes(keyframes: readonly CameraKeyframe[]): CameraKeyframe[] {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    throw new Error("A camera timeline needs at least one keyframe.");
  }
  const normalized: CameraKeyframe[] = [];
  let previousTime = -Infinity;
  let inheritedFov: number | undefined;
  for (let index = 0; index < keyframes.length; index += 1) {
    const frame = keyframes[index]!;
    const label = `keyframe[${index}]`;
    if (!frame || typeof frame !== "object") throw new Error(`${label} must be an object.`);
    if (!isFiniteNumber(frame.time) || frame.time < 0) throw new Error(`${label}.time must be a finite number >= 0.`);
    if (index > 0 && !(frame.time > previousTime)) throw new Error(`${label}.time must be strictly increasing.`);
    const easing = frame.easing ?? "ease-in-out";
    if (!EASINGS.has(easing)) throw new Error(`${label}.easing must be linear, ease-in-out, ease-out or hold.`);
    const pose = normalizePose(frame, label);
    if (pose.fov !== undefined) inheritedFov = pose.fov;
    const resolved: CameraKeyframe = {
      time: frame.time,
      position: pose.position,
      target: pose.target,
      easing,
    };
    if (inheritedFov !== undefined) resolved.fov = inheritedFov;
    normalized.push(resolved);
    previousTime = frame.time;
  }
  return normalized;
}

function easeFactor(t: number, easing: CameraEasing): number {
  switch (easing) {
    case "linear":
      return t;
    case "ease-out":
      return 1 - (1 - t) * (1 - t);
    case "hold":
      return 0;
    case "ease-in-out":
    default:
      return t * t * (3 - 2 * t);
  }
}

function lerpTuple(from: CameraVector3, to: CameraVector3, factor: number): CameraVector3 {
  return [
    from[0] + (to[0] - from[0]) * factor,
    from[1] + (to[1] - from[1]) * factor,
    from[2] + (to[2] - from[2]) * factor,
  ];
}

/** Duration of a validated timeline in seconds. */
export function cameraTimelineDuration(keyframes: readonly CameraKeyframe[]): number {
  const normalized = normalizeKeyframes(keyframes);
  return normalized[normalized.length - 1]!.time;
}

/**
 * Samples a camera pose at an absolute timeline time. Times outside the timeline are clamped to
 * the first/last keyframe. `hold` keeps the departing keyframe pose until the next keyframe time.
 */
export function sampleCameraTimeline(keyframes: readonly CameraKeyframe[], time: number): CameraTimelineSample {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera timeline sample time must be finite.");
  return sampleNormalized(frames, time);
}

function sampleNormalized(frames: readonly CameraKeyframe[], time: number): CameraTimelineSample {
  const first = frames[0]!;
  const last = frames[frames.length - 1]!;
  const clamped = Math.max(first.time, Math.min(time, last.time));
  if (frames.length === 1 || clamped <= first.time) {
    return poseToSample(first, first.time);
  }
  if (clamped >= last.time) {
    return poseToSample(last, last.time);
  }
  let index = 0;
  while (index < frames.length - 2 && clamped >= frames[index + 1]!.time) index += 1;
  const from = frames[index]!;
  const to = frames[index + 1]!;
  const span = to.time - from.time;
  const local = span > 0 ? (clamped - from.time) / span : 1;
  const factor = easeFactor(Math.max(0, Math.min(1, local)), from.easing ?? "ease-in-out");
  const sample: CameraTimelineSample = {
    time: clamped,
    position: lerpTuple(from.position, to.position, factor),
    target: lerpTuple(from.target, to.target, factor),
  };
  if (from.fov !== undefined && to.fov !== undefined) {
    sample.fov = from.fov + (to.fov - from.fov) * factor;
  } else if (from.fov !== undefined) {
    sample.fov = from.fov;
  }
  return sample;
}

function poseToSample(frame: CameraKeyframe, time: number): CameraTimelineSample {
  const sample: CameraTimelineSample = {
    time,
    position: [frame.position[0], frame.position[1], frame.position[2]],
    target: [frame.target[0], frame.target[1], frame.target[2]],
  };
  if (frame.fov !== undefined) sample.fov = frame.fov;
  return sample;
}

/**
 * Builds a horizontal arc move around the current target: starts at `start`, sweeps
 * `sweepDegrees` around the world Y axis and ends at the final angle. Intermediate keyframes
 * interpolate linearly in time so the angular speed is shaped by the ease-in-out easing.
 */
export function orbitCameraTimeline(start: CameraPose, options: OrbitCameraTimelineOptions = {}): CameraKeyframe[] {
  const pose = normalizePose(start, "start");
  const duration = options.duration ?? 6;
  const sweepDegrees = options.sweepDegrees ?? 60;
  const count = options.keyframes ?? 3;
  if (!isFiniteNumber(duration) || duration <= 0 || duration > 3600) {
    throw new Error("Orbit camera timeline duration must be a finite number in (0, 3600].");
  }
  if (!isFiniteNumber(sweepDegrees) || Math.abs(sweepDegrees) < 1e-3 || Math.abs(sweepDegrees) > 360) {
    throw new Error("Orbit camera timeline sweepDegrees must be non-zero and within [-360, 360].");
  }
  if (!Number.isInteger(count) || count < 2 || count > 12) {
    throw new Error("Orbit camera timeline keyframes must be an integer in 2..12.");
  }
  const offsetX = pose.position[0] - pose.target[0];
  const offsetZ = pose.position[2] - pose.target[2];
  const frames: CameraKeyframe[] = [];
  for (let index = 0; index < count; index += 1) {
    const progress = index / (count - 1);
    const angle = (sweepDegrees * progress * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const frame: CameraKeyframe = {
      time: duration * progress,
      position: [
        pose.target[0] + offsetX * cos + offsetZ * sin,
        pose.position[1],
        pose.target[2] - offsetX * sin + offsetZ * cos,
      ],
      target: [pose.target[0], pose.target[1], pose.target[2]],
      easing: "ease-in-out",
    };
    if (pose.fov !== undefined) frame.fov = pose.fov;
    frames.push(frame);
  }
  return frames;
}

/** Stateful playback cursor over validated camera keyframes. */
export class CameraTimeline {
  private readonly frames: readonly CameraKeyframe[];
  private cursor = 0;
  private playing = false;
  private looping: boolean;

  constructor(keyframes: readonly CameraKeyframe[], options: CameraTimelineOptions = {}) {
    this.frames = normalizeKeyframes(keyframes);
    this.looping = options.loop === true;
  }

  get keyframes(): readonly CameraKeyframe[] {
    return this.frames;
  }

  get duration(): number {
    return this.frames[this.frames.length - 1]!.time;
  }

  get time(): number {
    return this.cursor;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get loop(): boolean {
    return this.looping;
  }

  setLoop(next: boolean): void {
    this.looping = next === true;
  }

  sample(): CameraTimelineSample {
    return sampleNormalized(this.frames, this.cursor);
  }

  play(): void {
    if (this.duration <= 0) {
      this.playing = false;
      return;
    }
    if (this.cursor >= this.duration - 1e-9) this.cursor = 0;
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  stop(): void {
    this.playing = false;
    this.cursor = 0;
  }

  seek(time: number): CameraTimelineSample {
    if (!isFiniteNumber(time)) throw new Error("Camera timeline seek time must be finite.");
    this.cursor = Math.max(0, Math.min(time, this.duration));
    return this.sample();
  }

  advance(deltaSeconds: number): CameraTimelineSample {
    if (!isFiniteNumber(deltaSeconds) || deltaSeconds < 0) {
      throw new Error("Camera timeline advance delta must be a finite number >= 0.");
    }
    if (this.playing) {
      const next = this.cursor + deltaSeconds;
      if (next >= this.duration) {
        if (this.looping && this.duration > 0) {
          this.cursor = next % this.duration;
        } else {
          this.cursor = this.duration;
          this.playing = false;
        }
      } else {
        this.cursor = next;
      }
    }
    return this.sample();
  }
}
