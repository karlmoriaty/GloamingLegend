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

export type CameraEasing = "linear" | "ease-in-out" | "ease-out" | "hold" | "bezier";

/** Cubic bezier control points [x1, y1, x2, y2] with x1/x2 in [0, 1]. */
export type CameraCubicBezier = [number, number, number, number];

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
  /** Custom speed curve used when easing is "bezier". */
  curve?: CameraCubicBezier;
}

export interface CameraTimelineSample {
  time: number;
  position: CameraVector3;
  target: CameraVector3;
  fov?: number;
}

export interface CameraTimelineOptions {
  loop?: boolean;
  /** Playback speed multiplier (default 1, must be finite and > 0). */
  playbackRate?: number;
}

export interface OrbitCameraTimelineOptions {
  /** Total move length in seconds (default 6). */
  duration?: number;
  /** Horizontal sweep around the target in degrees (default 60, range -360..360, non-zero). */
  sweepDegrees?: number;
  /** Number of keyframes including start and end (default 3, range 2..12). */
  keyframes?: number;
}

const PRESET_EASINGS = new Set<CameraEasing>(["linear", "ease-in-out", "ease-out", "hold"]);
const EASINGS = new Set<CameraEasing>(["linear", "ease-in-out", "ease-out", "hold", "bezier"]);
const MIN_DISTANCE = 1e-6;

function normalizePlaybackRate(rate: number): number {
  if (!isFiniteNumber(rate) || rate <= 0) {
    throw new Error("Camera timeline playback rate must be a finite number > 0.");
  }
  return rate;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateCubicBezier(value: unknown, label: string): CameraCubicBezier {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(isFiniteNumber)) {
    throw new Error(`${label} must be a finite [x1, y1, x2, y2] tuple.`);
  }
  const [x1, y1, x2, y2] = value as [number, number, number, number];
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new Error(`${label} x control points must be within [0, 1].`);
  }
  return [x1, y1, x2, y2];
}

function cubicBezierComponent(s: number, p1: number, p2: number): number {
  const inverse = 1 - s;
  return 3 * inverse * inverse * s * p1 + 3 * inverse * s * s * p2 + s * s * s;
}

function easeCubicBezier(curve: CameraCubicBezier, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const [x1, y1, x2, y2] = curve;
  let lower = 0;
  let upper = 1;
  for (let index = 0; index < 32; index += 1) {
    const middle = (lower + upper) / 2;
    if (cubicBezierComponent(middle, x1, x2) < t) lower = middle;
    else upper = middle;
  }
  return cubicBezierComponent((lower + upper) / 2, y1, y2);
}

function withPresetEasing(frame: CameraKeyframe, easing: CameraEasing): CameraKeyframe {
  const { curve: _curve, ...rest } = frame;
  return { ...rest, easing };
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
    if (!EASINGS.has(easing)) throw new Error(`${label}.easing must be linear, ease-in-out, ease-out, hold or bezier.`);
    let curve: CameraCubicBezier | undefined;
    if (easing === "bezier") {
      if (frame.curve === undefined) throw new Error(`${label}.curve is required when easing is bezier.`);
      curve = validateCubicBezier(frame.curve, `${label}.curve`);
    } else if (frame.curve !== undefined) {
      throw new Error(`${label}.curve requires easing "bezier".`);
    }
    const pose = normalizePose(frame, label);
    if (pose.fov !== undefined) inheritedFov = pose.fov;
    const resolved: CameraKeyframe = {
      time: frame.time,
      position: pose.position,
      target: pose.target,
      easing,
    };
    if (curve !== undefined) resolved.curve = curve;
    if (inheritedFov !== undefined) resolved.fov = inheritedFov;
    normalized.push(resolved);
    previousTime = frame.time;
  }
  return normalized;
}

