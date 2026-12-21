<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed } from "vue";
import { useWorkbench } from "../state/injection";

const store = useWorkbench();
const ui = computed(() => store.state.ui);
const snapshot = computed(() => store.state.snapshot);
const stats = computed(() => ui.value.viewerStats);
const history = computed(() => snapshot.value?.history ?? null);

const backendLabel = computed(() => {
  const backend = ui.value.backend ?? stats.value?.backend ?? null;
  if (!backend) return ui.value.demo ? "DEMO" : "—";
  return backend === "webgpu" ? "WebGPU" : backend === "webgl2" ? "WebGL2" : backend;
});

const hostLabel = computed(() => {
  if (!ui.value.connected) return "未连接";
  return ui.value.demo ? "演示宿主" : store.state.hello?.host ?? "宿主";
});

const trisLabel = computed(() => {
  const count = stats.value?.triangles ?? 0;
  return new Intl.NumberFormat("en-US").format(count);
});

const textureLabel = computed(() => {
  const bytes = stats.value?.textureBytes ?? 0;
  if (bytes <= 0) return "0 MiB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
});

const dirty = computed(() => history.value?.dirty === true);
</script>

<template>
  <footer class="statusbar" data-testid="status-bar">
    <div class="status-left">
      <span class="status-item" data-testid="status-backend">backend <strong>{{ backendLabel }}</strong></span>
      <span class="status-item">FPS <strong data-testid="status-fps">{{ stats ? Math.round(stats.fps) : "—" }}</strong></span>
      <span class="status-item">draw calls <strong data-testid="status-draws">{{ stats?.drawCalls ?? "—" }}</strong></span>
      <span class="status-item">tris <strong>{{ stats ? trisLabel : "—" }}</strong></span>
      <span class="status-item">显存 <strong>{{ stats ? textureLabel : "—" }}</strong></span>
      <span class="status-item status-host" data-testid="status-host">宿主 <strong>{{ hostLabel }}</strong></span>
    </div>
    <div class="status-right">
      <span class="status-item">{{ snapshot?.scene.name ?? "未加载场景" }}</span>
      <span class="status-item" :class="{ 'is-dirty': dirty }" data-testid="status-dirty">{{ dirty ? "● 未保存" : "已保存" }}</span>
      <span class="status-item">撤销 {{ history?.undoCount ?? 0 }} / 重做 {{ history?.redoCount ?? 0 }}</span>
      <span class="status-item">协议 v{{ store.state.hello?.protocolVersion ?? 1 }}</span>
      <span class="status-item status-version">GloamingLegend 0.5.0</span>
    </div>
  </footer>
</template>
