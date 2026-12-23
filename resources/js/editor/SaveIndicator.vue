<script setup lang="ts">
import { Check, CircleAlert, LoaderCircle } from '@lucide/vue';
import { computed } from 'vue';
import type { SaveState } from '@/editor/store/autosave';
import { t } from '@/lib/i18n';

const { state } = defineProps<{ state: SaveState }>();

const view = computed(
    () =>
        ({
            saved: { icon: Check, text: t('editor.saved') },
            saving: { icon: LoaderCircle, text: t('editor.saving') },
            not_saved: { icon: CircleAlert, text: t('editor.not_saved') },
        })[state.status],
);
</script>

<template>
    <p
        role="status"
        data-test="save-status"
        class="flex items-center gap-1.5 text-sm"
        :class="state.problem ? 'text-destructive' : 'text-muted-foreground'"
    >
        <component
            :is="view.icon"
            class="size-4"
            :class="{ 'animate-spin': state.status === 'saving' }"
        />
        {{ view.text }}
    </p>
</template>