function easeFactor(t: number, easing: CameraEasing, curve?: CameraCubicBezier): number {
  switch (easing) {
    case "linear":
      return t;
    case "ease-out":
      return 1 - (1 - t) * (1 - t);
    case "hold":
      return 0;
    case "bezier":
      return easeCubicBezier(curve ?? [0.42, 0, 0.58, 1], t);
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

/** Proportionally rescales all keyframe times to a new total duration while preserving poses, easing and curves. */
export function scaleCameraTimelineDuration(
  keyframes: readonly CameraKeyframe[],
  duration: number,
): CameraKeyframe[] {
  const normalized = normalizeKeyframes(keyframes);
  if (normalized.length < 2) {
    throw new Error("Scaling a camera timeline duration needs at least two keyframes.");
  }
  if (!isFiniteNumber(duration) || duration <= 0 || duration > 3600) {
    throw new Error("Camera timeline duration must be a finite number in (0, 3600].");
  }
  const current = normalized[normalized.length - 1]!.time;
  if (!(current > 0)) {
    throw new Error("Cannot scale a zero-duration camera timeline.");
  }
  const ratio = duration / current;
  return normalized.map((frame, index) => ({
    ...frame,
    position: [frame.position[0], frame.position[1], frame.position[2]],
    target: [frame.target[0], frame.target[1], frame.target[2]],
    ...(frame.curve !== undefined ? { curve: [...frame.curve] as CameraCubicBezier } : {}),
    time: index === normalized.length - 1 ? duration : frame.time * ratio,
  }));
}

/**
 * Reverses a move so it plays from the final pose back to the first: keyframe times are mirrored
 * around the timeline end (t -> duration - t) and keyframes are re-ordered descending. Each reversed
 * segment keeps the easing/curve of the original segment it replays; source arrays are untouched.
 */
export function reverseCameraTimeline(keyframes: readonly CameraKeyframe[]): CameraKeyframe[] {
  const normalized = normalizeKeyframes(keyframes);
  if (normalized.length < 2) {
    throw new Error("Reversing a camera timeline needs at least two keyframes.");
  }
  const total = normalized[normalized.length - 1]!.time;
  const reversed = [...normalized].reverse();
  return normalizeKeyframes(reversed.map((frame, index) => {
    const segment = reversed[index + 1];
    const easing = segment?.easing ?? "ease-in-out";
    const next: CameraKeyframe = {
      time: total - frame.time,
      position: frame.position,
      target: frame.target,
      easing,
    };
    if (easing === "bezier" && segment?.curve !== undefined) {
      next.curve = [...segment.curve] as CameraCubicBezier;
    }
    if (frame.fov !== undefined) next.fov = frame.fov;
    return next;
  }));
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
  const factor = easeFactor(Math.max(0, Math.min(1, local)), from.easing ?? "ease-in-out", from.curve);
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

export interface DollyCameraTimelineOptions {
  /** Total move length in seconds (default 6). */
  duration?: number;
  /** Fraction of the start-to-target distance travelled toward the target (default 0.35, range 0.05..0.95). */
  amount?: number;
}

export interface CraneCameraTimelineOptions {
  /** Total move length in seconds (default 6). */
  duration?: number;
  /** Vertical offset added to the camera position in world units (default 0.8, range -50..50, non-zero). */
  rise?: number;
  /** Optional horizontal offset added to the camera position in world units (default 0). */
  advance?: number;
}

/** Straight dolly move toward the target; target and fov stay fixed while the camera travels `amount` of the way in. */
export function dollyCameraTimeline(start: CameraPose, options: DollyCameraTimelineOptions = {}): CameraKeyframe[] {
  const pose = normalizePose(start, "start");
  const duration = options.duration ?? 6;
  const amount = options.amount ?? 0.35;
  if (!isFiniteNumber(duration) || duration <= 0 || duration > 3600) {
    throw new Error("Dolly camera timeline duration must be a finite number in (0, 3600].");
  }
  if (!isFiniteNumber(amount) || amount < 0.05 || amount > 0.95) {
    throw new Error("Dolly camera timeline amount must be within [0.05, 0.95].");
  }
  const endPosition: CameraVector3 = [
    pose.position[0] + (pose.target[0] - pose.position[0]) * amount,
    pose.position[1] + (pose.target[1] - pose.position[1]) * amount,
    pose.position[2] + (pose.target[2] - pose.position[2]) * amount,
  ];
  const endPose = normalizePose({ position: endPosition, target: pose.target, ...(pose.fov !== undefined ? { fov: pose.fov } : {}) }, "end");
  const frames: CameraKeyframe[] = [
    { time: 0, position: pose.position, target: pose.target, easing: "ease-in-out" },
    { time: duration, position: endPose.position, target: endPose.target, easing: "ease-in-out" },
  ];
  if (pose.fov !== undefined) {
    frames[0]!.fov = pose.fov;
    frames[1]!.fov = pose.fov;
  }
  return frames;
}

/** Vertical crane move (optionally drifting horizontally); target and fov stay fixed. */
export function craneCameraTimeline(start: CameraPose, options: CraneCameraTimelineOptions = {}): CameraKeyframe[] {
  const pose = normalizePose(start, "start");
  const duration = options.duration ?? 6;
  const rise = options.rise ?? 0.8;
  const advance = options.advance ?? 0;
  if (!isFiniteNumber(duration) || duration <= 0 || duration > 3600) {
    throw new Error("Crane camera timeline duration must be a finite number in (0, 3600].");
  }
  if (!isFiniteNumber(rise) || Math.abs(rise) < 1e-3 || Math.abs(rise) > 50) {
    throw new Error("Crane camera timeline rise must be non-zero and within [-50, 50].");
  }
  if (!isFiniteNumber(advance) || Math.abs(advance) > 50) {
    throw new Error("Crane camera timeline advance must be finite and within [-50, 50].");
  }
  const endPose = normalizePose({
    position: [pose.position[0] + advance, pose.position[1] + rise, pose.position[2]],
    target: pose.target,
    ...(pose.fov !== undefined ? { fov: pose.fov } : {}),
  }, "end");
  const frames: CameraKeyframe[] = [
    { time: 0, position: pose.position, target: pose.target, easing: "ease-in-out" },
    { time: duration, position: endPose.position, target: endPose.target, easing: "ease-in-out" },
  ];
  if (pose.fov !== undefined) {
    frames[0]!.fov = pose.fov;
    frames[1]!.fov = pose.fov;
  }
  return frames;
}

export type DirectorCameraAspect = "16:9" | "9:16";
export type ChristmasDirectorMoveId = "christmas-16x9" | "christmas-9x16";

export interface DirectorCameraMove {
  id: ChristmasDirectorMoveId;
  aspect: DirectorCameraAspect;
  label: string;
  duration: number;
  loop: boolean;
  keyframes: CameraKeyframe[];
}

export const CHRISTMAS_DIRECTOR_MOVE_IDS: ChristmasDirectorMoveId[] = ["christmas-16x9", "christmas-9x16"];

const CHRISTMAS_DIRECTOR_MOVE_SOURCE: Record<ChristmasDirectorMoveId, {
  aspect: DirectorCameraAspect;
  label: string;
  frames: CameraKeyframe[];
}> = {
  "christmas-16x9": {
    aspect: "16:9",
    label: "Xmas 16:9 · 10s",
    frames: [
      { time: 0, position: [0.6, 1.9, 4.15], target: [-0.35, 1.35, -0.35], fov: 46, easing: "ease-in-out" },
      { time: 2.5, position: [0.15, 1.78, 3.9], target: [-0.55, 1.35, -0.4], fov: 44, easing: "ease-in-out" },
      { time: 5, position: [0.95, 1.6, 3.6], target: [-0.15, 1.25, -0.35], fov: 42, easing: "ease-in-out" },
      { time: 7.5, position: [1.65, 1.48, 3.35], target: [0.35, 1.15, -0.25], fov: 42, easing: "ease-in-out" },
      { time: 10, position: [2.15, 1.4, 3.05], target: [0.7, 1.1, -0.1], fov: 40, easing: "ease-out" },
    ],
  },
  "christmas-9x16": {
    aspect: "9:16",
    label: "Xmas 9:16 · 10s",
    frames: [
      { time: 0, position: [0.55, 1.05, 4.05], target: [-1.1, 1.05, -0.4], fov: 52, easing: "ease-in-out" },
      { time: 2.5, position: [0.25, 1.35, 3.85], target: [-1.25, 1.35, -0.4], fov: 50, easing: "ease-in-out" },
      { time: 5, position: [-0.1, 1.75, 3.7], target: [-1.4, 1.6, -0.45], fov: 48, easing: "ease-in-out" },
      { time: 7.5, position: [-0.38, 2.05, 3.62], target: [-1.45, 1.9, -0.45], fov: 46, easing: "ease-in-out" },
      { time: 10, position: [-0.5, 2.2, 3.6], target: [-1.5, 2.05, -0.45], fov: 44, easing: "ease-out" },
    ],
  },
};

/** Returns a fresh copy of one of the two produced Merry Christmas camera moves (16:9 wide reveal, 9:16 tree rise). */
export function christmasDirectorMove(id: ChristmasDirectorMoveId): DirectorCameraMove {
  const source = CHRISTMAS_DIRECTOR_MOVE_SOURCE[id];
  if (!source) throw new Error(`Unknown Christmas director move: ${String(id)}.`);
  const keyframes = normalizeKeyframes(source.frames);
  return {
    id,
    aspect: source.aspect,
    label: source.label,
    duration: keyframes[keyframes.length - 1]!.time,
    loop: true,
    keyframes,
  };
}

/** Both produced Merry Christmas moves in display order (16:9, then 9:16). */
export function christmasDirectorMoves(): DirectorCameraMove[] {
  return CHRISTMAS_DIRECTOR_MOVE_IDS.map(christmasDirectorMove);
}

/**
 * Replaces the keyframe at `time` (within the tolerance) or inserts a new keyframe there, keeping the remaining
 * keyframes sorted by time. Returns a new array; the input is never mutated.
 */
export function upsertCameraKeyframe(
  keyframes: readonly CameraKeyframe[],
  time: number,
  pose: CameraPose,
  options: { easing?: CameraEasing; tolerance?: number } = {},
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time) || time < 0) throw new Error("Camera keyframe time must be a finite number >= 0.");
  const tolerance = options.tolerance ?? 0.02;
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const validated = validateCameraPose(pose, "keyframe");
  const easing = options.easing ?? "ease-in-out";
  if (!PRESET_EASINGS.has(easing)) throw new Error("Camera keyframe easing must be linear, ease-in-out, ease-out or hold.");
  const frame: CameraKeyframe = {
    time,
    position: validated.position,
    target: validated.target,
    easing,
  };
  if (validated.fov !== undefined) frame.fov = validated.fov;
  const kept = frames.filter((existing) => Math.abs(existing.time - time) > tolerance);
  const next = [...kept, frame].sort((left, right) => left.time - right.time);
  // Normalization enforces strict ordering; two distinct times closer than float noise cannot occur after filtering.
  return normalizeKeyframes(next);
}

/**
 * Copies the keyframe nearest to `time` (within `tolerance`), including pose, fov, easing and curve.
 * Returns null when no keyframe is close enough; the returned keyframe is detached from the input.
 */
export function cameraKeyframeAt(
  keyframes: readonly CameraKeyframe[],
  time: number,
  tolerance = 0.02,
): CameraKeyframe | null {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  let nearest: CameraKeyframe | null = null;
  let nearestDistance = Infinity;
  for (const frame of frames) {
    const distance = Math.abs(frame.time - time);
    if (distance < nearestDistance) {
      nearest = frame;
      nearestDistance = distance;
    }
  }
  if (nearest === null || nearestDistance > tolerance) return null;
  const copy: CameraKeyframe = {
    time: nearest.time,
    position: [...nearest.position] as CameraVector3,
    target: [...nearest.target] as CameraVector3,
    easing: nearest.easing ?? "ease-in-out",
  };
  if (nearest.curve !== undefined) copy.curve = [...nearest.curve] as CameraCubicBezier;
  if (nearest.fov !== undefined) copy.fov = nearest.fov;
  return copy;
}

/**
 * Pastes a full keyframe (pose, fov, easing and curve) at its own `time`, replacing any existing keyframe
 * within `tolerance` of that time and keeping the timeline sorted. The pasted keyframe is detached.
 */
export function pasteCameraKeyframe(
  keyframes: readonly CameraKeyframe[],
  keyframe: CameraKeyframe,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!keyframe || typeof keyframe !== "object") throw new Error("Pasted camera keyframe must be an object.");
  if (!isFiniteNumber(keyframe.time) || keyframe.time < 0) {
    throw new Error("Camera keyframe time must be a finite number >= 0.");
  }
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const pasted = normalizeKeyframes([{ ...keyframe }])[0]!;
  const kept = frames.filter((existing) => Math.abs(existing.time - pasted.time) > tolerance);
  const next = [...kept, pasted].sort((left, right) => left.time - right.time);
  return normalizeKeyframes(next);
}

