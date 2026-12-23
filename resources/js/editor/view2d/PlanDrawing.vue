<script setup lang="ts">
import { computed } from 'vue';
import type { Item } from '@/editor/model/items';
import type { OutlinedModels } from '@/editor/model/outline';
import type { Measurement, Plan } from '@/editor/model/plan';
import type { PlanImage } from '@/editor/model/planImage';
import type { ItemLooks } from '@/editor/model/productItem';
import { roomsOf } from '@/editor/model/rooms';
import type { RoomReach } from '@/editor/model/reach';
import type { Size, View } from '@/editor/model/viewport';
import ItemLayer from '@/editor/view2d/ItemLayer.vue';
import { takenByItems } from '@/editor/view2d/itemNames';
import MeasurementLayer from '@/editor/view2d/MeasurementLayer.vue';
import PlanGrid from '@/editor/view2d/PlanGrid.vue';
import PlanImageLayer from '@/editor/view2d/PlanImageLayer.vue';
import ReachLayer from '@/editor/view2d/ReachLayer.vue';
import RoomFloors from '@/editor/view2d/RoomFloors.vue';
import { labelBounds, roomLabels } from '@/editor/view2d/roomLabels';
import RoomLabels from '@/editor/view2d/RoomLabels.vue';
import WallLayer from '@/editor/view2d/WallLayer.vue';

/**
 * A plan with its furniture, for inside an SVG. The editor and the views that
 * only show a home use the same drawing, so a new layer goes here.
 */
const {
    plan,
    items,
    image,
    models,
    looks,
    view,
    size,
    measurements,
    selectedMeasurements,
    clicksLabels = false,
    reach,
} = defineProps<{
    plan: Plan;
    items: readonly Item[];
    /** The image under the plan, when it is shown. */
    image?: PlanImage;
    /** The shapes of the items. */
    models: OutlinedModels;
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
    view: View;
    size: Size;
    /** Apart from the plan, so that a new one does not draw the walls again. */
    measurements: readonly Measurement[];
    /** The ids of those whose length stands out. */
    selectedMeasurements?: ReadonlySet<string>;
    /** A click on a length or on the area of a room does something. */
    clicksLabels?: boolean;
    /** Shade which floor a person can get to. */
    reach?: readonly RoomReach[];
}>();

defineEmits<{
    /** Whether the file of the image could be shown. */
    imageLoaded: [isLoaded: boolean];
}>();

defineSlots<{
    /** Between the walls and the names of the rooms. */
    default?: () => unknown;
}>();

const rooms = computed(() => roomsOf(plan));
const taken = computed(() => takenByItems(items, looks.nameOf, view));
const labels = computed(() => roomLabels(rooms.value, view, taken.value));
/** What the lengths on the plan stay off. */
const avoid = computed(() => [
    ...labels.value.map(labelBounds),
    ...taken.value,
]);
</script>

<template>
    <PlanImageLayer
        v-if="image"
        :key="image.id"
        :image="image"
        :view="view"
        @loaded="(isLoaded) => $emit('imageLoaded', isLoaded)"
    />
    <PlanGrid :view="view" :size="size" />
    <RoomFloors :rooms="rooms" :view="view" />
    <ReachLayer v-if="reach" :rooms="reach" :view="view" />
    <ItemLayer :items="items" :models="models" :looks="looks" :view="view" />
    <WallLayer
        :plan="plan"
        :view="view"
        :size="size"
        :avoid="avoid"
        :clicks-lengths="clicksLabels"
    />
    <slot />
    <MeasurementLayer
        :measurements="measurements"
        :view="view"
        :avoid="avoid"
        :selected="selectedMeasurements"
        :clickable="clicksLabels"
    />
    <RoomLabels :labels="labels" :clickable="clicksLabels" />
</template>
