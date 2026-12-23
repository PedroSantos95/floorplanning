<script setup lang="ts">
import { computed } from 'vue';
import type { Plan } from '@/editor/model/plan';
import type { View } from '@/editor/model/viewport';
import OpeningDistances from '@/editor/view2d/OpeningDistances.vue';
import OpeningShapes from '@/editor/view2d/OpeningShapes.vue';
import type { OpeningTool } from '@/editor/view2d/tools/openingTool';

const { tool, view, plan } = defineProps<{
    tool: OpeningTool;
    view: View;
    plan: Plan;
}>();

const opening = computed(() => tool.preview.value?.opening);
</script>

<template>
    <g v-if="opening" class="pointer-events-none" data-test="opening-preview">
        <OpeningShapes
            :plan="plan"
            :openings="[opening]"
            :view="view"
            look="selected"
        />
        <OpeningDistances :plan="plan" :opening="opening" :view="view" />
    </g>
</template>