function validateKeyframeTimes(times: readonly number[]): number[] {
  if (!Array.isArray(times) || times.length === 0) {
    throw new Error("Camera keyframe times must be a non-empty array of finite numbers.");
  }
  return times.map((time) => {
    if (!isFiniteNumber(time)) {
      throw new Error("Camera keyframe times must be a non-empty array of finite numbers.");
    }
    return time;
  });
}

/** Updates the easing of every keyframe within `tolerance` of `time`, keeping pose/timing unchanged. */
export function setCameraKeyframeEasing(
  keyframes: readonly CameraKeyframe[],
  time: number,
  easing: CameraEasing,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!PRESET_EASINGS.has(easing)) throw new Error("Camera keyframe easing must be linear, ease-in-out, ease-out or hold.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const matches = frames.filter((frame) => Math.abs(frame.time - time) <= tolerance);
  if (matches.length === 0) throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
  return normalizeKeyframes(frames.map((frame) => (
    Math.abs(frame.time - time) <= tolerance ? withPresetEasing(frame, easing) : { ...frame }
  )));
}

/**
 * Updates the easing on every keyframe matched by any of `times` (within `tolerance`), keeping pose/timing
 * unchanged. Throws when any requested time has no matching keyframe. Returns a new array.
 */
export function setCameraKeyframeEasings(
  keyframes: readonly CameraKeyframe[],
  times: readonly number[],
  easing: CameraEasing,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  const targets = validateKeyframeTimes(times);
  if (!PRESET_EASINGS.has(easing)) throw new Error("Camera keyframe easing must be linear, ease-in-out, ease-out or hold.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  for (const time of targets) {
    if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
      throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
    }
  }
  return normalizeKeyframes(frames.map((frame) => (
    targets.some((time) => Math.abs(frame.time - time) <= tolerance) ? withPresetEasing(frame, easing) : { ...frame }
  )));
}

