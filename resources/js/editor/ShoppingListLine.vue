<script setup lang="ts">
import { ExternalLink, ImageOff, Pencil, RefreshCw } from '@lucide/vue';
import { computed, nextTick, shallowRef, useId, useTemplateRef } from 'vue';
import { toast } from 'vue-sonner';
import InputError from '@/components/InputError.vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { CURRENCIES, parsePrice, priceText } from '@/editor/model/product';
import type { Price, ShoppingLine } from '@/editor/model/shoppingList';
import {
    isSamePrice,
    newPriceOf,
    priceOf,
    shopOf,
} from '@/editor/model/shoppingList';
import { formatAmount, priceOrigin } from '@/editor/shoppingListTexts';
import type { ProductList } from '@/editor/store/productList';
import { readProduct, statusOf, updatePrice } from '@/editor/store/products';
import type { TranslationKey } from '@/lib/i18n';
import { t } from '@/lib/i18n';

/** One product of the shopping list. */
const { line, products } = defineProps<{
    line: ShoppingLine;
    products: ProductList;
}>();

const emit = defineEmits<{
    show: [];
    buying: [isBuying: boolean];
}>();

const id = useId();
const shop = computed(() => shopOf(line.product));

const busy = shallowRef<'read' | 'save'>();
const problem = shallowRef<string>();
const message = shallowRef<string>();
/** The price in the shop, while the user decides about the one they typed. */
const offered = shallowRef<Price>();

const isEditing = shallowRef(false);
const text = shallowRef('');
const currency = shallowRef('EUR');
const isWrong = shallowRef(false);
const field = useTemplateRef<InstanceType<typeof Input>>('field');

/** Run one request at a time and put what goes wrong into words. */
async function run(name: 'read' | 'save', work: () => Promise<void>) {
    if (busy.value) {
        return;
    }

    busy.value = name;
    problem.value = undefined;
    message.value = undefined;

    try {
        await work();
    } catch (error) {
        // Deleted in another window. Its line goes away with it.
        if (statusOf(error) === 404) {
            products.remove(line.product.id);
            toast.error(t('product.not_there'));
        } else {
            problem.value = t('product.failed');
        }
    } finally {
        busy.value = undefined;
    }
}

async function store(price: Price | undefined, isReadAgain: boolean) {
    const saved = await updatePrice(
        line.product.id,
        price ?? { price: null, currency: null },
        isReadAgain,
    );

    // This panel may be closed by now, and the product deleted.
    if (products.byId.value.has(saved.id)) {
        products.put(saved);
    }

    offered.value = undefined;
}

async function edit() {
    const { product } = line;

    offered.value = undefined;
    problem.value = undefined;
    message.value = undefined;
    text.value = priceText(product.price, product.currency);
    currency.value = product.currency ?? currency.value;
    isWrong.value = false;
    isEditing.value = true;
    await nextTick();
    (field.value?.$el as HTMLInputElement | undefined)?.select();
}

function save() {
    const price = text.value.trim()
        ? parsePrice(text.value, currency.value)
        : null;

    isWrong.value = price === undefined;

    if (price === undefined) {
        return;
    }

    const typed = priceOf({ price, currency: currency.value });

    if (isSamePrice(typed, line.each)) {
        isEditing.value = false;

        return;
    }

    void run('save', async () => {
        await store(typed, false);
        isEditing.value = false;
    });
}

function readAgain() {
    const { url } = line.product;

    if (!url) {
        return;
    }

    offered.value = undefined;
    void run('read', async () => {
        const answer = await readProduct(url, true);

        if (answer.status !== 'read') {
            problem.value =
                answer.status === 'failed'
                    ? t(`product.failed_${answer.reason}` as TranslationKey)
                    : t('product.failed');

            return;
        }

        const { product, each: before } = line;
        const found = newPriceOf(product, answer.reading);

        if (found.action === 'keep') {
            message.value = t(
                before ? 'shopping.no_price_kept' : 'shopping.no_price',
            );
        } else if (found.action === 'ask') {
            offered.value = found.price;
        } else {
            await store(found.price, true);
            message.value = !before
                ? t('shopping.price_found')
                : isSamePrice(before, found.price)
                  ? t('shopping.price_same')
                  : t('shopping.price_changed', {
                        before: formatAmount(before),
                    });
        }
    });
}

function useShopPrice() {
    const price = offered.value;

    if (price) {
        void run('save', () => store(price, true));
    }
}
</script>

