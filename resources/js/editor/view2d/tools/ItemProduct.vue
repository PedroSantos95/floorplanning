<script setup lang="ts">
import { ExternalLink } from '@lucide/vue';
import { computed } from 'vue';
import AiButton from '@/components/AiButton.vue';
import { Label } from '@/components/ui/label';
import { formatCentimetres } from '@/editor/format';
import type { Item } from '@/editor/model/items';
import { ITEM_AXES } from '@/editor/model/itemSize';
import type { LibraryCategory, LibraryModel } from '@/editor/model/library';
import { BOX_ID, groupByCategory } from '@/editor/model/library';
import { matchProduct } from '@/editor/model/matchProduct';
import type { Product } from '@/editor/model/product';
import { formatPrice } from '@/editor/model/product';
import { canHaveModel } from '@/editor/model/productItem';
import type { CustomModelState } from '@/editor/store/customModels';
import { t } from '@/lib/i18n';

/** The product an item stands for, and the model that stands for the product. */
const { item, product, models, custom, showsCustom } = defineProps<{
    item: Item;
    /** Nothing when the product was deleted. */
    product: Product | undefined;
    /** What the user can choose from. */
    models: readonly LibraryModel[];
    /** Building the custom model of the product. */
    custom: CustomModelState | undefined;
    /** The item shows that model now. */
    showsCustom: boolean;
}>();

const emit = defineEmits<{
    change: [modelId: string];
    showCustom: [];
    build: [];
}>();

/** The choice that is not a model of the library. */
const CUSTOM = 'custom:model';

const labelOf = (category: LibraryCategory) =>
    t(`library.category_${category}`);

const isBox = computed(() => item.libraryModelId === BOX_ID);

const isProductSize = computed(
    () => !product || ITEM_AXES.every((axis) => item[axis] === product[axis]),
);

const productSize = computed(() =>
    product
        ? t('library.size', {
              width: product.width / 10,
              depth: product.depth / 10,
              height: product.height / 10,
          })
        : '',
);

const box = computed(() => models.find(({ id }) => id === BOX_ID));

const groups = computed(() =>
    groupByCategory(models.filter(({ id }) => id !== BOX_ID)).map((group) => ({
        label: labelOf(group.category),
        models: group.models.map((model) => ({
            ...model,
            fits: canHaveModel(item, model),
        })),
    })),
);

/** How the model was found, for whoever wonders about it. */
const match = computed(() => product && matchProduct(product, models));

const reason = computed(() => {
    if (!match.value) {
        return [];
    }

    const { categories, source, words, result } = match.value.reason;
    const names = categories.map(labelOf).join(', ');

    return [
        source
            ? t(`item_product.category_from_${source}`, {
                  category: names,
                  words: words.join(', '),
              })
            : t('item_product.category_unknown'),
        ...(result === 'no_category' && !source
            ? []
            : [t(`item_product.result_${result}`)]),
    ];
});

/** There is none yet, or it was built from another photo. */
const canBuild = computed(
    () =>
        custom !== undefined &&
        !(
            product?.customModel &&
            (product.customModel.isOfPhoto || !product.photoUrl)
        ),
);

function change(event: Event) {
    const { value } = event.target as HTMLSelectElement;

    if (value === CUSTOM) {
        emit('showCustom');
    } else {
        emit('change', value);
    }
}
</script>

