<script setup lang="ts">
import { computed } from 'vue';
import type { Point } from '@/editor/model/geometry';
import {
    doorSwing,
    openingOutline,
    openingSegment,
} from '@/editor/model/openings';
import type { Opening, Plan } from '@/editor/model/plan';
import type { View } from '@/editor/model/viewport';

/** Doors with their leaf and swing, windows as a break with a thin line. */
const {
    plan,
    openings,
    view,
    look = 'plain',
} = defineProps<{
    plan: Plan;
    openings: readonly Opening[];
    view: View;
    look?: 'plain' | 'hovered' | 'selected';
}>();

const path = (points: Point[]) =>
    `M${points.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}`;

const shapes = computed(() =>
    openings.map((opening) => {
        const swing =
            opening.type === 'door' ? doorSwing(plan, opening) : undefined;
        const line = openingSegment(plan, opening);
        const gap = `${path(openingOutline(plan, opening))}Z`;

        return {
            id: opening.id,
            type: opening.type,
            gap,
            leaf: swing && path([swing.hinge, swing.arc[0]]),
            arc: swing && path(swing.arc),
            glass:
                opening.type === 'window' && line
                    ? path([line.start, line.end])
                    : undefined,
        };
    }),
);

const colour = computed(
    () =>
        ({
            plain: 'stroke-neutral-700 dark:stroke-neutral-300',
            hovered: 'stroke-sky-500',
            selected: 'stroke-sky-600',
        })[look],
);
</script>

<template>
    <g
        :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
        :class="colour"
        class="fill-none"
    >
        <g
            v-for="{ id, type, gap, leaf, arc, glass } in shapes"
            :key="id"
            data-test="opening"
            :data-opening-id="id"
            :data-type="type"
            :data-look="look"
        >
            <path
                :d="gap"
                data-test="opening-gap"
                class="fill-background"
                :stroke-width="look === 'selected' ? 2 : 1"
                vector-effect="non-scaling-stroke"
            />
            <path
                v-if="arc"
                :d="arc"
                data-test="door-arc"
                stroke-width="1"
                stroke-dasharray="4 3"
                vector-effect="non-scaling-stroke"
            />
            <path
                v-if="leaf"
                :d="leaf"
                data-test="door-leaf"
                stroke-width="3"
                vector-effect="non-scaling-stroke"
            />
            <path
                v-if="glass"
                :d="glass"
                data-test="window-glass"
                :stroke-width="look === 'selected' ? 2 : 1"
                vector-effect="non-scaling-stroke"
            />
        </g>
    </g>
</template>
