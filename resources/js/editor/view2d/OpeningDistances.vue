<script setup lang="ts">
import { computed } from 'vue';
import { formatLength } from '@/editor/format';
import { boundsOf, distance, middle, subtract } from '@/editor/model/geometry';
import { openingSegment } from '@/editor/model/openings';
import type { Opening, Plan } from '@/editor/model/plan';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { segmentOf } from '@/editor/model/wallSegments';
import LengthLabel from '@/editor/view2d/LengthLabel.vue';

/** How far a door or window is from the corner on each side. */
const { plan, opening, view } = defineProps<{
    plan: Plan;
    opening: Opening;
    view: View;
}>();

const labels = computed(() => {
    const wall = plan.walls.find(({ id }) => id === opening.wallId);
    const corners = segmentOf(plan, opening.wallId);
    const own = openingSegment(plan, opening);
    const bounds = boundsOf(plan.vertices);

    if (!wall || !corners || !own || !bounds) {
        return [];
    }

    const centre = toScreen(view, {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
    });

    return [
        { side: 'start', from: corners.start, to: own.start },
        { side: 'end', from: own.end, to: corners.end },
    ].map(({ side, from, to }) => {
        const start = toScreen(view, from);
        const end = toScreen(view, to);
        const between = middle(start, end);

        return {
            side,
            start,
            end,
            text: formatLength(distance(from, to)),
            offset: (wall.thickness / 2) * view.scale,
            // The length of the wall is on the outside, so these go inside.
            away: subtract({ x: 2 * between.x, y: 2 * between.y }, centre),
        };
    });
});
</script>

<template>
    <g class="pointer-events-none">
        <LengthLabel
            v-for="{ side, ...label } in labels"
            :key="side"
            v-bind="label"
            active
            data-test="opening-distance"
            :data-side="side"
        />
    </g>
</template>
