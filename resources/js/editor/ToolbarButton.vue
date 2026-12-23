<script setup lang="ts">
import type { Component } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';

// The tooltip around it has no element of its own.
defineOptions({ inheritAttrs: false });

defineProps<{
    icon: Component;
    name: string;
    /** Shown in the tooltip only. */
    shortcut?: string;
    /** Show the name beside the icon. */
    labelled?: boolean;
    iconClass?: string;
}>();
</script>

<template>
    <Tooltip>
        <TooltipTrigger as-child>
            <Button
                v-bind="$attrs"
                type="button"
                variant="ghost"
                size="sm"
                :aria-label="name"
                class="aria-pressed:bg-sky-600 aria-pressed:text-white"
            >
                <component :is="icon" :class="iconClass" />
                <template v-if="labelled">{{ name }}</template>
            </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
            {{ name }}
            <kbd v-if="shortcut" class="ml-1 font-sans opacity-70">{{
                shortcut
            }}</kbd>
        </TooltipContent>
    </Tooltip>
</template>
