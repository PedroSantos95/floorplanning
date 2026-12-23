<script setup lang="ts">
import { computed } from 'vue';
import { fromBelow, isFlat } from '@/editor/model/footprint';
import type { Item } from '@/editor/model/items';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { frontMarkSize, visibleName } from '@/editor/view2d/itemNames';

/** Items as seen from above, each with its name and a mark at its front. */
const {
    items,
    nameOf,
    view,
    isNew = false,
} = defineProps<{
    items: readonly Item[];
    nameOf: (item: Item) => string;
    view: View;
    /** They are not placed yet. */
    isNew?: boolean;
}>();

const shapes = computed(() =>
    fromBelow(items).map((item, index, all) => {
        const { x, y } = toScreen(view, item);
        const [width, depth] = [
            item.width * view.scale,
            item.depth * view.scale,
        ];
        const mark = frontMarkSize(item, view);
        const front = depth / 2;

        return {
            item,
            transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${item.rotation})`,
            rect: { x: -width / 2, y: -depth / 2, width, height: depth },
            frontLine: `M${-width / 2} ${front}H${width / 2}`,
            frontMark: `M${-mark} ${front - mark}H${mark}L0 ${front}Z`,
            name: visibleName(item, all.slice(index + 1), nameOf(item), view),
            look: isNew
                ? 'fill-sky-500/20 stroke-sky-600'
                : item.mount === 'ceiling'
                  ? 'fill-background/40 stroke-neutral-600 dark:stroke-neutral-300'
                  : isFlat(item)
                    ? 'fill-neutral-400/30 stroke-neutral-500/70'
                    : 'fill-background stroke-neutral-600 dark:stroke-neutral-300',
        };
    }),
);
</script>

<template>
    <!-- The plan works out itself what is under the pointer. -->
    <g class="pointer-events-none">
        <g
            v-for="{
                item,
                transform,
                rect,
                frontLine,
                frontMark,
                name,
                look,
            } in shapes"
            :key="item.id"
            :data-test="isNew ? 'new-item' : 'item'"
            :data-id="item.id"
            :data-model="item.libraryModelId"
        >
            <g :transform="transform" :class="look">
                <!-- Dashes, as on a drawing, for what hangs above. -->
                <rect
                    v-bind="rect"
                    data-test="footprint"
                    :stroke-dasharray="
                        item.mount === 'ceiling' ? '5 3' : undefined
                    "
                />
                <path :d="frontLine" stroke-width="3" />
                <path
                    :d="frontMark"
                    stroke="none"
                    data-test="item-front"
                    :class="
                        isNew
                            ? 'fill-sky-600'
                            : 'fill-neutral-600 dark:fill-neutral-300'
                    "
                />
            </g>
            <text
                v-if="name"
                :transform="`translate(${name.at.x} ${name.at.y}) rotate(${name.angle})`"
                text-anchor="middle"
                dominant-baseline="central"
                data-test="item-name"
                class="fill-foreground text-xs"
            >
                {{ name.text }}
            </text>
        </g>
    </g>
</template>
