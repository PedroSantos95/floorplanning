<script setup lang="ts">
import { Button } from '@/components/ui/button';
import type { ViewMode } from '@/editor/viewMode';
import { VIEW_MODES } from '@/editor/viewMode';
import { t } from '@/lib/i18n';

const { modes = VIEW_MODES } = defineProps<{ modes?: readonly ViewMode[] }>();

const mode = defineModel<ViewMode>({ required: true });
</script>

<template>
    <div
        role="group"
        :aria-label="t('editor.view')"
        class="flex items-center gap-1 rounded-lg border bg-background p-1 shadow-sm"
    >
        <Button
            v-for="option in modes"
            :key="option"
            type="button"
            variant="ghost"
            size="sm"
            :aria-pressed="option === mode"
            :data-test="`view-${option}`"
            class="aria-pressed:bg-sky-600 aria-pressed:text-white"
            @click="mode = option"
        >
            {{ t(`editor.view_${option}`) }}
        </Button>
    </div>
</template>
