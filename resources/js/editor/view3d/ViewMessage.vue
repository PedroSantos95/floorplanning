<script setup lang="ts">
defineProps<{ text: string; isProblem?: boolean }>();
</script>

<template>
    <div
        :role="isProblem ? 'alert' : 'status'"
        data-test="view3d-message"
        class="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground"
    >
        <p class="max-w-sm">{{ text }}</p>
    </div>
</template>
