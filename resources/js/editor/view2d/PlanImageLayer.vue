<script setup lang="ts">
import { computed } from 'vue';
import type { PlanImage } from '@/editor/model/planImage';
import { shownScale } from '@/editor/model/planImage';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';

const { image, view } = defineProps<{ image: PlanImage; view: View }>();

defineEmits<{
    /** Whether the file could be shown. */
    loaded: [isLoaded: boolean];
}>();

/** The same place as `imageToPlan` gives, in pixels of the screen. */
const transform = computed(() => {
    const { x, y } = toScreen(view, image.placement);

    return [
        `translate(${x} ${y})`,
        `rotate(${image.placement.rotation})`,
        `scale(${view.scale * shownScale(image)})`,
        `translate(${-image.width / 2} ${-image.height / 2})`,
    ].join(' ');
});
</script>

<template>
    <image
        data-test="plan-image"
        :href="image.url"
        :width="image.width"
        :height="image.height"
        preserveAspectRatio="none"
        :transform="transform"
        :opacity="image.placement.opacity / 100"
        class="pointer-events-none"
        @load="$emit('loaded', true)"
        @error="$emit('loaded', false)"
    />
</template>
