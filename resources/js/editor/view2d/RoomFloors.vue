<script setup lang="ts">
import { computed } from 'vue';
import { floorLook } from '@/editor/model/paint';
import type { Room } from '@/editor/model/rooms';
import type { View } from '@/editor/model/viewport';

const { rooms, view } = defineProps<{ rooms: readonly Room[]; view: View }>();

const floors = computed(() =>
    rooms.map((room) => ({
        // A texture shows here as its average colour.
        colour: floorLook(room).colour,
        path: [room.outline, ...room.holes]
            .map(
                (points) =>
                    `M${points
                        .map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`)
                        .join('L')}Z`,
            )
            .join(''),
    })),
);
</script>

<template>
    <!-- Light, so that names, lengths and furniture stay easy to read. -->
    <g
        :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
        class="pointer-events-none [fill-opacity:0.35]"
    >
        <path
            v-for="({ path, colour }, index) in floors"
            :key="index"
            :d="path"
            :fill="colour"
            fill-rule="evenodd"
            data-test="floor"
        />
    </g>
</template>
