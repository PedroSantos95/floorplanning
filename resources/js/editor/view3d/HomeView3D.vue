<script setup lang="ts">
import { Maximize } from '@lucide/vue';
import {
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import type { HomeStore } from '@/editor/store/homeStore';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

const { store, visible } = defineProps<{
    store: HomeStore;
    /** Nothing is drawn while the view is hidden. */
    visible: boolean;
}>();

/** Gives the keyboard back to the plan. */
const emit = defineEmits<{ done: [] }>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const hasFailed = shallowRef(false);

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

onMounted(() => {
    try {
        scene = createHomeScene(canvas.value!, () => ({
            plan: store.plan.value,
            items: store.items.value,
        }));
        scene.setVisible(visible);
    } catch (error) {
        console.error(error);
        hasFailed.value = true;
    }
});

watch([store.plan, store.items], () => scene?.refresh(), { flush: 'sync' });
watch(
    () => visible,
    (isVisible) => scene?.setVisible(isVisible),
);

onBeforeUnmount(() => scene?.dispose());

function reset() {
    scene?.resetCamera();
    emit('done');
}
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
            :aria-label="t('editor.view3d')"
            data-test="view3d"
            class="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing"
        ></canvas>
        <div
            class="absolute top-3 right-3 rounded-lg border bg-background p-1 shadow-sm"
        >
            <ToolbarButton
                :icon="Maximize"
                :name="t('editor.view3d_reset')"
                data-test="view3d-reset"
                @click="reset"
            />
        </div>
        <p
            class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm"
        >
            {{ t('editor.view3d_hint') }}
        </p>
    </template>
</template>