/** Replaces the speed curve with a cubic bezier on keyframes within `tolerance` of `time`, keeping pose/timing unchanged. */
export function setCameraKeyframeCurve(
  keyframes: readonly CameraKeyframe[],
  time: number,
  curve: CameraCubicBezier,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const validated = validateCubicBezier(curve, "Camera keyframe curve");
  if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
    throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
  }
  return normalizeKeyframes(frames.map((frame) => (
    Math.abs(frame.time - time) <= tolerance ? { ...frame, easing: "bezier", curve: validated } : { ...frame }
  )));
}

/**
 * Replaces the speed curve with a cubic bezier on every keyframe matched by any of `times` (within `tolerance`),
 * keeping pose/timing unchanged. Throws when any requested time has no matching keyframe. Returns a new array.
 */
export function setCameraKeyframeCurves(
  keyframes: readonly CameraKeyframe[],
  times: readonly number[],
  curve: CameraCubicBezier,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  const targets = validateKeyframeTimes(times);
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const validated = validateCubicBezier(curve, "Camera keyframe curve");
  for (const time of targets) {
    if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
      throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
    }
  }
  return normalizeKeyframes(frames.map((frame) => (
    targets.some((time) => Math.abs(frame.time - time) <= tolerance) ? { ...frame, easing: "bezier", curve: validated } : { ...frame }
  )));
}

