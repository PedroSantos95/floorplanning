<script setup lang="ts">
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

/**
 * For pages that open without signing in. There is no user here, so it has none
 * of the menus, and no link that would carry the address of the page along.
 */
</script>

<template>
    <TooltipProvider :delay-duration="0">
        <slot />
        <Toaster />
    </TooltipProvider>
</template>
