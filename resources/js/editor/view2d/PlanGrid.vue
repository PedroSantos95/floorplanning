<script setup lang="ts">
import { computed } from 'vue';
import type { Size, View } from '@/editor/model/viewport';
import { gridStep } from '@/editor/model/viewport';

const { view, size } = defineProps<{ view: View; size: Size }>();

/** Every line between the edges of the screen, on whole pixels. */
function lines(step: number): string {
    const gap = step * view.scale;
    const across = (origin: number, length: number) => {
        const first = Math.ceil(-origin / gap);
        const count = Math.max(0, Math.floor((length - origin) / gap) - first);

        return Array.from(
            { length: count + 1 },
            (_, index) => Math.round(origin + (first + index) * gap) + 0.5,
        );
    };

    return [
        ...across(view.x, size.width).map((x) => `M${x} 0V${size.height}`),
        ...across(view.y, size.height).map((y) => `M0 ${y}H${size.width}`),
    ].join('');
}

const grid = computed(() => {
    const step = gridStep(view.scale);

    return { thin: lines(step), strong: lines(step * 10) };
});
</script>

<template>
    <g class="pointer-events-none fill-none stroke-foreground" data-test="grid">
        <path :d="grid.thin" stroke-opacity="0.06" />
        <path :d="grid.strong" stroke-opacity="0.14" />
    </g>
</template>
