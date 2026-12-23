<script setup lang="ts">
import { computed } from 'vue';
import type { Plan } from '@/editor/model/plan';
import type { View } from '@/editor/model/viewport';
import { wallOutlines } from '@/editor/model/wallOutlines';
import OpeningShapes from '@/editor/view2d/OpeningShapes.vue';

/** What the AI has found, over the image. It is not part of the plan yet. */
const { plan, view } = defineProps<{ plan: Plan; view: View }>();

const walls = computed(() =>
    [...wallOutlines(plan)].map(([id, outline]) => ({
        id,
        path: `M${outline
            .map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`)
            .join('L')}Z`,
    })),
);
</script>

<template>
    <g class="pointer-events-none" data-test="detection">
        <g
            :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
            class="fill-emerald-500/40 stroke-emerald-700 dark:stroke-emerald-400"
        >
            <path
                v-for="{ id, path } in walls"
                :key="id"
                :d="path"
                data-test="detected-wall"
                stroke-width="1"
                vector-effect="non-scaling-stroke"
            />
        </g>
        <OpeningShapes
            :plan="plan"
            :openings="plan.openings"
            :view="view"
            look="selected"
        />
    </g>
</template>