<template>
    <div
        data-test="item-product"
        class="grid gap-2 border-b pb-3 @max-3xl:col-span-full"
    >
        <div v-if="product" class="flex gap-2.5">
            <img
                v-if="product.photoUrl"
                :src="product.photoUrl"
                :alt="product.name"
                data-test="item-product-photo"
                class="size-16 shrink-0 rounded-md border bg-white object-contain"
            />
            <div class="min-w-0">
                <p
                    class="line-clamp-2 leading-tight font-medium"
                    :title="product.name"
                    data-test="item-product-name"
                >
                    {{ product.name }}
                </p>
                <p
                    v-if="product.price !== null && product.currency"
                    data-test="item-product-price"
                    class="tabular-nums"
                >
                    {{ formatPrice(product.price, product.currency) }}
                </p>
                <a
                    v-if="product.url"
                    :href="product.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-test="item-product-link"
                    class="inline-flex items-center gap-1 text-sky-700 underline underline-offset-2 dark:text-sky-400"
                >
                    {{ t('item_product.shop') }}
                    <ExternalLink class="size-3.5" aria-hidden="true" />
                </a>
            </div>
        </div>
        <p v-else data-test="item-product-deleted">
            {{ t('item_product.deleted') }}
        </p>

        <div v-if="product" class="text-xs text-muted-foreground">
            <span
                data-test="approximate-shape"
                class="mr-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
                >{{ t('item_product.approximate') }}</span
            >
            <span v-if="showsCustom" data-test="item-product-generated">{{
                isProductSize
                    ? t('item_product.generated')
                    : t('item_product.generated_resized')
            }}</span>
            <span
                v-else-if="isProductSize"
                data-test="item-product-exactness"
                >{{ t('item_product.exact_size') }}</span
            >
        </div>

        <div v-if="canBuild && custom" data-test="custom-model">
            <p
                v-if="product?.customModel"
                class="mb-1.5 text-xs text-muted-foreground"
                data-test="custom-model-new-photo"
            >
                {{ t('custom_model.new_photo') }}
            </p>
            <AiButton
                size="sm"
                :working="custom.working"
                :problem="custom.problem"
                :disabled-reason="custom.disabledReason"
                @press="emit('build')"
            >
                {{
                    product?.customModel
                        ? t('custom_model.build_again')
                        : t('custom_model.build')
                }}
            </AiButton>
            <p class="text-xs text-muted-foreground">
                {{ t('custom_model.build_help') }}
            </p>
        </div>

        <p
            v-if="!isProductSize"
            role="status"
            data-test="item-product-resized"
            class="text-xs text-amber-700 dark:text-amber-400"
        >
            {{ t('item_product.resized', { size: productSize }) }}
        </p>

        <div class="grid grid-cols-[auto_1fr] items-center gap-2">
            <Label for="item-model">{{ t('item_product.model') }}</Label>
            <!-- The size and the product stay, whatever is chosen. -->
            <select
                id="item-model"
                :value="showsCustom ? CUSTOM : item.libraryModelId"
                data-test="item-model"
                class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:scheme-dark"
                @change="change"
            >
                <option v-if="product?.customModel" :value="CUSTOM">
                    {{ t('item_product.custom') }}
                </option>
                <option v-if="box" :value="box.id">
                    {{
                        product?.photoUrl
                            ? t('item_product.box_photo', { name: box.name })
                            : box.name
                    }}
                </option>
                <optgroup
                    v-for="group in groups"
                    :key="group.label"
                    :label="group.label"
                >
                    <option
                        v-for="model in group.models"
                        :key="model.id"
                        :value="model.id"
                        :disabled="
                            !model.fits && model.id !== item.libraryModelId
                        "
                    >
                        {{
                            model.fits
                                ? model.name
                                : t('item_product.no_fit', { name: model.name })
                        }}
                    </option>
                </optgroup>
            </select>
        </div>

        <details
            v-if="match && !showsCustom"
            class="text-xs"
            data-test="match-reason"
        >
            <summary class="cursor-pointer text-muted-foreground">
                {{
                    isBox && match.model?.id === BOX_ID
                        ? t('item_product.why_box')
                        : t('item_product.why')
                }}
            </summary>
            <p v-for="line in reason" :key="line" class="mt-1">{{ line }}</p>
            <ol v-if="match.reason.candidates.length > 0" class="mt-1">
                <li
                    v-for="{ model, difference, fits } in match.reason
                        .candidates"
                    :key="model.id"
                    class="flex justify-between gap-2 tabular-nums"
                    :class="{ 'font-medium': model.id === match.model?.id }"
                >
                    <span>{{ model.name }}</span>
                    <span>{{
                        fits
                            ? difference.toFixed(2)
                            : t('item_product.too_different')
                    }}</span>
                </li>
            </ol>
            <p
                v-if="match.reason.candidates.length > 0"
                class="mt-1 text-muted-foreground"
            >
                {{ t('item_product.difference_hint') }}
            </p>
        </details>
    </div>
</template>
