<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useWorkbench } from "../state/injection";

interface PaletteCommand {
  id: string;
  title: string;
  group: string;
  hint?: string;
  run: () => void;
}

const store = useWorkbench();
const query = ref("");
const activeIndex = ref(0);
const input = ref<HTMLInputElement | null>(null);

const commands = computed<PaletteCommand[]>(() => [
  { id: "save", title: "保存场景", group: "文件", hint: "Ctrl+S", run: () => void store.save() },
  { id: "reload", title: "重新加载场景模型", group: "文件", run: () => void store.reloadScene() },
  {
    id: "create-snapshot",
    title: "创建手动快照",
    group: "文件",
    run: () => {
      void store.createSnapshot();
      store.setBottomTab("snapshots");
    },
  },
  { id: "tab-snapshots", title: "底部：快照中心", group: "视图", run: () => store.setBottomTab("snapshots") },
  { id: "tab-audit", title: "底部：命令审计", group: "视图", run: () => store.setBottomTab("audit") },
  { id: "undo", title: "撤销", group: "编辑", hint: "Ctrl+Z", run: () => void store.undo() },
  { id: "redo", title: "重做", group: "编辑", hint: "Ctrl+Y", run: () => void store.redo() },
  { id: "duplicate", title: "复制选中节点", group: "编辑", hint: "Ctrl+D", run: () => void store.duplicateSelected() },
  { id: "delete", title: "删除选中节点", group: "编辑", hint: "Delete", run: () => void store.deleteSelected() },
  { id: "tool-select", title: "选择工具", group: "工具", hint: "Q", run: () => store.setGizmoMode("select") },
  { id: "tool-move", title: "移动工具", group: "工具", hint: "W", run: () => store.setGizmoMode("translate") },
  { id: "tool-rotate", title: "旋转工具", group: "工具", hint: "E", run: () => store.setGizmoMode("rotate") },
  { id: "tool-scale", title: "缩放工具", group: "工具", hint: "R", run: () => store.setGizmoMode("scale") },
  { id: "snap", title: "切换吸附", group: "工具", run: () => store.toggleSnap() },
  { id: "focus", title: "聚焦选中对象", group: "场景", hint: "F", run: () => store.focusSelection() },
  { id: "drift-check", title: "双后端漂移检测", group: "场景", run: () => void store.runDriftCheck() },
  { id: "native-draft", title: "原生草稿视口（Native Draft）", group: "场景", run: () => void store.openNativeDraft() },
  { id: "play", title: "运行 / 退出运行（PIE）", group: "场景", hint: "Alt+P", run: () => store.togglePlay() },
  { id: "deselect", title: "取消选择（World Settings）", group: "场景", run: () => void store.select(null) },
  { id: "place-box", title: "放置立方体", group: "放置", run: () => void store.addPrimitive("box") },
  { id: "place-sphere", title: "放置球体", group: "放置", run: () => void store.addPrimitive("sphere") },
  { id: "place-point-light", title: "放置点光", group: "放置", run: () => void store.addPrimitive("point-light") },
  { id: "place-camera", title: "放置透视相机", group: "放置", run: () => void store.addPrimitive("perspective-camera") },
  { id: "maximize", title: "最大化 / 还原视口", group: "视图", hint: "Ctrl+Space", run: () => store.toggleMaximize() },
  { id: "tab-content", title: "底部：Content Drawer", group: "视图", run: () => store.setBottomTab("content") },
  { id: "tab-output", title: "底部：Output Log", group: "视图", run: () => store.setBottomTab("output") },
  { id: "tab-timeline", title: "底部：Timeline", group: "视图", run: () => store.setBottomTab("timeline") },
  { id: "tab-blender", title: "底部：Blender 作业", group: "视图", run: () => store.setBottomTab("blender") },
  { id: "tab-problems", title: "底部：Problems", group: "视图", run: () => store.setBottomTab("problems") },
]);

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (needle.length === 0) return commands.value;
  return commands.value.filter(
    (command) =>
      command.title.toLowerCase().includes(needle) ||
      command.group.toLowerCase().includes(needle) ||
      command.id.toLowerCase().includes(needle),
  );
});

watch(query, () => {
  activeIndex.value = 0;
});

watch(
  () => store.state.ui.paletteOpen,
  (open) => {
    if (open) {
      query.value = "";
      activeIndex.value = 0;
      void nextTick(() => input.value?.focus());
    }
  },
);

function move(delta: number): void {
  const count = filtered.value.length;
  if (count === 0) return;
  activeIndex.value = (activeIndex.value + delta + count) % count;
}

function runActive(): void {
  const command = filtered.value[Math.min(activeIndex.value, filtered.value.length - 1)];
  if (!command) return;
  store.togglePalette(false);
  command.run();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    move(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    move(-1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    runActive();
  } else if (event.key === "Escape") {
    event.preventDefault();
    store.togglePalette(false);
  }
}

onMounted(() => {
  void nextTick(() => input.value?.focus());
});
</script>

<template>
  <div class="palette-backdrop" data-testid="command-palette" @click.self="store.togglePalette(false)">
    <div class="palette" role="dialog" aria-label="命令面板">
      <input
        ref="input"
        v-model="query"
        type="text"
        class="palette-input"
        placeholder="输入命令名称…"
        aria-label="搜索命令"
        data-testid="palette-input"
        @keydown="onKeydown"
      />
      <ul class="palette-list">
        <li v-for="(command, index) in filtered" :key="command.id">
          <button
            type="button"
            class="palette-item"
            :class="{ 'is-active': index === activeIndex }"
            :data-testid="`palette-item-${command.id}`"
            @mouseenter="activeIndex = index"
            @click="runActive"
          >
            <span class="palette-group">{{ command.group }}</span>
            <span class="palette-title">{{ command.title }}</span>
            <span v-if="command.hint" class="palette-hint">{{ command.hint }}</span>
          </button>
        </li>
        <li v-if="filtered.length === 0" class="panel-empty">没有匹配的命令</li>
      </ul>
    </div>
  </div>
</template>
