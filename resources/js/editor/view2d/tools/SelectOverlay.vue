<script setup lang="ts">
import { computed } from 'vue';
import type { Point } from '@/editor/model/geometry';
import { fromBelow, itemsBounds } from '@/editor/model/footprint';
import { direction } from '@/editor/model/geometry';
import type { Item } from '@/editor/model/items';
import type { Plan } from '@/editor/model/plan';
import { outwards } from '@/editor/model/resizeSide';
import type { Selected } from '@/editor/model/selection';
import { idsOf } from '@/editor/model/selection';
import { surfaceOutlines } from '@/editor/model/surfaceOutlines';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { wallOutlines } from '@/editor/model/wallOutlines';
import { visibleName } from '@/editor/view2d/itemNames';
import { itemOutline } from '@/editor/view2d/itemOutline';
import MeasurementLayer from '@/editor/view2d/MeasurementLayer.vue';
import OpeningDistances from '@/editor/view2d/OpeningDistances.vue';
import OpeningShapes from '@/editor/view2d/OpeningShapes.vue';
import SnapMarker from '@/editor/view2d/SnapMarker.vue';
import type { SelectTool } from '@/editor/view2d/tools/selectTool';

const { tool, view, plan, items } = defineProps<{
    tool: SelectTool;
    view: View;
    plan: Plan;
    items: readonly Item[];
}>();

/** Pixels from the back of the item to its handle, and on to the angle. */
const HANDLE_LINE = 26;
const TURNING_AWAY = 28;
/** Pixels from a side to the size it gets. */
const SIZE_AWAY = 36;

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

/** Around the floor of the selected room, or along the selected wall face. */
const surfaces = computed(() => {
    const end = selected.value[0]?.kind === 'room' ? 'Z' : '';

    return surfaceOutlines(plan, selected.value).map(
        (corners) =>
            `M${corners
                .filter(({ level }) => level === 0)
                .map((point) => toScreen(view, point))
                .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
                .join('L')}${end}`,
    );
});

const hovered = computed(() =>
    tool.hovered.value ? [tool.hovered.value] : [],
);

const hoveredOpenings = computed(() => {
    const ids = idsOf(hovered.value, 'opening');

    return plan.openings.filter(({ id }) => ids.has(id));
});

const hoveredItem = computed(() => {
    const [id] = idsOf(hovered.value, 'item');

    return id ? items.find((item) => item.id === id) : undefined;
});

/** Its name in full, below it, when there is no room for that inside. */
const hoveredName = computed(() => {
    const item = hoveredItem.value;
    const bounds = item && itemsBounds([item]);

    if (!item || !bounds) {
        return undefined;
    }

    const text = tool.nameOf(item);
    const above = fromBelow(items);
    const shown = visibleName(
        item,
        above.slice(above.indexOf(item) + 1),
        text,
        view,
        tool.models,
    );

    return shown?.text === text
        ? undefined
        : { text, at: toScreen(view, { x: item.x, y: bounds.maxY }) };
});

/** The handle behind the item that turns it. */
const turnHandle = computed(() => {
    const at = tool.turnHandle.value;
    const [item] = tool.items.value;

    if (!at || !item) {
        return undefined;
    }

    const end = toScreen(view, at);
    const towards = direction(toScreen(view, item), end) ?? { x: 0, y: -1 };

    return {
        end,
        start: {
            x: end.x - towards.x * HANDLE_LINE,
            y: end.y - towards.y * HANDLE_LINE,
        },
        text: {
            x: end.x + towards.x * TURNING_AWAY,
            y: end.y + towards.y * TURNING_AWAY,
        },
    };
});

