<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed } from "vue";
import { useWorkbench } from "../state/injection";
import type { GizmoMode } from "../bridge/protocol";

const store = useWorkbench();
const ui = computed(() => store.state.ui);
const history = computed(() => store.state.snapshot?.history ?? null);
const hasSelection = computed(() => Boolean(store.state.snapshot?.selection));

const modes: Array<{ mode: GizmoMode; key: string; label: string }> = [
  { mode: "select", key: "Q", label: "选择" },
  { mode: "translate", key: "W", label: "移动" },
  { mode: "rotate", key: "E", label: "旋转" },
  { mode: "scale", key: "R", label: "缩放" },
];

const snapSteps = [0.125, 0.25, 0.5, 1];

function onSnapStepChange(event: Event): void {
  store.setSnapStep(Number((event.target as HTMLSelectElement).value));
}
</script>

<template>
  <div class="toolbar" data-testid="main-toolbar">
    <div class="tool-group">
      <button type="button" class="tool-button" data-testid="tool-save" title="保存 (Ctrl+S)" @click="void store.save()">
        保存<span v-if="history?.dirty" class="dirty-dot" aria-label="有未保存修改"></span>
      </button>
      <button type="button" class="tool-button" data-testid="tool-undo" :disabled="!history?.canUndo" title="撤销 (Ctrl+Z)" @click="void store.undo()">
        撤销
      </button>
      <button type="button" class="tool-button" data-testid="tool-redo" :disabled="!history?.canRedo" title="重做 (Ctrl+Y)" @click="void store.redo()">
        重做
      </button>
    </div>
    <span class="tool-divider" aria-hidden="true"></span>
    <div class="tool-group" role="group" aria-label="变换工具">
      <button
        v-for="item in modes"
        :key="item.mode"
        type="button"
        class="tool-button mode-button"
        :class="{ 'is-active': ui.gizmoMode === item.mode }"
        :data-testid="`tool-mode-${item.mode}`"
        :title="`${item.label} (${item.key})`"
        @click="store.setGizmoMode(item.mode)"
      >
        <span class="key-cap">{{ item.key }}</span>{{ item.label }}
      </button>
    </div>
    <div class="tool-group">
      <button
        type="button"
        class="tool-button"
        data-testid="tool-space"
        title="切换坐标系"
        @click="store.setGizmoSpace(ui.gizmoSpace === 'world' ? 'local' : 'world')"
      >
        {{ ui.gizmoSpace === "world" ? "世界" : "本地" }}
      </button>
      <button
        type="button"
        class="tool-button"
        :class="{ 'is-active': ui.snapEnabled }"
        data-testid="tool-snap"
        title="吸附开关"
        @click="store.toggleSnap()"
      >
        吸附
      </button>
      <select class="tool-select" :value="ui.snapStep" aria-label="吸附步长" data-testid="tool-snap-step" @change="onSnapStepChange">
        <option v-for="step in snapSteps" :key="step" :value="step">{{ step }}</option>
      </select>
    </div>
    <span class="tool-divider" aria-hidden="true"></span>
    <div class="tool-group" role="group" aria-label="运行">
      <button
        type="button"
        class="tool-button play-button"
        :class="{ 'is-active': ui.playMode }"
        data-testid="tool-play"
        title="运行 / 退出运行 (Alt+P)"
        @click="store.togglePlay()"
      >
        {{ ui.playMode ? "运行中" : "运行" }}
      </button>
      <button
        type="button"
        class="tool-button"
        :class="{ 'is-active': ui.physicsPreview }"
        data-testid="tool-physics-preview"
        title="运行场景物理预览（读取场景 physics 元数据）"
        @click="store.togglePhysicsPreview()"
      >
        {{ ui.physicsPreview ? "物理预览中" : "物理预览" }}
      </button>
      <button type="button" class="tool-button" data-testid="tool-pause" :disabled="!ui.playMode" title="暂停 / 继续" @click="store.togglePause()">
        {{ ui.playPaused ? "继续" : "暂停" }}
      </button>
      <button type="button" class="tool-button" data-testid="tool-stop" :disabled="!ui.playMode" title="停止运行 (Esc)" @click="store.exitPlay()">
        停止
      </button>
    </div>
    <span class="toolbar-spacer"></span>
    <div class="tool-group">
      <button
        type="button"
        class="tool-button"
        data-testid="tool-native-draft"
        title="原生草稿视口（Silk.NET）"
        @click="void store.openNativeDraft()"
      >
        原生草稿
      </button>
      <button
        type="button"
        class="tool-button"
        data-testid="tool-drift-check"
        :disabled="ui.driftRunning"
        title="双后端漂移检测（WebView2 保真 vs Silk.NET）"
        @click="void store.runDriftCheck()"
      >
        {{ ui.driftRunning ? "漂移检测中" : "漂移检测" }}
      </button>
      <button type="button" class="tool-button" data-testid="tool-focus" :disabled="!hasSelection" title="聚焦选中 (F)" @click="store.focusSelection()">
        聚焦
      </button>
      <button
        type="button"
        class="tool-button"
        :class="{ 'is-active': ui.viewportMaximized }"
        data-testid="tool-maximize"
        title="最大化视口 (Ctrl+Space)"
        @click="store.toggleMaximize()"
      >
        {{ ui.viewportMaximized ? "还原视口" : "最大化" }}
      </button>
    </div>
  </div>
</template>
