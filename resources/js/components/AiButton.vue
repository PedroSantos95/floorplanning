<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { computed, useId } from 'vue';
import { Button } from '@/components/ui/button';
import type { ButtonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';

/**
 * Every button that calls the AI is one of these. Its text says that it uses
 * AI. Without a connection it is disabled and says so.
 */
const props = defineProps<{
    working: boolean;
    /** Why the last call gave nothing. */
    problem?: string;
    /** Why this button cannot be used now, for a reason of the feature. */
    disabledReason?: string;
    variant?: ButtonVariants['variant'];
    size?: ButtonVariants['size'];
}>();

const emit = defineEmits<{ press: [] }>();

const page = usePage();
const noteId = useId();

const reason = computed(() =>
    page.props.aiConnected ? props.disabledReason : t('ai.not_connected'),
);
const note = computed(() => reason.value ?? props.problem);
</script>

<template>
    <div class="space-y-1.5">
        <Button
            type="button"
            :variant="variant ?? 'outline'"
            :size="size"
            :disabled="working || reason !== undefined"
            :aria-describedby="note ? noteId : undefined"
            data-test="ai-button"
            @click="emit('press')"
        >
            <Spinner v-if="working" />
            <template v-if="working">{{ t('ai.working') }}</template>
            <slot v-else />
        </Button>
        <p
            :id="noteId"
            role="status"
            class="text-sm"
            :class="reason ? 'text-muted-foreground' : 'text-destructive'"
            data-test="ai-note"
        >
            <template v-if="!working">{{ note }}</template>
        </p>
    </div>
</template>
