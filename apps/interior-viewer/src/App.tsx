// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  buildColorLutCube,
  cameraKeyframeAt,
  CameraTimeline,
  CINEMATIC_FX_PRESET_IDS,
  christmasDirectorMove,
  COLOR_LUT_SIZE,
  craneCameraTimeline,
  createExperience,
  DEFAULT_SECTION,
  dollyCameraTimeline,
  moveCameraKeyframeTime,
  neighborCameraKeyframeTime,
  normalizeBookmark,
  normalizeKeyBindings,
  normalizeSection,
  orbitCameraTimeline,
  parseCameraTimelineDocument,
  parseCubeLut,
  pasteCameraKeyframe,
  postSettingsForFxPreset,
  readSceneAssets,
  remapKeyBinding,
  removeCameraKeyframe,
  removeCameraKeyframes,
  resolveKeyAction,
  resolveWalkPosition,
  reverseCameraTimeline,
  scaleCameraTimelineDuration,
  serializeCameraTimeline,
  serializeCubeLut,
  setCameraKeyframeEasing,
  setCameraKeyframeEasings,
  setCameraKeyframeCurve,
  setCameraKeyframeCurves,
  snapCameraTimelineTime,
  setCameraKeyframePose,
  setCameraKeyframePosition,
  upsertCameraKeyframe,
  XMAS_INPUT_ACTIONS,
  type XmasInputAction,
  type CameraEasing,
  type CameraCubicBezier,
  type CameraKeyframe,
  type BackendPreference,
  type CameraBookmark,
  type CinematicFxPreset,
  type CameraPose,
  type CameraTimelineSample,
  type CameraVector3,
  type CreateExperienceOptions,
  type Experience,
  type MeasureResult,
  type PostSettings,
  type QualityTier,
  type RenderBackend,
  type RuntimeStats,
  type SectionState,
} from "@gloaminglegend/runtime";
import { resolveSceneAssetUrl } from "./assets";
import { ViewportTools } from "./ViewportTools";
import { buildStoredZip } from "./zip";
import { useGetInteriorQuery } from "./sceneApi";
import { attachSplatLayer, parseSplatAssetQuery, parseSplatQuery, resolveSplatOptions, type SplatLayerHandle } from "./splatLayer";
import { attachPhysicsPie, type PhysicsPieHandle } from "./physicsPie";
import { attachColliderPreview, type ColliderPreviewHandle } from "./colliderPreview";
import { attachTimelinePathOverlay, type TimelinePathHandle } from "./timelinePath";
import { attachChristmasDemo, type ChristmasDemoHandle } from "./christmasDemo";
import { XMAS_PLAYER_RADIUS, XMAS_WALK_BOUNDS, XMAS_WALK_COLLIDERS } from "./xmasWalkColliders";

const QUALITY_OPTIONS: Array<{ value: QualityTier; label: string; note: string }> = [
  { value: "high", label: "High", note: "DPR 2 · 2048 soft shadows" },
  { value: "medium", label: "Balanced", note: "DPR 1.5 · 1024 PCF shadows" },
  { value: "low", label: "Draft", note: "DPR 1 · No shadows" },
];

const CAMERA_OPTIONS = [
  { value: "camera-main", label: "Main perspective" },
  { value: "camera-plan", label: "Orthographic plan" },
];

const ASPECT_OPTIONS = [
  { value: "auto", label: "Auto", frameClass: "" },
  { value: "16:9", label: "16:9", frameClass: " aspect-16x9" },
  { value: "9:16", label: "9:16", frameClass: " aspect-9x16" },
  { value: "2.39:1", label: "2.39:1", frameClass: " aspect-239x100" },
] as const;
type AspectOption = (typeof ASPECT_OPTIONS)[number]["value"];
interface ClipInfo {
  id: string;
  duration: number;
}

const TIMELINE_DURATION_SECONDS = 6;
const TIMELINE_SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;
const TIMELINE_SNAP_STEPS = [0, 0.1, 0.25, 0.5, 1] as const;
const TIMELINE_SWEEP_DEGREES = 60;
const TIMELINE_KEYFRAMES = 3;
const PIE_CAPTURE_STEPS_PER_FRAME = 6;
const SEQUENCE_MIN_FRAMES = 2;
const SEQUENCE_MAX_FRAMES = 24;
const DEFAULT_SEQUENCE_FRAMES = 6;
const SEQUENCE_MAX_EDGE = 4096;
const SEQUENCE_RESOLUTIONS = [
  { id: "native", label: "NATIVE", edge: null },
  { id: "720p", label: "720P", edge: 720 },
  { id: "1080p", label: "1080P", edge: 1080 },
  { id: "1440p", label: "1440P", edge: 1440 },
] as const;
type SequenceResolutionId = (typeof SEQUENCE_RESOLUTIONS)[number]["id"];

function clampSequenceFrames(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_SEQUENCE_FRAMES;
  return Math.min(SEQUENCE_MAX_FRAMES, Math.max(SEQUENCE_MIN_FRAMES, Math.round(value)));
}

function evenSize(value: number) {
  return Math.max(2, Math.round(value / 2) * 2);
}

function resolveSequenceSize(nativeWidth: number, nativeHeight: number, resolution: SequenceResolutionId) {
  const preset = SEQUENCE_RESOLUTIONS.find((item) => item.id === resolution);
  if (!preset || preset.edge === null || nativeWidth <= 0 || nativeHeight <= 0) return null;
  const aspect = nativeWidth / nativeHeight;
  let width = aspect >= 1 ? evenSize(preset.edge * aspect) : preset.edge;
  let height = aspect >= 1 ? preset.edge : evenSize(preset.edge / aspect);
  const longest = Math.max(width, height);
  if (longest > SEQUENCE_MAX_EDGE) {
    const scale = SEQUENCE_MAX_EDGE / longest;
    width = evenSize(width * scale);
    height = evenSize(height * scale);
  }
  return { width, height };
}
type TimelinePresetId = "orbit-cw" | "orbit-ccw" | "dolly-in" | "crane-up" | "christmas-16x9" | "christmas-9x16";
type TimelinePresetValue = TimelinePresetId | "custom";
const TIMELINE_PRESETS: Array<{ id: TimelinePresetId; label: string; demoOnly?: boolean; aspect?: AspectOption; buttonLabel?: string }> = [
  { id: "orbit-cw", label: "Orbit +60° · 6s" },
  { id: "orbit-ccw", label: "Orbit -60° · 6s" },
  { id: "dolly-in", label: "Dolly in · 6s" },
  { id: "crane-up", label: "Crane up · 6s" },
  { id: "christmas-16x9", label: "Xmas 16:9 · 10s", demoOnly: true, aspect: "16:9", buttonLabel: "XMAS 16:9 MOVE" },
  { id: "christmas-9x16", label: "Xmas 9:16 · 10s", demoOnly: true, aspect: "9:16", buttonLabel: "XMAS 9:16 MOVE" },
];

function toCameraPose(sample: CameraTimelineSample): CameraPose {
  const pose: CameraPose = { position: sample.position, target: sample.target };
  if (sample.fov !== undefined) pose.fov = sample.fov;
  return pose;
}

function buildTimelineKeyframes(pose: CameraPose, preset: TimelinePresetId) {
  switch (preset) {
    case "orbit-ccw":
      return orbitCameraTimeline(pose, { duration: TIMELINE_DURATION_SECONDS, sweepDegrees: -TIMELINE_SWEEP_DEGREES, keyframes: TIMELINE_KEYFRAMES });
    case "dolly-in":
      return dollyCameraTimeline(pose, { duration: TIMELINE_DURATION_SECONDS, amount: 0.35 });
    case "crane-up":
      return craneCameraTimeline(pose, { duration: TIMELINE_DURATION_SECONDS, rise: 0.8 });
    case "christmas-16x9":
      return christmasDirectorMove("christmas-16x9").keyframes;
    case "christmas-9x16":
      return christmasDirectorMove("christmas-9x16").keyframes;
    case "orbit-cw":
    default:
      return orbitCameraTimeline(pose, { duration: TIMELINE_DURATION_SECONDS, sweepDegrees: TIMELINE_SWEEP_DEGREES, keyframes: TIMELINE_KEYFRAMES });
  }
}

function openDrawerCount(drawers: boolean[] | undefined): number {
  return drawers ? drawers.filter(Boolean).length : 0;
}

function timelineMarksFrom(timeline: CameraTimeline): Array<{ time: number; easing: CameraEasing }> {
  return timeline.keyframes.map((frame) => ({ time: frame.time, easing: frame.easing ?? "ease-in-out" }));
}

const TIMELINE_HISTORY_LIMIT = 50;

interface TimelineSnapshot {
  keyframes: CameraKeyframe[];
  loop: boolean;
  playbackRate: number;
  time: number;
  selected: number[];
}

function snapshotTimeline(timeline: CameraTimeline, selected: readonly number[]): TimelineSnapshot {
  return {
    keyframes: timeline.keyframes.map((frame) => {
      const copy: CameraKeyframe = {
        time: frame.time,
        position: [...frame.position] as CameraVector3,
        target: [...frame.target] as CameraVector3,
        easing: frame.easing ?? "ease-in-out",
      };
      if (frame.fov !== undefined) copy.fov = frame.fov;
      if (frame.curve !== undefined) copy.curve = [...frame.curve] as CameraCubicBezier;
      return copy;
    }),
    loop: timeline.loop,
    playbackRate: timeline.playbackRate,
    time: timeline.time,
    selected: [...selected],
  };
}

function keyPoseInputsFrom(timeline: CameraTimeline, time: number) {
  let nearest = timeline.keyframes[0]!;
  for (const frame of timeline.keyframes) {
    if (Math.abs(frame.time - time) < Math.abs(nearest.time - time)) nearest = frame;
  }
  const format = (value: number) => String(Number(value.toFixed(3)));
  return {
    px: format(nearest.position[0]),
    py: format(nearest.position[1]),
    pz: format(nearest.position[2]),
    tx: format(nearest.target[0]),
    ty: format(nearest.target[1]),
    tz: format(nearest.target[2]),
    fov: nearest.fov !== undefined ? format(nearest.fov) : "",
  };
}

function readBackendPreference(): BackendPreference | undefined {
  const value = new URLSearchParams(window.location.search).get("backend");
  return value === "webgl2" || value === "webgpu" ? value : undefined;
}

function pipelineLabel(backend: RenderBackend | null): string {
  if (backend === "webgpu") return "C# → GLB → WebGPU";
  if (backend === "webgl2") return "C# → GLB → WebGL2";
  return "C# → GLB → …";
}

interface SplatStatus {
  state: "idle" | "loading" | "ready" | "error";
  url?: string;
  count?: number;
  message?: string;
  assetId?: string;
  source?: "query" | "registry";
}

interface WebmRecording {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  mimeType: string;
  discard: boolean;
  elapsed: number;
  width: number;
  height: number;
  stopFrames?: () => void;
}

interface PieStatus {
  status: "idle" | "starting" | "running" | "error";
  mode?: "demo" | "scene";
  bodyCount?: number;
  stepIndex?: number;
  elapsedSeconds?: number;
  zeroGravity?: boolean;
  paused?: boolean;
  contactEventCount?: number;
  contactSolveCount?: number;
  triggerEventCount?: number;
  triggerEnterCount?: number;
  triggerStayCount?: number;
  triggerExitCount?: number;
  activeContactMarkers?: number;
  activeContactVectors?: number;
  maxContactImpulse?: number;
  constraintCount?: number;
  maxPendulumSwing?: number;
  wireframe?: boolean;
  wireframeBodyCount?: number;
  message?: string;
}

interface XmasStatus {
  status: "idle" | "starting" | "running" | "error";
  stepIndex?: number;
  elapsedSeconds?: number;
  gifts?: number;
  candies?: number;
  candiesHit?: number;
  triggerEnterCount?: number;
  triggerStayCount?: number;
  triggerExitCount?: number;
  burstCount?: number;
  zeroGravity?: boolean;
  wireframe?: boolean;
  paused?: boolean;
  lightsOn?: boolean;
  musicOn?: boolean;
  musicTrack?: number;
  musicTrackName?: string;
  keyBindings?: Record<string, string>;
  rebindAction?: string | null;
  highContrast?: boolean;
  bellsRung?: number;
  drawers?: boolean[];
  materials?: string[];
  crouch?: boolean;
  pointerLocked?: boolean;
  spaceFlight?: boolean;
  postcardRevealed?: boolean;
  vinylPlaying?: boolean;
  airlockOpen?: boolean;
  airlockTurns?: number;
  blockedBy?: string | null;
  lastHit?: string | null;
  hudVisible?: boolean;
  message?: string;
}

type GloamingWindow = Window & {
  __gloamingExperience?: Experience;
  __gloamingPie?: PieStatus;
  __gloamingColliderPreview?: { count: number; wireCount: number; visible: boolean };
  __gloamingXmas?: XmasStatus;
  __gloamingSplat?: {
    status: SplatStatus["state"];
    url: string;
    splatCount?: number;
    message?: string;
    assetId?: string;
    source?: "query" | "registry";
  };
  __gloamingViewport?: {
    loadState(state: unknown): void;
    beginMeasure(): void;
    toggleSection(): void;
    saveBookmark(): void;
  };
  __gloamingTimelinePath?: {
    visible: boolean;
    keyCount: number;
    selectedCount: number;
    dragging: boolean;
    draggingTime: number | null;
    project(time: number): { x: number; y: number } | null;
  };
  chrome?: { webview?: { postMessage(message: unknown): void } };
};

const XMAS_BINDINGS_STORAGE_KEY = "gloaming-xmas-key-bindings";
const XMAS_ACTION_LABELS: Record<XmasInputAction, string> = {
  burst: "BURST",
  zeroGravity: "ZERO-G",
  wireframe: "WIREFRAME",
  lights: "LIGHTS",
  music: "MUSIC",
  nextTrack: "NEXT TRACK",
  shake: "SHAKE TREE",
  crouch: "CROUCH",
  spaceFlight: "SPACE FLIGHT",
  reset: "RESET",
  hud: "HIDE HUD",
  contrast: "CONTRAST",
};

function loadXmasKeyBindings(): Record<XmasInputAction, string> {
  try {
    return normalizeKeyBindings(JSON.parse(window.localStorage.getItem(XMAS_BINDINGS_STORAGE_KEY) ?? "null"));
  } catch {
    return normalizeKeyBindings(null);
  }
}

