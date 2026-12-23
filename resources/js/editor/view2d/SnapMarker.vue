<script setup lang="ts">
import { computed } from 'vue';
import type { Point, Segment } from '@/editor/model/geometry';
import type { SnapKind } from '@/editor/model/snapping';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { t } from '@/lib/i18n';

const { kind, point, guides, view } = defineProps<{
    kind: SnapKind;
    /** In millimetres, like the guides. */
    point: Point;
    guides: Segment[];
    view: View;
}>();

/** The shape around the point, and its name for the kinds that need one. */
const marker = computed(
    () =>
        ({
            corner: { shape: 'M-7-7H7V7H-7Z', name: t('editor.snap_corner') },
            middle: { shape: 'M0-8L8 6H-8Z', name: t('editor.snap_middle') },
            wall: { shape: 'M0-8L8 0L0 8L-8 0Z', name: t('editor.snap_wall') },
            itemCorner: {
                shape: 'M-7-7H7V7H-7Z',
                name: t('editor.snap_item_corner'),
            },
            itemEdge: {
                shape: 'M0-8L8 0L0 8L-8 0Z',
                name: t('editor.snap_item_edge'),
            },
            aligned: {
                shape: 'M-6 0H6M0-6V6',
                name: t('editor.snap_aligned'),
            },
            direction: { shape: 'M-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0', name: '' },
            none: { shape: '', name: '' },
        })[kind],
);

const position = computed(() => toScreen(view, point));

const lines = computed(() =>
    guides.map(({ start, end }) => ({
        start: toScreen(view, start),
        end: toScreen(view, end),
    })),
);
</script>

<template>
    <g
        class="pointer-events-none fill-none stroke-orange-600 dark:stroke-orange-400"
        data-test="snap"
        :data-kind="kind"
    >
        <line
            v-for="({ start, end }, index) in lines"
            :key="index"
            :x1="start.x"
            :y1="start.y"
            :x2="end.x"
            :y2="end.y"
            stroke-dasharray="4 4"
        />
        <g :transform="`translate(${position.x} ${position.y})`">
            <circle
                r="1.5"
                class="fill-orange-600 stroke-none dark:fill-orange-400"
            />
            <path :d="marker.shape" stroke-width="2" />
            <text
                x="14"
                y="20"
                stroke-width="4"
                paint-order="stroke"
                class="fill-orange-700 stroke-background text-xs font-medium dark:fill-orange-300"
            >
                {{ marker.name }}
            </text>
        </g>
    </g>
</template>
