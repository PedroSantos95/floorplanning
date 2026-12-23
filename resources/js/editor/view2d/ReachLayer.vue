<script setup lang="ts">
import { computed, useId } from 'vue';
import type { Point } from '@/editor/model/geometry';
import type { RoomReach } from '@/editor/model/reach';
import type { View } from '@/editor/model/viewport';

/** Shades the floor a person can get to, and hatches the floor they cannot. */
const { rooms, view } = defineProps<{
    rooms: readonly RoomReach[];
    view: View;
}>();

const id = useId();

/** In millimetres, so that moving the view does not make them anew. */
const paths = computed(() => ({
    reached: rooms.map(({ reached }) => pathOf(reached)).join(''),
    unreached: rooms.map(({ unreached }) => pathOf(unreached)).join(''),
}));

function pathOf(outlines: readonly (readonly Point[])[]): string {
    return outlines
        .map(
            (points) =>
                `M${points
                    .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
                    .join('L')}Z`,
        )
        .join('');
}
</script>

<template>
    <g
        data-test="reach"
        class="pointer-events-none"
        :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
    >
        <defs>
            <!-- The lines stay as wide on the screen at every zoom. -->
            <pattern
                :id="id"
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                :patternTransform="`scale(${1 / view.scale}) rotate(45)`"
            >
                <rect width="8" height="8" class="fill-rose-600/20" />
                <rect width="2.5" height="8" class="fill-rose-600/60" />
            </pattern>
        </defs>
        <path
            :d="paths.reached"
            data-test="reached-floor"
            fill-rule="evenodd"
            class="fill-emerald-500/25"
        />
        <path
            :d="paths.unreached"
            data-test="unreached-floor"
            fill-rule="evenodd"
            :fill="`url(#${id})`"
        />
    </g>
</template>
