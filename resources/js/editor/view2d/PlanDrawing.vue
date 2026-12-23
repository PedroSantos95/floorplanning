<script setup lang="ts">
import { computed } from 'vue';
import type { Item } from '@/editor/model/items';
import type { Plan } from '@/editor/model/plan';
import type { PlanImage } from '@/editor/model/planImage';
import { roomsOf } from '@/editor/model/rooms';
import type { RoomReach } from '@/editor/model/reach';
import type { Size, View } from '@/editor/model/viewport';
import ItemLayer from '@/editor/view2d/ItemLayer.vue';
import { takenByItems } from '@/editor/view2d/itemNames';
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
    nameOf,
    view,
    size,
    clicksLabels = false,
    reach,
} = defineProps<{
    plan: Plan;
    items: readonly Item[];
    /** The image under the plan, when it is shown. */
    image?: PlanImage;
    nameOf: (item: Item) => string;
    view: View;
    size: Size;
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
const taken = computed(() => takenByItems(items, nameOf, view));
const labels = computed(() => roomLabels(rooms.value, view, taken.value));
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
    <ItemLayer :items="items" :name-of="nameOf" :view="view" />
    <WallLayer
        :plan="plan"
        :view="view"
        :size="size"
        :avoid="[...labels.map(labelBounds), ...taken]"
        :clicks-lengths="clicksLabels"
    />
    <slot />
    <RoomLabels :labels="labels" :clickable="clicksLabels" />
</template>
