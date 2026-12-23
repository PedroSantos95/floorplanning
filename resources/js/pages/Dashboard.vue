<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { House } from '@lucide/vue';
import EmptyPage from '@/components/EmptyPage.vue';
import { t } from '@/lib/i18n';
import { dashboard } from '@/routes';

defineOptions({
    layout: {
        breadcrumbs: [{ title: t('nav.homes'), href: dashboard() }],
    },
});
</script>

<template>
    <Head :title="t('nav.homes')" />

    <EmptyPage
        :title="t('nav.homes')"
        :empty-title="t('homes.empty_title')"
        :empty-description="t('homes.empty_description')"
        :icon="House"
    />
</template>
