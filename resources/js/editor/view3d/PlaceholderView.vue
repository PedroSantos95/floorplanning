<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import type { PlaceholderScene } from '@/editor/view3d/placeholderScene';
import { createPlaceholderScene } from '@/editor/view3d/placeholderScene';
import { t } from '@/lib/i18n';

const canvas = useTemplateRef('canvas');
const failed = ref(false);

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: PlaceholderScene | undefined;

onMounted(() => {
    try {
        scene = createPlaceholderScene(canvas.value!);
    } catch (error) {
        console.error(error);
        failed.value = true;
    }
});

onBeforeUnmount(() => scene?.dispose());
</script>

<template>
    <div class="relative overflow-hidden">
        <canvas
            v-show="!failed"
            ref="canvas"
            role="img"
            :aria-label="t('editor.preview_label')"
            class="absolute inset-0 size-full"
        ></canvas>
        <p
            v-if="failed"
            role="alert"
            class="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground"
        >
            {{ t('editor.preview_failed') }}
        </p>
    </div>
</template>
