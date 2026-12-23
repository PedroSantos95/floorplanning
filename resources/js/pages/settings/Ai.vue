<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Plug, Unplug } from '@lucide/vue';
import { computed } from 'vue';
import Heading from '@/components/Heading.vue';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { t } from '@/lib/i18n';
import { settings } from '@/routes/ai';

const props = defineProps<{
    aiConnected: boolean;
    /** False when the app is set to run without AI. */
    switchedOn: boolean;
    provider: string;
    calls: { today: number; total: number };
}>();

defineOptions({
    layout: {
        breadcrumbs: [
            {
                title: t('ai.title'),
                href: settings(),
            },
        ],
    },
});

const help = computed(() => {
    if (props.aiConnected) {
        return t('ai.connected_help', { provider: props.provider });
    }

    return props.switchedOn
        ? t('ai.missing_help', { provider: props.provider })
        : t('ai.off_help');
});
</script>

<template>
    <Head :title="t('ai.title')" />

    <h1 class="sr-only">{{ t('ai.title') }}</h1>

    <div class="space-y-6">
        <Heading
            variant="small"
            :title="t('ai.title')"
            :description="t('ai.description')"
        />

        <Alert data-test="ai-status">
            <Plug v-if="aiConnected" />
            <Unplug v-else />
            <AlertTitle>
                {{ aiConnected ? t('ai.connected') : t('ai.not_connected') }}
            </AlertTitle>
            <AlertDescription>{{ help }}</AlertDescription>
        </Alert>

        <section class="space-y-3">
            <h2 class="text-sm font-medium">{{ t('ai.calls') }}</h2>
            <dl class="grid max-w-xs grid-cols-2 gap-4">
                <div class="rounded-lg border p-4">
                    <dt class="text-sm text-muted-foreground">
                        {{ t('ai.calls_today') }}
                    </dt>
                    <dd
                        class="text-2xl font-semibold tabular-nums"
                        data-test="ai-calls-today"
                    >
                        {{ calls.today }}
                    </dd>
                </div>
                <div class="rounded-lg border p-4">
                    <dt class="text-sm text-muted-foreground">
                        {{ t('ai.calls_total') }}
                    </dt>
                    <dd
                        class="text-2xl font-semibold tabular-nums"
                        data-test="ai-calls-total"
                    >
                        {{ calls.total }}
                    </dd>
                </div>
            </dl>
            <p class="text-sm text-muted-foreground">
                {{ t('ai.calls_help') }}
            </p>
        </section>
    </div>
</template>
