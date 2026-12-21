<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, ref } from "vue";
import { useWorkbench } from "../state/injection";
import { countTree, filterTree } from "../state/outliner";
import OutlinerNode from "./OutlinerNode.vue";

const store = useWorkbench();
const search = ref("");
const tree = computed(() => store.state.snapshot?.tree ?? []);
const visibleTree = computed(() => filterTree(tree.value, search.value));
const visibleCount = computed(() => countTree(visibleTree.value));
const totalCount = computed(() => countTree(tree.value));
const materialCount = computed(() => store.state.snapshot?.materials.length ?? 0);
const filtering = computed(() => search.value.trim().length > 0);
</script>

<template>
  <section class="panel outliner" data-testid="world-outliner">
    <header class="panel-header">
      <span class="panel-title">WORLD OUTLINER</span>
      <span class="panel-subtitle">场景大纲</span>
      <span class="panel-count" data-testid="outliner-count">{{ visibleCount }}/{{ totalCount }}</span>
    </header>
    <div class="outliner-search">
      <input v-model="search" type="search" placeholder="搜索节点名称或 id…" aria-label="搜索节点" data-testid="outliner-search" />
    </div>
    <div class="outliner-tree" role="tree" aria-label="场景节点">
      <OutlinerNode
        v-for="node in visibleTree"
        :key="node.id"
        :node="node"
        :depth="0"
        :force-expand="filtering"
      />
      <p v-if="visibleTree.length === 0" class="panel-empty" data-testid="outliner-empty">
        {{ tree.length === 0 ? "场景暂无节点" : "没有匹配的节点" }}
      </p>
    </div>
    <footer class="panel-footer">
      <span>节点 {{ totalCount }}</span>
      <span>材质 {{ materialCount }}</span>
    </footer>
  </section>
</template>
