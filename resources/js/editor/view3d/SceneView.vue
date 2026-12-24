<script setup lang="ts">
import { DoorOpen, Footprints, Maximize, Ruler, X } from '@lucide/vue';
import { useStorage } from '@vueuse/core';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import EyeHeightPanel from '@/editor/EyeHeightPanel.vue';
import type { DrawnHome } from '@/editor/model/documents';
import type { DrawnModel } from '@/editor/model/library';
import type { ItemLooks } from '@/editor/model/productItem';
import type { WalkHeights } from '@/editor/store/walkHeights';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { CameraLink } from '@/editor/view3d/cameraLink';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import { useWalk } from '@/editor/view3d/useWalk';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

/** A home in 3D to look at. The camera moves and nothing can be changed. */
const {
    home,
    library,
    looks,
    label,
    link,
    heights,
    visible = true,
} = defineProps<{
    home: DrawnHome;
    /** Where the models of the items come from. */
    library: readonly DrawnModel[];
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
    /** What the picture shows, for people who cannot see it. */
    label: string;
    /** Views with the same link show the home from the same place. */
    link?: CameraLink;
    /** With these one can also walk through the home. */
    heights?: WalkHeights;
    /** Nothing is drawn while the view is hidden. */
    visible?: boolean;
}>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const eyeHeights = useTemplateRef('eyeHeights');
const hasFailed = shallowRef(false);
const showsHeights = shallowRef(false);
// Not `useLocalStorage`, which fails when the browser blocks the storage.
const showsShadows = useStorage('editor.shadows', true);

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

const walk = useWalk({
    scene: () => scene,
    canvas,
    heights,
    focusEyeHeight: () => eyeHeights.value?.focusEyeHeight(),
    onDone: () => undefined,
});
const { phase, problem, isHintShown } = walk;

const hasDoor = computed(() =>
    home.plan.openings.some(({ type }) => type === 'door'),
);
const hint = computed(
    () =>
        problem.value ??
        (phase.value === 'orbit' ? t('walk.hint_look') : walk.hint.value),
);

onMounted(() => {
    try {
        scene = createHomeScene(canvas.value!, {
            read: () => home,
            library,
            looks,
            onWalkEnd: walk.onWalkEnd,
            // Two views beside each other tell it once.
            onModelProblem: () =>
                toast.error(t('editor.view3d_model_failed'), {
                    id: 'view3d_model_failed',
                }),
            link,
        });
        walk.setEyeHeight();
        scene.setShadows(showsShadows.value);
        scene.setVisible(visible);
    } catch (error) {
        console.error(error);
        hasFailed.value = true;
    }

    window.addEventListener('keydown', walk.onKeyDown, { capture: true });
    window.addEventListener('keyup', walk.onKeyUp, { capture: true });
});

watch(
    () => [home.plan, home.items, home.settings],
    () => scene?.refresh(),
);
watch(showsShadows, (shown) => scene?.setShadows(shown));
watch(
    () => visible,
    (isVisible) => {
        if (!isVisible) {
            walk.leave();
        }

        scene?.setVisible(isVisible);
    },
);

onBeforeUnmount(() => {
    window.removeEventListener('keydown', walk.onKeyDown, { capture: true });
    window.removeEventListener('keyup', walk.onKeyUp, { capture: true });
    scene?.dispose();
});

defineExpose({ resetCamera: () => scene?.resetCamera() });
</script>

<template>
    <ViewMessage
        v-if="hasFailed"
        :text="t('editor.view3d_unavailable')"
        is-problem
    />
    <template v-else>
        <canvas
            ref="canvas"
            role="img"
            tabindex="-1"
            :aria-label="label"
            data-test="scene-view"
            :data-phase="phase"
            class="absolute inset-0 size-full touch-none outline-none"
            :class="
                phase === 'choosing'
                    ? 'cursor-crosshair'
                    : 'cursor-grab active:cursor-grabbing'
            "
            @pointerdown.capture="walk.onPointerDown"
            @click="walk.onClick"
        ></canvas>
        <template v-if="heights">
            <div
                class="pointer-events-none absolute top-3 right-3 grid justify-items-end gap-2 *:pointer-events-auto"
            >
                <div
                    v-if="phase !== 'walking'"
                    class="flex items-center gap-1 rounded-lg border bg-background p-1 shadow-sm"
                >
                    <template v-if="phase === 'choosing'">
                        <ToolbarButton
                            :icon="DoorOpen"
                            :name="
                                hasDoor
                                    ? t('walk.at_door')
                                    : t('walk.in_middle')
                            "
                            labelled
                            data-test="walk-start"
                            @click="walk.start()"
                        />
                        <ToolbarButton
                            :icon="X"
                            :name="t('common.cancel')"
                            data-test="walk-cancel"
                            @click="walk.leave"
                        />
                    </template>
                    <template v-else>
                        <ToolbarButton
                            :icon="Footprints"
                            :name="t('walk.walk')"
                            labelled
                            data-test="walk"
                            @click="walk.choose"
                        />
                        <ToolbarButton
                            :icon="Ruler"
                            :name="t('walk.settings')"
                            :aria-pressed="showsHeights"
                            data-test="eye-heights"
                            @click="showsHeights = !showsHeights"
                        />
                        <ToolbarButton
                            :icon="Maximize"
                            :name="t('editor.view3d_reset')"
                            data-test="view3d-reset"
                            @click="scene?.resetCamera()"
                        />
                    </template>
                </div>
                <EyeHeightPanel
                    v-if="phase !== 'orbit' || showsHeights"
                    ref="eyeHeights"
                    :store="heights"
                    :shows-keys="phase === 'walking'"
                    class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                    @done="walk.giveKeysBack"
                />
            </div>
            <Transition
                leave-active-class="transition-opacity duration-1000"
                leave-to-class="opacity-0"
            >
                <p
                    v-if="isHintShown"
                    :role="problem ? 'alert' : 'status'"
                    data-test="view3d-hint"
                    class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm"
                    :class="
                        problem ? 'border-destructive text-destructive' : ''
                    "
                >
                    {{ hint }}
                </p>
            </Transition>
        </template>
    </template>
</template>
