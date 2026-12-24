<script setup lang="ts">
import { computed } from 'vue';
import type { Point } from '@/editor/model/geometry';
import type { Item } from '@/editor/model/items';
import type { OutlinedModels } from '@/editor/model/outline';
import { idsOf } from '@/editor/model/selection';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import type { Warning } from '@/editor/model/warnings';
import { warningKey } from '@/editor/model/warnings';
import { itemOutline } from '@/editor/view2d/itemOutline';

/** Shades what does not fit, of any kind, and outlines the items it is about. */
const { warnings, items, models, view } = defineProps<{
    warnings: readonly Warning[];
    items: readonly Item[];
    /** The shapes of the items. */
    models: OutlinedModels;
    view: View;
}>();

const areas = computed(() =>
    warnings
        // Floor is shaded by the layer of the floor that can be reached.
        .filter(({ isFloor, area }) => !isFloor && area.length > 0)
        .map((warning) => ({
            key: warningKey(warning),
            kind: warning.kind,
            // One path, so that parts on top of each other are not shaded twice.
            path: warning.area.map(pathOf).join(''),
        })),
);

const outlines = computed(() => {
    const ids = idsOf(
        warnings.flatMap(({ about }) => about),
        'item',
    );

    return items
        .filter(({ id }) => ids.has(id))
        .map((item) => ({
            id: item.id,
            path: itemOutline(item, view, models),
        }));
});

function pathOf(polygon: readonly Point[]): string {
    return `M${polygon
        .map((point) => toScreen(view, point))
        .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        .join('L')}Z`;
}
</script>

<template>
    <g class="pointer-events-none" data-test="warnings">
        <path
            v-for="{ key, kind, path } in areas"
            :key="key"
            :d="path"
            data-test="warning-area"
            :data-kind="kind"
            class="fill-orange-600/60"
        />
        <path
            v-for="{ id, path } in outlines"
            :key="id"
            :d="path"
            data-test="warning-outline"
            :data-id="id"
            fill="none"
            stroke-width="2.5"
            stroke-linejoin="round"
            class="stroke-orange-600"
        />
    </g>
</template>
