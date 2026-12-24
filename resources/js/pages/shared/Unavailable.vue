<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import AppLogoIcon from '@/components/AppLogoIcon.vue';
import { t } from '@/lib/i18n';
</script>

<template>
    <Head :title="t('shared.unavailable_title')" />

    <main
        class="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 text-center"
        data-test="shared-unavailable"
    >
        <AppLogoIcon class="size-9" />
        <div class="max-w-md space-y-2">
            <h1 class="text-2xl font-semibold tracking-tight">
                {{ t('shared.unavailable_title') }}
            </h1>
            <p class="text-muted-foreground">
                {{ t('shared.unavailable_description') }}
            </p>
        </div>
    </main>
</template>
