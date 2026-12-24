<script setup lang="ts">
import { computed } from 'vue';
import type { ProductsById } from '@/editor/model/productItem';
import { shoppingList } from '@/editor/model/shoppingList';
import { totalText } from '@/editor/shoppingListTexts';
import type { VariantSummary } from '@/editor/store/variants';
import { t } from '@/lib/i18n';

/** What tells one variant from another at a glance, in the list and in compare. */
const { variant, products } = defineProps<{
    variant: VariantSummary;
    products: ProductsById;
}>();

const items = computed(() => {
    const count = variant.items.length;

    return count === 1 ? t('variants.item') : t('variants.items', { count });
});

/** What is still to buy for it, as in its shopping list. */
const total = computed(() => totalText(shoppingList(variant, products)));
</script>

<template>
    <span
        data-test="variant-facts"
        class="text-xs text-muted-foreground tabular-nums"
        >{{ items
        }}<span v-if="total" data-test="variant-total">
            · {{ total }}</span
        ></span
    >
</template>
