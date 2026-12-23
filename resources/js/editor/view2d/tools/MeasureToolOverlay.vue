<script setup lang="ts">
import { computed } from 'vue';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import MeasurementLayer from '@/editor/view2d/MeasurementLayer.vue';
import SnapMarker from '@/editor/view2d/SnapMarker.vue';
import type { MeasureTool } from '@/editor/view2d/tools/measureTool';

// Every overlay also gets the plan, which this one does not need.
defineOptions({ inheritAttrs: false });

const { tool, view } = defineProps<{ tool: MeasureTool; view: View }>();

const start = computed(
    () => tool.from.value && toScreen(view, tool.from.value),
);
</script>

<template>
    <g class="pointer-events-none" data-test="measuring">
        <MeasurementLayer
            v-if="tool.line.value"
            :measurements="[{ id: 'new', ...tool.line.value }]"
            :view="view"
            look="new"
        />
        <circle
            v-if="start"
            :cx="start.x"
            :cy="start.y"
            r="4"
            data-test="measure-start"
            class="fill-sky-600"
        />
        <SnapMarker
            v-if="tool.snapped.value"
            :kind="tool.snapped.value.kind"
            :guides="tool.snapped.value.guides"
            :point="tool.snapped.value.point"
            :view="view"
        />
    </g>
</template>
