<script setup lang="ts">
import { ArrowRight } from '@lucide/vue';
import { computed } from 'vue';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { SelectTool } from '@/editor/view2d/tools/selectTool';
import { t } from '@/lib/i18n';

const { tool } = defineProps<{ tool: SelectTool }>();

/** The arrow points to the end that moves. */
const angle = computed(() => {
    const segment = tool.segment.value;

    if (!segment) {
        return 0;
    }

    const { start, end } = segment;
    const turn = tool.movingEnd.value === 'end' ? 0 : Math.PI;

    return Math.atan2(end.y - start.y, end.x - start.x) + turn;
});
</script>

<template>
    <!-- The length field beside it keeps the focus. -->
    <ToolbarButton
        :icon="ArrowRight"
        :name="t('editor.flip_end')"
        class="shrink-0 px-2!"
        :style="{ '--angle': `${angle}rad` }"
        icon-class="rotate-(--angle)"
        :data-end="tool.movingEnd.value"
        @mousedown.prevent
        @click="tool.flipEnd"
    />
</template>