/**
 * Snaps `time` to the nearest multiple of `step` seconds, clamped to the optional `[min, max]` range.
 * Throws when `time` is not finite, `step` is not a finite number > 0, or range bounds are invalid.
 */
export function snapCameraTimelineTime(
  time: number,
  step: number,
  range: { min?: number; max?: number } = {},
): number {
  if (!isFiniteNumber(time)) throw new Error("Camera timeline time must be finite.");
  if (!isFiniteNumber(step) || step <= 0) throw new Error("Camera timeline snap step must be a finite number > 0.");
  const min = range.min ?? 0;
  const max = range.max ?? Number.POSITIVE_INFINITY;
  if (!isFiniteNumber(min) || (max !== Number.POSITIVE_INFINITY && !isFiniteNumber(max))) {
    throw new Error("Camera timeline snap range must be finite.");
  }
  if (min > max) throw new Error("Camera timeline snap range min must be <= max.");
  const snapped = Math.round(time / step) * step;
  const clamped = Math.max(min, Math.min(max, snapped));
  return Number(clamped.toFixed(6));
}

/** Moves the keyframe nearest to `time` to `newTime` seconds, preserving pose/easing/fov and re-sorting by time. */
export function moveCameraKeyframeTime(
  keyframes: readonly CameraKeyframe[],
  time: number,
  newTime: number,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!isFiniteNumber(newTime) || newTime < 0) throw new Error("Camera keyframe newTime must be a finite number >= 0.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  let nearest = -1;
  let nearestDistance = Infinity;
  for (let index = 0; index < frames.length; index += 1) {
    const distance = Math.abs(frames[index]!.time - time);
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  }
  if (nearest < 0 || nearestDistance > tolerance) {
    throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
  }
  const sorted = frames
    .map((frame, index) => (index === nearest ? { ...frame, time: newTime } : { ...frame }))
    .sort((left, right) => left.time - right.time);
  for (let index = 1; index < sorted.length; index += 1) {
    if (!(sorted[index]!.time > sorted[index - 1]!.time)) {
      throw new Error(`Camera keyframe time ${newTime}s collides with an existing keyframe.`);
    }
  }
  return normalizeKeyframes(sorted);
}

