<script setup lang="ts">
import { computed } from 'vue';
import { formatLength } from '@/editor/format';
import type { SnapKind } from '@/editor/model/snapping';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import LengthLabel from '@/editor/view2d/LengthLabel.vue';
import SnapMarker from '@/editor/view2d/SnapMarker.vue';
import type { WallTool } from '@/editor/view2d/tools/wallTool';

// Every overlay also gets the plan, which this one does not need.
defineOptions({ inheritAttrs: false });

const { tool, view } = defineProps<{ tool: WallTool; view: View }>();

const preview = computed(() => {
    const wall = tool.preview.value;

    return (
        wall && {
            start: toScreen(view, wall.from),
            end: toScreen(view, wall.to),
            width: Math.max(wall.thickness * view.scale, 1),
            // The typed text, with a caret, takes the place of the length.
            text: tool.typed.value
                ? `${tool.typed.value}|`
                : formatLength(wall.length),
        }
    );
});

const start = computed(
    () => tool.from.value && toScreen(view, tool.from.value),
);

/** A typed length does not end where the pointer has snapped to. */
const snapped = computed(() =>
    tool.typed.value || (tool.from.value && !tool.preview.value)
        ? undefined
        : tool.snapped.value,
);

const kind = computed((): SnapKind => snapped.value?.kind ?? 'none');
</script>

<template>
    <g class="pointer-events-none">
        <line
            v-if="preview"
            data-test="wall-preview"
            :x1="preview.start.x"
            :y1="preview.start.y"
            :x2="preview.end.x"
            :y2="preview.end.y"
            :stroke-width="preview.width"
            class="stroke-sky-600/50"
        />
        <circle
            v-if="start"
            data-test="run-start"
            :cx="start.x"
            :cy="start.y"
            r="4"
            class="fill-sky-600"
        />
        <SnapMarker
            v-if="snapped"
            :kind="kind"
            :guides="snapped.guides"
            :point="snapped.point"
            :view="view"
        />
        <LengthLabel
            v-if="preview"
            :start="preview.start"
            :end="preview.end"
            :text="preview.text"
            :offset="preview.width / 2 + 6"
            active
            data-test="live-length"
        />
    </g>
</template>