export function App() {
  const canvasHost = useRef<HTMLDivElement>(null);
  const experience = useRef<Experience | null>(null);
  const driftMode = new URLSearchParams(window.location.search).has("drift");
  const demoMode = new URLSearchParams(window.location.search).get("demo") === "christmas";
  const embedMode = new URLSearchParams(window.location.search).get("embed") === "1";
  const toolsMode = new URLSearchParams(window.location.search).get("tools") === "1" || embedMode;
  const physicsMode = new URLSearchParams(window.location.search).has("physics");
  const postToHost = (payload: Record<string, unknown>) => {
    if (embedMode) {
      if (window.parent !== window) {
        window.parent.postMessage({ source: "gloaming-viewer", ...payload }, parentOrigin());
      }
      return;
    }
    (window as GloamingWindow).chrome?.webview?.postMessage(payload);
  };
  const [quality, setQuality] = useState<QualityTier>("high");
  const [cameraId, setCameraId] = useState("camera-main");
  const [reloadKey, setReloadKey] = useState(0);
  const [stats, setStats] = useState<RuntimeStats | null>(null);
  const [runtimeError, setRuntimeError] = useState<{ code: string; message: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [backend, setBackend] = useState<RenderBackend | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<CameraBookmark[]>([]);
  const [section, setSection] = useState<SectionState>(DEFAULT_SECTION);
  const [measureResult, setMeasureResult] = useState<MeasureResult | null>(null);
  const [aspect, setAspect] = useState<AspectOption>("auto");
  const [clips, setClips] = useState<ClipInfo[]>([]);
  const [activeClip, setActiveClip] = useState<string | null>(null);
  const [clipPlaying, setClipPlaying] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [captureNote, setCaptureNote] = useState<string | null>(null);
  const [sequenceBusy, setSequenceBusy] = useState(false);
  const [sequenceNote, setSequenceNote] = useState<string | null>(null);
  const [sequenceFramesInput, setSequenceFramesInput] = useState(String(DEFAULT_SEQUENCE_FRAMES));
  const sequenceFrames = clampSequenceFrames(Number.parseInt(sequenceFramesInput, 10));
  const [sequenceResolution, setSequenceResolution] = useState<SequenceResolutionId>("native");
  const [timelineTime, setTimelineTime] = useState(0);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [timelineLoop, setTimelineLoop] = useState(true);
  const [timelineSpeed, setTimelineSpeed] = useState(1);
  const [timelineSnap, setTimelineSnap] = useState(0);
  const [timelineDuration, setTimelineDuration] = useState(TIMELINE_DURATION_SECONDS);
  const [timelineDurationInput, setTimelineDurationInput] = useState(String(TIMELINE_DURATION_SECONDS));
  const [timelinePreset, setTimelinePreset] = useState<TimelinePresetValue>("orbit-cw");
  const [timelineKeyCount, setTimelineKeyCount] = useState(TIMELINE_KEYFRAMES);
  const [timelineMarks, setTimelineMarks] = useState<Array<{ time: number; easing: CameraEasing }>>([]);
  const [selectedKeyTimes, setSelectedKeyTimes] = useState<number[]>([]);
  const [keyMarquee, setKeyMarquee] = useState<{ left: number; width: number } | null>(null);
  const [showTimelinePath, setShowTimelinePath] = useState(false);
  const [timelineNote, setTimelineNote] = useState<string | null>(null);
  const [timelineEasing, setTimelineEasing] = useState<CameraEasing>("ease-in-out");
  const [timelineCurve, setTimelineCurve] = useState<[string, string, string, string]>(["0.42", "0", "0.58", "1"]);
  const [newKeyTime, setNewKeyTime] = useState("0");
  const [keyClipboard, setKeyClipboard] = useState<CameraKeyframe | null>(null);
  const [keyPose, setKeyPose] = useState({ px: "0", py: "0", pz: "0", tx: "0", ty: "0", tz: "0", fov: "" });
  const timelineRef = useRef<CameraTimeline | null>(null);
  const timelineAnchorRef = useRef<CameraPose | null>(null);
  const timelinePresetRef = useRef<TimelinePresetValue>("orbit-cw");
  const timelineRaf = useRef<number | null>(null);
  const timelineTrackRef = useRef<HTMLDivElement | null>(null);
  const keyDragRef = useRef<{ pointerId: number; time: number; moved: boolean } | null>(null);
  const keyMarqueeRef = useRef<{
    pointerId: number;
    startTime: number;
    currentTime: number;
    baseSelection: number[];
  } | null>(null);
  const timelinePathRef = useRef<TimelinePathHandle | null>(null);
  const selectedKeyTimesRef = useRef<number[]>([]);
  const timelineUndoRef = useRef<TimelineSnapshot[]>([]);
  const timelineRedoRef = useRef<TimelineSnapshot[]>([]);
  const keyDragSnapshotRef = useRef<TimelineSnapshot | null>(null);
  const timelinePathDragSnapshotRef = useRef<TimelineSnapshot | null>(null);
  const timelinePathDragChangedRef = useRef(false);
  const [timelineHistory, setTimelineHistory] = useState({ undo: 0, redo: 0 });

  useEffect(() => {
    setTimelineDurationInput(String(Number(timelineDuration.toFixed(2))));
  }, [timelineDuration]);
  selectedKeyTimesRef.current = selectedKeyTimes;
  const isKeySelected = (time: number) => selectedKeyTimes.some((selected) => Math.abs(selected - time) <= 0.02);
  const syncTimelinePathWindow = () => {
    const handle = timelinePathRef.current;
    if (!handle) {
      delete (window as GloamingWindow).__gloamingTimelinePath;
      return;
    }
    const status = handle.status();
    (window as GloamingWindow).__gloamingTimelinePath = {
      visible: true,
      keyCount: status.keyCount,
      selectedCount: selectedKeyTimesRef.current.length,
      dragging: status.dragging,
      draggingTime: status.draggingTime,
      project: (time) => handle.project(time),
    };
  };
  const pieRef = useRef<PhysicsPieHandle | null>(null);
  const piePollRef = useRef<number | null>(null);
  const [pieState, setPieState] = useState<PieStatus>({ status: "idle" });
  const colliderPreviewRef = useRef<ColliderPreviewHandle | null>(null);
  const [colliderPreviewState, setColliderPreviewState] = useState({ count: 0, wireCount: 0, visible: false });
  const [fxPreset, setFxPreset] = useState<"off" | "custom" | CinematicFxPreset>("off");
  const [fxNote, setFxNote] = useState("FX OFF");
  const [exposure, setExposure] = useState(1);
  const [fxLutNote, setFxLutNote] = useState("CUBE LUT");
  const [webmRecording, setWebmRecording] = useState(false);
  const [webmNote, setWebmNote] = useState("WEBM CAPTURE");
  const recordingRef = useRef<WebmRecording | null>(null);
  const xmasRef = useRef<ChristmasDemoHandle | null>(null);
  const xmasPollRef = useRef<number | null>(null);
  const xmasHudVisibleRef = useRef(true);
  const xmasCrouchRef = useRef(false);
  const xmasPointerLockedRef = useRef(false);
  const xmasBlockedRef = useRef<string | null>(null);
  const xmasBindingsRef = useRef<Record<XmasInputAction, string>>(loadXmasKeyBindings());
  const [xmasBindings, setXmasBindings] = useState<Record<XmasInputAction, string>>(() => xmasBindingsRef.current);
  const xmasRebindRef = useRef<XmasInputAction | null>(null);
  const [xmasRebindAction, setXmasRebindAction] = useState<XmasInputAction | null>(null);
  const xmasHighContrastRef = useRef(false);
  const [xmasHighContrast, setXmasHighContrast] = useState(false);
  const xmasSpaceFlightRef = useRef<{ active: boolean; startedAt: number; startPose: CameraPose | null }>({
    active: false,
    startedAt: 0,
    startPose: null,
  });
  const walkKeysRef = useRef<Set<string>>(new Set());
  const [xmasState, setXmasState] = useState<XmasStatus>({ status: "idle", hudVisible: true });
  const [splatStatus, setSplatStatus] = useState<SplatStatus>({ state: "idle" });
  const bookmarksRef = useRef(bookmarks);
  const sectionRef = useRef(section);
  bookmarksRef.current = bookmarks;
  sectionRef.current = section;
  const { data, error, isFetching, refetch } = useGetInteriorQuery();

  useEffect(() => {
    if (!data || !canvasHost.current) return;
    let cancelled = false;
    setReady(false);
    setRuntimeError(null);
    setBackend(null);
    setFallbackReason(null);
    setClips([]);
    setActiveClip(null);
    setClipPlaying(false);
    setClipTime(0);
    if (timelineRaf.current !== null) {
      window.cancelAnimationFrame(timelineRaf.current);
      timelineRaf.current = null;
    }
    timelineRef.current = null;
    timelineAnchorRef.current = null;
    timelinePresetRef.current = "orbit-cw";
    setTimelineTime(0);
    setTimelinePlaying(false);
    setTimelineSpeed(1);
    setTimelineSnap(0);
    timelineUndoRef.current = [];
    timelineRedoRef.current = [];
    keyDragSnapshotRef.current = null;
    timelinePathDragSnapshotRef.current = null;
    timelinePathDragChangedRef.current = false;
    setTimelineHistory({ undo: 0, redo: 0 });
    cancelWebmRecording();
    setWebmNote("WEBM CAPTURE");
    setTimelineDuration(TIMELINE_DURATION_SECONDS);
    setTimelinePreset("orbit-cw");
    setTimelineKeyCount(TIMELINE_KEYFRAMES);
    setTimelineMarks([]);
    setSelectedKeyTimes([]);
    setKeyMarquee(null);
    keyDragRef.current = null;
    keyMarqueeRef.current = null;
    setTimelineNote(null);
    setTimelineEasing("ease-in-out");
    setTimelineCurve(["0.42", "0", "0.58", "1"]);
    setNewKeyTime("0");
    setKeyPose({ px: "0", py: "0", pz: "0", tx: "0", ty: "0", tz: "0", fov: "" });
    if (piePollRef.current !== null) {
      window.clearInterval(piePollRef.current);
      piePollRef.current = null;
    }
    pieRef.current?.dispose();
    pieRef.current = null;
    setPieState({ status: "idle" });
    (window as GloamingWindow).__gloamingPie = { status: "idle" };
    colliderPreviewRef.current?.dispose();
    colliderPreviewRef.current = null;
    setColliderPreviewState({ count: 0, wireCount: 0, visible: false });
    delete (window as GloamingWindow).__gloamingColliderPreview;
    setFxPreset("off");
    setFxNote("FX OFF");
    setExposure(1);
    setFxLutNote("CUBE LUT");
    if (xmasPollRef.current !== null) {
      window.clearInterval(xmasPollRef.current);
      xmasPollRef.current = null;
    }
    xmasRef.current?.dispose();
    xmasRef.current = null;
    setXmasState({ status: "idle", hudVisible: xmasHudVisibleRef.current });
    delete (window as GloamingWindow).__gloamingXmas;

    const sceneUrl = new URL(`scenes/interior/${data.sceneUrl.replace(/^\.\//, "")}`, document.baseURI).href;
    const backendPreference = readBackendPreference();
    const options: CreateExperienceOptions = {
      container: canvasHost.current,
      sceneUrl,
      quality,
      cameraNodeId: cameraId,
      controls: !driftMode,
      gizmo: toolsMode,
      physics: physicsMode,
      resolveAssetUrl: resolveSceneAssetUrl,
      ...(backendPreference ? { backend: backendPreference } : {}),
      onNodePick: (nodeId) => {
        postToHost({ type: "node-pick", nodeId });
      },
      onReady: (instance) => {
        if (cancelled) return;
        experience.current = instance;
        (window as GloamingWindow).__gloamingExperience = instance;
        try {
          const preview = attachColliderPreview(instance.scene);
          colliderPreviewRef.current = preview;
          const next = { count: preview.count, wireCount: preview.wireCount, visible: false };
          setColliderPreviewState(next);
          (window as GloamingWindow).__gloamingColliderPreview = next;
        } catch {
          colliderPreviewRef.current = null;
          setColliderPreviewState({ count: 0, wireCount: 0, visible: false });
          delete (window as GloamingWindow).__gloamingColliderPreview;
        }
        instance.viewport.setSection(sectionRef.current);
        (window as GloamingWindow).__gloamingViewport = {
          loadState: (state) => {
            const parsed = parseViewportState(state);
            setBookmarks(parsed.bookmarks);
            setSection(parsed.section);
            instance.viewport.setSection(parsed.section);
          },
          beginMeasure: () => instance.viewport.beginMeasure(),
          toggleSection: () => {
            const next = { ...sectionRef.current, enabled: !sectionRef.current.enabled };
            setSection(next);
            instance.viewport.setSection(next);
          },
          saveBookmark: () => {
            const used = new Set(bookmarksRef.current.map((item) => item.slot));
            const slot = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((value) => !used.has(value));
            if (slot === undefined) return;
            const bookmark = instance.viewport.captureBookmark(slot);
            setBookmarks([...bookmarksRef.current, bookmark].sort((left, right) => left.slot - right.slot));
          },
        };
        setReady(true);
        setBackend(instance.backend);
        setFallbackReason(instance.fallbackReason ?? null);
        setStats(instance.stats);
        setClips(instance.animation.listClips());
        setExposure(instance.getExposure());
        const anchorPose = instance.getCameraPose();
        timelineAnchorRef.current = anchorPose;
        const initialPreset = timelinePresetRef.current === "custom" ? "orbit-cw" : timelinePresetRef.current;
        const cameraMove = new CameraTimeline(buildTimelineKeyframes(anchorPose, initialPreset), { loop: true });
        timelineRef.current = cameraMove;
        setTimelineLoop(cameraMove.loop);
        setKeyPose(keyPoseInputsFrom(cameraMove, 0));
        setTimelineDuration(cameraMove.duration);
        setTimelineKeyCount(cameraMove.keyframes.length);
        setTimelineMarks(timelineMarksFrom(cameraMove));
        setTimelineTime(0);
        setTimelinePlaying(false);
        postToHost({
          type: "viewer-ready",
          backend: instance.backend,
          fallbackReason: instance.fallbackReason ?? null,
          cameraNodeId: instance.cameraNodeId,
          cameraId,
        });
      },
      onError: (runtimeIssue) => {
        if (!cancelled) setRuntimeError({ code: runtimeIssue.code, message: runtimeIssue.message });
        postToHost({ type: "viewer-error", code: runtimeIssue.code, message: runtimeIssue.message });
      },
      onMeasure: (result) => {
        if (!cancelled) setMeasureResult(result);
        if (embedMode) postToHost({ type: "measure", result });
      },
      onTransformCommit: (commit) => {
        postToHost({ type: "transform-commit", commit });
      },
    };

    void createExperience(options)
      .then((instance) => {
        if (cancelled) {
          instance.dispose();
          return;
        }
        experience.current = instance;
      })
      .catch((runtimeIssue: unknown) => {
        if (cancelled) return;
        const typed = runtimeIssue as { code?: string; message?: string };
        setRuntimeError({
          code: typed.code ?? "GLR1000",
          message: typed.message ?? "The scene could not be initialized.",
        });
      });

    return () => {
      cancelled = true;
      if (timelineRaf.current !== null) {
        window.cancelAnimationFrame(timelineRaf.current);
        timelineRaf.current = null;
      }
      timelineRef.current = null;
      if (piePollRef.current !== null) {
        window.clearInterval(piePollRef.current);
        piePollRef.current = null;
      }
      pieRef.current?.dispose();
      pieRef.current = null;
      delete (window as GloamingWindow).__gloamingPie;
      colliderPreviewRef.current?.dispose();
      colliderPreviewRef.current = null;
      delete (window as GloamingWindow).__gloamingColliderPreview;
      if (xmasPollRef.current !== null) {
        window.clearInterval(xmasPollRef.current);
        xmasPollRef.current = null;
      }
      xmasRef.current?.dispose();
      xmasRef.current = null;
      delete (window as GloamingWindow).__gloamingXmas;
      timelinePathRef.current?.dispose();
      timelinePathRef.current = null;
      delete (window as GloamingWindow).__gloamingTimelinePath;
      if ((window as GloamingWindow).__gloamingExperience === experience.current) {
        delete (window as GloamingWindow).__gloamingExperience;
      }
      delete (window as GloamingWindow).__gloamingViewport;
      experience.current?.dispose();
      experience.current = null;
    };
  }, [data, cameraId, reloadKey, driftMode]);

  useEffect(() => {
    if (!showTimelinePath || !ready) return;
    const instance = experience.current;
    if (!instance) return;
    const handle = attachTimelinePathOverlay(instance, {
      onSelectKeyframe: (time) => {
        const timeline = timelineRef.current;
        if (!timeline) return;
        cancelTimelineFrame();
        timeline.pause();
        timeline.seek(time);
        setTimelinePlaying(false);
        setTimelineTime(timeline.time);
        setNewKeyTime(time.toFixed(2));
        setSelectedKeyTimes([time]);
        setTimelineNote(`PATH KEY · ${time.toFixed(2)}s`);
      },
      onMoveKeyframe: (time, position) => {
        const timeline = timelineRef.current;
        if (!timeline) return;
        let frames;
        try {
          frames = setCameraKeyframePosition(timeline.keyframes, time, position);
        } catch {
          return;
        }
        const cursor = timeline.time;
        cancelTimelineFrame();
        const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
        nextTimeline.seek(cursor);
        timelineRef.current = nextTimeline;
        setTimelineDuration(nextTimeline.duration);
        setTimelineKeyCount(nextTimeline.keyframes.length);
        setTimelineMarks(timelineMarksFrom(nextTimeline));
        setTimelinePlaying(false);
        setTimelineTime(nextTimeline.time);
        setTimelineNote(`PATH POSE · ${time.toFixed(2)}s`);
        timelinePathDragChangedRef.current = true;
      },
      onDragState: (dragging, time) => {
        if (dragging) {
          const timeline = timelineRef.current;
          if (timeline && timelinePathDragSnapshotRef.current === null) {
            timelinePathDragSnapshotRef.current = snapshotTimeline(timeline, selectedKeyTimesRef.current);
            timelinePathDragChangedRef.current = false;
          }
        } else {
          const snapshot = timelinePathDragSnapshotRef.current;
          timelinePathDragSnapshotRef.current = null;
          if (snapshot && timelinePathDragChangedRef.current) recordTimelineUndo(snapshot);
          timelinePathDragChangedRef.current = false;
          if (time !== null) setTimelineNote(`PATH KEY · ${time.toFixed(2)}s`);
        }
        syncTimelinePathWindow();
      },
    });
    timelinePathRef.current = handle;
    handle.update(timelineRef.current?.keyframes ?? [], selectedKeyTimesRef.current);
    syncTimelinePathWindow();
    return () => {
      timelinePathDragSnapshotRef.current = null;
      timelinePathDragChangedRef.current = false;
      if (timelinePathRef.current === handle) {
        timelinePathRef.current = null;
        delete (window as GloamingWindow).__gloamingTimelinePath;
      }
      handle.dispose();
    };
  }, [showTimelinePath, ready]);

  useEffect(() => {
    if (!showTimelinePath || !ready) return;
    const handle = timelinePathRef.current;
    if (!handle) return;
    handle.update(timelineRef.current?.keyframes ?? [], selectedKeyTimes);
    syncTimelinePathWindow();
  }, [showTimelinePath, ready, timelineMarks, selectedKeyTimes]);

  useEffect(() => {
    experience.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    if (!toolsMode) return;
    postToHost({
      type: "viewport-state",
      state: { version: 1, bookmarks, section },
    });
  }, [bookmarks, section, toolsMode]);

  useEffect(() => {
    if (!embedMode) return;
    const onHostMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as ({ source?: unknown; command?: unknown } & Record<string, unknown>) | null;
      if (!data || typeof data !== "object" || data.source !== "gloaming-workbench") return;
      const command = typeof data.command === "string" ? data.command : "";
      if (command === "set-quality") {
        if (data.quality === "high" || data.quality === "medium" || data.quality === "low") setQuality(data.quality);
        return;
      }
      if (command === "set-camera") {
        if (typeof data.cameraId === "string" && data.cameraId.length > 0) setCameraId(data.cameraId);
        return;
      }
      if (command === "set-aspect") {
        const next = data.aspect;
        if (next === "auto" || next === "16:9" || next === "9:16" || next === "2.39:1") setAspect(next);
        return;
      }
      if (command === "load-state") {
        (window as GloamingWindow).__gloamingViewport?.loadState(data.state);
        return;
      }
      if (command === "capture-frame") {
        const requestId = typeof data.requestId === "number" ? data.requestId : null;
        if (requestId === null) return;
        const instance = experience.current;
        if (!instance) {
          postToHost({ type: "capture-frame", requestId, error: "视口尚未就绪" });
          return;
        }
        let size: { width: number; height: number } | undefined;
        if (data.width !== undefined || data.height !== undefined) {
          const width = data.width;
          const height = data.height;
          if (
            typeof width !== "number" || !Number.isInteger(width) || width < 16 || width > 4096 ||
            typeof height !== "number" || !Number.isInteger(height) || height < 16 || height > 4096
          ) {
            postToHost({ type: "capture-frame", requestId, error: "捕获尺寸无效（16..4096 整数）" });
            return;
          }
          size = { width, height };
        }
        const dataUrl = instance.captureFrame(size);
        if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) {
          postToHost({ type: "capture-frame", requestId, error: "帧捕获失败" });
          return;
        }
        postToHost({
          type: "capture-frame",
          requestId,
          dataUrl,
          width: size?.width ?? instance.renderer.domElement.width,
          height: size?.height ?? instance.renderer.domElement.height,
        });
        return;
      }
      const instance = experience.current;
      if (!instance) return;
      switch (command) {
        case "set-selection": {
          const nodeIds = Array.isArray(data.nodeIds)
            ? data.nodeIds.filter((value): value is string => typeof value === "string")
            : [];
          instance.setSelection(nodeIds);
          break;
        }
        case "set-gizmo-mode":
          instance.setGizmoMode(data.mode);
          break;
        case "set-gizmo-space":
          instance.setGizmoSpace(data.space);
          break;
        case "set-gizmo-snap":
          instance.setGizmoSnap(typeof data.snap === "number" && Number.isFinite(data.snap) ? data.snap : null);
          break;
        case "set-play-mode":
          instance.setPlayMode(data.playing === true);
          break;
        case "set-physics-preview": {
          if (data.enabled === true) {
            void instance.physics.start().then((started) => {
              if (!started) {
                postToHost({ type: "physics-preview", active: false });
                return;
              }
              if (!instance.physics.active) return;
              instance.setPlayMode(true);
              postToHost({
                type: "physics-preview",
                active: true,
                bodyCount: instance.physics.bodyCount,
                stepIndex: instance.physics.stepIndex,
              });
            });
          } else {
            instance.physics.stop();
          }
          break;
        }
        case "set-paused":
          instance.setPaused(data.paused === true);
          break;
        case "set-node-visibility":
          if (typeof data.nodeId === "string") instance.setNodeVisibility(data.nodeId, data.visible !== false);
          break;
        case "toggle-node-visibility":
          if (typeof data.nodeId === "string") instance.setNodeVisibility(data.nodeId, !instance.isNodeVisible(data.nodeId));
          break;
        case "focus-selection":
          instance.focusSelection();
          break;
        default:
          break;
      }
    };
    window.addEventListener("message", onHostMessage);
    return () => window.removeEventListener("message", onHostMessage);
  }, [embedMode]);

  useEffect(() => {
    const handlePageHide = () => {
      experience.current?.dispose();
      experience.current = null;
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!experience.current) return;
      const next = experience.current.stats;
      setStats(next);
      if (embedMode) postToHost({ type: "stats", stats: next });
    }, 750);
    return () => window.clearInterval(timer);
  }, [embedMode]);

  useEffect(() => {
    if (!activeClip) return;
    const timer = window.setInterval(() => {
      const animation = experience.current?.animation;
      if (!animation || animation.currentClip !== activeClip) return;
      setClipTime(animation.time);
      setClipPlaying(!animation.isPaused);
    }, 120);
    return () => window.clearInterval(timer);
  }, [activeClip]);

  const selectClip = (next: string | null) => {
    const animation = experience.current?.animation;
    setActiveClip(next);
    setClipPlaying(false);
    setClipTime(0);
    if (!animation) return;
    if (!next) {
      animation.stop();
      return;
    }
    // Load the clip paused at its first frame so scrubbing works before playback starts.
    animation.playClip(next, { loop: true });
    animation.pause();
  };
  const playActiveClip = () => {
    const animation = experience.current?.animation;
    if (!animation || !activeClip) return;
    if (animation.currentClip === activeClip) animation.resume();
    else animation.playClip(activeClip, { loop: true });
    setClipPlaying(true);
  };
  const pauseActiveClip = () => {
    experience.current?.animation.pause();
    setClipPlaying(false);
  };
  const stopActiveClip = () => {
    experience.current?.animation.stop();
    setClipPlaying(false);
    setClipTime(0);
  };
  const seekActiveClip = (time: number) => {
    const animation = experience.current?.animation;
    if (!animation || !activeClip) return;
    if (animation.currentClip !== activeClip) {
      animation.playClip(activeClip, { loop: true });
      animation.pause();
      setClipPlaying(false);
    }
    animation.seek(time);
    setClipTime(time);
  };

  const changeExposure = (value: number) => {
    const instance = experience.current;
    if (!instance || !Number.isFinite(value)) return;
    const next = Math.min(3, Math.max(0.25, value));
    if (!instance.setExposure(next)) return;
    setExposure(next);
  };
  const selectFxPreset = (value: string) => {
    const instance = experience.current;
    if (!instance) return;
    if (value === "custom") return;
    if (value === "off") {
      instance.setPostSettings(null);
      setFxPreset("off");
      setFxNote("FX OFF");
      return;
    }
    const preset = postSettingsForFxPreset(value);
    if (!preset) return;
    if (!instance.setPostSettings(preset)) {
      setFxNote("FX UNAVAILABLE");
      return;
    }
    setFxPreset(value as CinematicFxPreset);
    setFxNote(`FX ${value.toUpperCase()}`);
  };
  const importCubeLut = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const instance = experience.current;
    if (!instance) return;
    try {
      const parsed = parseCubeLut(await file.text());
      const current = instance.getPostSettings();
      const base: PostSettings = current ? { ...current } : { smaa: true, vignette: 0, grain: 0 };
      const next: PostSettings = {
        ...base,
        lut: {
          custom: {
            size: parsed.size,
            title: parsed.title || file.name.replace(/\.cube$/i, ""),
            values: parsed.values,
          },
          intensity: current?.lut?.intensity ?? 1,
        },
      };
      if (!instance.setPostSettings(next)) {
        setFxLutNote("FX UNAVAILABLE");
        return;
      }
      setFxPreset("custom");
      setFxNote("FX CUSTOM LUT");
      setFxLutNote(`LUT LOADED · ${parsed.size}³`);
    } catch {
      setFxLutNote("LUT IMPORT FAILED");
    }
  };
  const exportCubeLut = () => {
    const instance = experience.current;
    if (!instance) return;
    const lut = instance.getPostSettings()?.lut;
    if (!lut) {
      setFxLutNote("NO ACTIVE LUT");
      return;
    }
    let cube: string;
    let size: number;
    let name: string;
    if (lut.custom) {
      size = lut.custom.size;
      name = "custom";
      cube = serializeCubeLut({ size, title: lut.custom.title, values: lut.custom.values });
    } else {
      const preset = lut.preset ?? "bleach-bypass";
      size = COLOR_LUT_SIZE;
      name = preset;
      cube = buildColorLutCube(preset);
    }
    const blob = new Blob([cube], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `gloaming-${name}-${Date.now()}.cube`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFxLutNote(`LUT EXPORTED · ${size}³`);
  };

  const toggleColliderPreview = () => {
    const preview = colliderPreviewRef.current;
    if (!preview) return;
    const next = !preview.visible;
    preview.setVisible(next);
    const nextState = { count: preview.count, wireCount: preview.wireCount, visible: next };
    setColliderPreviewState(nextState);
    (window as GloamingWindow).__gloamingColliderPreview = nextState;
  };
  const startPie = async () => {
    const instance = experience.current;
    if (!instance || pieRef.current) return;
    if (colliderPreviewRef.current?.visible) {
      colliderPreviewRef.current.setVisible(false);
      const next = { count: colliderPreviewRef.current.count, wireCount: colliderPreviewRef.current.wireCount, visible: false };
      setColliderPreviewState(next);
      (window as GloamingWindow).__gloamingColliderPreview = next;
    }
    const starting: PieStatus = { status: "starting" };
    setPieState(starting);
    (window as GloamingWindow).__gloamingPie = starting;
    try {
      const handle = await attachPhysicsPie(instance.scene);
      if (experience.current !== instance) {
        handle.dispose();
        return;
      }
      pieRef.current = handle;
      const publish = () => {
        const active = pieRef.current;
        if (!active) return;
        const snapshot = active.snapshot();
        const next: PieStatus = {
          status: "running",
          mode: snapshot.mode,
          bodyCount: snapshot.bodyCount,
          stepIndex: snapshot.stepIndex,
          elapsedSeconds: snapshot.elapsedSeconds,
          zeroGravity: snapshot.zeroGravity,
          paused: snapshot.paused,
          contactEventCount: snapshot.contactEventCount,
          contactSolveCount: snapshot.contactSolveCount,
          triggerEventCount: snapshot.triggerEventCount,
          triggerEnterCount: snapshot.triggerEnterCount,
          triggerStayCount: snapshot.triggerStayCount,
          triggerExitCount: snapshot.triggerExitCount,
          activeContactMarkers: snapshot.activeContactMarkers,
          activeContactVectors: snapshot.activeContactVectors,
          maxContactImpulse: snapshot.maxContactImpulse,
          constraintCount: snapshot.constraintCount,
          maxPendulumSwing: snapshot.maxPendulumSwing,
          wireframe: snapshot.wireframe,
          wireframeBodyCount: snapshot.wireframeBodyCount,
        };
        (window as GloamingWindow).__gloamingPie = next;
        setPieState(next);
      };
      publish();
      piePollRef.current = window.setInterval(publish, 150);
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : String(issue);
      pieRef.current?.dispose();
      pieRef.current = null;
      const failed: PieStatus = { status: "error", message };
      setPieState(failed);
      (window as GloamingWindow).__gloamingPie = failed;
    }
  };
  const stopPie = () => {
    if (piePollRef.current !== null) {
      window.clearInterval(piePollRef.current);
      piePollRef.current = null;
    }
    pieRef.current?.dispose();
    pieRef.current = null;
    const idle: PieStatus = { status: "idle" };
    setPieState(idle);
    (window as GloamingWindow).__gloamingPie = idle;
  };
  const burstPie = () => {
    pieRef.current?.burst();
  };
  const togglePiePause = () => {
    const handle = pieRef.current;
    if (!handle) return;
    const next = !handle.snapshot().paused;
    handle.setPaused(next);
    const exposed = (window as GloamingWindow).__gloamingPie;
    if (exposed?.status === "running") (window as GloamingWindow).__gloamingPie = { ...exposed, paused: next };
    setPieState((previous) => (previous.status === "running" ? { ...previous, paused: next } : previous));
  };
  const stepPieOnce = () => {
    pieRef.current?.stepOnce();
  };
  const togglePieZeroGravity = () => {
    const handle = pieRef.current;
    if (!handle) return;
    const next = !handle.snapshot().zeroGravity;
    handle.setZeroGravity(next);
    setPieState((previous) => (previous.status === "running" ? { ...previous, zeroGravity: next } : previous));
    const exposed = (window as GloamingWindow).__gloamingPie;
    if (exposed?.status === "running") (window as GloamingWindow).__gloamingPie = { ...exposed, zeroGravity: next };
  };
  const togglePieWireframe = () => {
    const handle = pieRef.current;
    if (!handle) return;
    const next = !handle.snapshot().wireframe;
    handle.setWireframe(next);
    setPieState((previous) => (previous.status === "running" ? { ...previous, wireframe: next } : previous));
    const exposed = (window as GloamingWindow).__gloamingPie;
    if (exposed?.status === "running") (window as GloamingWindow).__gloamingPie = { ...exposed, wireframe: next };
  };

  const applyTimelineSample = (sample: CameraTimelineSample) => {
    experience.current?.setCameraPose(toCameraPose(sample));
  };
  const cancelTimelineFrame = () => {
    if (timelineRaf.current !== null) {
      window.cancelAnimationFrame(timelineRaf.current);
      timelineRaf.current = null;
    }
  };
  const syncTimelineHistory = () => {
    setTimelineHistory({ undo: timelineUndoRef.current.length, redo: timelineRedoRef.current.length });
  };
  const resetTimelineHistory = () => {
    timelineUndoRef.current = [];
    timelineRedoRef.current = [];
    keyDragSnapshotRef.current = null;
    timelinePathDragSnapshotRef.current = null;
    timelinePathDragChangedRef.current = false;
    syncTimelineHistory();
  };
  const recordTimelineUndo = (snapshot: TimelineSnapshot) => {
    const undo = timelineUndoRef.current;
    undo.push(snapshot);
    if (undo.length > TIMELINE_HISTORY_LIMIT) undo.shift();
    timelineRedoRef.current = [];
    syncTimelineHistory();
  };
  const recordTimelineUndoFrom = (timeline: CameraTimeline) => {
    recordTimelineUndo(snapshotTimeline(timeline, selectedKeyTimesRef.current));
  };
  const restoreTimelineSnapshot = (snapshot: TimelineSnapshot) => {
    cancelTimelineFrame();
    const nextTimeline = new CameraTimeline(snapshot.keyframes, {
      loop: snapshot.loop,
      playbackRate: snapshot.playbackRate,
    });
    nextTimeline.seek(snapshot.time);
    timelineRef.current = nextTimeline;
    setTimelineLoop(nextTimeline.loop);
    setTimelineSpeed(nextTimeline.playbackRate);
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    const selected = snapshot.selected.filter((time) => (
      nextTimeline.keyframes.some((frame) => Math.abs(frame.time - time) <= 0.02)
    ));
    selectedKeyTimesRef.current = selected;
    setSelectedKeyTimes(selected);
    setKeyPose(keyPoseInputsFrom(nextTimeline, nextTimeline.time));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setNewKeyTime(nextTimeline.time.toFixed(2));
    applyTimelineSample(nextTimeline.sample());
  };
  const stepTimelineHistory = (direction: "undo" | "redo") => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const source = direction === "undo" ? timelineUndoRef.current : timelineRedoRef.current;
    const target = direction === "undo" ? timelineRedoRef.current : timelineUndoRef.current;
    const snapshot = source.pop();
    if (!snapshot) return;
    target.push(snapshotTimeline(timeline, selectedKeyTimesRef.current));
    if (target.length > TIMELINE_HISTORY_LIMIT) target.shift();
    restoreTimelineSnapshot(snapshot);
    syncTimelineHistory();
    setTimelineNote(direction === "undo" ? "UNDO" : "REDO");
  };
  const playTimeline = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    timeline.play();
    if (!timeline.isPlaying) return;
    setTimelinePlaying(true);
    cancelTimelineFrame();
    let last = performance.now();
    const tick = (now: number) => {
      const active = timelineRef.current;
      if (!active) {
        timelineRaf.current = null;
        return;
      }
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const sample = active.advance(delta);
      applyTimelineSample(sample);
      setTimelineTime(active.time);
      const recording = recordingRef.current;
      if (recording) recording.elapsed += delta * active.playbackRate;
      const recordingFinished = recording !== null && recording.elapsed >= active.duration - 0.001;
      if (active.isPlaying && !recordingFinished) {
        timelineRaf.current = window.requestAnimationFrame(tick);
      } else {
        timelineRaf.current = null;
        setTimelinePlaying(false);
        if (recordingFinished && recording) {
          active.pause();
          const endSample = active.seek(active.duration);
          applyTimelineSample(endSample);
          setTimelineTime(active.time);
        }
        if (recording && recording.recorder.state !== "inactive") {
          setWebmNote("FINALIZING WEBM…");
          recording.recorder.stop();
        }
      }
    };
    timelineRaf.current = window.requestAnimationFrame(tick);
  };
  const pauseTimeline = () => {
    timelineRef.current?.pause();
    cancelTimelineFrame();
    setTimelinePlaying(false);
  };
  const stopTimeline = () => {
    const timeline = timelineRef.current;
    cancelTimelineFrame();
    setTimelinePlaying(false);
    if (!timeline) return;
    timeline.stop();
    applyTimelineSample(timeline.sample());
    setTimelineTime(0);
  };
  const cancelWebmRecording = () => {
    const active = recordingRef.current;
    if (!active) return;
    active.discard = true;
    active.stopFrames?.();
    recordingRef.current = null;
    setWebmRecording(false);
    try {
      if (active.recorder.state !== "inactive") active.recorder.stop();
    } catch {
      // Recorder already stopped.
    }
    active.stream.getTracks().forEach((track) => track.stop());
  };
  const stopWebmRecording = () => {
    const active = recordingRef.current;
    if (!active) return;
    if (active.recorder.state === "inactive") {
      recordingRef.current = null;
      setWebmRecording(false);
      return;
    }
    setWebmNote("FINALIZING WEBM…");
    active.recorder.stop();
  };
  const startWebmRecording = () => {
    const instance = experience.current;
    const timeline = timelineRef.current;
    if (!instance || !timeline || recordingRef.current) return;
    const canvas = instance.renderer.domElement as HTMLCanvasElement | undefined;
    if (!canvas || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      setWebmNote("WEBM UNSUPPORTED");
      return;
    }
    const target = resolveSequenceSize(canvas.width, canvas.height, sequenceResolution);
    let captureCanvas = canvas;
    let captureContext: CanvasRenderingContext2D | null = null;
    if (target && (target.width !== canvas.width || target.height !== canvas.height)) {
      const offscreen = document.createElement("canvas");
      offscreen.width = target.width;
      offscreen.height = target.height;
      captureContext = offscreen.getContext("2d");
      if (!captureContext) {
        setWebmNote("WEBM UNSUPPORTED");
        return;
      }
      captureCanvas = offscreen;
    }
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setWebmNote("WEBM UNSUPPORTED");
      return;
    }
    let stream: MediaStream;
    try {
      stream = captureCanvas.captureStream(30);
    } catch {
      setWebmNote("WEBM UNSUPPORTED");
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setWebmNote("WEBM UNSUPPORTED");
      return;
    }
    const chunks: Blob[] = [];
    const active: WebmRecording = {
      recorder,
      stream,
      chunks,
      mimeType,
      discard: false,
      elapsed: 0,
      width: captureCanvas.width,
      height: captureCanvas.height,
    };
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      active.stopFrames?.();
      active.stream.getTracks().forEach((track) => track.stop());
      if (recordingRef.current === active) recordingRef.current = null;
      setWebmRecording(false);
      if (active.discard) return;
      const blob = new Blob(active.chunks, { type: active.mimeType });
      if (blob.size === 0) {
        setWebmNote("WEBM EMPTY");
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `gloaming-move-${Date.now()}.webm`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const codec = active.mimeType.includes("vp9") ? "VP9" : active.mimeType.includes("vp8") ? "VP8" : "WEBM";
      setWebmNote(`WEBM SAVED · ${codec} · ${Math.max(1, Math.round(blob.size / 1024))} KB · ${active.width}x${active.height}`);
    };
    recordingRef.current = active;
    recorder.start(200);
    setWebmRecording(true);
    const codec = mimeType.includes("vp9") ? "VP9" : mimeType.includes("vp8") ? "VP8" : "WEBM";
    setWebmNote(`RECORDING · ${codec} · 30 FPS · ${active.width}x${active.height}`);
    stopTimeline();
    playTimeline();
    if (captureContext) {
      const context = captureContext;
      const offscreen = captureCanvas;
      let stopped = false;
      active.stopFrames = () => {
        stopped = true;
      };
      const drawFrame = async () => {
        if (stopped || recordingRef.current !== active) return;
        const dataUrl = instance.captureFrame({ width: active.width, height: active.height });
        if (dataUrl) {
          const image = new Image();
          image.src = dataUrl;
          try {
            await image.decode();
            if (!stopped && recordingRef.current === active) context.drawImage(image, 0, 0, offscreen.width, offscreen.height);
          } catch {
            // Skip a frame if the PNG snapshot cannot decode.
          }
        }
        if (stopped || recordingRef.current !== active) return;
        window.requestAnimationFrame(() => void drawFrame());
      };
      window.requestAnimationFrame(() => void drawFrame());
    }
  };
  const seekTimeline = (time: number) => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    applyTimelineSample(timeline.seek(time));
    setTimelineTime(timeline.time);
  };
  const applyTimelineDuration = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const targetDuration = Number(timelineDurationInput);
    let frames;
    try {
      frames = scaleCameraTimelineDuration(timeline.keyframes, targetDuration);
    } catch {
      setTimelineNote("DURATION FAILED");
      return;
    }
    const previousDuration = timeline.duration;
    const ratio = previousDuration > 0 ? targetDuration / previousDuration : 1;
    const cursor = Math.max(0, Math.min(timeline.time * ratio, targetDuration));
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes((previous) => previous
      .map((time) => Math.min(targetDuration, time * ratio))
      .sort((left, right) => left - right));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setNewKeyTime(nextTimeline.time.toFixed(2));
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`DURATION → ${nextTimeline.duration.toFixed(2)}s`);
  };
  const toggleTimelineLoop = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const next = !timeline.loop;
    timeline.setLoop(next);
    setTimelineLoop(next);
    setTimelineNote(`LOOP ${next ? "ON" : "OFF"}`);
  };
  const changeTimelineSpeed = (next: number) => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    try {
      timeline.setPlaybackRate(next);
    } catch {
      return;
    }
    setTimelineSpeed(timeline.playbackRate);
    setTimelineNote(`SPEED ${timeline.playbackRate}x`);
  };
  const reverseTimeline = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    let frames;
    try {
      frames = reverseCameraTimeline(timeline.keyframes);
    } catch {
      setTimelineNote("REVERSE FAILED");
      return;
    }
    const duration = timeline.duration;
    const cursor = Math.max(0, Math.min(duration - timeline.time, duration));
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes((previous) => previous
      .map((time) => Math.round(Math.max(0, Math.min(duration - time, duration)) * 100) / 100)
      .sort((left, right) => left - right));
    setKeyPose(keyPoseInputsFrom(nextTimeline, cursor));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setNewKeyTime(nextTimeline.time.toFixed(2));
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`REVERSED · ${nextTimeline.keyframes.length} KEYS`);
  };
  const stepTimelineKey = (direction: "prev" | "next") => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const target = neighborCameraKeyframeTime(timeline.keyframes, timeline.time, direction);
    if (target === null) return;
    cancelTimelineFrame();
    const sample = timeline.seek(target);
    setTimelinePlaying(false);
    setTimelineTime(timeline.time);
    setNewKeyTime(timeline.time.toFixed(2));
    setSelectedKeyTimes([timeline.time]);
    setKeyPose(keyPoseInputsFrom(timeline, timeline.time));
    applyTimelineSample(sample);
    const index = timeline.keyframes.findIndex((frame) => Math.abs(frame.time - target) <= 0.02);
    setTimelineNote(`KEY ${index + 1}/${timeline.keyframes.length} · ${target.toFixed(2)}s`);
  };
  const copyTimelineKey = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const sourceTime = selectedKeyTimes.length > 0
      ? selectedKeyTimes.reduce((nearest, time) => (
        Math.abs(time - timeline.time) < Math.abs(nearest - timeline.time) ? time : nearest
      ), selectedKeyTimes[0]!)
      : timeline.time;
    const copied = cameraKeyframeAt(timeline.keyframes, sourceTime);
    if (!copied) {
      setTimelineNote("NO KEY TO COPY");
      return;
    }
    setKeyClipboard(copied);
    setTimelineNote(`KEY COPIED · ${copied.time.toFixed(2)}s`);
  };
  const pasteTimelineKey = () => {
    const timeline = timelineRef.current;
    if (!timeline || !keyClipboard) return;
    let frames;
    try {
      frames = pasteCameraKeyframe(timeline.keyframes, { ...keyClipboard, time: timeline.time });
    } catch {
      setTimelineNote("PASTE FAILED");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes([nextTimeline.time]);
    setKeyPose(keyPoseInputsFrom(nextTimeline, nextTimeline.time));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setNewKeyTime(nextTimeline.time.toFixed(2));
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`KEY PASTED · ${nextTimeline.time.toFixed(2)}s`);
  };
  const selectTimelinePreset = (next: TimelinePresetId) => {
    timelinePresetRef.current = next;
    setTimelinePreset(next);
    const presetMeta = TIMELINE_PRESETS.find((preset) => preset.id === next);
    if (presetMeta?.aspect) setAspect(presetMeta.aspect);
    const instance = experience.current;
    const anchor = timelineAnchorRef.current;
    const loop = timelineRef.current?.loop ?? true;
    const playbackRate = timelineRef.current?.playbackRate ?? 1;
    cancelTimelineFrame();
    setTimelinePlaying(false);
    if (!instance || !anchor) return;
    const nextTimeline = new CameraTimeline(buildTimelineKeyframes(anchor, next), { loop, playbackRate });
    nextTimeline.seek(0);
    timelineRef.current = nextTimeline;
    resetTimelineHistory();
    setTimelineLoop(nextTimeline.loop);
    setKeyPose(keyPoseInputsFrom(nextTimeline, 0));
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes([]);
    setTimelineTime(0);
    setTimelineNote(null);
    applyTimelineSample(nextTimeline.sample());
  };
  const startDirectorMove = (next: "christmas-16x9" | "christmas-9x16") => {
    selectTimelinePreset(next);
    playTimeline();
  };
  const exportTimeline = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const payload = serializeCameraTimeline(timeline.keyframes, { loop: timeline.loop });
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `gloaming-move-${Date.now()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setTimelineNote(`MOVE EXPORTED · ${timeline.keyframes.length} KEYS`);
  };
  const importTimeline = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = parseCameraTimelineDocument(await file.text());
      const playbackRate = timelineRef.current?.playbackRate ?? 1;
      const nextTimeline = new CameraTimeline(parsed.keyframes, { loop: parsed.loop, playbackRate });
      const cursor = nextTimeline.seek(0).time;
      cancelTimelineFrame();
      timelineRef.current = nextTimeline;
      resetTimelineHistory();
      timelinePresetRef.current = "custom";
      setTimelinePreset("custom");
      setTimelineLoop(nextTimeline.loop);
      setKeyPose(keyPoseInputsFrom(nextTimeline, 0));
      setTimelineDuration(nextTimeline.duration);
      setTimelineKeyCount(nextTimeline.keyframes.length);
      setSelectedKeyTimes([]);
      setTimelineTime(cursor);
      setTimelinePlaying(false);
      applyTimelineSample(nextTimeline.sample());
      setTimelineNote(`MOVE LOADED · ${nextTimeline.keyframes.length} KEYS`);
    } catch {
      setTimelineNote("MOVE IMPORT FAILED");
    }
  };
  const setTimelineKeyAtCursor = () => {
    const timeline = timelineRef.current;
    const instance = experience.current;
    if (!timeline || !instance) return;
    let frames;
    try {
      frames = upsertCameraKeyframe(timeline.keyframes, timeline.time, instance.getCameraPose(), { easing: timelineEasing });
    } catch {
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setTimelineNote(`KEY ${timelineEasing} · ${cursor.toFixed(2)}s`);
  };
  const applyTimelineEasing = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    let frames;
    try {
      frames = setCameraKeyframeEasing(timeline.keyframes, timeline.time, timelineEasing);
    } catch {
      setTimelineNote("NO KEY AT CURSOR");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setTimelineNote(`EASE ${timelineEasing} · ${cursor.toFixed(2)}s`);
  };
  const readTimelineCurve = (): CameraCubicBezier => {
    const values = timelineCurve.map((value) => Number(value));
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
      throw new Error("Camera curve must be four finite numbers.");
    }
    return [values[0]!, values[1]!, values[2]!, values[3]!];
  };
  const applyTimelineCurve = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    let frames;
    try {
      frames = setCameraKeyframeCurve(timeline.keyframes, timeline.time, readTimelineCurve());
    } catch {
      setTimelineNote("NO KEY AT CURSOR");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setTimelineNote(`CURVE · ${cursor.toFixed(2)}s`);
  };
  const applySelectedTimelineCurve = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    if (selectedKeyTimes.length === 0) {
      setTimelineNote("NO SELECTED KEYS");
      return;
    }
    let frames;
    try {
      frames = setCameraKeyframeCurves(timeline.keyframes, selectedKeyTimes, readTimelineCurve());
    } catch {
      setTimelineNote("CURVE SELECTED FAILED");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    setTimelineNote(`CURVE · ${selectedKeyTimes.length} SEL`);
  };
  const retimeTimelineKey = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const targetTime = Number(newKeyTime);
    if (!Number.isFinite(targetTime)) {
      setTimelineNote("RETIME FAILED");
      return;
    }
    let frames;
    try {
      frames = moveCameraKeyframeTime(timeline.keyframes, timeline.time, targetTime);
    } catch {
      setTimelineNote("RETIME FAILED");
      return;
    }
    const cursor = Math.max(0, Math.min(targetTime, frames[frames.length - 1]!.time));
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes((previous) => previous.map((time) => (
      Math.abs(time - timeline.time) <= 0.02 ? cursor : time
    )).sort((left, right) => left - right));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`RETIME → ${cursor.toFixed(2)}s`);
  };
  const applyTimelinePose = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const [px, py, pz, tx, ty, tz] = [keyPose.px, keyPose.py, keyPose.pz, keyPose.tx, keyPose.ty, keyPose.tz].map(Number);
    if (![px, py, pz, tx, ty, tz].every((value) => typeof value === "number" && Number.isFinite(value))) {
      setTimelineNote("POSE FAILED");
      return;
    }
    const fovText = keyPose.fov.trim();
    const fov = fovText === "" ? undefined : Number(fovText);
    if (fov !== undefined && !Number.isFinite(fov)) {
      setTimelineNote("POSE FAILED");
      return;
    }
    const nextPose: CameraPose = {
      position: [px!, py!, pz!],
      target: [tx!, ty!, tz!],
      ...(fov !== undefined ? { fov } : {}),
    };
    let frames;
    try {
      frames = setCameraKeyframePose(timeline.keyframes, timeline.time, nextPose);
    } catch {
      setTimelineNote("POSE FAILED");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`${fov !== undefined ? "POSE + FOV" : "POSE"} · ${cursor.toFixed(2)}s`);
  };
  const removeTimelineKeyAtCursor = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    let frames;
    try {
      frames = removeCameraKeyframe(timeline.keyframes, timeline.time);
    } catch {
      return;
    }
    if (frames.length === timeline.keyframes.length) return;
    const cursor = Math.min(timeline.time, frames[frames.length - 1]!.time);
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes((previous) => previous.filter((time) => Math.abs(time - timeline.time) > 0.02));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
  };
  const applyDraggedKeyframe = (
    fromTime: number,
    rawTarget: number,
    notePrefix: string,
    recordHistory = true,
  ): number | null => {
    const timeline = timelineRef.current;
    if (!timeline) return null;
    const limit = Math.max(0, timeline.duration);
    const clamped = Math.max(0, Math.min(limit, rawTarget));
    const target = timelineSnap > 0
      ? snapCameraTimelineTime(clamped, timelineSnap, { min: 0, max: limit })
      : Math.round(clamped * 50) / 50;
    if (Math.abs(target - fromTime) < 0.005) return fromTime;
    let frames;
    try {
      frames = moveCameraKeyframeTime(timeline.keyframes, fromTime, target);
    } catch {
      return null;
    }
    cancelTimelineFrame();
    if (recordHistory) recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(target);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setSelectedKeyTimes((previous) => previous.map((time) => (
      Math.abs(time - fromTime) <= 0.02 ? target : time
    )).sort((left, right) => left - right));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
    setNewKeyTime(target.toFixed(2));
    setTimelineNote(`${notePrefix} → ${target.toFixed(2)}s`);
    return target;
  };
  const applySelectedTimelineEasing = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    if (selectedKeyTimes.length === 0) {
      setTimelineNote("NO SELECTED KEYS");
      return;
    }
    let frames;
    try {
      frames = setCameraKeyframeEasings(timeline.keyframes, selectedKeyTimes, timelineEasing);
    } catch {
      setTimelineNote("EASE SELECTED FAILED");
      return;
    }
    const cursor = timeline.time;
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`EASE ${timelineEasing} · ${selectedKeyTimes.length} SEL`);
  };
  const removeSelectedTimelineKeys = () => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    if (selectedKeyTimes.length === 0) {
      setTimelineNote("NO SELECTED KEYS");
      return;
    }
    let frames;
    try {
      frames = removeCameraKeyframes(timeline.keyframes, selectedKeyTimes);
    } catch {
      setTimelineNote("REMOVE SELECTED FAILED");
      return;
    }
    const removedCount = selectedKeyTimes.length;
    const cursor = Math.min(timeline.time, frames[frames.length - 1]!.time);
    cancelTimelineFrame();
    recordTimelineUndoFrom(timeline);
    const nextTimeline = new CameraTimeline(frames, { loop: timeline.loop, playbackRate: timeline.playbackRate });
    nextTimeline.seek(cursor);
    timelineRef.current = nextTimeline;
    setSelectedKeyTimes([]);
    setTimelineDuration(nextTimeline.duration);
    setTimelineKeyCount(nextTimeline.keyframes.length);
    setTimelineMarks(timelineMarksFrom(nextTimeline));
    setTimelinePlaying(false);
    setTimelineTime(nextTimeline.time);
    applyTimelineSample(nextTimeline.sample());
    setTimelineNote(`REMOVED ${removedCount} KEYS`);
  };
  const toggleTimelinePath = () => {
    if (!ready) return;
    const next = !showTimelinePath;
    setShowTimelinePath(next);
    setTimelineNote(next ? "3D PATH ON" : "3D PATH OFF");
  };
  const applyMarqueeSelection = (startTime: number, endTime: number, baseSelection: number[]): number[] => {
    const timeline = timelineRef.current;
    if (!timeline) return baseSelection;
    const low = Math.min(startTime, endTime);
    const high = Math.max(startTime, endTime);
    const matched = timeline.keyframes
      .filter((frame) => frame.time >= low - 0.02 && frame.time <= high + 0.02)
      .map((frame) => frame.time);
    const next = [...new Set([...baseSelection, ...matched])].sort((left, right) => left - right);
    setSelectedKeyTimes(next);
    return next;
  };
  const beginTimelineMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!ready || keyDragRef.current || keyMarqueeRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target !== event.currentTarget) return;
    const track = timelineTrackRef.current;
    const timeline = timelineRef.current;
    if (!track || !timeline || timeline.duration <= 0) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const startTime = ratio * timeline.duration;
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    keyMarqueeRef.current = {
      pointerId: event.pointerId,
      startTime,
      currentTime: startTime,
      baseSelection: additive ? [...selectedKeyTimesRef.current] : [],
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support pointer capture.
    }
    cancelTimelineFrame();
    timeline.pause();
    setTimelinePlaying(false);
    setKeyMarquee({ left: ratio * 100, width: 0 });
  };
  const moveTimelineMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    const marquee = keyMarqueeRef.current;
    if (!marquee || marquee.pointerId !== event.pointerId) return;
    const track = timelineTrackRef.current;
    const timeline = timelineRef.current;
    if (!track || !timeline || timeline.duration <= 0) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const startRatio = Math.max(0, Math.min(1, marquee.startTime / timeline.duration));
    marquee.currentTime = ratio * timeline.duration;
    setKeyMarquee({ left: Math.min(startRatio, ratio) * 100, width: Math.abs(ratio - startRatio) * 100 });
    applyMarqueeSelection(marquee.startTime, marquee.currentTime, marquee.baseSelection);
  };
  const endTimelineMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    const marquee = keyMarqueeRef.current;
    if (!marquee || marquee.pointerId !== event.pointerId) return;
    keyMarqueeRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    setKeyMarquee(null);
    const next = applyMarqueeSelection(marquee.startTime, marquee.currentTime, marquee.baseSelection);
    setTimelineNote(`MARQUEE · ${next.length} SEL`);
  };
  const cancelTimelineMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    const marquee = keyMarqueeRef.current;
    if (!marquee || marquee.pointerId !== event.pointerId) return;
    keyMarqueeRef.current = null;
    setKeyMarquee(null);
  };
  const beginKeyDrag = (event: ReactPointerEvent<HTMLButtonElement>, mark: { time: number; easing: CameraEasing }) => {
    if (!ready || keyDragRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const timeline = timelineRef.current;
    if (!timeline) return;
    event.preventDefault();
    event.stopPropagation();
    const dragSnapshot = snapshotTimeline(timeline, selectedKeyTimesRef.current);
    cancelTimelineFrame();
    timeline.pause();
    setTimelinePlaying(false);
    const sample = timeline.seek(mark.time);
    applyTimelineSample(sample);
    setTimelineTime(timeline.time);
    setNewKeyTime(mark.time.toFixed(2));
    setKeyPose(keyPoseInputsFrom(timeline, mark.time));
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      const exists = selectedKeyTimes.some((time) => Math.abs(time - mark.time) <= 0.02);
      const nextSelection = exists
        ? selectedKeyTimes.filter((time) => Math.abs(time - mark.time) > 0.02)
        : [...selectedKeyTimes, mark.time].sort((left, right) => left - right);
      setSelectedKeyTimes(nextSelection);
      setTimelineNote(`${exists ? "KEY REMOVED" : "KEY ADDED"} · ${nextSelection.length} SEL`);
      return;
    }
    setSelectedKeyTimes([]);
    keyDragSnapshotRef.current = dragSnapshot;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support pointer capture.
    }
    keyDragRef.current = { pointerId: event.pointerId, time: mark.time, moved: false };
    setTimelineNote(`KEY SELECTED · ${mark.time.toFixed(2)}s`);
  };
  const moveKeyDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = keyDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const track = timelineTrackRef.current;
    const timeline = timelineRef.current;
    if (!track || !timeline) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const target = applyDraggedKeyframe(drag.time, ratio * timeline.duration, "KEY DRAGGED", false);
    if (target !== null && Math.abs(target - drag.time) >= 0.005) {
      drag.time = target;
      drag.moved = true;
    }
  };
  const endKeyDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = keyDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    keyDragRef.current = null;
    const snapshot = keyDragSnapshotRef.current;
    keyDragSnapshotRef.current = null;
    if (drag.moved && snapshot) recordTimelineUndo(snapshot);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    setNewKeyTime(drag.time.toFixed(2));
    setTimelineNote(drag.moved ? `KEY DRAGGED → ${drag.time.toFixed(2)}s` : `KEY SELECTED · ${drag.time.toFixed(2)}s`);
  };
  const cancelKeyDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = keyDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    keyDragRef.current = null;
    const snapshot = keyDragSnapshotRef.current;
    keyDragSnapshotRef.current = null;
    if (drag.moved && snapshot) recordTimelineUndo(snapshot);
    setTimelineNote(`KEY SELECTED · ${drag.time.toFixed(2)}s`);
  };
  const nudgeKeyframe = (event: ReactKeyboardEvent<HTMLButtonElement>, mark: { time: number; easing: CameraEasing }) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 0.1 : -0.1;
    const target = applyDraggedKeyframe(mark.time, mark.time + delta, "KEY NUDGED");
    if (target === null) {
      setTimelineNote(`KEY NUDGE BLOCKED · ${mark.time.toFixed(2)}s`);
    }
  };

  const captureFrame = () => {
    const instance = experience.current;
    const captureSize = instance
      ? resolveSequenceSize(instance.renderer.domElement.width, instance.renderer.domElement.height, sequenceResolution)
      : null;
    const dataUrl = instance?.captureFrame(captureSize ?? undefined) ?? null;
    if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) {
      setCaptureNote("CAPTURE FAILED");
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = dataUrl;
    anchor.download = `gloaming-${Date.now()}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    const bytes = Math.round(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4 / 1024);
    setCaptureNote(`SAVED ${bytes} KB`);
  };

  const captureSequence = async () => {
    const instance = experience.current;
    if (!instance || sequenceBusy) return;
    const frameCount = sequenceFrames;
    const nativeWidth = instance.renderer.domElement.width;
    const nativeHeight = instance.renderer.domElement.height;
    const captureSize = resolveSequenceSize(nativeWidth, nativeHeight, sequenceResolution);
    setSequenceBusy(true);
    setSequenceNote("CAPTURING…");
    const timeline = timelineRef.current;
    const restorePose = timeline ? instance.getCameraPose() : null;
    const restoreTime = timeline?.time ?? 0;
    const timelineFrames: Array<{
      time: number;
      position: [number, number, number];
      target: [number, number, number];
      fov?: number;
    }> = [];
    const animation = instance.animation;
    const animationClip = activeClip && animation.currentClip === activeClip ? activeClip : null;
    const animationClipDuration = Math.max(0.01, clips.find((clip) => clip.id === animationClip)?.duration ?? 0.01);
    const savedAnimation = animationClip ? { time: animation.time, paused: animation.isPaused } : null;
    const animationFrames: number[] = [];
    const pieHandle = pieRef.current;
    const pieSnapshot = pieHandle?.snapshot();
    const pieCapture = pieHandle && pieSnapshot?.active
      ? {
          handle: pieHandle,
          mode: pieSnapshot.mode,
          bodyCount: pieSnapshot.bodyCount,
          wasPaused: pieSnapshot.paused,
          frames: [] as Array<{ step: number; elapsedSeconds: number }>,
        }
      : null;
    pieCapture?.handle.setPaused(true);
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      for (let index = 0; index < frameCount; index += 1) {
        if (timeline) {
          const at = timeline.duration * (index / (frameCount - 1));
          const sample = timeline.seek(at);
          instance.setCameraPose(toCameraPose(sample));
          const frame: (typeof timelineFrames)[number] = {
            time: Number(at.toFixed(4)),
            position: sample.position,
            target: sample.target,
          };
          if (sample.fov !== undefined) frame.fov = sample.fov;
          timelineFrames.push(frame);
        }
        if (animationClip) {
          const progress = index / (frameCount - 1);
          const clipAt = Math.min(animationClipDuration, animationClipDuration * progress);
          animation.pause();
          animation.seek(clipAt);
          animationFrames.push(Number(clipAt.toFixed(4)));
        }
        if (pieCapture) {
          if (index > 0) {
            for (let step = 0; step < PIE_CAPTURE_STEPS_PER_FRAME; step += 1) pieCapture.handle.stepOnce();
          }
          const snapshot = pieCapture.handle.snapshot();
          pieCapture.frames.push({
            step: snapshot.stepIndex,
            elapsedSeconds: Number(snapshot.elapsedSeconds.toFixed(4)),
          });
        }
        const dataUrl = instance.captureFrame(captureSize ?? undefined);
        if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) throw new Error("capture failed");
        const binary = window.atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
        const bytes = new Uint8Array(binary.length);
        for (let offset = 0; offset < binary.length; offset += 1) bytes[offset] = binary.charCodeAt(offset);
        entries.push({ name: `frames/frame_${String(index).padStart(3, "0")}.png`, data: bytes });
        if (!timeline && index < frameCount - 1) await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      const manifestPayload: Record<string, unknown> = {
        version: 1,
        frames: frameCount,
        fps: timeline && timeline.duration > 0 ? Number(((frameCount - 1) / timeline.duration).toFixed(3)) : 8,
        aspect,
        width: captureSize?.width ?? nativeWidth,
        height: captureSize?.height ?? nativeHeight,
      };
      if (timeline) {
        manifestPayload.cameraTimeline = {
          duration: timeline.duration,
          preset: timelinePresetRef.current,
          sweepDegrees: TIMELINE_SWEEP_DEGREES,
          loop: timeline.loop,
          keyframes: timeline.keyframes.map((frame) => {
            const keyframe: { time: number; position: [number, number, number]; target: [number, number, number]; easing?: string; fov?: number } = {
              time: frame.time,
              position: frame.position,
              target: frame.target,
              easing: frame.easing ?? "ease-in-out",
            };
            if (frame.fov !== undefined) keyframe.fov = frame.fov;
            return keyframe;
          }),
          frames: timelineFrames,
        };
      }
      if (animationClip) {
        manifestPayload.animation = { clip: animationClip, frames: animationFrames };
      }
      if (pieCapture) {
        manifestPayload.physics = {
          mode: pieCapture.mode,
          bodyCount: pieCapture.bodyCount,
          stepsPerFrame: PIE_CAPTURE_STEPS_PER_FRAME,
          frames: pieCapture.frames,
        };
      }
      const manifest = new TextEncoder().encode(`${JSON.stringify(manifestPayload)}\n`);
      entries.push({ name: "sequence.json", data: manifest });
      const zip = buildStoredZip(entries);
      const blob = new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `gloaming-${Date.now()}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSequenceNote(`SAVED ${frameCount} FRAMES ${Math.max(1, Math.round(blob.size / 1024))} KB`);
    } catch {
      setSequenceNote("SEQUENCE FAILED");
    } finally {
      if (timeline && restorePose) {
        instance.setCameraPose(restorePose);
        timeline.seek(restoreTime);
        setTimelineTime(restoreTime);
      }
      if (animationClip && savedAnimation) {
        animation.seek(savedAnimation.time);
        if (!savedAnimation.paused) animation.resume();
      }
      if (pieCapture) pieCapture.handle.setPaused(pieCapture.wasPaused);
      setSequenceBusy(false);
    }
  };

  const handleRetry = () => {
    void refetch();
    setReloadKey((value) => value + 1);
  };

  const manifestError = error ? "GLR1010" : null;
  const displayError = runtimeError ?? (manifestError ? { code: manifestError, message: "Scene manifest was not found." } : null);
  const clipDuration = Math.max(0.01, clips.find((clip) => clip.id === activeClip)?.duration ?? 0.01);
  const frameClass = ASPECT_OPTIONS.find((option) => option.value === aspect)?.frameClass ?? "";
  const pieNote = pieState.status === "running"
    ? `${pieState.mode === "scene" ? "PIE · SCENE · " : "PIE · "}${pieState.bodyCount ?? 0} BODIES · ${pieState.stepIndex ?? 0} STEPS · ${(pieState.elapsedSeconds ?? 0).toFixed(1)}s · ${pieState.contactEventCount ?? 0} CONTACTS (${pieState.contactSolveCount ?? 0} SOLVED) · ${pieState.triggerEventCount ?? 0} TRIGGERS (${pieState.triggerStayCount ?? 0} STAY)${pieState.zeroGravity ? " · ZERO-G" : ""}${pieState.paused ? " · PAUSED" : ""}${pieState.wireframe ? " · WIRE" : ""}`
    : pieState.status === "starting"
      ? "LOADING WASM…"
      : pieState.status === "error"
        ? `PIE ERROR · ${pieState.message ?? "failed"}`
        : "WASM PHYSICS PIE";

  useEffect(() => {
    const hasSplatRequest = parseSplatQuery(window.location.search, document.baseURI) !== null
      || parseSplatAssetQuery(window.location.search) !== null;
    if (!hasSplatRequest) {
      setSplatStatus({ state: "idle" });
      delete (window as GloamingWindow).__gloamingSplat;
      return;
    }
    const instance = ready ? experience.current : null;
    if (!instance) return;
    const request = resolveSplatOptions(window.location.search, document.baseURI, readSceneAssets(instance.scene));
    if (request.status === "none") {
      setSplatStatus({ state: "idle" });
      return;
    }
    if (request.status === "missing") {
      const identity = { assetId: request.assetId, source: "registry" as const };
      setSplatStatus({ state: "error", url: request.assetId, message: request.message, ...identity });
      (window as GloamingWindow).__gloamingSplat = { status: "error", url: request.assetId, message: request.message, ...identity };
      postToHost({ type: "splat-error", url: request.assetId, message: request.message });
      return;
    }
    const splatOptions = request.options;
    const identity = request.source === "registry" && request.assetId
      ? { assetId: request.assetId, source: "registry" as const }
      : { source: request.source };
    let disposed = false;
    let handle: SplatLayerHandle | null = null;
    setSplatStatus({ state: "loading", url: splatOptions.url, ...identity });
    (window as GloamingWindow).__gloamingSplat = { status: "loading", url: splatOptions.url, ...identity };
    void attachSplatLayer(instance, splatOptions)
      .then((attached) => {
        if (disposed) {
          attached.dispose();
          return;
        }
        handle = attached;
        setSplatStatus({ state: "ready", url: splatOptions.url, count: attached.splatCount, ...identity });
        (window as GloamingWindow).__gloamingSplat = { status: "ready", url: splatOptions.url, splatCount: attached.splatCount, ...identity };
        postToHost({ type: "splat-ready", url: splatOptions.url, splatCount: attached.splatCount, ...identity });
      })
      .catch((splatIssue: unknown) => {
        if (disposed) return;
        const message = splatIssue instanceof Error ? splatIssue.message : String(splatIssue);
        console.error("[gloaming-splat] attach failed", splatIssue instanceof Error ? splatIssue.stack : message);
        setSplatStatus({ state: "error", url: splatOptions.url, message, ...identity });
        (window as GloamingWindow).__gloamingSplat = { status: "error", url: splatOptions.url, message, ...identity };
        postToHost({ type: "splat-error", url: splatOptions.url, message, ...identity });
      });
    return () => {
      disposed = true;
      handle?.dispose();
    };
  }, [ready, reloadKey, quality, cameraId]);

  const publishXmas = () => {
    const handle = xmasRef.current;
    if (!handle) return;
    const snapshot = handle.snapshot();
    const next: XmasStatus = {
      status: "running",
      stepIndex: snapshot.stepIndex,
      elapsedSeconds: snapshot.elapsedSeconds,
      gifts: snapshot.gifts,
      candies: snapshot.candies,
      candiesHit: snapshot.candiesHit,
      triggerEnterCount: snapshot.triggerEnterCount,
      triggerStayCount: snapshot.triggerStayCount,
      triggerExitCount: snapshot.triggerExitCount,
      burstCount: snapshot.burstCount,
      zeroGravity: snapshot.zeroGravity,
      wireframe: snapshot.wireframe,
      paused: snapshot.paused,
      lightsOn: snapshot.lightsOn,
      musicOn: snapshot.musicOn,
      musicTrack: snapshot.musicTrack,
      musicTrackName: snapshot.musicTrackName,
      keyBindings: { ...xmasBindingsRef.current },
      rebindAction: xmasRebindRef.current,
      highContrast: xmasHighContrastRef.current,
      bellsRung: snapshot.bellsRung,
      drawers: snapshot.drawers,
      materials: snapshot.materials,
      crouch: xmasCrouchRef.current,
      pointerLocked: xmasPointerLockedRef.current,
      spaceFlight: xmasSpaceFlightRef.current.active,
      postcardRevealed: snapshot.postcardRevealed,
      vinylPlaying: snapshot.vinylPlaying,
      airlockOpen: snapshot.airlockOpen,
      airlockTurns: snapshot.airlockTurns,
      blockedBy: xmasBlockedRef.current,
      lastHit: snapshot.lastHit,
      hudVisible: xmasHudVisibleRef.current,
    };
    (window as GloamingWindow).__gloamingXmas = next;
    setXmasState(next);
  };
  const toggleXmasHud = () => {
    xmasHudVisibleRef.current = !xmasHudVisibleRef.current;
    setXmasState((previous) => ({ ...previous, hudVisible: xmasHudVisibleRef.current }));
    const exposed = (window as GloamingWindow).__gloamingXmas;
    if (exposed) (window as GloamingWindow).__gloamingXmas = { ...exposed, hudVisible: xmasHudVisibleRef.current };
  };
  const resetXmas = () => {
    const handle = xmasRef.current;
    if (!handle) return;
    xmasBlockedRef.current = null;
    const flight = xmasSpaceFlightRef.current;
    if (flight.active) {
      flight.active = false;
      const pose = flight.startPose;
      flight.startPose = null;
      if (pose) experience.current?.setCameraPose(pose);
    }
    void handle.reset().then(() => publishXmas());
  };
  const updateXmasBindings = (next: Record<XmasInputAction, string>) => {
    xmasBindingsRef.current = next;
    setXmasBindings(next);
    try {
      window.localStorage.setItem(XMAS_BINDINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage may be unavailable in private or embedded contexts; bindings still apply in memory.
    }
  };
  const beginXmasRebind = (action: XmasInputAction | null) => {
    xmasRebindRef.current = action;
    setXmasRebindAction(action);
    publishXmas();
  };
  const toggleXmasContrast = () => {
    const next = !xmasHighContrastRef.current;
    xmasHighContrastRef.current = next;
    setXmasHighContrast(next);
    publishXmas();
  };
  const resetXmasBindings = () => {
    updateXmasBindings(normalizeKeyBindings(null));
    beginXmasRebind(null);
  };

  useEffect(() => {
    if (!demoMode) return;
    const instance = ready ? experience.current : null;
    if (!instance) return;
    let cancelled = false;
    let attachedHandle: ChristmasDemoHandle | null = null;
    xmasHudVisibleRef.current = true;
    xmasCrouchRef.current = false;
    xmasBlockedRef.current = null;
    xmasRebindRef.current = null;
    setXmasRebindAction(null);
    xmasHighContrastRef.current = false;
    setXmasHighContrast(false);
    xmasSpaceFlightRef.current = { active: false, startedAt: 0, startPose: null };
    const starting: XmasStatus = { status: "starting", hudVisible: true };
    setXmasState(starting);
    (window as GloamingWindow).__gloamingXmas = starting;
    const canvasElement = instance.renderer.domElement;
    let looking = false;
    let lookPointerId: number | null = null;
    let lastLookX = 0;
    let lastLookY = 0;
    const applyLookDelta = (dx: number, dy: number) => {
      if (xmasSpaceFlightRef.current.active) return;
      const current = experience.current;
      if (!current || !xmasRef.current) return;
      const pose = current.getCameraPose();
      const offsetX = pose.target[0] - pose.position[0];
      const offsetY = pose.target[1] - pose.position[1];
      const offsetZ = pose.target[2] - pose.position[2];
      const radius = Math.hypot(offsetX, offsetY, offsetZ);
      if (!(radius > 1e-4)) return;
      const yaw = Math.atan2(offsetX, offsetZ) - dx * 0.0045;
      const pitch = Math.max(-1.15, Math.min(1.15, Math.asin(Math.max(-1, Math.min(1, offsetY / radius))) - dy * 0.0038));
      const cosPitch = Math.cos(pitch);
      const nextPose: CameraPose = {
        position: [pose.position[0], pose.position[1], pose.position[2]],
        target: [
          pose.position[0] + Math.sin(yaw) * cosPitch * radius,
          pose.position[1] + Math.sin(pitch) * radius,
          pose.position[2] + Math.cos(yaw) * cosPitch * radius,
        ],
      };
      if (pose.fov !== undefined) nextPose.fov = pose.fov;
      current.setCameraPose(nextPose);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
      const current = xmasRef.current;
      if (!current) return;
      if (current.pickAndBurst(event.clientX, event.clientY, instance.camera, canvasElement)) publishXmas();
    };
    const onPointerDownLook = (event: PointerEvent) => {
      if (event.button !== 2) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      looking = true;
      lookPointerId = event.pointerId;
      lastLookX = event.clientX;
      lastLookY = event.clientY;
      try {
        canvasElement.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events may not have an active pointer to capture; window listeners still cover movement.
      }
    };
    const onPointerMoveLook = (event: PointerEvent) => {
      const locked = document.pointerLockElement === canvasElement;
      if (!locked && !looking) return;
      if (!locked && lookPointerId !== null && event.pointerId !== lookPointerId) return;
      const dx = locked ? event.movementX : event.clientX - lastLookX;
      const dy = locked ? event.movementY : event.clientY - lastLookY;
      if (!locked) {
        lastLookX = event.clientX;
        lastLookY = event.clientY;
      }
      if (dx === 0 && dy === 0) return;
      event.preventDefault();
      if (!locked) event.stopPropagation();
      applyLookDelta(dx, dy);
    };
    const endLook = (event: PointerEvent) => {
      if (!looking) return;
      if (lookPointerId !== null && event.pointerId !== lookPointerId) return;
      looking = false;
      try {
        if (canvasElement.hasPointerCapture(event.pointerId)) canvasElement.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already have been released by the browser.
      }
      lookPointerId = null;
    };
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    const onPointerLockChange = () => {
      xmasPointerLockedRef.current = document.pointerLockElement === canvasElement;
      publishXmas();
    };
    const onPointerLockError = () => {
      xmasPointerLockedRef.current = false;
      publishXmas();
    };
    canvasElement.addEventListener("pointerdown", onPointerDown);
    canvasElement.addEventListener("pointerdown", onPointerDownLook, true);
    canvasElement.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("pointermove", onPointerMoveLook, true);
    window.addEventListener("pointerup", endLook, true);
    window.addEventListener("pointercancel", endLook, true);
    document.addEventListener("pointerlockchange", onPointerLockChange);
    document.addEventListener("pointerlockerror", onPointerLockError);
    void attachChristmasDemo(instance.scene)
      .then((attached) => {
        if (cancelled || experience.current !== instance) {
          attached.dispose();
          return;
        }
        attachedHandle = attached;
        xmasRef.current = attached;
        publishXmas();
        xmasPollRef.current = window.setInterval(publishXmas, 150);
      })
      .catch((issue: unknown) => {
        if (cancelled) return;
        const message = issue instanceof Error ? issue.message : String(issue);
        const failed: XmasStatus = { status: "error", message, hudVisible: xmasHudVisibleRef.current };
        setXmasState(failed);
        (window as GloamingWindow).__gloamingXmas = failed;
      });
    return () => {
      cancelled = true;
      canvasElement.removeEventListener("pointerdown", onPointerDown);
      canvasElement.removeEventListener("pointerdown", onPointerDownLook, true);
      canvasElement.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("pointermove", onPointerMoveLook, true);
      window.removeEventListener("pointerup", endLook, true);
      window.removeEventListener("pointercancel", endLook, true);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      document.removeEventListener("pointerlockerror", onPointerLockError);
      if (document.pointerLockElement === canvasElement) document.exitPointerLock();
      xmasPointerLockedRef.current = false;
      xmasBlockedRef.current = null;
      xmasSpaceFlightRef.current = { active: false, startedAt: 0, startPose: null };
      if (xmasPollRef.current !== null) {
        window.clearInterval(xmasPollRef.current);
        xmasPollRef.current = null;
      }
      attachedHandle?.dispose();
      if (xmasRef.current === attachedHandle) xmasRef.current = null;
      delete (window as GloamingWindow).__gloamingXmas;
    };
  }, [demoMode, ready, reloadKey]);

  useEffect(() => {
    if (!demoMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const handle = xmasRef.current;
      if (!handle) return;
      const activeInstance = experience.current;
      const canvasElement = activeInstance?.renderer.domElement;
      const key = event.key.toLowerCase();
      const rebindAction = xmasRebindRef.current;
      if (rebindAction) {
        event.preventDefault();
        if (key === "escape") {
          xmasRebindRef.current = null;
          setXmasRebindAction(null);
          publishXmas();
          return;
        }
        try {
          updateXmasBindings(remapKeyBinding(xmasBindingsRef.current, rebindAction, event.key));
          xmasRebindRef.current = null;
          setXmasRebindAction(null);
          publishXmas();
        } catch {
          // Reserved or invalid keys keep listening so the user can choose another binding.
        }
        return;
      }
      if (key === "w" || key === "a" || key === "s" || key === "d" || key === "shift") {
        walkKeysRef.current.add(key);
        if (timelineRef.current?.isPlaying) pauseTimeline();
        if (key !== "shift") event.preventDefault();
        return;
      }
      const action = resolveKeyAction(xmasBindingsRef.current, event.key);
      if (action === "burst" || event.key === " ") {
        event.preventDefault();
        handle.burst();
        publishXmas();
      } else if (action === "zeroGravity") {
        handle.toggleZeroGravity();
        publishXmas();
      } else if (action === "wireframe") {
        handle.toggleWireframe();
        publishXmas();
      } else if (action === "hud") {
        event.preventDefault();
        toggleXmasHud();
      } else if (action === "reset") {
        event.preventDefault();
        resetXmas();
      } else if (action === "crouch") {
        event.preventDefault();
        const instance = experience.current;
        if (instance && !xmasSpaceFlightRef.current.active) {
          const pose = instance.getCameraPose();
          const offset = xmasCrouchRef.current ? 0.55 : -0.55;
          const nextPose: CameraPose = {
            position: [pose.position[0], Math.max(0.5, pose.position[1] + offset), pose.position[2]],
            target: [pose.target[0], pose.target[1] + offset, pose.target[2]],
          };
          if (pose.fov !== undefined) nextPose.fov = pose.fov;
          instance.setCameraPose(nextPose);
          xmasCrouchRef.current = !xmasCrouchRef.current;
          publishXmas();
        }
      } else if (action === "spaceFlight") {
        event.preventDefault();
        const instance = experience.current;
        if (!instance) return;
        const flight = xmasSpaceFlightRef.current;
        if (flight.active) {
          flight.active = false;
          const pose = flight.startPose;
          flight.startPose = null;
          if (pose) instance.setCameraPose(pose);
        } else {
          if (document.pointerLockElement === instance.renderer.domElement) document.exitPointerLock();
          flight.active = true;
          flight.startedAt = performance.now();
          flight.startPose = instance.getCameraPose();
          walkKeysRef.current.clear();
          if (timelineRef.current?.isPlaying) pauseTimeline();
        }
        publishXmas();
      } else if (key === "f") {
        event.preventDefault();
        if (!canvasElement) return;
        if (document.pointerLockElement === canvasElement) {
          document.exitPointerLock();
          xmasPointerLockedRef.current = false;
          publishXmas();
        } else if (typeof canvasElement.requestPointerLock === "function") {
          try {
            const result = canvasElement.requestPointerLock() as unknown as Promise<void> | undefined;
            if (result && typeof result.catch === "function") {
              void result.catch(() => {
                xmasPointerLockedRef.current = false;
                publishXmas();
              });
            }
          } catch {
            xmasPointerLockedRef.current = false;
            publishXmas();
          }
        }
      } else if (action === "lights") {
        event.preventDefault();
        handle.toggleLights();
        publishXmas();
      } else if (action === "music") {
        event.preventDefault();
        handle.toggleMusic();
        publishXmas();
      } else if (action === "nextTrack") {
        event.preventDefault();
        handle.cycleMusicTrack();
        publishXmas();
      } else if (action === "shake") {
        event.preventDefault();
        handle.shakeTree();
        publishXmas();
      } else if (action === "contrast") {
        event.preventDefault();
        toggleXmasContrast();
      } else if (key === "escape") {
        event.preventDefault();
        if (canvasElement && document.pointerLockElement === canvasElement) {
          document.exitPointerLock();
          xmasPointerLockedRef.current = false;
          publishXmas();
        } else {
          handle.togglePaused();
          publishXmas();
        }
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      walkKeysRef.current.delete(event.key.toLowerCase());
    };
    const onBlur = () => walkKeysRef.current.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      walkKeysRef.current.clear();
    };
  }, [demoMode]);

  useEffect(() => {
    if (!demoMode) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const keys = walkKeysRef.current;
      const instance = experience.current;
      const flight = xmasSpaceFlightRef.current;
      if (instance && flight.active && flight.startPose) {
        xmasBlockedRef.current = null;
        const elapsed = Math.max(0, (now - flight.startedAt) / 1000);
        const transition = 1.6;
        const orbitDuration = 10;
        if (elapsed >= transition + orbitDuration) {
          instance.setCameraPose(flight.startPose);
          flight.active = false;
          flight.startPose = null;
          keys.clear();
          publishXmas();
        } else {
          const start = flight.startPose;
          const center: [number, number, number] = [0, 2, -1];
          const orbitRadius = 20;
          const startAngle = Math.atan2(start.position[0] - center[0], start.position[2] - center[2]);
          const orbitTime = Math.max(0, elapsed - transition);
          const angle = startAngle + orbitTime * ((Math.PI * 2) / orbitDuration);
          const orbitPosition: [number, number, number] = [
            center[0] + Math.sin(angle) * orbitRadius,
            6.8 + Math.sin(orbitTime * 0.5) * 0.9,
            center[2] + Math.cos(angle) * orbitRadius,
          ];
          const raw = Math.min(1, elapsed / transition);
          const blend = raw * raw * (3 - 2 * raw);
          const lerp3 = (from: [number, number, number], to: [number, number, number]): [number, number, number] => [
            from[0] + (to[0] - from[0]) * blend,
            from[1] + (to[1] - from[1]) * blend,
            from[2] + (to[2] - from[2]) * blend,
          ];
          const startFov = start.fov ?? 50;
          const nextPose: CameraPose = {
            position: lerp3(start.position, orbitPosition),
            target: lerp3(start.target, center),
            fov: startFov + (55 - startFov) * blend,
          };
          instance.setCameraPose(nextPose);
        }
      }
      if (instance && !flight.active && keys.size > 0) {
        const pose = instance.getCameraPose();
        const forwardX = pose.target[0] - pose.position[0];
        const forwardZ = pose.target[2] - pose.position[2];
        const length = Math.hypot(forwardX, forwardZ);
        if (length > 1e-4) {
          const headingX = forwardX / length;
          const headingZ = forwardZ / length;
          let moveX = 0;
          let moveZ = 0;
          if (keys.has("w")) { moveX += headingX; moveZ += headingZ; }
          if (keys.has("s")) { moveX -= headingX; moveZ -= headingZ; }
          if (keys.has("d")) { moveX -= headingZ; moveZ += headingX; }
          if (keys.has("a")) { moveX += headingZ; moveZ -= headingX; }
          const magnitude = Math.hypot(moveX, moveZ);
          if (magnitude > 1e-4) {
            const speed = keys.has("shift") ? 3.4 : 1.7;
            const scale = (speed * delta) / magnitude;
            const desiredX = pose.position[0] + moveX * scale;
            const desiredZ = pose.position[2] + moveZ * scale;
            const resolved = resolveWalkPosition(
              desiredX,
              desiredZ,
              XMAS_PLAYER_RADIUS,
              XMAS_WALK_COLLIDERS,
              XMAS_WALK_BOUNDS,
            );
            xmasBlockedRef.current = resolved.blocked ? resolved.collider : null;
            const nextX = resolved.x;
            const nextZ = resolved.z;
            const offsetX = nextX - pose.position[0];
            const offsetZ = nextZ - pose.position[2];
            const nextPose: CameraPose = {
              position: [nextX, pose.position[1], nextZ],
              target: [pose.target[0] + offsetX, pose.target[1], pose.target[2] + offsetZ],
            };
            if (pose.fov !== undefined) nextPose.fov = pose.fov;
            instance.setCameraPose(nextPose);
          }
        }
      } else if (xmasBlockedRef.current !== null) {
        xmasBlockedRef.current = null;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      walkKeysRef.current.clear();
    };
  }, [demoMode]);

  return (
    <div className={`app-shell${driftMode ? " drift-mode" : ""}${embedMode ? " embed-mode" : ""}`}>
      <aside className="inspector">
        <header className="masthead">
          <div className="mark" aria-hidden="true">
            <span className="mark-line mark-line-a" />
            <span className="mark-line mark-line-b" />
            <span className="mark-dot" />
          </div>
          <div>
            <p className="brand">GLOAMINGLEGEND</p>
            <p className="edition">SCENE STUDY / 001</p>
          </div>
        </header>

        <section className="scene-heading">
          <p className="kicker">Interior pipeline verification</p>
          <h1>暮色室内</h1>
          <p className="subtitle">A quiet interior assembled through the C# scene compiler, exported as deterministic glTF 2.0.</p>
        </section>

        <div className="rule" />
        <section className="field-group">
          <div className="field-label">
            <span>Scene status</span>
            <span className={`status ${ready ? "status-ok" : ""}`}>
              <span className="status-dot" /> {ready ? "Live" : displayError ? "Fault" : "Loading"}
            </span>
          </div>
          <dl className="spec-list">
            <div><dt>Manifest</dt><dd>{data?.name ?? "interior"}</dd></div>
            <div><dt>Pipeline</dt><dd>{pipelineLabel(backend)}</dd></div>
            <div><dt>Nodes</dt><dd>10</dd></div>
            <div><dt>Materials</dt><dd>3</dd></div>
          </dl>
        </section>

        <section className="field-group">
          <label className="field-label" htmlFor="camera-select">
            <span>Viewpoint</span><span className="mono">CAM</span>
          </label>
          <select
            id="camera-select"
            className="select"
            value={cameraId}
            onChange={(event) => setCameraId(event.target.value)}
            aria-label="Camera viewpoint"
            data-testid="camera-select"
          >
            {CAMERA_OPTIONS.map((camera) => <option key={camera.value} value={camera.value}>{camera.label}</option>)}
          </select>
        </section>

        <section className="field-group">
          <div className="field-label"><span>Render quality</span><span className="mono">Q</span></div>
          <div className="quality-grid" role="group" aria-label="Render quality">
            {QUALITY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`quality-button ${quality === option.value ? "is-active" : ""}`}
                aria-pressed={quality === option.value}
                onClick={() => setQuality(option.value)}
                data-testid={`quality-${option.value}`}
              >
                <span>{option.label}</span>
                <small>{option.note}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="field-group">
          <div className="field-label"><span>Cinematic FX</span><span className="mono" data-testid="fx-post-backend">POST · {backend === "webgpu" ? "WEBGPU" : "WEBGL2"}</span></div>
          <select
            className="select"
            data-testid="fx-preset"
            value={fxPreset}
            disabled={!ready}
            onChange={(event) => selectFxPreset(event.target.value)}
            aria-label="Cinematic FX preset"
          >
            <option value="off">Off</option>
            {fxPreset === "custom" ? <option value="custom">custom</option> : null}
            {CINEMATIC_FX_PRESET_IDS.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
          <div className="director-transport">
            <label className="mono" htmlFor="director-exposure">EXPOSURE</label>
            <input
              id="director-exposure"
              className="tool-range"
              data-testid="director-exposure"
              type="range"
              min={0.25}
              max={3}
              step={0.05}
              value={exposure}
              disabled={!ready}
              onChange={(event) => changeExposure(Number(event.target.value))}
              aria-label="Exposure"
            />
            <span className="tool-readout" data-testid="director-exposure-readout">EV {exposure.toFixed(2)}</span>
          </div>
          <div className="director-transport">
            <span className="tool-readout" data-testid="fx-status">{fxNote}</span>
          </div>
          <div className="director-transport">
            <label className="tool-button" data-testid="fx-lut-import-button">
              IMPORT LUT
              <input
                type="file"
                accept=".cube,text/plain"
                data-testid="fx-lut-file"
                onChange={(event) => void importCubeLut(event)}
                style={{ display: "none" }}
              />
            </label>
            <button type="button" className="tool-button" data-testid="fx-lut-export" disabled={!ready} onClick={exportCubeLut}>EXPORT LUT</button>
            <span className="tool-readout" data-testid="fx-lut-note">{fxLutNote}</span>
          </div>
        </section>

        <section className="field-group">
          <div className="field-label"><span>Physics PIE</span><span className="mono">JOLT WASM</span></div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="pie-toggle"
              disabled={!ready || pieState.status === "starting"}
              onClick={() => (pieState.status === "running" ? stopPie() : void startPie())}
            >
              {pieState.status === "starting" ? "LOADING" : pieState.status === "running" ? "STOP PIE" : "START PIE"}
            </button>
            <button type="button" className="tool-button" data-testid="pie-burst" disabled={pieState.status !== "running"} onClick={burstPie}>BURST</button>
            <button
              type="button"
              className="tool-button"
              data-testid="pie-pause"
              disabled={pieState.status !== "running"}
              aria-pressed={pieState.paused === true}
              onClick={togglePiePause}
            >
              {pieState.paused ? "RESUME" : "PAUSE"}
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="pie-step"
              disabled={pieState.status !== "running" || pieState.paused !== true}
              onClick={stepPieOnce}
            >
              STEP
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="pie-zero-g"
              disabled={pieState.status !== "running"}
              aria-pressed={pieState.zeroGravity === true}
              onClick={togglePieZeroGravity}
            >
              {pieState.zeroGravity ? "GRAVITY ON" : "ZERO-G"}
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="pie-wire"
              disabled={pieState.status !== "running"}
              aria-pressed={pieState.wireframe === true}
              onClick={togglePieWireframe}
            >
              {pieState.wireframe ? "WIRE ON" : "WIRE"}
            </button>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="collider-preview-toggle"
              disabled={!ready || colliderPreviewState.count === 0 || pieState.status === "running"}
              aria-pressed={colliderPreviewState.visible}
              onClick={toggleColliderPreview}
            >
              {colliderPreviewState.visible ? "COLLIDERS ON" : "COLLIDERS"}
            </button>
            <span className="tool-readout" data-testid="collider-preview-status">
              {colliderPreviewState.count === 0 ? "NO COLLIDERS" : `${colliderPreviewState.count} COLLIDERS`}
            </span>
          </div>
          <span className="tool-readout" data-testid="pie-status">{pieNote}</span>
        </section>

        <section className="field-group">
          <div className="field-label"><span>Aspect frame</span><span className="mono">DIRECTOR</span></div>
          <div className="quality-grid aspect-grid" role="group" aria-label="Aspect frame">
            {ASPECT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`quality-button ${aspect === option.value ? "is-active" : ""}`}
                aria-pressed={aspect === option.value}
                onClick={() => setAspect(option.value)}
                data-testid={`aspect-${option.value}`}
              >
                <span>{option.label}</span>
              </button>
            ))}
          </div>
          <div className="director-transport">
            <button type="button" className="tool-button" data-testid="capture-frame" onClick={captureFrame}>CAPTURE PNG</button>
            <span className="tool-readout" data-testid="capture-note">{captureNote ?? "STILL FRAME"}</span>
          </div>
          <div className="director-transport">
            <label className="mono" htmlFor="sequence-resolution">RESOLUTION</label>
            <select
              id="sequence-resolution"
              className="select"
              data-testid="sequence-resolution"
              value={sequenceResolution}
              disabled={sequenceBusy}
              onChange={(event) => setSequenceResolution(event.target.value as SequenceResolutionId)}
              aria-label="Sequence capture and WebM recording resolution"
            >
              {SEQUENCE_RESOLUTIONS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </div>
          <div className="director-transport">
            <label className="mono" htmlFor="sequence-frames">FRAMES</label>
            <input
              id="sequence-frames"
              className="select"
              data-testid="sequence-frames"
              type="number"
              min={SEQUENCE_MIN_FRAMES}
              max={SEQUENCE_MAX_FRAMES}
              step={1}
              value={sequenceFramesInput}
              disabled={sequenceBusy}
              onChange={(event) => setSequenceFramesInput(event.target.value)}
              onBlur={() => setSequenceFramesInput(String(sequenceFrames))}
              aria-label="Sequence frame count"
            />
            <button type="button" className="tool-button" data-testid="sequence-capture" disabled={sequenceBusy} onClick={() => void captureSequence()}>
              {sequenceBusy ? "CAPTURING" : `CAPTURE ${sequenceFrames} FRAMES ZIP`}
            </button>
            <span className="tool-readout" data-testid="sequence-note">{sequenceNote ?? "ZIP SEQUENCE"}</span>
          </div>
          <div className="field-label"><span>Camera move</span><span className="mono">KEYS <span data-testid="timeline-key-count">{timelineKeyCount}</span></span></div>
          <select
            className="select"
            data-testid="timeline-preset"
            value={timelinePreset}
            disabled={!ready}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "custom") return;
              selectTimelinePreset(value as TimelinePresetId);
            }}
            aria-label="Camera move preset"
          >
            {TIMELINE_PRESETS.filter((preset) => !preset.demoOnly || demoMode).map((preset) => (
              <option key={preset.id} value={preset.id}>{preset.label}</option>
            ))}
            <option value="custom" disabled>Imported move</option>
          </select>
          {demoMode && (
            <div className="director-transport" data-testid="director-moves">
              {TIMELINE_PRESETS.filter((preset) => preset.demoOnly).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="tool-button"
                  data-testid={`director-move-${preset.id.replace("christmas-", "")}`}
                  aria-pressed={timelinePreset === preset.id}
                  disabled={!ready}
                  onClick={() => startDirectorMove(preset.id as "christmas-16x9" | "christmas-9x16")}
                >
                  {preset.buttonLabel}
                </button>
              ))}
            </div>
          )}
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-toggle"
              disabled={!ready}
              onClick={() => (timelinePlaying ? pauseTimeline() : playTimeline())}
            >
              {timelinePlaying ? "PAUSE MOVE" : "PLAY MOVE"}
            </button>
            <button type="button" className="tool-button" data-testid="timeline-stop" disabled={!ready} onClick={stopTimeline}>STOP</button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-loop"
              aria-pressed={timelineLoop}
              disabled={!ready || timelinePlaying}
              onClick={toggleTimelineLoop}
            >
              {timelineLoop ? "LOOP ON" : "LOOP OFF"}
            </button>
            <label className="mono" htmlFor="timeline-speed">SPEED</label>
            <select
              id="timeline-speed"
              className="select"
              data-testid="timeline-speed"
              value={String(timelineSpeed)}
              disabled={!ready}
              onChange={(event) => changeTimelineSpeed(Number(event.target.value))}
              aria-label="Camera move playback speed"
            >
              {TIMELINE_SPEEDS.map((rate) => (
                <option key={rate} value={String(rate)}>{rate}x</option>
              ))}
            </select>
            <label className="mono" htmlFor="timeline-snap">SNAP</label>
            <select
              id="timeline-snap"
              className="select"
              data-testid="timeline-snap"
              value={String(timelineSnap)}
              disabled={!ready}
              onChange={(event) => {
                const next = Number(event.target.value);
                setTimelineSnap(next);
                setTimelineNote(next > 0 ? `SNAP ${next}s` : "SNAP OFF");
              }}
              aria-label="Camera keyframe snap step"
            >
              {TIMELINE_SNAP_STEPS.map((step) => (
                <option key={step} value={String(step)}>{step > 0 ? `${step}s` : "OFF"}</option>
              ))}
            </select>
            <span className="tool-readout" data-testid="timeline-time">{timelineTime.toFixed(2)}s</span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-prev-key"
              disabled={!ready || timelineTime <= (timelineMarks[0]?.time ?? 0) + 0.02}
              onClick={() => stepTimelineKey("prev")}
            >
              PREV KEY
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-next-key"
              disabled={!ready || timelineTime >= (timelineMarks[timelineMarks.length - 1]?.time ?? timelineDuration) - 0.02}
              onClick={() => stepTimelineKey("next")}
            >
              NEXT KEY
            </button>
            <span className="tool-readout">STEP</span>
          </div>
          <div className="director-transport">
            <button type="button" className="tool-button" data-testid="timeline-copy-key" disabled={!ready} onClick={copyTimelineKey}>COPY KEY</button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-paste-key"
              disabled={!ready || !keyClipboard}
              onClick={pasteTimelineKey}
            >
              PASTE KEY
            </button>
            <span className="tool-readout" data-testid="timeline-clipboard">
              {keyClipboard ? `CLIP ${keyClipboard.time.toFixed(2)}s` : "CLIP EMPTY"}
            </span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-undo"
              disabled={!ready || timelineHistory.undo === 0}
              onClick={() => stepTimelineHistory("undo")}
            >
              UNDO
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-redo"
              disabled={!ready || timelineHistory.redo === 0}
              onClick={() => stepTimelineHistory("redo")}
            >
              REDO
            </button>
            <span className="tool-readout" data-testid="timeline-history">
              {timelineHistory.undo}U · {timelineHistory.redo}R
            </span>
          </div>
          <div className="director-transport">
            <label className="mono" htmlFor="timeline-duration-input">DURATION</label>
            <input
              id="timeline-duration-input"
              className="select"
              data-testid="timeline-duration-input"
              type="number"
              min={0.5}
              max={3600}
              step={0.5}
              value={timelineDurationInput}
              disabled={!ready}
              onChange={(event) => setTimelineDurationInput(event.target.value)}
              aria-label="Camera move duration in seconds"
            />
            <button type="button" className="tool-button" data-testid="timeline-apply-duration" disabled={!ready} onClick={applyTimelineDuration}>APPLY DURATION</button>
            <span className="tool-readout" data-testid="timeline-duration-readout">{timelineDuration.toFixed(2)}s</span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-record"
              disabled={!ready}
              onClick={() => (recordingRef.current ? stopWebmRecording() : startWebmRecording())}
            >
              {webmRecording ? "STOP REC" : "REC WEBM"}
            </button>
            <span className="tool-readout" data-testid="timeline-record-note">{webmNote}</span>
          </div>
          <input
            className="tool-range"
            data-testid="timeline-seek"
            type="range"
            min={0}
            max={timelineDuration}
            step={0.01}
            value={Math.max(0, Math.min(timelineTime, timelineDuration))}
            disabled={!ready}
            onChange={(event) => seekTimeline(Number(event.target.value))}
            aria-label="Camera move time"
          />
          <div
            className="timeline-track"
            data-testid="timeline-track"
            ref={timelineTrackRef}
            role="group"
            aria-label="Camera keyframe track"
            onPointerDown={beginTimelineMarquee}
            onPointerMove={moveTimelineMarquee}
            onPointerUp={endTimelineMarquee}
            onPointerCancel={cancelTimelineMarquee}
          >
            <span
              className="timeline-playhead"
              style={{ left: `${timelineDuration > 0 ? Math.min(100, Math.max(0, (timelineTime / timelineDuration) * 100)) : 0}%` }}
              aria-hidden="true"
            />
            {keyMarquee ? (
              <span
                className="timeline-marquee"
                data-testid="timeline-marquee"
                style={{ left: `${keyMarquee.left}%`, width: `${keyMarquee.width}%` }}
                aria-hidden="true"
              />
            ) : null}
            {timelineMarks.map((mark, index) => (
              <button
                key={index}
                type="button"
                className={`timeline-key${isKeySelected(mark.time) ? " is-selected" : ""}`}
                data-testid={`timeline-key-${index}`}
                data-time={mark.time.toFixed(2)}
                data-easing={mark.easing}
                data-active={Math.abs(mark.time - timelineTime) < 0.02 ? "true" : "false"}
                data-selected={isKeySelected(mark.time) ? "true" : "false"}
                style={{ left: `${timelineDuration > 0 ? Math.min(100, Math.max(0, (mark.time / timelineDuration) * 100)) : 0}%` }}
                disabled={!ready}
                aria-label={`Keyframe ${index + 1} at ${mark.time.toFixed(2)} seconds`}
                onPointerDown={(event) => beginKeyDrag(event, mark)}
                onPointerMove={moveKeyDrag}
                onPointerUp={endKeyDrag}
                onPointerCancel={cancelKeyDrag}
                onKeyDown={(event) => nudgeKeyframe(event, mark)}
              >
                <span aria-hidden="true">{"\u25c6"}</span>
              </button>
            ))}
          </div>
          <div className="director-transport">
            <button type="button" className="tool-button" data-testid="timeline-add-key" disabled={!ready} onClick={setTimelineKeyAtCursor}>SET KEY</button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-remove-key"
              disabled={!ready || timelineKeyCount <= 1}
              onClick={removeTimelineKeyAtCursor}
            >
              DEL KEY
            </button>
            <span className="tool-readout">AT {timelineTime.toFixed(2)}s</span>
          </div>
          <div className="director-transport">
            <select
              className="select"
              data-testid="timeline-easing"
              value={timelineEasing}
              disabled={!ready}
              onChange={(event) => setTimelineEasing(event.target.value as CameraEasing)}
              aria-label="Keyframe easing"
            >
              <option value="ease-in-out">Ease in-out</option>
              <option value="linear">Linear</option>
              <option value="ease-out">Ease out</option>
              <option value="hold">Hold</option>
            </select>
            <button type="button" className="tool-button" data-testid="timeline-apply-easing" disabled={!ready} onClick={applyTimelineEasing}>APPLY EASE</button>
          </div>
          <div className="field-label"><span>Speed curve</span><span className="mono">CUBIC BEZIER</span></div>
          <div className="curve-grid">
            {(["x1", "y1", "x2", "y2"] as const).map((field, index) => (
              <input
                key={field}
                className="select"
                data-testid={`timeline-curve-${field}`}
                type="number"
                step={0.05}
                value={timelineCurve[index]!}
                disabled={!ready}
                onChange={(event) => setTimelineCurve((previous) => {
                  const next = [...previous] as [string, string, string, string];
                  next[index] = event.target.value;
                  return next;
                })}
                aria-label={["Curve X1", "Curve Y1", "Curve X2", "Curve Y2"][index]}
              />
            ))}
          </div>
          <div className="director-transport">
            <button type="button" className="tool-button" data-testid="timeline-apply-curve" disabled={!ready} onClick={applyTimelineCurve}>APPLY CURVE</button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-apply-selected-curve"
              disabled={!ready || selectedKeyTimes.length === 0}
              onClick={applySelectedTimelineCurve}
            >
              CURVE SEL
            </button>
            <span className="tool-readout">X1 Y1 X2 Y2</span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className={`tool-button${showTimelinePath ? " is-active" : ""}`}
              data-testid="timeline-path-toggle"
              aria-pressed={showTimelinePath}
              disabled={!ready}
              onClick={toggleTimelinePath}
            >
              {showTimelinePath ? "3D PATH ON" : "3D PATH"}
            </button>
            <span className="tool-readout" data-testid="timeline-path-status">{showTimelinePath ? "DRAG HANDLE" : "PATH OFF"}</span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-select-all"
              disabled={!ready || timelineKeyCount === 0}
              onClick={() => setSelectedKeyTimes((timelineRef.current?.keyframes ?? []).map((frame) => frame.time))}
            >
              SELECT ALL
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-clear-selection"
              disabled={!ready || selectedKeyTimes.length === 0}
              onClick={() => setSelectedKeyTimes([])}
            >
              CLEAR SEL
            </button>
            <span className="tool-readout" data-testid="timeline-selection-count">{selectedKeyTimes.length} SEL</span>
          </div>
          <div className="director-transport">
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-apply-selected-easing"
              disabled={!ready || selectedKeyTimes.length === 0}
              onClick={applySelectedTimelineEasing}
            >
              EASE SEL
            </button>
            <button
              type="button"
              className="tool-button"
              data-testid="timeline-remove-selected"
              disabled={!ready || selectedKeyTimes.length === 0 || timelineKeyCount - selectedKeyTimes.length < 1}
              onClick={removeSelectedTimelineKeys}
            >
              DEL SEL
            </button>
            <span className="tool-readout">CTRL/⌘ CLICK</span>
          </div>
          <div className="director-transport">
            <input
              className="select"
              data-testid="timeline-new-time"
              type="number"
              min={0}
              step={0.01}
              value={newKeyTime}
              disabled={!ready}
              onChange={(event) => setNewKeyTime(event.target.value)}
              aria-label="New keyframe time"
            />
            <button type="button" className="tool-button" data-testid="timeline-retime-key" disabled={!ready} onClick={retimeTimelineKey}>RETIME KEY</button>
            <span className="tool-readout">SEC</span>
          </div>
          <div className="field-label"><span>Key pose XYZ</span><span className="mono">POS · TARGET</span></div>
          <div className="pose-grid">
            {(["px", "py", "pz", "tx", "ty", "tz"] as const).map((field, index) => (
              <input
                key={field}
                className="select"
                data-testid={`timeline-${field}`}
                type="number"
                step={0.05}
                value={keyPose[field]}
                disabled={!ready}
                onChange={(event) => setKeyPose((previous) => ({ ...previous, [field]: event.target.value }))}
                aria-label={["Position X", "Position Y", "Position Z", "Target X", "Target Y", "Target Z"][index]}
              />
            ))}
          </div>
          <div className="director-transport">
            <label className="mono" htmlFor="timeline-fov">FOV</label>
            <input
              id="timeline-fov"
              className="select"
              data-testid="timeline-fov"
              type="number"
              min={10}
              max={120}
              step={1}
              placeholder="KEEP"
              value={keyPose.fov}
              disabled={!ready}
              onChange={(event) => setKeyPose((previous) => ({ ...previous, fov: event.target.value }))}
              aria-label="Keyframe field of view"
            />
            <button type="button" className="tool-button" data-testid="timeline-apply-pose" disabled={!ready} onClick={applyTimelinePose}>APPLY POSE</button>
            <span className="tool-readout">X/Y/Z · TGT · DEG</span>
          </div>
          <div className="director-transport">
            <button type="button" className="tool-button" data-testid="timeline-reverse" disabled={!ready} onClick={reverseTimeline}>REVERSE MOVE</button>
            <button type="button" className="tool-button" data-testid="timeline-export" disabled={!ready} onClick={exportTimeline}>EXPORT MOVE</button>
            <label className="tool-button" data-testid="timeline-import-button">
              IMPORT MOVE
              <input
                type="file"
                accept="application/json,.json"
                data-testid="timeline-import"
                onChange={(event) => void importTimeline(event)}
                style={{ display: "none" }}
              />
            </label>
            <span className="tool-readout" data-testid="timeline-note">{timelineNote ?? "JSON I/O"}</span>
          </div>
          {clips.length === 0 ? (
            <p className="note" data-testid="clip-empty">NO ANIMATION CLIPS</p>
          ) : (
            <>
              <select
                id="clip-select"
                className="select"
                value={activeClip ?? ""}
                onChange={(event) => selectClip(event.target.value || null)}
                aria-label="Animation clip"
                data-testid="clip-select"
              >
                <option value="">Select clip</option>
                {clips.map((clip) => (
                  <option key={clip.id} value={clip.id}>{clip.id} ({clip.duration.toFixed(2)}s)</option>
                ))}
              </select>
              {activeClip && (
                <div className="director-transport">
                  <button type="button" className="tool-button" data-testid="clip-toggle" onClick={() => (clipPlaying ? pauseActiveClip() : playActiveClip())}>
                    {clipPlaying ? "PAUSE" : "PLAY"}
                  </button>
                  <button type="button" className="tool-button" data-testid="clip-stop" onClick={stopActiveClip}>STOP</button>
                  <input
                    className="tool-range"
                    data-testid="clip-seek"
                    type="range"
                    min={0}
                    max={clipDuration}
                    step={0.01}
                    value={Math.max(0, Math.min(clipTime, clipDuration))}
                    onChange={(event) => seekActiveClip(Number(event.target.value))}
                    aria-label="Clip time"
                  />
                  <span className="tool-readout" data-testid="clip-time">{clipTime.toFixed(2)}s</span>
                </div>
              )}
            </>
          )}
        </section>

        <div className="rule" />
        <p className="note">DRAG TO ORBIT · SCROLL TO DOLLY<br />All geometry originates in code. No asset was placed by hand.</p>
        {fallbackReason && (
          <p className="note" data-testid="fallback-reason">RENDERER FALLBACK · {fallbackReason}</p>
        )}
        <p className="version">runtime 0.5.0 / schema 1</p>
      </aside>

      <main className={`viewport-shell${frameClass}`} data-testid="viewport-shell" data-aspect={aspect}>
        {toolsMode && (
          <ViewportTools
            experience={experience.current}
            bookmarks={bookmarks}
            section={section}
            measureResult={measureResult}
            onBookmarksChange={setBookmarks}
            onSectionChange={setSection}
            onMeasureResult={setMeasureResult}
          />
        )}
        <div className="viewport-meta">
          <span>PERSPECTIVE STUDY</span>
          <span className="mono">{ready ? "READY" : "INITIALIZING"}</span>
        </div>
        {splatStatus.state !== "idle" && (
          <div className="splat-badge" data-testid="splat-status" data-state={splatStatus.state}>
            {splatStatus.state === "loading" && "3DGS LOADING"}
            {splatStatus.state === "ready" && `3DGS READY · ${splatStatus.count ?? 0} SPLATS`}
            {splatStatus.state === "error" && `3DGS ERROR · ${splatStatus.message ?? "load failed"}`}
          </div>
        )}
        {demoMode && xmasState.status !== "idle" && (
          <section
            className="xmas-hud"
            data-testid="xmas-hud"
            data-status={xmasState.status}
            data-hidden={xmasState.hudVisible === false ? "true" : "false"}
            data-contrast={xmasHighContrast ? "high" : "normal"}
          >
            <header>
              <span>MERRY CHRISTMAS</span>
              <span className="mono">JOLT WASM · M15 DEMO</span>
            </header>
            {xmasState.status === "running" && (
              <p className="xmas-stats" data-testid="xmas-stats">
                GIFTS {xmasState.gifts ?? 0} · CANDIES {xmasState.candiesHit ?? 0}/{xmasState.candies ?? 0} · BURSTS {xmasState.burstCount ?? 0} · T+{(xmasState.elapsedSeconds ?? 0).toFixed(1)}s
                {xmasState.zeroGravity ? " · ZERO-G" : ""}
                {xmasState.wireframe ? " · WIREFRAME" : ""}
                {xmasState.paused ? " · PAUSED" : ""}
                {xmasState.lightsOn === false ? " · LIGHTS OFF" : ""}
                {xmasState.musicOn ? ` · MUSIC${xmasState.musicTrackName ? ` ${xmasState.musicTrackName}` : ""}` : ""}
                {xmasState.bellsRung ? ` · BELLS ${xmasState.bellsRung}` : ""}
                {openDrawerCount(xmasState.drawers) > 0 ? ` · DRAWERS ${openDrawerCount(xmasState.drawers)}/${xmasState.drawers?.length ?? 0}` : ""}
                {` · PBR ${xmasState.materials?.length ?? 0}`}
                {xmasState.crouch ? " · CROUCH" : ""}
                {xmasState.pointerLocked ? " · POINTER LOCK" : ""}
                {xmasState.spaceFlight ? " · SPACE FLIGHT" : ""}
                {xmasState.postcardRevealed ? " · POSTCARD" : ""}
                {xmasState.vinylPlaying ? " · VINYL" : ""}
                {xmasState.airlockOpen ? " · AIRLOCK OPEN" : xmasState.airlockTurns ? ` · AIRLOCK ${xmasState.airlockTurns}/3` : ""}
                {xmasState.blockedBy ? ` · BLOCKED ${xmasState.blockedBy}` : ""}
                {xmasState.lastHit ? ` · LAST ${xmasState.lastHit}` : ""}
                {xmasState.highContrast ? " · HIGH CONTRAST" : ""}
              </p>
            )}
            {xmasState.status === "error" && (
              <p className="xmas-stats" data-testid="xmas-stats">DEMO ERROR · {xmasState.message ?? "failed"}</p>
            )}
            {xmasState.status === "starting" && (
              <p className="xmas-stats" data-testid="xmas-stats">PREPARING DIORAMA…</p>
            )}
            <p className="xmas-keys">WASD move · SHIFT sprint · C crouch · RMB drag look · F pointer lock · V space flight · CLICK gift, candy, drawer, bed corner, vinyl or airlock wheel · B / SPACE burst · T shake tree · L lights · M music · N track · ESC pause · G zero-G · E wireframe · R reset · H hide HUD · U contrast</p>
            <details className="xmas-bindings" data-testid="xmas-bindings">
              <summary>ACCESSIBILITY · KEY BINDINGS &amp; CONTRAST</summary>
              <div className="xmas-bindings-row">
                <button
                  type="button"
                  data-testid="xmas-contrast-toggle"
                  aria-pressed={xmasHighContrast}
                  onClick={toggleXmasContrast}
                >
                  CONTRAST: {xmasHighContrast ? "HIGH" : "NORMAL"}
                </button>
                <button type="button" data-testid="xmas-bindings-reset" onClick={resetXmasBindings}>
                  RESET KEYS
                </button>
              </div>
              {xmasRebindAction && (
                <p className="xmas-bindings-status" data-testid="xmas-rebind-status">
                  PRESS A KEY FOR {XMAS_ACTION_LABELS[xmasRebindAction]} · ESC CANCEL
                </p>
              )}
              <div className="xmas-bindings-grid">
                {XMAS_INPUT_ACTIONS.map((action) => (
                  <button
                    key={action}
                    type="button"
                    data-testid={`xmas-bind-${action}`}
                    data-action={action}
                    data-key={xmasBindings[action]}
                    aria-pressed={xmasRebindAction === action}
                    className={xmasRebindAction === action ? "is-listening" : ""}
                    onClick={() => beginXmasRebind(xmasRebindAction === action ? null : action)}
                  >
                    <span>{XMAS_ACTION_LABELS[action]}</span>
                    <kbd>{xmasRebindAction === action ? "…" : (xmasBindings[action] ?? "").toUpperCase()}</kbd>
                  </button>
                ))}
              </div>
            </details>
          </section>
        )}
        <div
          ref={canvasHost}
          className="viewport"
          data-testid="scene-canvas"
          data-scene-ready={ready ? "true" : "false"}
          data-backend={backend ?? ""}
          data-fallback-reason={fallbackReason ?? ""}
          data-first-frame-ms={stats?.firstFrameMs ?? 0}
          data-texture-bytes={stats?.textureBytes ?? 0}
        />
        <div className="frame-corner frame-tl" />
        <div className="frame-corner frame-br" />
        {!ready && !displayError && (
          <div className="loading-cover" data-testid="loading-state">
            <span className="spinner" />
            <p>OPENING SCENE</p>
            <small>parsing deterministic gltf · preparing renderer</small>
          </div>
        )}
        {displayError && (
          <div className="error-cover" role="alert" data-testid="runtime-error">
            <p className="error-code">{displayError.code}</p>
            <h2>Scene unavailable</h2>
            <p>{displayError.message}</p>
            <button type="button" onClick={handleRetry}>RESTABLISH VIEW</button>
          </div>
        )}
        <footer className="telemetry" aria-label="Runtime telemetry">
          <span className="telemetry-label">TELEMETRY</span>
          <span>GPU <strong data-testid="stat-backend">{backend ?? "—"}</strong></span>
          <span>FPS <strong data-testid="stat-fps">{stats?.fps ?? 0}</strong></span>
          <span>FRAME <strong data-testid="stat-frame">{stats?.frameTimeMs ?? 0} ms</strong></span>
          <span>DRAW <strong data-testid="stat-draw-calls">{stats?.drawCalls ?? 0}</strong></span>
          <span>TRI <strong data-testid="stat-triangles">{formatNumber(stats?.triangles ?? 0)}</strong></span>
          <span>GEO <strong>{stats?.geometries ?? 0}</strong></span>
          <span>TEX <strong>{stats?.textures ?? 0}</strong></span>
          <span className="telemetry-spacer" />
          <span className="mono">{data?.title ?? "INTERIOR STUDY"}</span>
        </footer>
      </main>
    </div>
  );
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}
function parentOrigin(): string {
  try {
    if (document.referrer) return new URL(document.referrer).origin;
  } catch {
    // Fall back to the viewer origin when the referrer is not a valid URL.
  }
  return window.location.origin;
}
function parseViewportState(value: unknown): { bookmarks: CameraBookmark[]; section: SectionState } {
  const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const raw = Array.isArray(record.bookmarks) ? record.bookmarks : [];
  const bookmarks: CameraBookmark[] = [];
  for (const item of raw) {
    try {
      bookmarks.push(normalizeBookmark(item));
    } catch {
      // Ignore invalid sidecar entries; the rest of the state still loads.
    }
  }
  return {
    bookmarks: bookmarks.sort((left, right) => left.slot - right.slot),
    section: normalizeSection(record.section),
  };
}