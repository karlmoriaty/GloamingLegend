<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { onBeforeUnmount, onMounted, provide } from "vue";
import BottomPanel from "./components/BottomPanel.vue";
import CommandPalette from "./components/CommandPalette.vue";
import DetailsPanel from "./components/DetailsPanel.vue";
import MainToolbar from "./components/MainToolbar.vue";
import MenuBar from "./components/MenuBar.vue";
import PlaceActors from "./components/PlaceActors.vue";
import StatusBar from "./components/StatusBar.vue";
import ViewportHost from "./components/ViewportHost.vue";
import WorldOutliner from "./components/WorldOutliner.vue";
import { WORKBENCH_STORE } from "./state/injection";
import { resolveShortcut } from "./state/shortcuts";
import { createWorkbenchStore, type WorkbenchStore } from "./state/workbench";

const props = defineProps<{ store?: WorkbenchStore }>();
const store = props.store ?? createWorkbenchStore();
provide(WORKBENCH_STORE, store);

function onKeydown(event: KeyboardEvent): void {
  if (store.state.ui.paletteOpen) return;
  const action = resolveShortcut(event);
  if (!action) return;
  if (action.startsWith("edit.") || action === "palette.toggle" || action === "viewport.maximize" || action === "play.exit") {
    event.preventDefault();
  }
  store.runShortcut(action);
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  if (store.state.hello === null && !store.state.ui.connected) void store.connect();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  store.dispose();
});
</script>

<template>
  <div class="workbench" :class="{ 'is-viewport-max': store.state.ui.viewportMaximized }" data-testid="workbench">
    <MenuBar />
    <MainToolbar />
    <div v-if="store.state.ui.banner" class="banner" role="alert" data-testid="banner">
      <span>{{ store.state.ui.banner }}</span>
      <button type="button" class="mini-button" @click="store.dismissBanner()">关闭</button>
    </div>
    <div class="workspace">
      <div class="left-dock">
        <WorldOutliner />
        <PlaceActors />
      </div>
      <ViewportHost />
      <DetailsPanel class="right-dock" />
    </div>
    <BottomPanel />
    <StatusBar />
    <CommandPalette v-if="store.state.ui.paletteOpen" />
  </div>
</template>