/** Bars along the sides, with the new size outside the one that is dragged. */
const sideHandles = computed(() => {
    const [item] = tool.items.value;

    return item
        ? tool.sideHandles.value.map(({ side, at }) => {
              const { x, y } = toScreen(view, at);
              const out = outwards(item, side);

              return {
                  side,
                  transform: `translate(${x} ${y}) rotate(${(Math.atan2(out.y, out.x) * 180) / Math.PI})`,
                  size:
                      tool.resizing.value?.side === side
                          ? {
                                text: tool.resizing.value.text,
                                x: x + out.x * SIZE_AWAY,
                                y: y + out.y * SIZE_AWAY,
                            }
                          : undefined,
              };
          })
        : [];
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

/** The two ends that can be dragged. */
const measurementEnds = computed(() => {
    const [one] = tool.measurements.value;

    return one && selected.value.length === 1
        ? ([
              ['start', toScreen(view, one.start)],
              ['end', toScreen(view, one.end)],
          ] as const)
        : [];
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
            v-for="path in surfaces"
            :key="path"
            :d="path"
            data-test="selected-surface"
            class="fill-none stroke-sky-600"
            stroke-width="4"
        />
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
        <path
            v-if="hoveredItem"
            :d="itemOutline(hoveredItem, view, tool.models)"
            data-test="hovered-item"
            class="fill-sky-500/15 stroke-sky-500"
            stroke-width="2"
        />
        <path
            v-for="item in tool.items.value"
            :key="item.id"
            :d="itemOutline(item, view, tool.models)"
            data-test="selected-item"
            :data-id="item.id"
            class="fill-sky-500/20 stroke-sky-600"
            stroke-width="2"
        />
        <text
            v-if="hoveredName"
            :x="hoveredName.at.x"
            :y="hoveredName.at.y + 14"
            text-anchor="middle"
            dominant-baseline="central"
            data-test="hovered-name"
            class="fill-foreground stroke-background text-xs font-medium [paint-order:stroke]"
            stroke-width="4"
        >
            {{ hoveredName.text }}
        </text>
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
        <g
            v-for="{ side, transform, size } in sideHandles"
            :key="side"
            data-test="side-handle"
            :data-side="side"
        >
            <rect
                :transform="transform"
                x="-3.5"
                y="-7"
                width="7"
                height="14"
                rx="3"
                class="stroke-sky-600"
                :class="size ? 'fill-sky-600' : 'fill-background'"
                stroke-width="2"
            />
            <text
                v-if="size"
                :x="size.x"
                :y="size.y"
                text-anchor="middle"
                dominant-baseline="central"
                data-test="resizing"
                class="fill-foreground stroke-background text-sm font-medium tabular-nums [paint-order:stroke]"
                stroke-width="4"
            >
                {{ size.text }}
            </text>
        </g>
        <g
            v-if="turnHandle && !tool.resizing.value"
            class="stroke-sky-600"
            stroke-width="2"
        >
            <line
                :x1="turnHandle.start.x"
                :y1="turnHandle.start.y"
                :x2="turnHandle.end.x"
                :y2="turnHandle.end.y"
            />
            <circle
                :cx="turnHandle.end.x"
                :cy="turnHandle.end.y"
                r="7"
                data-test="turn-handle"
                :class="tool.turning.value ? 'fill-sky-600' : 'fill-background'"
            />
        </g>
        <text
            v-if="turnHandle && tool.turning.value"
            :x="turnHandle.text.x"
            :y="turnHandle.text.y"
            text-anchor="middle"
            dominant-baseline="central"
            data-test="turning"
            class="fill-foreground stroke-background text-sm font-medium tabular-nums [paint-order:stroke]"
            stroke-width="4"
        >
            {{ tool.turning.value }}
        </text>
        <MeasurementLayer
            v-if="tool.hoveredMeasurement.value"
            :measurements="[tool.hoveredMeasurement.value]"
            :view="view"
            look="hovered"
        />
        <MeasurementLayer
            v-if="tool.measurements.value.length > 0"
            :measurements="tool.measurements.value"
            :view="view"
            look="selected"
        />
        <circle
            v-for="[end, at] in measurementEnds"
            :key="end"
            :cx="at.x"
            :cy="at.y"
            r="5"
            data-test="measurement-end"
            :data-end="end"
            class="fill-background stroke-sky-600"
            stroke-width="2"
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