<template>
    <li
        data-test="shopping-line"
        :data-id="line.product.id"
        :data-owned="line.isOwned"
        class="flex gap-2 px-3 py-2.5"
    >
        <Checkbox
            :id="`${id}-buy`"
            :model-value="!line.isOwned"
            :aria-label="t('shopping.buy', { name: line.product.name })"
            :title="t('shopping.buy', { name: line.product.name })"
            data-test="shopping-buy"
            class="mt-1"
            @update:model-value="emit('buying', $event === true)"
        />
        <div class="min-w-0 flex-1">
            <button
                type="button"
                :title="t('shopping.show')"
                data-test="shopping-show"
                class="flex w-full cursor-pointer gap-2 rounded-md text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                :class="{ 'opacity-60': line.isOwned }"
                @click="emit('show')"
            >
                <img
                    v-if="line.product.photoUrl"
                    :src="line.product.photoUrl"
                    alt=""
                    loading="lazy"
                    data-test="shopping-photo"
                    class="size-12 shrink-0 rounded-md border bg-white object-contain"
                />
                <span
                    v-else
                    class="flex size-12 shrink-0 items-center justify-center rounded-md border border-dashed text-muted-foreground"
                >
                    <ImageOff class="size-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                    <span
                        class="line-clamp-2 leading-tight font-medium wrap-break-word"
                        data-test="shopping-name"
                        >{{ line.product.name }}</span
                    >
                    <span
                        class="mt-0.5 flex justify-between gap-2 tabular-nums"
                    >
                        <span data-test="shopping-quantity"
                            >{{ line.itemIds.length }} ×
                            {{
                                line.each
                                    ? formatAmount(line.each)
                                    : t('shopping.price_unknown')
                            }}</span
                        >
                        <span
                            v-if="line.total"
                            data-test="shopping-line-total"
                            class="font-medium"
                            :class="{ 'line-through': line.isOwned }"
                            >{{ formatAmount(line.total) }}</span
                        >
                    </span>
                </span>
            </button>

            <p
                class="mt-1 text-xs text-muted-foreground"
                data-test="shopping-origin"
            >
                <template v-if="line.isOwned"
                    >{{ t('shopping.owned') }} · </template
                >{{ priceOrigin(line) }}
            </p>

            <form
                v-if="isEditing"
                novalidate
                class="mt-1.5 grid gap-1.5"
                data-test="shopping-price-form"
                @submit.prevent="save"
                @keydown.esc.stop.prevent="isEditing = false"
            >
                <div class="grid grid-cols-[1fr_5rem] gap-1.5">
                    <Input
                        ref="field"
                        v-model="text"
                        inputmode="decimal"
                        autocomplete="off"
                        class="h-8 tabular-nums"
                        :aria-label="t('product.price')"
                        :aria-invalid="isWrong || undefined"
                        data-test="shopping-price"
                    />
                    <select
                        v-model="currency"
                        :aria-label="t('product.currency')"
                        data-test="shopping-currency"
                        class="h-8 rounded-md border border-input bg-transparent px-1.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 dark:scheme-dark"
                    >
                        <option v-for="code in CURRENCIES" :key="code">
                            {{ code }}
                        </option>
                    </select>
                </div>
                <InputError
                    :message="isWrong ? t('product.error_price') : undefined"
                />
                <div class="flex gap-1.5">
                    <Button
                        type="submit"
                        size="sm"
                        class="h-7"
                        :disabled="busy !== undefined"
                        data-test="shopping-price-save"
                        >{{ t('common.save') }}</Button
                    >
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        class="h-7"
                        @click="isEditing = false"
                        >{{ t('common.cancel') }}</Button
                    >
                </div>
            </form>

            <div
                v-if="offered && line.each"
                role="status"
                data-test="shopping-offer"
                class="mt-1.5 grid gap-1.5 rounded-md border p-2 text-xs"
            >
                <p>
                    {{
                        t('shopping.offer', {
                            shop: formatAmount(offered),
                            typed: formatAmount(line.each),
                        })
                    }}
                </p>
                <div class="flex flex-wrap gap-1.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        class="h-7"
                        :disabled="busy !== undefined"
                        data-test="shopping-use-shop"
                        @click="useShopPrice"
                        >{{ t('shopping.use_shop') }}</Button
                    >
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        class="h-7"
                        :disabled="busy !== undefined"
                        data-test="shopping-keep-mine"
                        @click="offered = undefined"
                        >{{ t('shopping.keep_mine') }}</Button
                    >
                </div>
            </div>

            <p
                v-if="problem"
                role="alert"
                data-test="shopping-problem"
                class="mt-1 text-xs text-destructive"
            >
                {{ problem }}
            </p>
            <p
                v-else-if="message"
                role="status"
                data-test="shopping-message"
                class="mt-1 text-xs"
            >
                {{ message }}
            </p>

            <div v-if="!isEditing" class="mt-1 flex items-center gap-1 text-xs">
                <a
                    v-if="shop"
                    :href="shop.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    :title="t('shopping.open', { shop: shop.name })"
                    data-test="shopping-link"
                    class="inline-flex min-w-0 items-center gap-1 text-sky-700 underline underline-offset-2 dark:text-sky-400"
                >
                    <span class="truncate">{{ shop.name }}</span>
                    <ExternalLink class="size-3 shrink-0" aria-hidden="true" />
                </a>
                <span v-else class="text-muted-foreground">{{
                    t('shopping.no_shop')
                }}</span>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="ml-auto size-7 shrink-0"
                    :aria-label="
                        t('shopping.correct', { name: line.product.name })
                    "
                    :title="t('shopping.correct_price')"
                    :disabled="busy !== undefined"
                    data-test="shopping-edit"
                    @click="edit"
                >
                    <Pencil />
                </Button>
                <Button
                    v-if="shop"
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="h-7 shrink-0 px-2 text-xs"
                    :aria-label="
                        t('shopping.read_again', { name: line.product.name })
                    "
                    :disabled="busy !== undefined"
                    data-test="shopping-again"
                    @click="readAgain"
                >
                    <Spinner v-if="busy === 'read'" />
                    <RefreshCw v-else />
                    {{ t('product.read_again') }}
                </Button>
            </div>
        </div>
    </li>
</template>
