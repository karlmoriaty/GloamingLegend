<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, ref } from "vue";
import type { AnimationClipDto, AnimationKeyframeDto } from "../bridge/protocol";
import type { BottomTabId } from "../state/workbench";
import { useWorkbench } from "../state/injection";

const store = useWorkbench();
const ui = computed(() => store.state.ui);
const snapshot = computed(() => store.state.snapshot);
const logs = computed(() => ui.value.logs);
const animations = computed(() => snapshot.value?.animations ?? []);

const selectedKeyframe = ref<{ clipId: string; trackIndex: number; keyframeIndex: number; duration: number } | null>(null);
const keyframeTime = ref(0);
const rangeClipId = ref<string | null>(null);
const rangeStart = ref(0);
const rangeEnd = ref(0);

function selectKeyframe(clip: AnimationClipDto, trackIndex: number, keyframeIndex: number, keyframe: AnimationKeyframeDto): void {
  selectedKeyframe.value = { clipId: clip.id, trackIndex, keyframeIndex, duration: clip.duration };
  keyframeTime.value = Math.round(keyframe.time * 1000) / 1000;
  rangeClipId.value = null;
}

async function applyKeyframeTime(): Promise<void> {
  const target = selectedKeyframe.value;
  if (!target) return;
  const ok = await store.execute(
    "moveAnimationKeyframe",
    {
      clipId: target.clipId,
      trackIndex: target.trackIndex,
      keyframeIndex: target.keyframeIndex,
      newTime: Number(keyframeTime.value),
    },
    `移动关键帧 ${target.clipId}[${target.trackIndex}:${target.keyframeIndex}]`,
  );
  if (ok) selectedKeyframe.value = null;
}

function openClipRange(clip: AnimationClipDto): void {
  rangeClipId.value = clip.id;
  rangeStart.value = 0;
  rangeEnd.value = clip.duration;
  selectedKeyframe.value = null;
}

async function applyClipRange(): Promise<void> {
  const clipId = rangeClipId.value;
  if (!clipId) return;
  const ok = await store.execute(
    "setAnimationClipRange",
    { clipId, start: Number(rangeStart.value), end: Number(rangeEnd.value) },
    `裁剪动画 ${clipId}`,
  );
  if (ok) rangeClipId.value = null;
}

interface ProblemRow {
  key: string;
  level: string;
  time: string;
  label: string;
  text: string;
}

const problems = computed<ProblemRow[]>(() => [
  ...(snapshot.value?.problems ?? []).map((item, index) => ({
    key: `diag-${index}`,
    level: item.severity === "warning" ? "warn" : "error",
    time: "scene",
    label: item.code,
    text: `${item.path ? `${item.path} · ` : ""}${item.message}`,
  })),
  ...logs.value
    .filter((entry) => entry.level !== "info")
    .map((entry) => ({
      key: `log-${entry.id}`,
      level: entry.level,
      time: entry.time,
      label: entry.level.toUpperCase(),
      text: entry.text,
    })),
]);

function keyframeLeft(time: number, duration: number): string {
  if (!(duration > 0)) return "0%";
  const percent = Math.min(100, Math.max(0, (time / duration) * 100));
  return `${percent}%`;
}

function timestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

function shortHash(value: string): string {
  return value.length > 12 ? value.slice(0, 12) : value;
}

const tabs: Array<{ id: BottomTabId; label: string }> = [
  { id: "content", label: "Content Drawer" },
  { id: "output", label: "Output Log" },
  { id: "timeline", label: "Timeline" },
  { id: "blender", label: "Blender 作业" },
  { id: "problems", label: "Problems" },
  { id: "snapshots", label: "快照" },
  { id: "audit", label: "命令审计" },
];

const blenderRecipes = [
  { id: "pbr-bake", title: "pbr-bake", note: "升级 M7-C：全套 PBR 贴图烘焙（2K）", state: "M12" },
  { id: "hdri-export", title: "hdri-export", note: "从 Blender 场景导出 equirect HDRI", state: "M12" },
  { id: "nerf-capture", title: "nerf-capture", note: "无头调用 BlenderNeRF 产出数据集", state: "M12" },
  { id: "splat-import", title: "splat-import", note: ".spz / .ply 3DGS 转为资产库资产", state: "M12" },
  { id: "collision", title: "collision / polycount", note: "已有（M7-E），复用", state: "已有" },
];

function swatch(color: number[]): Record<string, string> {
  const [r = 1, g = 1, b = 1, a = 1] = color;
  return { background: `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})` };
}

function tabBadge(id: BottomTabId): number | null {
  if (id === "output") return logs.value.length > 0 ? logs.value.length : null;
  if (id === "problems") return problems.value.length > 0 ? problems.value.length : null;
  if (id === "content") return snapshot.value?.materials.length ?? null;
  if (id === "snapshots") return ui.value.snapshots.length > 0 ? ui.value.snapshots.length : null;
  if (id === "audit") return ui.value.auditEntries.length > 0 ? ui.value.auditEntries.length : null;
  return null;
}
</script>

