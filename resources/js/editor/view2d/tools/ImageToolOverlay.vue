<script setup lang="ts">
import { computed } from 'vue';
import { formatLength } from '@/editor/format';
import { imageCorners } from '@/editor/model/planImage';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import LengthLabel from '@/editor/view2d/LengthLabel.vue';
import type { ImageTool } from '@/editor/view2d/tools/imageTool';

// Every overlay also gets the plan, which this one does not need.
defineOptions({ inheritAttrs: false });

const { tool, view } = defineProps<{ tool: ImageTool; view: View }>();

const frame = computed(() => {
    const image = tool.image.value;
    const handle = tool.handle.value;

    if (!image || !handle) {
        return undefined;
    }

    const corners = imageCorners(image).map((corner) => toScreen(view, corner));

    return {
        points: corners.map(({ x, y }) => `${x},${y}`).join(' '),
        top: {
            x: (corners[0].x + corners[1].x) / 2,
            y: (corners[0].y + corners[1].y) / 2,
        },
        handle: toScreen(view, handle),
    };
});

const line = computed(() => {
    const current = tool.line.value;

    return (
        current && {
            start: toScreen(view, current.start),
            end: current.end && toScreen(view, current.end),
        }
    );
});

/** While the scale is being set, the old one says nothing. */
const length = computed(() =>
    tool.mode.value === 'check' ? tool.length.value : undefined,
);
</script>

<template>
    <g class="pointer-events-none">
        <g v-if="frame" class="fill-none stroke-sky-600" stroke-width="2">
            <polygon :points="frame.points" data-test="image-frame" />
            <line
                :x1="frame.top.x"
                :y1="frame.top.y"
                :x2="frame.handle.x"
                :y2="frame.handle.y"
            />
            <circle
                data-test="image-handle"
                :cx="frame.handle.x"
                :cy="frame.handle.y"
                r="7"
                class="fill-background"
            />
        </g>

        <g v-if="line" data-test="image-line" class="stroke-sky-600">
            <template v-if="line.end">
                <!-- The light edge keeps it visible on dark lines. -->
                <line
                    v-for="(style, index) in [
                        'stroke-background stroke-5 opacity-70',
                        'stroke-2',
                    ]"
                    :key="index"
                    :x1="line.start.x"
                    :y1="line.start.y"
                    :x2="line.end.x"
                    :y2="line.end.y"
                    :class="style"
                />
            </template>
            <!-- A cross, because a dot would hide the exact place. -->
            <template
                v-for="(point, index) in [line.start, line.end]"
                :key="index"
            >
                <g
                    v-if="point"
                    data-test="image-point"
                    :transform="`translate(${point.x} ${point.y})`"
                    class="fill-none"
                >
                    <circle
                        r="9"
                        stroke-width="4"
                        class="stroke-background opacity-70"
                    />
                    <circle r="9" stroke-width="2" />
                    <path d="M-5 0H5M0-5V5" stroke-width="1" />
                </g>
            </template>
        </g>
        <LengthLabel
            v-if="line?.end && length !== undefined"
            :start="line.start"
            :end="line.end"
            :text="formatLength(length)"
            :offset="8"
            active
            data-test="image-length"
        />
    </g>
</template>
