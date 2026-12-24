<script setup lang="ts">
import { Maximize, Pencil, X } from '@lucide/vue';
import {
    computed,
    defineAsyncComponent,
    h,
    onMounted,
    shallowRef,
    useTemplateRef,
} from 'vue';
import { Button } from '@/components/ui/button';
import { withCustomModels } from '@/editor/model/customModel';
import { footprintOf } from '@/editor/model/footprint';
import { boundsOf } from '@/editor/model/geometry';
import type { LibraryModel } from '@/editor/model/library';
import { imageCorners } from '@/editor/model/planImage';
import type { ItemLooks } from '@/editor/model/productItem';
import type { HomeStore } from '@/editor/store/homeStore';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import VariantFacts from '@/editor/VariantFacts.vue';
import PlanView from '@/editor/view2d/PlanView.vue';
import { useViewport } from '@/editor/view2d/useViewport';
import { createCameraLink } from '@/editor/view3d/cameraLink';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import ViewSwitch from '@/editor/ViewSwitch.vue';
import { t } from '@/lib/i18n';

/**
 * Two variants of the home side by side, only to look at. Both sides show the
 * same place from the same direction. Everything it made goes with it.
 */
const { store, library, looks } = defineProps<{
    store: HomeStore;
    library: readonly LibraryModel[];
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
}>();

const models = withCustomModels(library, looks.customOf);

const section = useTemplateRef<HTMLElement>('section');

// So that Escape works at once.
onMounted(() => section.value?.focus({ preventScroll: true }));

const mode = defineModel<'2d' | '3d'>('mode', { required: true });

const emit = defineEmits<{
    close: [];
    /** The user wants to change this variant. */
    edit: [variantId: number];
}>();

/** The page has loaded it already when the 3D view was opened before. */
const SceneView = defineAsyncComponent({
    loader: () => import('@/editor/view3d/SceneView.vue'),
    loadingComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_loading') }),
    errorComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_failed'), isProblem: true }),
});

const { list, current } = store.variants;

/** The open variant and the one after it, or before it when it is the last. */
const chosen = shallowRef(firstTwo());

function firstTwo(): number[] {
    const ids = list.value.map(({ id }) => id);
    const at = ids.indexOf(current.value.id);

    return [ids[at], ids[at + 1] ?? ids[at - 1]];
}

const sides = computed(() =>
    chosen.value.flatMap(
        (id) => list.value.find((entry) => entry.id === id) ?? [],
    ),
);

/** The other side gets the old one when both would show the same. */
function choose(side: number, id: number) {
    const before = chosen.value[side];

    chosen.value = chosen.value.map((entry, index) =>
        index === side ? id : entry === id ? before : entry,
    );
}

const image = computed(() =>
    store.planImage.value?.placement.hidden ? undefined : store.planImage.value,
);

// Both sides have the same size, so one place on the screen does for both.
const frames = useTemplateRef<HTMLDivElement[]>('frames');
const viewport = useViewport(
    computed(() => frames.value?.[0] ?? null),
    () =>
        boundsOf([
            ...store.plan.value.vertices,
            ...sides.value.flatMap(({ items }) => items.flatMap(footprintOf)),
            ...(image.value ? imageCorners(image.value) : []),
        ]),
);

const cameras = createCameraLink();
const scenes = useTemplateRef<{ resetCamera: () => void }[]>('scenes');

function fit() {
    if (mode.value === '2d') {
        viewport.fit();
    } else {
        // The other one follows.
        scenes.value?.[0]?.resetCamera();
    }
}
</script>

<template>
    <section
        ref="section"
        tabindex="-1"
        data-test="compare"
        :aria-label="t('variants.compare_title')"
        class="flex min-w-0 flex-1 flex-col gap-3 outline-none"
        @keydown.esc="emit('close')"
    >
        <div class="flex items-center gap-3">
            <h2 class="font-medium">{{ t('variants.compare_title') }}</h2>
            <p class="truncate text-sm text-muted-foreground">
                {{ t('variants.compare_hint') }}
            </p>
            <ToolbarButton
                :icon="Maximize"
                :name="
                    mode === '2d' ? t('editor.fit') : t('editor.view3d_reset')
                "
                class="ml-auto border shadow-sm"
                data-test="compare-fit"
                @click="fit"
            />
            <ViewSwitch v-model="mode" :modes="['2d', '3d']" class="shrink-0" />
            <Button
                type="button"
                variant="outline"
                size="sm"
                data-test="compare-close"
                @click="emit('close')"
            >
                <X />
                {{ t('variants.compare_close') }}
            </Button>
        </div>

        <div class="grid min-h-0 flex-1 grid-cols-2 gap-4">
            <div
                v-for="(variant, side) in sides"
                :key="side"
                data-test="compare-side"
                :data-id="variant.id"
                class="flex min-w-0 flex-col gap-2"
            >
                <div class="flex items-center gap-3">
                    <select
                        :value="variant.id"
                        :aria-label="t('variants.compare_side')"
                        data-test="compare-variant"
                        class="h-8 min-w-0 truncate rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        @change="
                            choose(
                                side,
                                Number(
                                    ($event.target as HTMLSelectElement).value,
                                ),
                            )
                        "
                    >
                        <option
                            v-for="option in list"
                            :key="option.id"
                            :value="option.id"
                        >
                            {{ option.name }}
                        </option>
                    </select>
                    <VariantFacts
                        :variant="variant"
                        :products="store.products.byId.value"
                        class="min-w-0"
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        class="ml-auto shrink-0"
                        data-test="compare-edit"
                        @click="emit('edit', variant.id)"
                    >
                        <Pencil />
                        {{ t('variants.edit') }}
                    </Button>
                </div>
                <div
                    ref="frames"
                    class="relative min-h-0 flex-1 overflow-hidden rounded-xl border bg-background"
                >
                    <PlanView
                        v-if="mode === '2d'"
                        :plan="store.plan.value"
                        :items="variant.items"
                        :image="image"
                        :models="models"
                        :looks="looks"
                        :label="
                            t('variants.compare_plan', { name: variant.name })
                        "
                        :viewport="viewport"
                    />
                    <SceneView
                        v-else
                        ref="scenes"
                        :home="{
                            plan: store.plan.value,
                            items: variant.items,
                            settings: store.settings.value,
                        }"
                        :library="library"
                        :looks="looks"
                        :label="
                            t('variants.compare_view3d', { name: variant.name })
                        "
                        :link="cameras"
                    />
                </div>
            </div>
        </div>
    </section>
</template>