<template>
  <section class="bottom-panel" data-testid="bottom-panel">
    <header class="bottom-tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="bottom-tab"
        :class="{ 'is-active': ui.bottomTab === tab.id }"
        :aria-selected="ui.bottomTab === tab.id"
        :data-testid="`tab-${tab.id}`"
        @click="store.setBottomTab(tab.id)"
      >
        {{ tab.label }}
        <span v-if="tabBadge(tab.id) !== null" class="tab-badge">{{ tabBadge(tab.id) }}</span>
      </button>
    </header>

    <div class="bottom-content" data-testid="bottom-content">
      <div v-if="ui.bottomTab === 'content'" class="content-drawer" data-testid="content-drawer">
        <div class="drawer-scene">
          <span class="drawer-kicker">SCENE</span>
          <strong>{{ snapshot?.scene.name ?? "未加载" }}</strong>
          <span class="mono">{{ snapshot?.scene.id }} · schema v{{ snapshot?.scene.schemaVersion }} · 节点 {{ snapshot?.nodeCount ?? 0 }}</span>
        </div>
        <div class="drawer-materials">
          <article v-for="material in snapshot?.materials ?? []" :key="material.id" class="material-card">
            <span class="material-swatch" :style="swatch(material.baseColor)"></span>
            <div class="material-meta">
              <strong>{{ material.name }}</strong>
              <span class="mono">{{ material.id }}</span>
              <span class="mono">M {{ material.metallic.toFixed(2) }} · R {{ material.roughness.toFixed(2) }}</span>
            </div>
          </article>
          <p v-if="!snapshot || snapshot.materials.length === 0" class="panel-empty">当前场景没有材质资产</p>
        </div>
      </div>

      <div v-else-if="ui.bottomTab === 'output'" class="output-log" data-testid="output-log">
        <div class="log-toolbar">
          <span class="mono">{{ logs.length }} 条日志</span>
          <button type="button" class="mini-button" data-testid="clear-log" @click="store.clearLogs()">清空</button>
        </div>
        <ol class="log-list">
          <li v-for="entry in logs" :key="entry.id" class="log-line" :class="`is-${entry.level}`">
            <span class="log-time">{{ entry.time }}</span>
            <span class="log-level">{{ entry.level.toUpperCase() }}</span>
            <span class="log-text">{{ entry.text }}</span>
          </li>
          <li v-if="logs.length === 0" class="panel-empty">暂无日志</li>
        </ol>
      </div>

      <div v-else-if="ui.bottomTab === 'timeline'" class="timeline-view" data-testid="timeline-view">
        <template v-if="animations.length > 0">
          <section v-for="clip in animations" :key="clip.id" class="timeline-clip" :data-testid="`timeline-clip-${clip.id}`">
            <header class="timeline-clip-head">
              <strong>{{ clip.name }}</strong>
              <span class="mono">{{ clip.id }} · {{ clip.duration.toFixed(2) }}s · {{ clip.tracks.length }} 轨 · {{ clip.tracks.reduce((total, track) => total + track.keyframes.length, 0) }} 关键帧</span>
              <button type="button" class="mini-button" :data-testid="`clip-range-${clip.id}`" @click="openClipRange(clip)">裁剪范围</button>
            </header>
            <div v-if="rangeClipId === clip.id" class="timeline-editor" data-testid="clip-range-editor">
              <span class="mono">裁剪 {{ clip.id }}：</span>
              <label>起点(s) <input v-model.number="rangeStart" type="number" class="num-input" data-testid="clip-range-start" min="0" :max="clip.duration" step="0.1" /></label>
              <label>终点(s) <input v-model.number="rangeEnd" type="number" class="num-input" data-testid="clip-range-end" min="0" :max="clip.duration" step="0.1" /></label>
              <button type="button" class="mini-button is-primary" data-testid="clip-range-apply" @click="applyClipRange()">应用裁剪</button>
            </div>
            <div class="timeline-ruler" aria-hidden="true">
              <span>0.0s</span>
              <span>{{ (clip.duration / 2).toFixed(1) }}s</span>
              <span>{{ clip.duration.toFixed(1) }}s</span>
            </div>
            <div v-for="(track, trackIndex) in clip.tracks" :key="`${clip.id}-${trackIndex}`" class="timeline-track">
              <span class="timeline-track-name">{{ track.nodeId }} · {{ track.property }}</span>
              <div class="timeline-lane">
                <button
                  v-for="(keyframe, keyframeIndex) in track.keyframes"
                  :key="keyframeIndex"
                  type="button"
                  class="timeline-key"
                  :class="{
                    'is-selected':
                      selectedKeyframe?.clipId === clip.id &&
                      selectedKeyframe.trackIndex === trackIndex &&
                      selectedKeyframe.keyframeIndex === keyframeIndex,
                  }"
                  :data-testid="`timeline-key-${clip.id}-${trackIndex}-${keyframeIndex}`"
                  :style="{ left: keyframeLeft(keyframe.time, clip.duration) }"
                  :title="`${keyframe.time}s · [${keyframe.value.join(', ')}]`"
                  @click="selectKeyframe(clip, trackIndex, keyframeIndex, keyframe)"
                ></button>
              </div>
            </div>
          </section>
          <div v-if="selectedKeyframe" class="timeline-editor" data-testid="keyframe-editor">
            <span class="mono">
              {{ selectedKeyframe.clipId }} · 轨 {{ selectedKeyframe.trackIndex }} · 关键帧 {{ selectedKeyframe.keyframeIndex }}
            </span>
            <label>
              时间(s)
              <input
                v-model.number="keyframeTime"
                type="number"
                class="num-input"
                data-testid="keyframe-time"
                min="0"
                :max="selectedKeyframe.duration"
                step="0.1"
              />
            </label>
            <button type="button" class="mini-button is-primary" data-testid="keyframe-apply" @click="applyKeyframeTime()">应用时间</button>
          </div>
        </template>
        <p v-else class="panel-empty" data-testid="timeline-empty">当前场景没有动画片段（SceneDocument.Animations 为空）。</p>
      </div>

      <div v-else-if="ui.bottomTab === 'blender'" class="blender-view" data-testid="blender-view">
        <div class="blender-head">
          <strong>Blender 基线 4.5 LTS</strong>
          <span class="mono">受管安装 · .blender-profile 隔离 · BlenderNeRF / 3DGS 在 M12 接入</span>
        </div>
        <ul class="recipe-list">
          <li v-for="recipe in blenderRecipes" :key="recipe.id">
            <span class="recipe-state" :class="{ 'is-ready': recipe.state === '已有' }">{{ recipe.state }}</span>
            <strong>{{ recipe.title }}</strong>
            <span class="recipe-note">{{ recipe.note }}</span>
          </li>
        </ul>
      </div>

      <div v-else-if="ui.bottomTab === 'problems'" class="problems-view" data-testid="problems-view">
        <ol class="log-list">
          <li v-for="entry in problems" :key="entry.key" class="log-line" :class="`is-${entry.level}`">
            <span class="log-time">{{ entry.time }}</span>
            <span class="log-level">{{ entry.label }}</span>
            <span class="log-text">{{ entry.text }}</span>
          </li>
          <li v-if="problems.length === 0" class="panel-empty">没有发现问题</li>
        </ol>
      </div>

      <div v-else-if="ui.bottomTab === 'snapshots'" class="snapshot-view" data-testid="snapshot-view">
        <div class="log-toolbar">
          <span class="mono">{{ ui.snapshots.length }} 个快照 · 宿主快照中心（.gloaming/snapshots）</span>
          <span class="toolbar-spacer"></span>
          <button type="button" class="mini-button" data-testid="snapshot-refresh" @click="store.loadSnapshots()">刷新</button>
          <button type="button" class="mini-button is-primary" data-testid="snapshot-create" @click="store.createSnapshot()">创建手动快照</button>
        </div>
        <ol class="snapshot-list">
          <li v-for="item in ui.snapshots" :key="item.id" class="snapshot-row" :data-testid="`snapshot-row-${item.id}`">
            <div class="snapshot-meta">
              <strong class="mono">{{ item.id }}</strong>
              <span class="mono">{{ item.reason }} · {{ timestamp(item.createdAt) }} · {{ item.files.length }} 文件 · {{ item.totalBytes }} bytes</span>
            </div>
            <button
              type="button"
              class="mini-button"
              :data-testid="`snapshot-restore-${item.id}`"
              @click="store.restoreSnapshot(item.id)"
            >
              恢复
            </button>
          </li>
          <li v-if="ui.snapshots.length === 0" class="panel-empty" data-testid="snapshot-empty">
            暂无快照（点击“创建手动快照”保存当前场景文件）
          </li>
        </ol>
      </div>

      <div v-else class="audit-view" data-testid="audit-view">
        <div class="log-toolbar">
          <span class="mono">{{ ui.auditEntries.length }} 条命令审计（最新在前）</span>
          <span class="toolbar-spacer"></span>
          <button type="button" class="mini-button" data-testid="audit-refresh" @click="store.loadAudit()">刷新</button>
        </div>
        <ol class="log-list">
          <li v-for="entry in ui.auditEntries" :key="entry.sequence" class="log-line is-info" :data-testid="`audit-row-${entry.sequence}`">
            <span class="log-time">#{{ entry.sequence }}</span>
            <span class="log-level">{{ entry.commandId }}</span>
            <span class="log-text">{{ entry.title }} · {{ shortHash(entry.afterHash) }}</span>
          </li>
          <li v-if="ui.auditEntries.length === 0" class="panel-empty" data-testid="audit-empty">暂无命令审计记录</li>
        </ol>
      </div>
    </div>
  </section>
</template>
