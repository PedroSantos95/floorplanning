<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Armchair, Link } from '@lucide/vue';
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
import { createLibraryDrags } from '@/editor/libraryDrag';
import LibraryPanel from '@/editor/LibraryPanel.vue';
import type { Item, Variant } from '@/editor/model/items';
import type { LibraryModel } from '@/editor/model/library';
import type { Home, Plan } from '@/editor/model/plan';
import type { WalkSettings } from '@/editor/model/walkSettings';
import ProductPanel from '@/editor/ProductPanel.vue';
import SaveIndicator from '@/editor/SaveIndicator.vue';
import SaveProblemAlert from '@/editor/SaveProblemAlert.vue';
import { combineSaveStates } from '@/editor/store/autosave';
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
const panel = shallowRef<'library' | 'product'>();

/** Once opened, this panel stays and keeps what the user has typed. */
const hasOpenedProduct = shallowRef(false);

function togglePanel(name: 'library' | 'product') {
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
            <PlanEditor
                v-show="shows2D"
                ref="planEditor"
                :store="store"
                :settings="home.settings"
                :library="library"
                :library-drags="libraryDrags"
                :visible="shows2D"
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
                    :visible="shows3D"
                    @done="focusPlan"
                />
            </div>
        </div>
    </div>
</template>
