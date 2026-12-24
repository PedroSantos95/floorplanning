<script setup lang="ts">
import { useClipboard } from '@vueuse/core';
import { Check, Copy, Download, ShoppingCart, X } from '@lucide/vue';
import { computed } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { setOwned, shoppingList } from '@/editor/model/shoppingList';
import ShoppingListLine from '@/editor/ShoppingListLine.vue';
import {
    csvFileName,
    formatAmount,
    leftOutTexts,
    listAsCsv,
    listAsText,
    unpricedText,
} from '@/editor/shoppingListTexts';
import type { HomeStore } from '@/editor/store/homeStore';
import { t } from '@/lib/i18n';

/** What the products in the open variant cost and where to buy them. */
const { store } = defineProps<{ store: HomeStore }>();

const emit = defineEmits<{
    close: [];
    /** The user wants to see these items on the plan. */
    show: [itemIds: string[]];
}>();

const variant = computed(() => store.variants.current.value);
const list = computed(() =>
    shoppingList(variant.value, store.products.byId.value),
);

const { copy, copied } = useClipboard({ legacy: true });

function setBuying(productId: number, isBuying: boolean) {
    store.run(({ owned }) => ({
        owned: setOwned(owned, productId, !isBuying),
    }));
}

async function copyList() {
    try {
        await copy(listAsText(list.value, variant.value.name));
    } catch {
        toast.error(t('shopping.copy_failed'));
    }
}

function download() {
    const url = URL.createObjectURL(
        new Blob([listAsCsv(list.value)], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');

    link.href = url;
    link.download = csvFileName(variant.value.name);
    link.click();
    // The browser may start reading it a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
    <aside
        data-test="shopping"
        :aria-label="t('shopping.title')"
        class="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background"
        @keydown.esc="$event.defaultPrevented || emit('close')"
    >
        <div class="flex items-center justify-between py-2 pr-2 pl-4">
            <h2 class="font-medium">{{ t('shopping.title') }}</h2>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8"
                :aria-label="t('shopping.close')"
                data-test="shopping-close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </div>

        <p
            v-if="list.lines.length === 0"
            data-test="shopping-empty"
            class="flex flex-1 gap-2 border-t p-4 text-sm text-muted-foreground"
        >
            <ShoppingCart class="size-5 shrink-0" aria-hidden="true" />
            {{ t('shopping.empty') }}
        </p>
        <template v-else>
            <p class="border-b px-4 pb-3 text-xs text-muted-foreground">
                {{ t('shopping.hint') }}
            </p>
            <!-- The list scrolls by itself, so the plan stays where it is. -->
            <div class="relative min-h-0 flex-1">
                <ul
                    :aria-label="t('shopping.title')"
                    data-test="shopping-list"
                    class="absolute inset-0 [scrollbar-width:thin] divide-y overflow-y-auto dark:scheme-dark"
                >
                    <ShoppingListLine
                        v-for="line in list.lines"
                        :key="line.product.id"
                        :line="line"
                        :products="store.products"
                        @show="emit('show', line.itemIds)"
                        @buying="setBuying(line.product.id, $event)"
                    />
                </ul>
            </div>
        </template>

        <div class="grid gap-1 border-t px-4 py-3 text-sm">
            <div
                v-if="list.lines.length > 0"
                role="status"
                data-test="shopping-totals"
                class="grid gap-1"
            >
                <p
                    v-for="total in list.totals"
                    :key="total.currency"
                    data-test="shopping-total"
                    :data-currency="total.currency"
                    class="flex justify-between gap-2 text-base font-semibold tabular-nums"
                >
                    <span>{{ t('shopping.total') }}</span>
                    <span>{{ formatAmount(total) }}</span>
                </p>
                <p
                    v-if="list.unpriced > 0"
                    data-test="shopping-unpriced"
                    class="text-amber-700 dark:text-amber-400"
                >
                    {{ unpricedText(list.unpriced) }}
                </p>
                <p
                    v-else-if="list.totals.length === 0"
                    data-test="shopping-nothing"
                >
                    {{ t('shopping.nothing_to_buy') }}
                </p>
            </div>
            <p
                v-for="text in leftOutTexts(list)"
                :key="text"
                data-test="shopping-left-out"
                class="text-xs text-muted-foreground"
            >
                {{ text }}
            </p>
            <template v-if="list.lines.length > 0">
                <p class="text-xs text-muted-foreground">
                    {{ t('shopping.prices_hint') }}
                </p>
                <div class="mt-2 grid grid-cols-2 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-test="shopping-copy"
                        @click="copyList"
                    >
                        <Check v-if="copied" />
                        <Copy v-else />
                        <span aria-live="polite">{{
                            copied ? t('shopping.copied') : t('shopping.copy')
                        }}</span>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-test="shopping-csv"
                        @click="download"
                    >
                        <Download />
                        {{ t('shopping.download') }}
                    </Button>
                </div>
            </template>
        </div>
    </aside>
</template>
