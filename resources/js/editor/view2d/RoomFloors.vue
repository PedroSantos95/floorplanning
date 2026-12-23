<script setup lang="ts">
import { computed } from 'vue';
import type { Room } from '@/editor/model/rooms';
import type { View } from '@/editor/model/viewport';

const { rooms, view } = defineProps<{ rooms: readonly Room[]; view: View }>();

const floors = computed(() =>
    rooms.map(({ outline, holes }) =>
        [outline, ...holes]
            .map(
                (points) =>
                    `M${points
                        .map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`)
                        .join('L')}Z`,
            )
            .join(''),
    ),
);
</script>

<template>
    <g
        :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
        class="pointer-events-none fill-amber-200/40 dark:fill-amber-200/15"
    >
        <path
            v-for="(path, index) in floors"
            :key="index"
            :d="path"
            fill-rule="evenodd"
            data-test="floor"
        />
    </g>
</template>
