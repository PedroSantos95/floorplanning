<script setup lang="ts">
import { computed } from 'vue';
import type { VariantSummary } from '@/editor/store/variants';
import { t } from '@/lib/i18n';

/** What tells one variant from another at a glance, in the list and in compare. */
const { variant } = defineProps<{ variant: VariantSummary }>();

const items = computed(() => {
    const count = variant.items.length;

    return count === 1 ? t('variants.item') : t('variants.items', { count });
});
</script>

<template>
    <span
        data-test="variant-facts"
        class="shrink-0 text-xs text-muted-foreground tabular-nums"
        >{{ items }}</span
    >
</template>