/**
 * Returns the time of the adjacent keyframe strictly before (`prev`) or after (`next`) `time`.
 * Keyframes within `tolerance` of `time` count as the current position and are skipped; returns
 * `null` when no such neighbor exists.
 */
export function neighborCameraKeyframeTime(
  keyframes: readonly CameraKeyframe[],
  time: number,
  direction: "prev" | "next",
  tolerance = 0.02,
): number | null {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (direction !== "prev" && direction !== "next") {
    throw new Error('Camera keyframe direction must be "prev" or "next".');
  }
  if (!isFiniteNumber(tolerance) || tolerance < 0) {
    throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  }
  if (direction === "prev") {
    let target: number | null = null;
    for (const frame of frames) {
      if (frame.time < time - tolerance) target = frame.time;
      else break;
    }
    return target;
  }
  for (const frame of frames) {
    if (frame.time > time + tolerance) return frame.time;
  }
  return null;
}

/**
 * Replaces position/target (and fov when given) on every keyframe within `tolerance` of `time`, keeping timing and
 * easing. When `pose.fov` is omitted the existing fov is preserved.
 */
export function setCameraKeyframePose(
  keyframes: readonly CameraKeyframe[],
  time: number,
  pose: CameraPose,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const validated = validateCameraPose(pose, "keyframe");
  if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
    throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
  }
  return normalizeKeyframes(frames.map((frame) => {
    if (Math.abs(frame.time - time) > tolerance) return { ...frame };
    const updated: CameraKeyframe = {
      time: frame.time,
      position: validated.position,
      target: validated.target,
      easing: frame.easing ?? "ease-in-out",
    };
    if (frame.easing === "bezier" && frame.curve !== undefined) updated.curve = [...frame.curve];
    const fov = validated.fov ?? frame.fov;
    if (fov !== undefined) updated.fov = fov;
    return updated;
  }));
}

