<script setup lang="ts">
import { Pencil, Plus } from '@lucide/vue';
import { computed, shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import type { LibraryDrags } from '@/editor/libraryDrag';
import type { LibraryModel } from '@/editor/model/library';
import { matchProduct } from '@/editor/model/matchProduct';
import type { Product } from '@/editor/model/product';
import { formatPrice } from '@/editor/model/product';
import { newProductItem } from '@/editor/model/productItem';
import type { ProductList } from '@/editor/store/productList';
import { t } from '@/lib/i18n';

/** The saved products, to drag onto the plan like the models of the library. */
const { found, products, library, drags } = defineProps<{
    /** The products to show. */
    found: Product[];
    products: ProductList;
    library: readonly LibraryModel[];
    drags: LibraryDrags;
}>();

const emit = defineEmits<{
    place: [product: Product];
    edit: [product: Product];
}>();

/** The library stays in reach below a long list. */
const FEW = 5;

const showsAll = shallowRef(false);

const cards = computed(() =>
    (showsAll.value ? found : found.slice(0, FEW)).map((product) => ({
        product,
        pictureUrl:
            product.photoUrl ??
            matchProduct(product, library).model?.pictureUrl ??
            '',
        size: t('library.size', {
            width: product.width / 10,
            depth: product.depth / 10,
            height: product.height / 10,
        }),
    })),
);

function start(product: Product, pictureUrl: string, event: PointerEvent) {
    // Known already, unless the photo is still loading.
    const colour = products.colourOf(product);
    const item = newProductItem(product, library, colour, 'new');

    if (item) {
        drags.start({ item, pictureUrl }, event);
    }
}
</script>

<template>
    <section data-test="my-products">
        <h3 class="sticky top-0 z-10 bg-background py-2 text-sm font-medium">
            {{ t('library.my_products') }}
        </h3>
        <p
            v-if="found.length === 0"
            class="pb-2 text-sm text-muted-foreground"
            data-test="my-products-empty"
        >
            {{ t('library.my_products_empty') }}
        </p>
        <ul class="grid gap-2">
            <li
                v-for="{ product, pictureUrl, size } in cards"
                :key="product.id"
                :data-test="`my-product-${product.id}`"
                class="flex cursor-grab items-center gap-2 rounded-lg border p-2 select-none hover:border-sky-500 active:cursor-grabbing"
                @pointerdown="start(product, pictureUrl, $event)"
            >
                <img
                    :src="pictureUrl"
                    alt=""
                    width="56"
                    height="56"
                    loading="lazy"
                    draggable="false"
                    class="size-14 shrink-0 rounded-md bg-white object-contain"
                    @load="products.findColour(product)"
                />
                <div class="min-w-0 flex-1">
                    <p
                        class="line-clamp-2 text-sm leading-tight"
                        :title="product.name"
                    >
                        {{ product.name }}
                    </p>
                    <p class="mt-0.5 text-xs text-muted-foreground">
                        {{ size }}
                    </p>
                    <p
                        v-if="product.price !== null && product.currency"
                        class="text-xs text-muted-foreground tabular-nums"
                    >
                        {{ formatPrice(product.price, product.currency) }}
                    </p>
                </div>
                <div class="grid shrink-0 gap-1" @pointerdown.stop>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        class="size-7"
                        :aria-label="
                            t('product.place_named', { name: product.name })
                        "
                        :title="t('product.place')"
                        data-test="my-product-place"
                        @click="emit('place', product)"
                    >
                        <Plus />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        class="size-7"
                        :aria-label="
                            t('product.edit_named', { name: product.name })
                        "
                        :title="t('product.edit')"
                        data-test="my-product-edit"
                        @click="emit('edit', product)"
                    >
                        <Pencil />
                    </Button>
                </div>
            </li>
        </ul>
        <Button
            v-if="found.length > FEW"
            type="button"
            variant="ghost"
            size="sm"
            class="mt-1 w-full"
            data-test="my-products-all"
            @click="showsAll = !showsAll"
        >
            {{
                showsAll
                    ? t('library.my_products_fewer')
                    : t('library.my_products_all', { count: found.length })
            }}
        </Button>
    </section>
</template>
