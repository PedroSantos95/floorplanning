<script setup lang="ts">
import { computed } from 'vue';
import { fromBelow, isFlat } from '@/editor/model/footprint';
import type { Item } from '@/editor/model/items';
import { isLit } from '@/editor/model/lamps';
import type { OutlinedModels } from '@/editor/model/outline';
import type { ItemLooks } from '@/editor/model/productItem';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import { frontMarkSize, visibleName } from '@/editor/view2d/itemNames';
import { ownPaths } from '@/editor/view2d/itemOutline';

/** Items as seen from above, each with its name and a mark at its front. */
const {
    items,
    models,
    looks,
    view,
    isNew = false,
} = defineProps<{
    items: readonly Item[];
    /** Their shapes. */
    models: OutlinedModels;
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
    view: View;
    /** They are not placed yet. */
    isNew?: boolean;
}>();

/** How far from its middle the mark of a lamp is, as a part of its size. */
const LIGHT_AT = 0.36;

/** Eight short rays around the mark of a lamp that is on. */
const RAYS = Array.from({ length: 8 }, (_, index) => {
    const angle = (index * Math.PI) / 4;
    const at = (radius: number) =>
        `${(Math.cos(angle) * radius).toFixed(2)} ${(Math.sin(angle) * radius).toFixed(2)}`;

    return `M${at(5.5)}L${at(8)}`;
}).join('');

const shapes = computed(() =>
    fromBelow(items).map((item, index, all) => {
        const { x, y } = toScreen(view, item);
        const mark = frontMarkSize(item, view);
        const width = item.width * view.scale;
        const front = (item.depth * view.scale) / 2;
        const {
            outline,
            front: frontLine,
            frontAt,
        } = ownPaths(item, view, models);

        return {
            item,
            transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${item.rotation})`,
            outline,
            frontLine,
            frontMark: `M${frontAt - mark} ${front - mark}H${frontAt + mark}L${frontAt} ${front}Z`,
            name: visibleName(
                item,
                all.slice(index + 1),
                looks.nameOf(item),
                view,
                models,
            ),
            // At the top right of the item, clear of its name and its front.
            light:
                !isNew && isLit(item, models)
                    ? `translate(${(x + width * LIGHT_AT).toFixed(2)} ${(y - front * 2 * LIGHT_AT).toFixed(2)})`
                    : undefined,
            tint: looks.tintOf(item),
            photo: looks.photoOf(item),
            top: models.customOf?.(item)?.top.map(({ color, points }) => ({
                color,
                points: points.join(' '),
            })),
            toItem: `scale(${width.toFixed(2)} ${(2 * front).toFixed(2)}) translate(-0.5 -0.5)`,
            // Only a box has a photo, and it is as large as the item.
            box: {
                x: -width / 2,
                y: -front,
                width,
                height: 2 * front,
            },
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
                outline,
                frontLine,
                frontMark,
                name,
                look,
                tint,
                photo,
                top,
                toItem,
                box,
                light,
            } in shapes"
            :key="item.id"
            :data-test="isNew ? 'new-item' : 'item'"
            :data-id="item.id"
            :data-model="item.libraryModelId"
        >
            <g :transform="transform" :class="look">
                <!-- Dashes, as on a drawing, for what hangs above. -->
                <path
                    :d="outline"
                    data-test="footprint"
                    :stroke-dasharray="
                        item.mount === 'ceiling' ? '5 3' : undefined
                    "
                />
                <!-- Light, so that the name on it can be read. -->
                <path
                    v-if="tint"
                    :d="outline"
                    :fill="tint"
                    fill-opacity="0.35"
                    stroke="none"
                    data-test="item-tint"
                />
                <!-- As on top of the box in 3D. -->
                <image
                    v-if="photo"
                    v-bind="box"
                    :href="photo"
                    preserveAspectRatio="xMidYMid slice"
                    data-test="item-photo"
                />
                <!-- The parts of a custom model, the highest on top. -->
                <g
                    v-if="top"
                    :transform="toItem"
                    data-test="item-custom"
                    class="stroke-neutral-700/60"
                >
                    <polygon
                        v-for="(part, index) in top"
                        :key="index"
                        :points="part.points"
                        :fill="part.color"
                        stroke-width="0.75"
                        vector-effect="non-scaling-stroke"
                    />
                </g>
                <path :d="frontLine" fill="none" stroke-width="3" />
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
                :class="{
                    'stroke-background [paint-order:stroke]': photo || top,
                }"
                :stroke-width="photo || top ? 4 : undefined"
                stroke-linejoin="round"
            >
                {{ name.text }}
            </text>
            <!-- Always the same size, so it shows on a small lamp too. -->
            <g v-if="light" :transform="light" data-test="item-light">
                <path
                    :d="RAYS"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    class="stroke-amber-600 dark:stroke-amber-300"
                />
                <circle
                    r="3.5"
                    class="fill-amber-300 stroke-amber-600 dark:stroke-amber-300"
                />
            </g>
        </g>
    </g>
</template>
