<script setup lang="ts">
import { computed } from 'vue';
import type { Point } from '@/editor/model/geometry';
import { add, direction, scale } from '@/editor/model/geometry';

const {
    start,
    end,
    text,
    away,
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
    /** Pixels between the line and the label. */
    offset: number;
    active?: boolean;
    /** Set when the length of this wall can be clicked. */
    wallId?: string;
}>();

const HEIGHT = 20;

const width = computed(() => text.length * 7 + 10);

const centre = computed(() => {
    const along = direction(start, end) ?? { x: 1, y: 0 };
    const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    // Above a horizontal line and left of a vertical one...
    let side = { x: along.y, y: -along.x };

    if (side.y > 0.01 || (Math.abs(side.y) <= 0.01 && side.x > 0)) {
        side = scale(side, -1);
    }

    // ...unless that is the inside of the plan.
    const outwards = away
        ? (middle.x - away.x) * side.x + (middle.y - away.y) * side.y
        : 0;

    if (outwards < -1) {
        side = scale(side, -1);
    }

    const reach =
        (Math.abs(side.x) * width.value + Math.abs(side.y) * HEIGHT) / 2;

    return add(middle, scale(side, offset + reach + 3));
});
</script>

<template>
    <g
        :class="wallId ? 'cursor-text' : 'pointer-events-none'"
        :data-length-of="wallId"
        :transform="`translate(${centre.x} ${centre.y})`"
    >
        <rect
            :x="-width / 2"
            :y="-HEIGHT / 2"
            :width="width"
            :height="HEIGHT"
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