/**
 * Replaces only the position on every keyframe within `tolerance` of `time`, keeping target/fov/timing/easing.
 * Throws when no keyframe matches or when the new position would coincide with the existing target.
 */
export function setCameraKeyframePosition(
  keyframes: readonly CameraKeyframe[],
  time: number,
  position: CameraVector3,
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe time must be finite.");
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  const nextPosition = readVector(position, "keyframe.position");
  if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
    throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
  }
  return normalizeKeyframes(frames.map((frame) => {
    if (Math.abs(frame.time - time) > tolerance) return { ...frame };
    const distance = Math.hypot(
      nextPosition[0] - frame.target[0],
      nextPosition[1] - frame.target[1],
      nextPosition[2] - frame.target[2],
    );
    if (!(distance > MIN_DISTANCE)) throw new Error("keyframe.position must not coincide with keyframe.target.");
    return { ...frame, position: nextPosition };
  }));
}

/** Removes the keyframe nearest to `time` when more than one keyframe remains; returns the untouched list otherwise. */
export function removeCameraKeyframe(keyframes: readonly CameraKeyframe[], time: number, tolerance = 0.02): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  if (!isFiniteNumber(time)) throw new Error("Camera keyframe removal time must be finite.");
  if (frames.length <= 1) return frames.map((frame) => ({ ...frame }));
  let nearest = 0;
  for (let index = 1; index < frames.length; index += 1) {
    if (Math.abs(frames[index]!.time - time) < Math.abs(frames[nearest]!.time - time)) nearest = index;
  }
  if (Math.abs(frames[nearest]!.time - time) > tolerance) return frames.map((frame) => ({ ...frame }));
  return normalizeKeyframes(frames.filter((_, index) => index !== nearest).map((frame) => ({ ...frame })));
}

/**
 * Removes every keyframe matched by any of `times` (within `tolerance`). Throws when any requested time has no
 * matching keyframe or when the deletion would remove every keyframe. Returns a new array.
 */
export function removeCameraKeyframes(
  keyframes: readonly CameraKeyframe[],
  times: readonly number[],
  tolerance = 0.02,
): CameraKeyframe[] {
  const frames = normalizeKeyframes(keyframes);
  const targets = validateKeyframeTimes(times);
  if (!isFiniteNumber(tolerance) || tolerance < 0) throw new Error("Camera keyframe tolerance must be a finite number >= 0.");
  for (const time of targets) {
    if (!frames.some((frame) => Math.abs(frame.time - time) <= tolerance)) {
      throw new Error(`No camera keyframe exists within ${tolerance}s of ${time}s.`);
    }
  }
  const remaining = frames.filter((frame) => !targets.some((time) => Math.abs(frame.time - time) <= tolerance));
  if (remaining.length === 0) throw new Error("Cannot remove all camera keyframes.");
  return normalizeKeyframes(remaining.map((frame) => ({ ...frame })));
}

