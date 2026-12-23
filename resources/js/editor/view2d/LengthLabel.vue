<script setup lang="ts">
import { computed } from 'vue';
import type { Bounds, Point } from '@/editor/model/geometry';
import { LABEL_HEIGHT, placeLabel } from '@/editor/view2d/placeLabel';

const {
    start,
    end,
    text,
    away,
    avoid,
    offset,
    active = false,
    wallId,
} = defineProps<{
    /** The two ends of the measured line, in pixels. */
    start: Point;
    end: Point;
    text: string;
    /** The label goes on the side of the line that is away from here. */
    away?: Point;
    /** The label stays off these when there is another place for it. */
    avoid?: readonly Bounds[];
    /** Pixels between the line and the label. */
    offset: number;
    active?: boolean;
    /** Set when the length of this wall can be clicked. */
    wallId?: string;
}>();

const width = computed(() => text.length * 7 + 10);

const centre = computed(() =>
    placeLabel({ start, end, width: width.value, offset, away, avoid }),
);
</script>

<template>
    <g
        :class="wallId ? 'cursor-text' : 'pointer-events-none'"
        :data-length-of="wallId"
        :transform="`translate(${centre.x} ${centre.y})`"
    >
        <rect
            :x="-width / 2"
            :y="-LABEL_HEIGHT / 2"
            :width="width"
            :height="LABEL_HEIGHT"
            rx="4"
            :class="active ? 'fill-sky-600' : 'fill-background/80'"
        />
        <text
            data-test="length"
            text-anchor="middle"
            dominant-baseline="central"
            class="text-xs font-medium tabular-nums"
            :class="active ? 'fill-white' : 'fill-foreground'"
        >
            {{ text }}
        </text>
    </g>
</template>
