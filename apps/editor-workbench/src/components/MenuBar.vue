<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useWorkbench } from "../state/injection";
import { SHORTCUT_HELP } from "../state/shortcuts";

interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

interface MenuGroup {
  id: string;
  label: string;
  items: MenuItem[];
}

const store = useWorkbench();
const openMenu = ref<string | null>(null);

const menus: MenuGroup[] = [
  {
    id: "file",
    label: "文件",
    items: [
      { id: "save", label: "保存场景", shortcut: "Ctrl+S", run: () => void store.save() },
      { id: "reload", label: "重新加载场景模型", run: () => void store.reloadScene() },
      {
        id: "create-snapshot",
        label: "创建手动快照",
        run: () => {
          void store.createSnapshot();
          store.setBottomTab("snapshots");
        },
      },
      { id: "snapshot-center", label: "打开快照中心", run: () => store.setBottomTab("snapshots") },
    ],
  },
  {
    id: "edit",
    label: "编辑",
    items: [
      { id: "undo", label: "撤销", shortcut: "Ctrl+Z", run: () => void store.undo() },
      { id: "redo", label: "重做", shortcut: "Ctrl+Y", run: () => void store.redo() },
      { id: "duplicate", label: "复制选中节点", shortcut: "Ctrl+D", run: () => void store.duplicateSelected() },
      { id: "delete", label: "删除选中节点", shortcut: "Delete", run: () => void store.deleteSelected() },
      { id: "palette", label: "命令面板", shortcut: "Ctrl+K", run: () => store.togglePalette(true) },
    ],
  },
  {
    id: "view",
    label: "视图",
    items: [
      { id: "maximize", label: "最大化 / 还原视口", shortcut: "Ctrl+Space", run: () => store.toggleMaximize() },
      { id: "tab-content", label: "底部：Content Drawer", run: () => store.setBottomTab("content") },
      { id: "tab-output", label: "底部：Output Log", run: () => store.setBottomTab("output") },
      { id: "tab-timeline", label: "底部：Timeline", run: () => store.setBottomTab("timeline") },
      { id: "tab-blender", label: "底部：Blender 作业", run: () => store.setBottomTab("blender") },
      { id: "tab-problems", label: "底部：Problems", run: () => store.setBottomTab("problems") },
      { id: "tab-snapshots", label: "底部：快照中心", run: () => store.setBottomTab("snapshots") },
      { id: "tab-audit", label: "底部：命令审计", run: () => store.setBottomTab("audit") },
    ],
  },
  {
    id: "scene",
    label: "场景",
    items: [
      { id: "play", label: "运行 / 退出运行（PIE）", shortcut: "Alt+P", run: () => store.togglePlay() },
      { id: "pause", label: "暂停 / 继续", run: () => store.togglePause() },
      { id: "focus", label: "聚焦选中对象", shortcut: "F", run: () => store.focusSelection() },
      { id: "deselect", label: "取消选择（World Settings）", run: () => void store.select(null) },
      { id: "drift-check", label: "双后端漂移检测", run: () => void store.runDriftCheck() },
      { id: "native-draft", label: "原生草稿视口（Native Draft）", run: () => void store.openNativeDraft() },
    ],
  },
  {
    id: "assets",
    label: "资产",
    items: [{ id: "open-content", label: "打开 Content Drawer", run: () => store.setBottomTab("content") }],
  },
  {
    id: "blender",
    label: "Blender",
    items: [
      {
        id: "blender-info",
        label: "Blender 受管集成（M12）",
        run: () => {
          store.setBottomTab("blender");
          store.log("info", "Blender 受管安装、BlenderNeRF 与 3DGS 配方在 M12 接入（基线 Blender 4.5 LTS）");
        },
      },
    ],
  },
  {
    id: "build",
    label: "构建",
    items: [
      { id: "reload-scene", label: "重新加载已构建模型", run: () => void store.reloadScene() },
      {
        id: "build-info",
        label: "构建由文件监听自动触发",
        run: () => {
          store.setBottomTab("output");
          store.log("info", "保存场景后宿主 watch 会自动擦除旧态并重新构建模型；构建完成后视口与大纲自动刷新");
        },
      },
    ],
  },
  {
    id: "window",
    label: "窗口",
    items: [
      { id: "maximize-window", label: "切换视口最大化", shortcut: "Ctrl+Space", run: () => store.toggleMaximize() },
      { id: "clear-log", label: "清空 Output Log", run: () => store.clearLogs() },
    ],
  },
  {
    id: "help",
    label: "帮助",
    items: [
      {
        id: "shortcuts",
        label: "快捷键速查（写入 Output Log）",
        run: () => {
          store.setBottomTab("output");
          store.log("info", "快捷键速查：");
          for (const item of SHORTCUT_HELP) store.log("info", `  ${item.keys} — ${item.action}`);
        },
      },
    ],
  },
];

function toggleMenu(id: string): void {
  openMenu.value = openMenu.value === id ? null : id;
}

function hoverMenu(id: string): void {
  if (openMenu.value !== null) openMenu.value = id;
}

function runItem(item: MenuItem): void {
  openMenu.value = null;
  item.run();
}

function onDocumentClick(): void {
  openMenu.value = null;
}

onMounted(() => document.addEventListener("click", onDocumentClick));
onBeforeUnmount(() => document.removeEventListener("click", onDocumentClick));
</script>

<template>
  <header class="menubar" data-testid="menubar">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-name">暮色传说</span>
      <span class="brand-sub">GLOAMINGLEGEND WORKBENCH</span>
    </div>
    <nav class="menu-groups" aria-label="主菜单">
      <div v-for="menu in menus" :key="menu.id" class="menu-group" @click.stop>
        <button
          type="button"
          class="menu-trigger"
          :class="{ 'is-open': openMenu === menu.id }"
          :data-testid="`menu-${menu.id}`"
          @click="toggleMenu(menu.id)"
          @mouseenter="hoverMenu(menu.id)"
        >
          {{ menu.label }}
        </button>
        <div v-if="openMenu === menu.id" class="menu-dropdown" role="menu">
          <button
            v-for="item in menu.items"
            :key="item.id"
            type="button"
            class="menu-item"
            role="menuitem"
            :data-testid="`menu-item-${item.id}`"
            @click="runItem(item)"
          >
            <span>{{ item.label }}</span>
            <span v-if="item.shortcut" class="menu-shortcut">{{ item.shortcut }}</span>
          </button>
        </div>
      </div>
    </nav>
    <div class="menubar-right">
      <span class="save-chip" :class="{ 'is-dirty': store.state.snapshot?.history.dirty }" data-testid="save-state">
        {{ store.state.snapshot?.history.dirty ? "未保存" : "已保存" }}
      </span>
      <button type="button" class="chip-button" title="命令面板 (Ctrl+K)" data-testid="open-palette" @click="store.togglePalette(true)">
        Ctrl+K 命令
      </button>
    </div>
  </header>
</template>
