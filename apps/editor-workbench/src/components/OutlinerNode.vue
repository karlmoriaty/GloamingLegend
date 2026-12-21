<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, ref } from "vue";
import type { WorkbenchTreeNode } from "../bridge/protocol";
import { useWorkbench } from "../state/injection";
import { kindGlyph } from "../state/outliner";

const props = defineProps<{
  node: WorkbenchTreeNode;
  depth: number;
  forceExpand?: boolean;
}>();

const store = useWorkbench();
const expanded = ref(true);
const selected = computed(() => store.state.snapshot?.selection?.nodeId === props.node.id);
const hidden = computed(() => store.isHidden(props.node.id));
const locked = computed(() => store.isLocked(props.node.id));
const showChildren = computed(() => props.node.children.length > 0 && (expanded.value || props.forceExpand === true));
const glyph = computed(() => kindGlyph(props.node.kind));
</script>

<template>
  <div class="outliner-branch">
    <div
      class="outliner-row"
      :class="{ 'is-selected': selected, 'is-hidden': hidden, 'is-locked': locked }"
      :style="{ paddingLeft: `${10 + depth * 14}px` }"
      :data-testid="`outliner-node-${node.id}`"
      @click="void store.select(node.id)"
    >
      <button
        v-if="node.children.length > 0"
        type="button"
        class="outliner-caret"
        :aria-label="expanded ? '折叠' : '展开'"
        @click.stop="expanded = !expanded"
      >
        {{ expanded || forceExpand ? "▾" : "▸" }}
      </button>
      <span v-else class="outliner-caret is-leaf" aria-hidden="true">·</span>
      <span class="kind-badge" :data-kind="node.kind">{{ glyph }}</span>
      <span class="outliner-name" :title="node.id">{{ node.name }}</span>
      <span v-if="node.opaque" class="opaque-tag">代码生成</span>
      <span class="outliner-actions">
        <button
          type="button"
          class="mini-button"
          :class="{ 'is-on': hidden }"
          :title="hidden ? '显示节点' : '隐藏节点'"
          :data-testid="`outliner-visibility-${node.id}`"
          @click.stop="store.toggleVisibility(node.id)"
        >
          {{ hidden ? "隐" : "显" }}
        </button>
        <button
          type="button"
          class="mini-button"
          :class="{ 'is-on': locked }"
          :title="locked ? '解锁节点' : '锁定节点'"
          :data-testid="`outliner-lock-${node.id}`"
          @click.stop="store.toggleLock(node.id)"
        >
          {{ locked ? "锁" : "开" }}
        </button>
      </span>
    </div>
    <div v-if="showChildren" class="outliner-children">
      <OutlinerNode v-for="child in node.children" :key="child.id" :node="child" :depth="depth + 1" :force-expand="forceExpand" />
    </div>
  </div>
</template>
