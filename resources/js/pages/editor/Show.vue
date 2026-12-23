<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Armchair, Link, TriangleAlert } from '@lucide/vue';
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
import { combineSaveStates } from '@/editor/store/autosave';
import { createDetection } from '@/editor/store/detection';
import { createHomeStore } from '@/editor/store/homeStore';
import { createWalkSettings } from '@/editor/store/walkSettings';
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
    variant: Variant;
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

const store = createHomeStore(props.home, props.variant, props.library);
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
const shows2D = computed(() => mode.value !== '3d');
const shows3D = computed(() => mode.value !== '2d');

/** Once opened, the 3D view stays and keeps its camera while it is hidden. */
const hasOpened3D = shallowRef(false);

const planEditor = useTemplateRef('planEditor');

function focusPlan() {
    if (shows2D.value) {
        planEditor.value?.focus();
    }
}

watch(mode, async () => {
    hasOpened3D.value ||= shows3D.value;
    await nextTick();
    focusPlan();
});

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

function itemName(id: string): string {
    const model = store.items.value.find(
        (item) => item.id === id,
    )?.libraryModelId;

    return modelNames.get(model ?? '') ?? model ?? '';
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
            <span class="text-sm text-muted-foreground">{{
                variant.name
            }}</span>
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
            <SaveIndicator
                :state="saveState"
                class="w-24 shrink-0 justify-end"
            />
        </header>

        <SaveProblemAlert
            v-if="saveState.problem"
            :problem="saveState.problem"
            @reload="reload"
        />

        <div class="flex min-h-96 flex-1 gap-4">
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
