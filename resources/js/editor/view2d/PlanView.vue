<script setup lang="ts">
import { shallowRef, useTemplateRef } from 'vue';
import type { Point } from '@/editor/model/geometry';
import { subtract } from '@/editor/model/geometry';
import type { Item } from '@/editor/model/items';
import { measurementsOf } from '@/editor/model/measurements';
import type { OutlinedModels } from '@/editor/model/outline';
import type { Plan } from '@/editor/model/plan';
import type { PlanImage } from '@/editor/model/planImage';
import type { ItemLooks } from '@/editor/model/productItem';
import PlanDrawing from '@/editor/view2d/PlanDrawing.vue';
import ScaleBar from '@/editor/view2d/ScaleBar.vue';
import type { Viewport } from '@/editor/view2d/useViewport';
import { wheelFactor } from '@/editor/view2d/useViewport';

/**
 * A plan to look at. It can be moved and zoomed, and nothing can be changed.
 * Views with the same viewport move together. They need the same size.
 */
const { viewport } = defineProps<{
    plan: Plan;
    items: readonly Item[];
    /** The image under the plan, when it is shown. */
    image?: PlanImage;
    /** The shapes of the items. */
    models: OutlinedModels;
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
    /** What the picture shows, for people who cannot see it. */
    label: string;
    viewport: Viewport;
}>();

const surface = useTemplateRef<SVGSVGElement>('surface');
const { view, size } = viewport;
const pannedFrom = shallowRef<{ pointerId: number; at: Point }>();

function pointOf({ clientX, clientY }: MouseEvent): Point {
    return { x: clientX, y: clientY };
}

function onPointerDown(event: PointerEvent) {
    if (!pannedFrom.value && event.button <= 1) {
        surface.value?.setPointerCapture(event.pointerId);
        pannedFrom.value = { pointerId: event.pointerId, at: pointOf(event) };
    }
}

function onPointerMove(event: PointerEvent) {
    if (pannedFrom.value?.pointerId === event.pointerId) {
        const at = pointOf(event);

        viewport.pan(subtract(at, pannedFrom.value.at));
        pannedFrom.value = { pointerId: event.pointerId, at };
    }
}

function onPointerUp(event: PointerEvent) {
    if (pannedFrom.value?.pointerId === event.pointerId) {
        pannedFrom.value = undefined;
    }
}

function onWheel(event: WheelEvent) {
    const { left, top } = surface.value!.getBoundingClientRect();

    viewport.zoom(
        subtract(pointOf(event), { x: left, y: top }),
        wheelFactor(event),
    );
}
</script>

<template>
    <svg
        ref="surface"
        role="img"
        :aria-label="label"
        data-test="plan-view"
        class="absolute inset-0 size-full touch-none select-none"
        :class="pannedFrom ? 'cursor-grabbing' : 'cursor-grab'"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @mousedown.middle.prevent
        @wheel.prevent="onWheel"
    >
        <PlanDrawing
            v-if="size.width"
            :plan="plan"
            :items="items"
            :image="image"
            :models="models"
            :looks="looks"
            :view="view"
            :size="size"
            :measurements="measurementsOf(plan)"
        />
    </svg>
    <ScaleBar :scale="view.scale" class="absolute right-3 bottom-3" />
</template>
