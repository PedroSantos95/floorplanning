<script setup lang="ts">
import { computed } from 'vue';
import { formatDistance } from '@/editor/format';
import type { Bounds } from '@/editor/model/geometry';
import { lengthOf } from '@/editor/model/measurements';
import type { Measurement } from '@/editor/model/plan';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import LengthLabel from '@/editor/view2d/LengthLabel.vue';
import {
    LABEL_HEIGHT,
    labelWidth,
    placeLabel,
} from '@/editor/view2d/placeLabel';

/** Measured distances: a line with a bar at each end, and its length. */
const {
    measurements,
    view,
    avoid = [],
    selected,
    clickable = false,
    look = 'plain',
} = defineProps<{
    measurements: readonly Pick<Measurement, 'id' | 'start' | 'end'>[];
    view: View;
    /** Where the lengths should not be, in pixels. */
    avoid?: readonly Bounds[];
    /** The ids of those whose length stands out. */
    selected?: ReadonlySet<string>;
    /** The lengths react to the pointer. */
    clickable?: boolean;
    /** `hovered` and `selected` go over a line that has its length already. */
    look?: 'plain' | 'hovered' | 'selected' | 'new';
}>();

/** Half of the bar at an end, in pixels. */
const BAR = 6;

/** Between a line and its length. */
const OFFSET = 4;

const lines = computed(() =>
    measurements.map((one) => {
        const start = toScreen(view, one.start);
        const end = toScreen(view, one.end);
        const [x, y] = [end.x - start.x, end.y - start.y];
        const length = Math.hypot(x, y) || 1;
        const bar = { x: (-y / length) * BAR, y: (x / length) * BAR };

        return {
            id: one.id,
            start,
            end,
            text: formatDistance(lengthOf(one)),
            path: [
                `M${start.x} ${start.y}L${end.x} ${end.y}`,
                ...[start, end].map(
                    (at) =>
                        `M${at.x - bar.x} ${at.y - bar.y}L${at.x + bar.x} ${at.y + bar.y}`,
                ),
            ].join(''),
        };
    }),
);

/** Each length also stays off those before it. */
const labels = computed(() => {
    const taken = [...avoid];

    return look === 'plain' || look === 'new'
        ? lines.value.map((line) => {
              const width = labelWidth(line.text);
              const label = { ...line, avoid: [...taken] };
              const { x, y } = placeLabel({
                  ...label,
                  width,
                  offset: OFFSET,
              });

              taken.push({
                  minX: x - width / 2,
                  maxX: x + width / 2,
                  minY: y - LABEL_HEIGHT / 2,
                  maxY: y + LABEL_HEIGHT / 2,
              });

              return label;
          })
        : [];
});

const colour = computed(
    () =>
        ({
            plain: 'stroke-violet-600 dark:stroke-violet-400',
            hovered: 'stroke-sky-500',
            selected: 'stroke-sky-600',
            new: 'stroke-sky-600',
        })[look],
);
</script>

<template>
    <g class="fill-none" data-test="measurements">
        <g
            v-for="{ id, path } in lines"
            :key="id"
            data-test="measurement"
            :data-id="id"
            :data-look="look"
            class="pointer-events-none"
        >
            <!-- The light edge keeps it visible on walls and images. -->
            <path
                :d="path"
                stroke-width="5"
                class="stroke-background opacity-70"
            />
            <path :d="path" stroke-width="2" :class="colour" />
        </g>
        <LengthLabel
            v-for="{ id, start, end, text, avoid: others } in labels"
            :key="id"
            :start="start"
            :end="end"
            :text="text"
            :offset="OFFSET"
            :avoid="others"
            :active="look === 'new' || selected?.has(id)"
            measured
            :measurement-id="clickable ? id : undefined"
            data-test="measurement-length"
        />
    </g>
</template>
