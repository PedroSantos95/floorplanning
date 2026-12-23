<script setup lang="ts">
import type { RoomLabel } from '@/editor/view2d/roomLabels';
import { LINE_HEIGHT } from '@/editor/view2d/roomLabels';

const { labels, clickable } = defineProps<{
    labels: readonly RoomLabel[];
    clickable?: boolean;
}>();
</script>

<template>
    <g>
        <g
            v-for="(
                { name, fullName, area, at, width, height }, index
            ) in labels"
            :key="index"
            :transform="`translate(${at.x} ${at.y})`"
            :class="clickable ? 'group cursor-text' : 'pointer-events-none'"
            :data-room-label="clickable ? '' : undefined"
            data-test="room-label"
        >
            <title v-if="fullName && name !== fullName">{{ fullName }}</title>
            <rect
                :x="-width / 2"
                :y="-height / 2"
                :width="width"
                :height="height"
                rx="4"
                class="fill-transparent group-hover:fill-background group-hover:stroke-sky-500"
            />
            <text
                v-if="name"
                :y="-LINE_HEIGHT / 2"
                text-anchor="middle"
                dominant-baseline="central"
                data-test="room-label-name"
                class="fill-foreground text-sm font-semibold"
            >
                {{ name }}
            </text>
            <text
                :y="name ? LINE_HEIGHT / 2 : 0"
                text-anchor="middle"
                dominant-baseline="central"
                data-test="room-label-area"
                class="fill-foreground text-xs font-medium tabular-nums"
            >
                {{ area }}
            </text>
        </g>
    </g>
</template>
