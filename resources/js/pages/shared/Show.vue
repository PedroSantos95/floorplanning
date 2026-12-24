<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Maximize } from '@lucide/vue';
import {
    computed,
    defineAsyncComponent,
    h,
    shallowRef,
    toRaw,
    useTemplateRef,
} from 'vue';
import AppLogoIcon from '@/components/AppLogoIcon.vue';
import { withCustomModels } from '@/editor/model/customModel';
import { footprintOf } from '@/editor/model/footprint';
import { boundsOf } from '@/editor/model/geometry';
import { itemLooks } from '@/editor/model/productItem';
import type { SharedHome } from '@/editor/model/sharedHome';
import type { WalkSettings } from '@/editor/model/walkSettings';
import { createViewerHeights } from '@/editor/store/viewerHeights';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import PlanView from '@/editor/view2d/PlanView.vue';
import { useViewport } from '@/editor/view2d/useViewport';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import type { ViewMode } from '@/editor/viewMode';
import ViewSwitch from '@/editor/ViewSwitch.vue';
import { t } from '@/lib/i18n';

/**
 * What someone with a share link sees. Nobody has to sign in here, so this page
 * has no store, saves nothing and sends nothing.
 */
const props = defineProps<{
    home: SharedHome;
    /** The defaults, for someone who has not set their own height here yet. */
    walkSettings: WalkSettings;
}>();

const SceneView = defineAsyncComponent({
    loader: () => import('@/editor/view3d/SceneView.vue'),
    loadingComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_loading') }),
    errorComponent: () =>
        h(ViewMessage, { text: t('editor.view3d_failed'), isProblem: true }),
});

const mode = shallowRef<ViewMode>('3d');
const heights = createViewerHeights(toRaw(props.walkSettings));

const frame = useTemplateRef<HTMLDivElement>('frame');
const viewport = useViewport(frame, () =>
    boundsOf([
        ...props.home.plan.vertices,
        ...props.home.items.flatMap(footprintOf),
    ]),
);

/** An item names its custom model by the place in the list. */
const customModels = computed(
    () =>
        new Map(
            props.home.items.flatMap(({ id, customModel }) =>
                customModel === undefined
                    ? []
                    : [[id, props.home.customModels[customModel]] as const],
            ),
        ),
);

/** No products are sent here, so there are no photos and names of products. */
const looks = computed(() =>
    itemLooks(props.home.library, undefined, ({ id }) =>
        customModels.value.get(id),
    ),
);

const models = computed(() =>
    withCustomModels(props.home.library, looks.value.customOf),
);
</script>

<template>
    <Head :title="t('shared.title')" />

    <main class="flex h-svh flex-col gap-3 bg-background p-4">
        <header class="flex items-center gap-3">
            <AppLogoIcon class="size-6 shrink-0" />
            <h1 class="shrink-0 text-xl font-semibold tracking-tight">
                {{ t('shared.title') }}
            </h1>
            <p class="truncate text-sm text-muted-foreground max-sm:hidden">
                {{ t('shared.hint') }}
            </p>
            <ViewSwitch
                v-model="mode"
                :modes="['3d', '2d']"
                class="ml-auto shrink-0"
            />
        </header>
        <div
            ref="frame"
            class="relative min-h-0 flex-1 overflow-hidden rounded-xl border bg-background"
        >
            <!-- It stays, so that the camera is where it was. -->
            <div v-show="mode === '3d'" class="absolute inset-0">
                <SceneView
                    :home="home"
                    :library="home.library"
                    :looks="looks"
                    :label="t('shared.view3d')"
                    :heights="heights"
                    :visible="mode === '3d'"
                />
            </div>
            <template v-if="mode === '2d'">
                <PlanView
                    :plan="home.plan"
                    :items="home.items"
                    :models="models"
                    :looks="looks"
                    :label="t('shared.plan')"
                    :viewport="viewport"
                />
                <div
                    class="absolute top-3 right-3 rounded-lg border bg-background p-1 shadow-sm"
                >
                    <ToolbarButton
                        :icon="Maximize"
                        :name="t('editor.fit')"
                        data-test="plan-fit"
                        @click="viewport.fit"
                    />
                </div>
            </template>
        </div>
    </main>
</template>
