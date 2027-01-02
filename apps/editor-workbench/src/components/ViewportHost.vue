<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { isViewerMessage } from "../bridge/protocol";
import { useWorkbench } from "../state/injection";

const ASPECT_OPTIONS = [
  { value: "auto", label: "AUTO" },
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "2.39:1", label: "2.39:1" },
] as const;
type AspectOption = (typeof ASPECT_OPTIONS)[number]["value"];

const store = useWorkbench();
const frame = ref<HTMLIFrameElement | null>(null);
const aspect = ref<AspectOption>("auto");
function setAspect(next: AspectOption): void {
  aspect.value = next;
  frame.value?.contentWindow?.postMessage({ source: "gloaming-workbench", command: "set-aspect", aspect: next }, "*");
}
const demo = computed(() => store.state.ui.demo);
const ui = computed(() => store.state.ui);
const viewerUrl = new URLSearchParams(window.location.search).get("viewer") ?? "../interior-viewer/index.html?embed=1";
const sceneName = computed(() => store.state.snapshot?.scene.name ?? "未加载场景");
const selectionName = computed(() => store.state.snapshot?.selection?.name ?? null);
const modeLabel = computed(
  () => ({ select: "选择", translate: "移动", rotate: "旋转", scale: "缩放" })[ui.value.gizmoMode],
);
const spaceLabel = computed(() => (ui.value.gizmoSpace === "world" ? "世界" : "本地"));

function onWindowMessage(event: MessageEvent): void {
  if (!frame.value || event.source !== frame.value.contentWindow) return;
  if (!isViewerMessage(event.data)) return;
  store.handleViewerMessage(event.data);
}

onMounted(() => {
  window.addEventListener("message", onWindowMessage);
  store.registerViewer((command) => {
    frame.value?.contentWindow?.postMessage(command, "*");
  });
});

onBeforeUnmount(() => {
  window.removeEventListener("message", onWindowMessage);
  store.unregisterViewer();
});
</script>

<template>
  <section class="viewport-panel" data-testid="viewport-host">
    <header class="viewport-tabbar">
      <div class="viewport-tab is-active">
        <span class="tab-dot" aria-hidden="true"></span>
        视口 · Viewport
        <span class="viewport-scene">{{ sceneName }}</span>
      </div>
      <div class="viewport-tab-meta">
        <div class="viewport-aspect" role="group" aria-label="画幅取景" data-testid="viewport-aspect">
          <button
            v-for="option in ASPECT_OPTIONS"
            :key="option.value"
            type="button"
            class="aspect-chip"
            :class="{ 'is-active': aspect === option.value }"
            :aria-pressed="aspect === option.value"
            :data-testid="`workbench-aspect-${option.value}`"
            @click="setAspect(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
        <span class="meta-chip" data-testid="viewport-backend">{{ ui.backend ?? (demo ? "DEMO" : "待连接") }}</span>
        <span v-if="ui.playMode" class="meta-chip is-play" data-testid="viewport-play-state">{{ ui.playPaused ? "已暂停" : "运行中" }}</span>
        <span v-if="ui.physicsPreview" class="meta-chip is-play" data-testid="viewport-physics-preview">物理预览</span>
        <span
          v-if="ui.driftResult"
          class="meta-chip"
          :class="{ 'is-play': ui.driftResult.warning || ui.driftResult.error }"
          :title="ui.driftResult.reportPath"
          data-testid="viewport-drift"
        >
          {{ ui.driftResult.error ? "DRIFT FAILED" : `DRIFT ${ui.driftResult.meanDiffPercent.toFixed(2)}%` }}
        </span>
      </div>
    </header>
    <div class="viewport-stage">
      <div v-if="demo" class="viewport-demo" data-testid="viewport-demo">
        <div class="demo-grid" aria-hidden="true"></div>
        <div class="demo-room" aria-hidden="true">
          <div class="demo-box demo-table"><span>table · box 1.6 × 0.75 × 0.9</span></div>
          <div class="demo-box demo-wall"><span>wall-back · box</span></div>
          <div class="demo-light"><span>lamp · point</span></div>
        </div>
        <p class="demo-note">DEMO VIEWPORT · 宿主接入后由 interior-viewer 提供 WebGPU / WebGL2 保真视口</p>
      </div>
      <iframe v-else ref="frame" :key="ui.viewerReloadKey" class="viewport-frame" :src="viewerUrl" title="保真视口"></iframe>
      <div class="viewport-hud hud-tl">
        <span class="hud-strong">{{ modeLabel }}</span>
        <span>{{ spaceLabel }}坐标</span>
        <span v-if="ui.snapEnabled">吸附 {{ ui.snapStep }}</span>
      </div>
      <div class="viewport-hud hud-bl">
        Alt+左键 环绕 · F 聚焦选中 · 右键环视（运行态）<span v-if="selectionName"> · 选中 {{ selectionName }}</span>
      </div>
      <div v-if="ui.viewerError" class="viewport-error" role="alert">{{ ui.viewerError }}</div>
      <div v-if="!demo && !ui.viewerReady && !ui.viewerError" class="viewport-connecting" data-testid="viewport-connecting">
        正在连接保真视口…
        <small>interior-viewer · embed=1</small>
      </div>
    </div>
  </section>
</template>
