<script setup lang="ts">
import { Armchair, ImagePlus, X } from '@lucide/vue';
import {
    computed,
    nextTick,
    onBeforeUnmount,
    reactive,
    ref,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import AiButton from '@/components/AiButton.vue';
import InputError from '@/components/InputError.vue';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { useAiCall } from '@/composables/useAiCall';
import { formatDate } from '@/editor/format';
import limits from '@/editor/model/limits.json';
import type { Product, ProductReading } from '@/editor/model/product';
import {
    CURRENCIES,
    ordersOf,
    parsePrice,
    parseProductSize,
    priceText,
    PRODUCT_AXES,
    productSizeText,
} from '@/editor/model/product';
import type { ProductList } from '@/editor/store/productList';
import {
    createProduct,
    deleteProduct,
    readProduct,
    statusOf,
    updateProduct,
} from '@/editor/store/products';
import type { TranslationKey } from '@/lib/i18n';
import { t } from '@/lib/i18n';
import { findSize } from '@/routes/products';

const {
    visible,
    products,
    placing = false,
} = defineProps<{
    visible: boolean;
    products: ProductList;
    /** A product is on its way to the plan. */
    placing?: boolean;
}>();

const emit = defineEmits<{
    close: [];
    saved: [product: Product];
    deleted: [id: number];
    place: [product: Product];
}>();

const address = shallowRef('');
const busy = shallowRef<'read' | 'save' | 'delete'>();

/** What went wrong, and what went well. */
const problem = shallowRef<string>();
const message = shallowRef<string>();

const isFormOpen = shallowRef(false);

/** The page the form was filled from, until it is saved. */
const reading = shallowRef<ProductReading>();
/** The saved product the form is about. */
const stored = shallowRef<Product>();
/** The address of a page that could not be read, kept with the product. */
const typedUrl = shallowRef<string | null>(null);

const form = reactive({
    name: '',
    price: '',
    currency: 'EUR',
    width: '',
    depth: '',
    height: '',
    colour: '',
});
const errors = ref<Record<string, string>>({});

const photo = shallowRef<File | null>(null);
const photoUrl = shallowRef<string | null>(null);

const { working, problem: aiProblem, ask } = useAiCall();
const aiNote = shallowRef<string>();

const addressField = useTemplateRef<InstanceType<typeof Input>>('addressField');
const photoField = useTemplateRef<HTMLInputElement>('photoField');

watch(
    () => visible,
    async (isVisible) => {
        if (isVisible) {
            await nextTick();
            (addressField.value?.$el as HTMLInputElement | undefined)?.focus();
        }
    },
    { immediate: true },
);

/** What the form was filled with, to see whether the user changed it. */
const filled = shallowRef('');

const isChanged = computed(
    () =>
        reading.value !== undefined ||
        photo.value !== null ||
        photoUrl.value !== (stored.value?.photoUrl ?? null) ||
        JSON.stringify(form) !== filled.value,
);

const isSizeMissing = computed(() =>
    PRODUCT_AXES.some((axis) => form[axis].trim() === ''),
);

/** Sizes that the page names without saying which is which. */
const assign = computed(() => {
    const open = stored.value ? null : reading.value?.assign;

    return open?.axes.every((axis) => form[axis].trim() === '') ? open : null;
});

const notes = computed(() =>
    (reading.value?.notes ?? [])
        // The size of a product that is read again is the one it had.
        .filter((note) => !stored.value || note === 'photo_failed')
        .map((note) => t(`product.${note}`)),
);

const status = computed(() => {
    if (reading.value) {
        return `${t('product.read_on', { date: formatDate(reading.value.readAt) })} ${t('product.check')}`;
    }

    if (!stored.value) {
        return undefined;
    }

    return stored.value.readAt
        ? t('product.stored', { date: formatDate(stored.value.readAt) })
        : t('product.stored_typed');
});

function fill(values: ProductReading | Product | undefined, old?: Product) {
    form.name = values?.name ?? old?.name ?? '';
    // A price without its currency, or the reverse, would be another price.
    const priced = values?.price != null ? values : old;
    form.price = priceText(priced?.price ?? null, priced?.currency ?? null);
    form.currency = priced?.currency ?? form.currency;
    form.colour = values?.colour ?? old?.colour ?? '';

    for (const axis of PRODUCT_AXES) {
        form[axis] = productSizeText(values?.[axis] ?? old?.[axis] ?? null);
    }

    setPhoto(null, values?.photoUrl ?? old?.photoUrl ?? null);
    filled.value = JSON.stringify(form);
    errors.value = {};
    aiNote.value = undefined;
    isFormOpen.value = true;
}

/**
 * The price of the open product was changed in the shopping list. This form is
 * still there behind it, and saving it must not bring the old price back.
 */
watch(
    () => stored.value && products.byId.value.get(stored.value.id),
    (product, before) => {
        const old = stored.value;

        if (!product || product.id !== before?.id || product === old || !old) {
            return;
        }

        const price = {
            price: priceText(product.price, product.currency),
            currency: product.currency ?? form.currency,
        };

        // What the user or the page has put there since then stays.
        if (
            form.price === priceText(old.price, old.currency) &&
            form.currency === (old.currency ?? form.currency)
        ) {
            Object.assign(form, price);
        }

        filled.value = JSON.stringify({
            ...(JSON.parse(filled.value) as typeof form),
            ...price,
        });
        stored.value = product;
    },
);

function setPhoto(file: File | null, url: string | null) {
    if (photoUrl.value?.startsWith('blob:')) {
        URL.revokeObjectURL(photoUrl.value);
    }

    photo.value = file;
    photoUrl.value = url;
}

onBeforeUnmount(() => setPhoto(null, null));

/** Run one request at a time and put what goes wrong into words. */
async function run(
    name: 'read' | 'save' | 'delete',
    work: () => Promise<void>,
) {
    if (busy.value) {
        return;
    }

    busy.value = name;
    problem.value = undefined;
    message.value = undefined;

    try {
        await work();
    } catch (error) {
        const isGone = statusOf(error) === 404;

        // Deleted in another window.
        if (isGone && stored.value && name !== 'read') {
            emit('deleted', stored.value.id);
        }

        problem.value = isGone ? t('product.not_there') : t('product.failed');
    } finally {
        busy.value = undefined;
    }
}

function read(url: string, again = false) {
    return run('read', async () => {
        const answer = await readProduct(url, again);

        if (answer.status === 'stored') {
            reading.value = undefined;
            stored.value = answer.product;
            fill(answer.product);
        } else if (answer.status === 'read') {
            stored.value = again ? stored.value : undefined;
            reading.value = answer.reading;
            fill(answer.reading, stored.value);
        } else {
            problem.value = t(
                `product.failed_${answer.reason}` as TranslationKey,
            );

            // What is on the form stays when a page cannot be read again.
            if (!again) {
                typeByHand(
                    [
                        'invalid_address',
                        'unsafe_address',
                        'unknown_host',
                    ].includes(answer.reason)
                        ? null
                        : url,
                );
                message.value = t('product.type_instead');
            }
        }
    });
}

function typeByHand(url: string | null = null) {
    reading.value = undefined;
    stored.value = undefined;
    typedUrl.value = url;
    fill(undefined);
}

function readAgain() {
    const url = reading.value?.url ?? stored.value?.url;

    if (url) {
        void read(url, true);
    }
}

function assignSizes(axes: (typeof PRODUCT_AXES)[number][]) {
    const sizes = assign.value?.sizes ?? [];
    axes.forEach((axis, i) => (form[axis] = productSizeText(sizes[i])));
}

async function askForSize() {
    const page = reading.value;

    if (!page) {
        return;
    }

    aiNote.value = undefined;
    const answer = await ask(findSize(), { url: page.url });

    // The user may have gone on to another product in the meantime.
    if (!answer || reading.value !== page) {
        return;
    }

    let found = 0;

    for (const axis of PRODUCT_AXES) {
        const size = answer[axis];

        if (typeof size === 'number') {
            found++;

            if (form[axis].trim() === '') {
                form[axis] = productSizeText(size);
            }
        }
    }

    aiNote.value = t(
        found === 0
            ? 'product.ai_nothing'
            : found < 3
              ? 'product.ai_partly'
              : 'product.ai_found',
    );
}

function choosePhoto(event: Event) {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    // The same file can be chosen again after it was removed.
    field.value = '';

    if (file) {
        setPhoto(file, URL.createObjectURL(file));
        delete errors.value.photo;
    }
}

function save() {
    const price = form.price.trim()
        ? parsePrice(form.price, form.currency)
        : null;
    const [width, depth, height] = PRODUCT_AXES.map((axis) =>
        parseProductSize(form[axis]),
    );
    const name = form.name.trim();
    const wrong: Record<string, string> = {};

    if (!name) {
        wrong.name = t('product.error_name');
    }

    if (price === undefined) {
        wrong.price = t('product.error_price');
    }

    if (!width || !depth || !height) {
        wrong.size = t('product.error_size', {
            max: limits.itemSize.max / 10,
        });
    }

    errors.value = wrong;

    if (!name || price === undefined || !width || !depth || !height) {
        return;
    }

    const values = {
        name,
        price,
        currency: price === null ? null : form.currency,
        width,
        depth,
        height,
        colour: form.colour.trim() || null,
        category: reading.value?.category ?? stored.value?.category ?? null,
        photo: photo.value,
        withoutPhoto: photoUrl.value === null,
    };

    void run('save', async () => {
        const answer = stored.value
            ? await updateProduct(
                  stored.value.id,
                  values,
                  reading.value !== undefined,
              )
            : await createProduct(values, reading.value?.url ?? typedUrl.value);

        if ('errors' in answer) {
            errors.value = Object.fromEntries(
                Object.entries(answer.errors).map(([key, [text]]) => [
                    ['width', 'depth', 'height'].includes(key) ? 'size' : key,
                    text,
                ]),
            );

            return;
        }

        reading.value = undefined;
        stored.value = answer.product;
        fill(answer.product);
        message.value = t('product.saved');
        emit('saved', answer.product);
    });
}

function remove() {
    const product = stored.value;

    if (
        product &&
        window.confirm(t('product.delete_confirm', { name: product.name }))
    ) {
        void run('delete', async () => {
            await deleteProduct(product.id);
            emit('deleted', product.id);
            startOver();
            message.value = t('product.deleted');
        });
    }
}

/** Show a saved product, also one that was typed without an address. */
function open(product: Product) {
    if (!busy.value) {
        startOver();
        stored.value = product;
        fill(product);
    }
}

defineExpose({ open });

function startOver() {
    reading.value = undefined;
    stored.value = undefined;
    isFormOpen.value = false;
    address.value = '';
    problem.value = undefined;
    message.value = undefined;
    setPhoto(null, null);
    (addressField.value?.$el as HTMLInputElement | undefined)?.focus();
}
</script>

<template>
    <aside
        data-test="product"
        :aria-label="t('product.title')"
        class="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background"
        @keydown.esc.stop.prevent="emit('close')"
    >
        <div class="flex items-center justify-between py-2 pr-2 pl-4">
            <h2 class="font-medium">{{ t('product.title') }}</h2>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8"
                :aria-label="t('product.close')"
                data-test="product-close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </div>

        <form
            class="flex gap-2 border-b px-4 pb-3"
            novalidate
            @submit.prevent="read(address)"
        >
            <Input
                ref="addressField"
                v-model="address"
                type="url"
                inputmode="url"
                autocomplete="off"
                :aria-label="t('product.address')"
                :placeholder="t('product.address_placeholder')"
                :disabled="busy !== undefined"
                data-test="product-address"
            />
            <Button
                type="submit"
                :disabled="busy !== undefined || !address.trim()"
                data-test="product-read"
            >
                {{ t('product.read') }}
            </Button>
        </form>

        <!-- The form scrolls by itself, so the plan stays where it is. -->
        <div class="relative min-h-0 flex-1">
            <div
                class="absolute inset-0 [scrollbar-width:thin] space-y-4 overflow-y-auto p-4 dark:scheme-dark"
            >
                <Alert
                    v-if="problem"
                    variant="destructive"
                    data-test="product-problem"
                >
                    <AlertDescription>{{ problem }}</AlertDescription>
                </Alert>

                <p
                    role="status"
                    class="text-sm text-muted-foreground empty:hidden"
                    data-test="product-status"
                >
                    <template v-if="busy === 'read'"
                        ><Spinner class="mr-1.5 inline" />{{
                            t('product.reading')
                        }}</template
                    ><template v-else-if="message">{{ message }}</template
                    ><template v-else-if="isFormOpen && status">{{
                        status
                    }}</template
                    ><template v-else-if="!isFormOpen">{{
                        t('product.hint')
                    }}</template>
                </p>

                <Button
                    v-if="!isFormOpen"
                    type="button"
                    variant="outline"
                    size="sm"
                    :disabled="busy !== undefined"
                    data-test="product-by-hand"
                    @click="typeByHand()"
                >
                    {{ t('product.by_hand') }}
                </Button>

                <form
                    v-else
                    class="space-y-4"
                    novalidate
                    data-test="product-form"
                    @submit.prevent="save"
                >
                    <div class="flex items-center gap-3">
                        <img
                            v-if="photoUrl"
                            :src="photoUrl"
                            :alt="form.name || t('product.photo')"
                            class="size-28 shrink-0 rounded-lg border bg-white object-contain"
                            data-test="product-photo"
                        />
                        <div
                            v-else
                            class="flex size-28 shrink-0 items-center justify-center rounded-lg border border-dashed text-muted-foreground"
                        >
                            <ImagePlus aria-hidden="true" />
                        </div>
                        <div class="space-y-1">
                            <input
                                ref="photoField"
                                type="file"
                                accept="image/*"
                                class="sr-only"
                                tabindex="-1"
                                :aria-label="t('product.photo')"
                                data-test="product-photo-file"
                                @change="choosePhoto"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                @click="photoField?.click()"
                            >
                                {{
                                    photoUrl
                                        ? t('product.photo_change')
                                        : t('product.photo_choose')
                                }}
                            </Button>
                            <Button
                                v-if="photoUrl"
                                type="button"
                                variant="ghost"
                                size="sm"
                                data-test="product-photo-remove"
                                @click="setPhoto(null, null)"
                            >
                                {{ t('product.photo_remove') }}
                            </Button>
                        </div>
                    </div>
                    <InputError :message="errors.photo" />

                    <p
                        v-for="note in notes"
                        :key="note"
                        class="text-sm text-amber-700 dark:text-amber-400"
                        data-test="product-note"
                    >
                        {{ note }}
                    </p>

                    <div class="grid gap-1.5">
                        <Label for="product-name">{{
                            t('product.name')
                        }}</Label>
                        <Input
                            id="product-name"
                            v-model="form.name"
                            autocomplete="off"
                            :maxlength="limits.productName"
                            :aria-invalid="!!errors.name || undefined"
                        />
                        <InputError :message="errors.name" />
                    </div>

                    <div class="grid gap-1.5">
                        <div class="grid grid-cols-[1fr_5.5rem] gap-2">
                            <div class="grid gap-1.5">
                                <Label for="product-price"
                                    >{{ t('product.price') }}
                                    <span
                                        class="font-normal text-muted-foreground"
                                        >({{ t('product.optional') }})</span
                                    ></Label
                                >
                                <Input
                                    id="product-price"
                                    v-model="form.price"
                                    inputmode="decimal"
                                    autocomplete="off"
                                    class="tabular-nums"
                                    :aria-invalid="!!errors.price || undefined"
                                />
                            </div>
                            <div class="grid gap-1.5">
                                <Label for="product-currency">{{
                                    t('product.currency')
                                }}</Label>
                                <select
                                    id="product-currency"
                                    v-model="form.currency"
                                    class="h-9 rounded-md border border-input bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 dark:scheme-dark"
                                >
                                    <option
                                        v-for="code in CURRENCIES"
                                        :key="code"
                                    >
                                        {{ code }}
                                    </option>
                                </select>
                            </div>
                        </div>
                        <InputError
                            :message="errors.price ?? errors.currency"
                        />
                    </div>

                    <fieldset class="grid gap-1.5">
                        <legend class="mb-1.5 text-sm font-medium">
                            {{ t('product.size_in') }}
                        </legend>
                        <div
                            v-if="assign"
                            class="mb-2 space-y-2 rounded-lg border p-3 text-sm"
                            data-test="product-assign"
                        >
                            <p>
                                {{
                                    t('product.assign', {
                                        sizes: assign.sizes
                                            .map(productSizeText)
                                            .join(' × '),
                                    })
                                }}
                            </p>
                            <div class="grid gap-1.5">
                                <Button
                                    v-for="axes in ordersOf(assign.axes)"
                                    :key="axes.join()"
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    :data-test="`product-order-${axes.join('-')}`"
                                    @click="assignSizes(axes)"
                                >
                                    {{
                                        axes
                                            .map((axis) => t(`product.${axis}`))
                                            .join(' × ')
                                    }}
                                </Button>
                            </div>
                        </div>
                        <div class="grid grid-cols-3 gap-2">
                            <div
                                v-for="axis in PRODUCT_AXES"
                                :key="axis"
                                class="grid gap-1.5"
                            >
                                <Label
                                    :for="`product-${axis}`"
                                    class="font-normal"
                                    >{{ t(`product.${axis}`) }}</Label
                                >
                                <Input
                                    :id="`product-${axis}`"
                                    v-model="form[axis]"
                                    inputmode="decimal"
                                    autocomplete="off"
                                    class="tabular-nums"
                                    :aria-invalid="
                                        (errors.size &&
                                            !parseProductSize(form[axis])) ||
                                        undefined
                                    "
                                />
                            </div>
                        </div>
                        <InputError :message="errors.size" />
                        <template v-if="reading && (isSizeMissing || working)">
                            <p
                                v-if="!assign && !aiNote"
                                class="text-sm text-muted-foreground"
                            >
                                {{ t('product.size_missing') }}
                            </p>
                            <AiButton
                                class="mt-1"
                                size="sm"
                                :working="working"
                                :problem="aiProblem"
                                @press="askForSize"
                            >
                                {{ t('product.find_size') }}
                            </AiButton>
                        </template>
                        <p
                            v-if="aiNote"
                            role="status"
                            class="text-sm text-amber-700 dark:text-amber-400"
                            data-test="product-ai-note"
                        >
                            {{ aiNote }}
                        </p>
                    </fieldset>

                    <div class="grid gap-1.5">
                        <Label for="product-colour"
                            >{{ t('product.colour') }}
                            <span class="font-normal text-muted-foreground"
                                >({{ t('product.optional') }})</span
                            ></Label
                        >
                        <Input
                            id="product-colour"
                            v-model="form.colour"
                            autocomplete="off"
                            :maxlength="limits.productText"
                        />
                    </div>

                    <InputError :message="errors.url ?? errors.category" />

                    <div v-if="stored" class="space-y-1.5">
                        <Button
                            type="button"
                            class="w-full"
                            :disabled="
                                busy !== undefined || placing || isChanged
                            "
                            data-test="product-place"
                            @click="emit('place', stored)"
                        >
                            <Armchair />
                            {{ t('product.place') }}
                        </Button>
                        <p class="text-xs text-muted-foreground">
                            {{
                                isChanged
                                    ? t('product.place_save_first')
                                    : t('product.place_hint')
                            }}
                        </p>
                    </div>

                    <div class="flex flex-wrap gap-2">
                        <Button
                            type="submit"
                            :variant="stored ? 'outline' : 'default'"
                            :disabled="busy !== undefined"
                            data-test="product-save"
                        >
                            {{
                                busy === 'save'
                                    ? t('product.saving')
                                    : t('product.save')
                            }}
                        </Button>
                        <Button
                            v-if="reading || stored?.url"
                            type="button"
                            variant="outline"
                            :disabled="busy !== undefined"
                            data-test="product-again"
                            @click="readAgain"
                        >
                            {{ t('product.read_again') }}
                        </Button>
                        <Button
                            v-if="stored"
                            type="button"
                            variant="ghost"
                            class="text-destructive"
                            :disabled="busy !== undefined"
                            data-test="product-delete"
                            @click="remove"
                        >
                            {{ t('product.delete') }}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            :disabled="busy !== undefined"
                            data-test="product-new"
                            @click="startOver"
                        >
                            {{ t('product.new') }}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    </aside>
</template>
