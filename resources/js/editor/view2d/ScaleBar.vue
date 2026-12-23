<script setup lang="ts">
import { computed } from 'vue';
import { formatRoundLength } from '@/editor/format';
import { scaleBarLength } from '@/editor/model/viewport';

const { scale } = defineProps<{ scale: number }>();

const length = computed(() => scaleBarLength(scale, 140));
</script>

<template>
    <div
        data-test="scale-bar"
        class="pointer-events-none flex flex-col items-center gap-0.5 rounded bg-background/80 px-2 py-1 text-xs tabular-nums"
    >
        {{ formatRoundLength(length) }}
        <span
            class="h-1.5 border-x border-b border-foreground"
            :style="{ width: `${length * scale}px` }"
        />
    </div>
</template>
