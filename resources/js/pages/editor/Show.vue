<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import PlaceholderView from '@/editor/view3d/PlaceholderView.vue';
import { t } from '@/lib/i18n';
import { editor } from '@/routes';

defineOptions({
    layout: {
        breadcrumbs: [{ title: t('nav.editor'), href: editor() }],
    },
});
</script>

<template>
    <Head :title="t('nav.editor')" />

    <div class="flex flex-1 flex-col p-4">
        <PlaceholderView
            class="min-h-80 flex-1 rounded-xl border border-sidebar-border/70 bg-muted/40 dark:border-sidebar-border"
        />
    </div>
</template>
