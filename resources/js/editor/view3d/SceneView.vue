<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core';
import {
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import type { HomeDocuments } from '@/editor/model/documents';
import type { LibraryModel } from '@/editor/model/library';
import type { CameraLink } from '@/editor/view3d/cameraLink';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

/** A home in 3D to look at. The camera moves and nothing can be changed. */
const { home, library, label, link } = defineProps<{
    home: HomeDocuments;
    /** Where the models of the items come from. */
    library: readonly LibraryModel[];
    /** What the picture shows, for people who cannot see it. */
    label: string;
    /** Views with the same link show the home from the same place. */
    link?: CameraLink;
}>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const hasFailed = shallowRef(false);
const showsShadows = useLocalStorage('editor.shadows', true);

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

onMounted(() => {
    try {
        scene = createHomeScene(canvas.value!, {
            read: () => home,
            library,
            onWalkEnd: () => undefined,
            // Two views beside each other tell it once.
            onModelProblem: () =>
                toast.error(t('editor.view3d_model_failed'), {
                    id: 'view3d_model_failed',
                }),
            link,
        });
        scene.setShadows(showsShadows.value);
    } catch (error) {
        console.error(error);
        hasFailed.value = true;
    }
});

watch(
    () => [home.plan, home.items],
    () => scene?.refresh(),
);
watch(showsShadows, (shown) => scene?.setShadows(shown));

onBeforeUnmount(() => scene?.dispose());

defineExpose({ resetCamera: () => scene?.resetCamera() });
</script>

<template>
    <ViewMessage
        v-if="hasFailed"
        :text="t('editor.view3d_unavailable')"
        is-problem
    />
    <canvas
        v-else
        ref="canvas"
        role="img"
        tabindex="-1"
        :aria-label="label"
        data-test="scene-view"
        class="absolute inset-0 size-full cursor-grab touch-none outline-none active:cursor-grabbing"
    ></canvas>
</template>
