<script setup lang="ts">
import { computed } from 'vue';
import { formatLength } from '@/editor/format';
import type { Bounds, Point } from '@/editor/model/geometry';
import {
    boundsOf,
    clipSegment,
    direction,
    distance,
} from '@/editor/model/geometry';
import type { Plan } from '@/editor/model/plan';
import type { Size, View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { wallOutlines } from '@/editor/model/wallOutlines';
import { doorSwing } from '@/editor/model/openings';
import { wallSegments } from '@/editor/model/walls';
import LengthLabel from '@/editor/view2d/LengthLabel.vue';
import OpeningShapes from '@/editor/view2d/OpeningShapes.vue';

const {
    plan,
    view,
    size,
    avoid = [],
    clicksLengths,
} = defineProps<{
    plan: Plan;
    view: View;
    size: Size;
    /** Where the lengths should not be, in pixels, such as other labels. */
    avoid?: readonly Bounds[];
    /** The lengths react to the pointer. */
    clicksLengths?: boolean;
}>();

/** Labels stay this far inside the screen when a wall runs off it. */
const EDGE = 40;

const walls = computed(() => {
    const outlines = wallOutlines(plan);

    return wallSegments(plan).map(({ wall, segment }) => ({
        ...segment,
        wall,
        length: distance(segment.start, segment.end),
        text: formatLength(distance(segment.start, segment.end)),
        path: `M${(outlines.get(wall.id) ?? [])
            .map(({ x, y }: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`)
            .join('L')}Z`,
    }));
});

/** A length is also hard to read on the leaf of a door. */
const taken = computed(() => [
    ...avoid,
    ...plan.openings.flatMap((opening) => {
        const swing =
            opening.type === 'door' ? doorSwing(plan, opening) : undefined;
        const bounds =
            swing && boundsOf(swing.area.map((point) => toScreen(view, point)));

        return bounds ? [bounds] : [];
    }),
]);

const centre = computed(() => {
    const bounds = boundsOf(plan.vertices);

    return bounds
        ? {
              x: (bounds.minX + bounds.maxX) / 2,
              y: (bounds.minY + bounds.maxY) / 2,
          }
        : undefined;
});

/** Only the lengths that fit beside their wall at this zoom. */
const labels = computed(() => {
    const screen = {
        minX: EDGE,
        minY: EDGE,
        maxX: size.width - EDGE,
        maxY: size.height - EDGE,
    };

    return walls.value.flatMap(({ wall, start, end, length, text }) => {
        const along = direction(start, end);
        const room = along
            ? Math.abs(along.x) * (text.length * 7 + 10) +
              Math.abs(along.y) * 24
            : Infinity;

        if (length * view.scale < room) {
            return [];
        }

        const visible = clipSegment(
            { start: toScreen(view, start), end: toScreen(view, end) },
            screen,
        );

        return visible
            ? [
                  {
                      ...visible,
                      id: wall.id,
                      text,
                      offset: (wall.thickness / 2) * view.scale,
                  },
              ]
            : [];
    });
});
</script>

<template>
    <g>
        <g
            :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`"
            class="fill-neutral-700 stroke-neutral-700 dark:fill-neutral-300 dark:stroke-neutral-300"
        >
            <!-- The thin line hides the seam between two joined walls. -->
            <path
                v-for="{ wall, path } in walls"
                :key="wall.id"
                :d="path"
                data-test="wall"
                :data-wall-id="wall.id"
                stroke-width="0.5"
                vector-effect="non-scaling-stroke"
            />
        </g>
        <OpeningShapes :plan="plan" :openings="plan.openings" :view="view" />
        <LengthLabel
            v-for="{ id, ...label } in labels"
            :key="id"
            v-bind="label"
            :wall-id="clicksLengths ? id : undefined"
            :away="centre && toScreen(view, centre)"
            :avoid="taken"
            data-test="wall-length"
        />
    </g>
</template>
