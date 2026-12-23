<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { formatExactLength, formatRoundLength } from '@/editor/format';
import MeasureField from '@/editor/MeasureField.vue';
import { distance } from '@/editor/model/geometry';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import MovingEndButton from '@/editor/view2d/tools/MovingEndButton.vue';
import type { SelectTool } from '@/editor/view2d/tools/selectTool';
import { t } from '@/lib/i18n';

const { tool, view } = defineProps<{ tool: SelectTool; view: View }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const count = computed(() => tool.walls.value.length);

const length = computed(() => {
    const segment = tool.segment.value;

    return segment
        ? formatExactLength(Math.round(distance(segment.start, segment.end)))
        : '';
});

/** The value all walls share, or nothing. */
function shared(size: 'thickness' | 'height', format: (mm: number) => string) {
    const values = new Set(tool.walls.value.map((wall) => wall[size]));

    return values.size === 1 ? format([...values][0]) : '';
}

const thickness = computed(() => shared('thickness', formatRoundLength));
const height = computed(() => shared('height', formatExactLength));

const typingAt = computed(() => {
    const at = tool.typingAt.value && toScreen(view, tool.typingAt.value);

    return at && { left: `${at.x}px`, top: `${at.y}px` };
});

function stopTyping() {
    tool.stopTyping();
    emit('done');
}

function remove() {
    tool.remove();
    emit('done');
}
</script>

<template>
    <div
        v-if="typingAt && count === 1"
        :key="tool.walls.value[0].id"
        :style="typingAt"
        class="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-md border bg-background p-0.5 shadow-md"
    >
        <MeasureField
            :value="length"
            :apply="tool.setLength"
            focused
            :aria-label="t('editor.length')"
            data-test="typed-length"
            class="w-22"
            @done="stopTyping"
            @left="tool.stopTyping"
        />
        <MovingEndButton :tool="tool" data-test="typed-length-end" />
    </div>

    <section
        v-if="count > 0"
        :aria-label="t('editor.selection')"
        data-test="selection-panel"
        class="absolute top-3 right-3 grid w-60 gap-3 rounded-lg border bg-background p-3 text-sm shadow-sm"
    >
        <h2 class="font-medium">
            {{
                count === 1
                    ? t('editor.selected_wall')
                    : t('editor.selected_walls', { count })
            }}
        </h2>
        <div
            v-if="count === 1"
            class="grid grid-cols-[1fr_8rem] items-center gap-2"
        >
            <Label for="wall-length">{{ t('editor.length') }}</Label>
            <div class="flex items-center gap-0.5">
                <MeasureField
                    id="wall-length"
                    :value="length"
                    :apply="tool.setLength"
                    data-test="length-field"
                    @focus="tool.marksEnd.value = true"
                    @left="tool.marksEnd.value = false"
                    @done="emit('done')"
                />
                <MovingEndButton :tool="tool" data-test="length-end" />
            </div>
        </div>
        <div class="grid grid-cols-[1fr_8rem] items-center gap-2">
            <Label for="wall-thickness">{{ t('editor.thickness') }}</Label>
            <MeasureField
                id="wall-thickness"
                :value="thickness"
                :apply="tool.setThickness"
                :placeholder="t('editor.mixed')"
                data-test="thickness-field"
                @done="emit('done')"
            />
        </div>
        <div class="grid grid-cols-[1fr_8rem] items-center gap-2">
            <Label for="wall-height">{{ t('editor.height') }}</Label>
            <MeasureField
                id="wall-height"
                :value="height"
                :apply="tool.setHeight"
                :placeholder="t('editor.mixed')"
                data-test="height-field"
                @done="emit('done')"
            />
        </div>
        <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="delete-selection"
            @click="remove"
        >
            <Trash2 />
            {{ t('editor.delete') }}
        </Button>
    </section>
</template>
