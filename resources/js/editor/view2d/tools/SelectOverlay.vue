<script setup lang="ts">
import { computed } from 'vue';
import type { Point } from '@/editor/model/geometry';
import { direction } from '@/editor/model/geometry';
import type { Plan } from '@/editor/model/plan';
import type { Selected } from '@/editor/model/selection';
import { idsOf } from '@/editor/model/selection';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { wallOutlines } from '@/editor/model/wallOutlines';
import OpeningDistances from '@/editor/view2d/OpeningDistances.vue';
import OpeningShapes from '@/editor/view2d/OpeningShapes.vue';
import SnapMarker from '@/editor/view2d/SnapMarker.vue';
import type { SelectTool } from '@/editor/view2d/tools/selectTool';

const { tool, view, plan } = defineProps<{
    tool: SelectTool;
    view: View;
    plan: Plan;
}>();

const outlines = computed(() => wallOutlines(plan));

function wallPaths(selection: readonly Selected[]) {
    return [...idsOf(selection, 'wall')].flatMap((id) => {
        const outline = outlines.value.get(id);

        return outline
            ? [
                  {
                      id,
                      path: `M${outline
                          .map((point: Point) => toScreen(view, point))
                          .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
                          .join('L')}Z`,
                  },
              ]
            : [];
    });
}

function corners(selection: readonly Selected[]) {
    const ids = idsOf(selection, 'corner');

    return plan.vertices
        .filter(({ id }) => ids.has(id))
        .map((vertex) => ({ id: vertex.id, at: toScreen(view, vertex) }));
}

const selected = computed(() => tool.selection.value);
const selectedWalls = computed(() => wallPaths(selected.value));
const selectedCorners = computed(() => corners(selected.value));

const hovered = computed(() =>
    tool.hovered.value ? [tool.hovered.value] : [],
);

const hoveredOpenings = computed(() => {
    const ids = idsOf(hovered.value, 'opening');

    return plan.openings.filter(({ id }) => ids.has(id));
});

/** A highlighted wall would cover its own doors and windows. */
const coveredOpenings = computed(() => {
    const walls = idsOf([...selected.value, ...hovered.value], 'wall');

    return plan.openings.filter(({ wallId }) => walls.has(wallId));
});

/** The ends of the selected walls, to show that they can be dragged. */
const handles = computed(() => {
    const ids = new Set(
        tool.walls.value.flatMap(({ start, end }) => [start, end]),
    );

    return plan.vertices
        .filter(({ id }) => ids.has(id))
        .map((vertex) => ({ id: vertex.id, at: toScreen(view, vertex) }));
});

const box = computed(() => {
    const bounds = tool.box.value;

    if (!bounds) {
        return undefined;
    }

    const from = toScreen(view, { x: bounds.minX, y: bounds.minY });
    const to = toScreen(view, { x: bounds.maxX, y: bounds.maxY });

    return { ...from, width: to.x - from.x, height: to.y - from.y };
});

/** An arrow at the end that moves when a length is typed. */
const movingEnd = computed(() => {
    const segment = tool.segment.value;

    if (!segment || !(tool.marksEnd.value || tool.typingAt.value)) {
        return undefined;
    }

    const isEnd = tool.movingEnd.value === 'end';
    const moving = isEnd ? segment.end : segment.start;
    const towards = direction(isEnd ? segment.start : segment.end, moving);
    const { x, y } = toScreen(view, moving);

    return (
        towards &&
        `translate(${x} ${y}) rotate(${(Math.atan2(towards.y, towards.x) * 180) / Math.PI})`
    );
});
</script>

<template>
    <g class="pointer-events-none">
        <path
            v-for="{ id, path } in wallPaths(hovered)"
            :key="id"
            :d="path"
            data-test="hovered-wall"
            class="fill-sky-500/30 stroke-sky-500"
        />
        <path
            v-for="{ id, path } in selectedWalls"
            :key="id"
            :d="path"
            data-test="selected-wall"
            :data-id="id"
            class="fill-sky-600 stroke-sky-600"
            stroke-width="2"
        />
        <OpeningShapes :plan="plan" :openings="coveredOpenings" :view="view" />
        <OpeningShapes
            :plan="plan"
            :openings="hoveredOpenings"
            :view="view"
            look="hovered"
        />
        <OpeningShapes
            :plan="plan"
            :openings="tool.openings.value"
            :view="view"
            look="selected"
        />
        <OpeningDistances
            v-if="selected.length === 1 && tool.openings.value.length === 1"
            :plan="plan"
            :opening="tool.openings.value[0]"
            :view="view"
        />
        <circle
            v-for="{ id, at } in handles"
            :key="id"
            :cx="at.x"
            :cy="at.y"
            r="4"
            class="fill-background stroke-sky-600"
            stroke-width="2"
        />
        <circle
            v-for="{ id, at } in corners(hovered)"
            :key="id"
            :cx="at.x"
            :cy="at.y"
            r="8"
            data-test="hovered-corner"
            class="fill-sky-500/30 stroke-sky-500"
            stroke-width="2"
        />
        <circle
            v-for="{ id, at } in selectedCorners"
            :key="id"
            :cx="at.x"
            :cy="at.y"
            r="7"
            data-test="selected-corner"
            :data-id="id"
            class="fill-sky-600 stroke-background"
            stroke-width="2"
        />
        <path
            v-if="movingEnd"
            :transform="movingEnd"
            d="M12-9L30 0L12 9Z"
            data-test="moving-end"
            class="fill-orange-600 stroke-background dark:fill-orange-400"
        />
        <rect
            v-if="box"
            v-bind="box"
            data-test="selection-box"
            class="fill-sky-500/10 stroke-sky-600"
            stroke-dasharray="4 3"
        />
        <SnapMarker
            v-if="tool.snapped.value"
            :kind="tool.snapped.value.kind"
            :guides="tool.snapped.value.guides"
            :point="tool.snapped.value.point"
            :view="view"
        />
    </g>
</template>
