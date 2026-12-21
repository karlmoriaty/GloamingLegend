<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { useWorkbench } from "../state/injection";
import { PLACE_ACTORS } from "../state/placement";

const store = useWorkbench();
</script>

<template>
  <section class="panel place-actors" data-testid="place-actors">
    <header class="panel-header">
      <span class="panel-title">PLACE ACTORS</span>
      <span class="panel-subtitle">放置</span>
    </header>
    <div class="place-grid">
      <button
        v-for="actor in PLACE_ACTORS"
        :key="actor.kind"
        type="button"
        class="place-button"
        :data-testid="`place-${actor.kind}`"
        :title="`放置 ${actor.label}`"
        @click="void store.addPrimitive(actor.kind)"
      >
        <span class="place-glyph">{{ actor.glyph }}</span>
        <span class="place-label">{{ actor.label }}</span>
      </button>
    </div>
  </section>
</template>
