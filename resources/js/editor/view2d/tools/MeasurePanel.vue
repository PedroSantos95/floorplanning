<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { MeasureTool } from '@/editor/view2d/tools/measureTool';
import { t } from '@/lib/i18n';

// Every panel also gets the view, which this one does not need.
defineOptions({ inheritAttrs: false });

const { tool } = defineProps<{ tool: MeasureTool }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

function clear() {
    tool.clear();
    emit('done');
}
</script>

<template>
    <section
        v-if="tool.count.value > 0"
        :aria-label="t('editor.measurements')"
        data-test="measure-panel"
        class="absolute top-3 right-3 grid gap-3 rounded-lg border bg-background p-3 text-sm shadow-sm @max-[75rem]:top-16"
    >
        <h2 class="flex justify-between gap-3 font-medium">
            {{ t('editor.measurements') }}
            <span
                class="text-muted-foreground tabular-nums"
                data-test="measurement-count"
                >{{ tool.count.value }}</span
            >
        </h2>
        <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="clear-measurements"
            @click="clear"
        >
            <Trash2 />
            {{ t('editor.clear_measurements') }}
        </Button>
    </section>
</template>