export interface CameraTimelineDocument {
  version: 1;
  duration: number;
  loop: boolean;
  keyframes: CameraKeyframe[];
}

/** Serializes a validated move to a portable JSON document (explicit easing on every keyframe). */
export function serializeCameraTimeline(keyframes: readonly CameraKeyframe[], options: { loop?: boolean } = {}): CameraTimelineDocument {
  const frames = normalizeKeyframes(keyframes);
  return {
    version: 1,
    duration: frames[frames.length - 1]!.time,
    loop: options.loop === true,
    keyframes: frames.map((frame) => {
      const keyframe: CameraKeyframe = {
        time: frame.time,
        position: [frame.position[0], frame.position[1], frame.position[2]],
        target: [frame.target[0], frame.target[1], frame.target[2]],
        easing: frame.easing ?? "ease-in-out",
      };
      if (frame.curve !== undefined) keyframe.curve = [...frame.curve];
      if (frame.fov !== undefined) keyframe.fov = frame.fov;
      return keyframe;
    }),
  };
}

/**
 * Parses a JSON string or object produced by `serializeCameraTimeline` (also accepts hand-authored documents).
 * Unknown extra fields are ignored; keyframe times/poses/easing/fov are fully validated.
 */
export function parseCameraTimelineDocument(input: unknown): { keyframes: CameraKeyframe[]; loop: boolean } {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      throw new Error("Camera move document is not valid JSON.");
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Camera move document must be a JSON object.");
  }
  const record = value as Record<string, unknown>;
  if (record.version !== 1) throw new Error("Camera move document version must be 1.");
  if (!Array.isArray(record.keyframes)) throw new Error("Camera move document requires a 'keyframes' array.");
  if (record.loop !== undefined && typeof record.loop !== "boolean") throw new Error("Camera move document 'loop' must be a boolean.");
  const keyframes = record.keyframes.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Camera move keyframe[${index}] must be an object.`);
    const raw = item as Record<string, unknown>;
    if (!isFiniteNumber(raw.time)) throw new Error(`Camera move keyframe[${index}].time must be finite.`);
    const pose = validateCameraPose(
      { position: raw.position as CameraVector3, target: raw.target as CameraVector3, ...(raw.fov !== undefined ? { fov: raw.fov as number } : {}) },
      `keyframe[${index}]`,
    );
    const easing = raw.easing ?? "ease-in-out";
    if (typeof easing !== "string" || !EASINGS.has(easing as CameraEasing)) {
      throw new Error(`Camera move keyframe[${index}].easing must be linear, ease-in-out, ease-out, hold or bezier.`);
    }
    const frame: CameraKeyframe = {
      time: raw.time,
      position: pose.position,
      target: pose.target,
      easing: easing as CameraEasing,
    };
    if (raw.curve !== undefined) {
      frame.curve = validateCubicBezier(raw.curve, `Camera move keyframe[${index}].curve`);
    }
    if (pose.fov !== undefined) frame.fov = pose.fov;
    return frame;
  });
  return { keyframes: normalizeKeyframes(keyframes), loop: record.loop === true };
}

/** Stateful playback cursor over validated camera keyframes. */
export class CameraTimeline {
  private readonly frames: readonly CameraKeyframe[];
  private cursor = 0;
  private playing = false;
  private looping: boolean;
  private playbackRateValue: number;

  constructor(keyframes: readonly CameraKeyframe[], options: CameraTimelineOptions = {}) {
    this.frames = normalizeKeyframes(keyframes);
    this.looping = options.loop === true;
    this.playbackRateValue = normalizePlaybackRate(options.playbackRate ?? 1);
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

  get playbackRate(): number {
    return this.playbackRateValue;
  }

  setLoop(next: boolean): void {
    this.looping = next === true;
  }

  setPlaybackRate(next: number): void {
    this.playbackRateValue = normalizePlaybackRate(next);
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
      const next = this.cursor + deltaSeconds * this.playbackRateValue;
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
