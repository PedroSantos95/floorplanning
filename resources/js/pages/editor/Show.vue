<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Armchair, Columns2, Link, TriangleAlert } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import {
    computed,
    defineAsyncComponent,
    h,
    nextTick,
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { Button } from '@/components/ui/button';
import { useAiCall } from '@/composables/useAiCall';
import CompareView from '@/editor/CompareView.vue';
import FitChecksPanel from '@/editor/FitChecksPanel.vue';
import { createLibraryDrags } from '@/editor/libraryDrag';
import LibraryPanel from '@/editor/LibraryPanel.vue';
import { footprintOf } from '@/editor/model/footprint';
import { boundsOf } from '@/editor/model/geometry';
import type { Item, Variant } from '@/editor/model/items';
import type { LibraryModel } from '@/editor/model/library';
import type { Home, Plan } from '@/editor/model/plan';
import type { WalkSettings } from '@/editor/model/walkSettings';
import type { Warning } from '@/editor/model/warnings';
import { segmentOf } from '@/editor/model/wallSegments';
import ProductPanel from '@/editor/ProductPanel.vue';
import SaveIndicator from '@/editor/SaveIndicator.vue';
import SaveProblemAlert from '@/editor/SaveProblemAlert.vue';
import ShareDialog from '@/editor/ShareDialog.vue';
import { combineSaveStates } from '@/editor/store/autosave';
import { createDetection } from '@/editor/store/detection';
import { createHomeStore } from '@/editor/store/homeStore';
import { createWalkSettings } from '@/editor/store/walkSettings';
import VariantPicker from '@/editor/VariantPicker.vue';
import PlanEditor from '@/editor/view2d/PlanEditor.vue';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import type { ViewMode } from '@/editor/viewMode';
import ViewSwitch from '@/editor/ViewSwitch.vue';
import { t } from '@/lib/i18n';
import { guardLeaving } from '@/lib/leaveGuard';
import { dashboard } from '@/routes';
import { show } from '@/routes/homes';
import { detect } from '@/routes/homes/image';

const props = defineProps<{
    home: Home;
    variants: Variant[];
    openVariantId: number;
    library: LibraryModel[];
    walkSettings: WalkSettings;
}>();

defineOptions({
    layout: ({ home }: { home: Home }) => ({
        breadcrumbs: [
            { title: t('nav.homes'), href: dashboard() },
            { title: home.name, href: show(home.id) },
        ],
    }),
});

const store = createHomeStore(
    props.home,
    props.variants,
    props.openVariantId,
    props.library,
);
const walkSettings = createWalkSettings(props.walkSettings);
const { ask, ...call } = useAiCall();
const detection = createDetection({
    store,
    settings: props.home.settings,
    call: {
        ...call,
        ask: (planImage, again) =>
            ask(detect({ home: props.home.id, planImage }), { again }),
    },
});
const saveState = computed(() =>
    combineSaveStates([store.saveState.value, walkSettings.saveState.value]),
);

/** Three.js is large, so it is fetched when the 3D view is first opened. */
const HomeView3D = defineAsyncComponent({
    loader: () => import('@/editor/view3d/HomeView3D.vue'),
    loadingComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_loading') }),
    errorComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_failed'), isProblem: true }),
});

const mode = shallowRef<ViewMode>('2d');

/** How the two variants are shown while they are compared. */
const compareMode = shallowRef<'2d' | '3d'>();
const isComparing = computed(() => compareMode.value !== undefined);

// The editor stays as it is behind the comparison, but it is hidden.
const shows2D = computed(() => !isComparing.value && mode.value !== '3d');
const shows3D = computed(() => !isComparing.value && mode.value !== '2d');

/** Once opened, the 3D view stays and keeps its camera while it is hidden. */
const hasOpened3D = shallowRef(false);

const planEditor = useTemplateRef('planEditor');

function focusPlan() {
    if (shows2D.value) {
        planEditor.value?.focus();
    }
}

watch([mode, isComparing], async () => {
    hasOpened3D.value ||= shows3D.value;
    await nextTick();
    focusPlan();
});

function compare() {
    compareMode.value = mode.value === '3d' ? '3d' : '2d';
}

function endCompare(editId?: number) {
    compareMode.value = undefined;

    if (editId !== undefined) {
        store.variants.open(editId);
    }
}

const libraryDrags = createLibraryDrags();

/** One panel at a time stands beside the plan. */
type PanelName = 'library' | 'product' | 'fit';

const panel = shallowRef<PanelName>();

/** Once opened, this panel stays and keeps what the user has typed. */
const hasOpenedProduct = shallowRef(false);

function togglePanel(name: PanelName) {
    if (panel.value === name) {
        closePanel();
    } else {
        panel.value = name;
        hasOpenedProduct.value ||= name === 'product';
    }
}

function closePanel() {
    panel.value = undefined;
    focusPlan();
}

const openWarnings = computed(() => store.fitChecks.warnings.value.length);

/** Belongs to the browser and not to the home, like the shadows. */
const showsWarnings = useLocalStorage('editor.warnings', true);

/** Shade which floor a person can get to. */
const showsReach = useLocalStorage('editor.reach', false);

const modelNames = new Map(props.library.map(({ id, name }) => [id, name]));

function nameOf({ libraryModelId: id }: Item): string {
    return modelNames.get(id) ?? id;
}

function itemName(id: string): string {
    const item = store.items.value.find((entry) => entry.id === id);

    return item ? nameOf(item) : '';
}

/** Select what a warning is about and bring it in view. */
async function showWarning({ about, area, isFloor }: Warning) {
    const ids = new Set(about.map(({ id }) => id));
    const { plan } = store;
    const bounds = boundsOf([
        ...store.items.value
            .filter(({ id }) => ids.has(id))
            .flatMap((item) => footprintOf(item)),
        ...plan.value.walls
            .filter(({ id }) => ids.has(id))
            .flatMap(({ id }) => {
                const segment = segmentOf(plan.value, id);

                return segment ? [segment.start, segment.end] : [];
            }),
        ...area.flat(),
    ]);

    showsReach.value ||= isFloor ?? false;

    // Only the plan shows where it is.
    if (!shows2D.value) {
        mode.value = '2d';
        await nextTick();
    }

    store.select(about);

    if (bounds) {
        planEditor.value?.showSelection(bounds);
    }
}

let removeGuard: (() => void) | undefined;

onMounted(() => {
    removeGuard = guardLeaving(
        () => saveState.value.status !== 'saved',
        t('editor.leave'),
    );

    // With `npm run dev` the browser console can change the home:
    // homeStore.setPlan({ ...homeStore.plan.value, walls: [] })
    if (import.meta.env.DEV) {
        Object.assign(window, {
            homeStore: {
                ...store,
                setPlan: (plan: Plan) => store.run(() => ({ plan })),
                setItems: (items: Item[]) => store.run(() => ({ items })),
            },
        });
    }
});

onBeforeUnmount(() => {
    removeGuard?.();
    libraryDrags.dispose();
    store.dispose();
    walkSettings.dispose();
});

/** Give up the unsaved changes and load what is stored. */
function reload() {
    removeGuard?.();
    window.location.reload();
}
</script>

<template>
    <Head :title="home.name" />

    <div class="flex flex-1 flex-col gap-4 p-4">
        <header class="flex items-center gap-3">
            <h1 class="truncate text-xl font-semibold tracking-tight">
                {{ home.name }}
            </h1>
            <template v-if="!isComparing">
                <VariantPicker :variants="store.variants" @done="focusPlan" />
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="shrink-0 border shadow-sm"
                    :disabled="store.variants.list.value.length < 2"
                    :title="
                        store.variants.list.value.length < 2
                            ? t('variants.compare_one')
                            : undefined
                    "
                    data-test="compare-open"
                    @click="compare"
                >
                    <Columns2 />
                    {{ t('variants.compare') }}
                </Button>
                <ShareDialog
                    :home-id="home.id"
                    :variant="store.variants.current.value"
                    @done="focusPlan"
                />
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="ml-auto shrink-0 border shadow-sm aria-pressed:bg-sky-600 aria-pressed:text-white"
                    :aria-pressed="panel === 'fit'"
                    :aria-label="t('fit.count', { count: openWarnings })"
                    data-test="fit-toggle"
                    @click="togglePanel('fit')"
                >
                    <TriangleAlert />
                    {{ t('fit.title') }}
                    <span
                        data-test="fit-count"
                        class="min-w-5 rounded-full px-1.5 text-center text-xs leading-5 tabular-nums"
                        :class="
                            openWarnings > 0
                                ? 'bg-orange-700 text-white'
                                : 'bg-muted text-muted-foreground'
                        "
                        >{{ openWarnings }}</span
                    >
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="shrink-0 border shadow-sm aria-pressed:bg-sky-600 aria-pressed:text-white"
                    :aria-pressed="panel === 'product'"
                    data-test="product-toggle"
                    @click="togglePanel('product')"
                >
                    <Link />
                    {{ t('product.title') }}
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="shrink-0 border shadow-sm aria-pressed:bg-sky-600 aria-pressed:text-white"
                    :aria-pressed="panel === 'library'"
                    data-test="library-toggle"
                    @click="togglePanel('library')"
                >
                    <Armchair />
                    {{ t('library.title') }}
                </Button>
                <ViewSwitch v-model="mode" class="shrink-0" />
            </template>
            <SaveIndicator
                :state="saveState"
                class="w-24 shrink-0 justify-end"
                :class="{ 'ml-auto': isComparing }"
            />
        </header>

        <SaveProblemAlert
            v-if="saveState.problem"
            :problem="saveState.problem"
            @reload="reload"
        />

        <CompareView
            v-if="compareMode"
            v-model:mode="compareMode"
            :store="store"
            :library="library"
            :name-of="nameOf"
            @close="endCompare()"
            @edit="endCompare"
        />
        <div v-show="!isComparing" class="flex min-h-96 flex-1 gap-4">
            <LibraryPanel
                v-if="panel === 'library'"
                :library="library"
                :drags="libraryDrags"
                class="w-72 shrink-0"
                @close="closePanel"
            />
            <ProductPanel
                v-if="hasOpenedProduct"
                v-show="panel === 'product'"
                :visible="panel === 'product'"
                class="w-80 shrink-0"
                @close="closePanel"
            />
            <FitChecksPanel
                v-if="panel === 'fit'"
                v-model:shows-on-plan="showsWarnings"
                v-model:shows-reach="showsReach"
                :store="store"
                :item-name="itemName"
                class="w-72 shrink-0"
                @close="closePanel"
                @show="showWarning"
            />
            <PlanEditor
                v-show="shows2D"
                ref="planEditor"
                :store="store"
                :settings="home.settings"
                :detection="detection"
                :library="library"
                :library-drags="libraryDrags"
                :visible="shows2D"
                :paused="isComparing"
                :shows-warnings="showsWarnings"
                :shows-reach="showsReach"
                class="min-w-0 flex-1"
            />
            <div
                v-if="hasOpened3D"
                v-show="shows3D"
                class="relative min-w-0 flex-1 overflow-hidden rounded-xl border bg-background"
            >
                <HomeView3D
                    :store="store"
                    :walk-settings="walkSettings"
                    :library="library"
                    :library-drags="libraryDrags"
                    :visible="shows3D"
                    :alone="!shows2D"
                    @done="focusPlan"
                    @select="planEditor?.showSelection()"
                />
            </div>
        </div>
    </div>
</template>
