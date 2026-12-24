<script setup lang="ts">
import ColourChoice from '@/editor/ColourChoice.vue';
import type { HomeStore } from '@/editor/store/homeStore';
import { t } from '@/lib/i18n';

/** The colours that the whole home has in common. */
const { store } = defineProps<{ store: HomeStore }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const { settings } = store;

const CHOICES = ['outsideColour', 'ceilingColour'] as const;

function change(key: (typeof CHOICES)[number], colour: string, group?: symbol) {
    store.run(
        ({ settings: before }) =>
            before[key] === colour
                ? {}
                : { settings: { ...before, [key]: colour } },
        group,
    );
}
</script>

<template>
    <section
        :aria-label="t('paint.home')"
        data-test="home-colours"
        class="grid gap-3 text-sm"
    >
        <h2 class="font-medium">{{ t('paint.home') }}</h2>
        <div
            v-for="key in CHOICES"
            :key="key"
            class="grid gap-2"
            :data-test="key"
        >
            <h3 class="text-muted-foreground">{{ t(`paint.${key}`) }}</h3>
            <ColourChoice
                :value="settings[key]"
                :label="t(`paint.${key}`)"
                @pick="(colour, group) => change(key, colour, group)"
                @done="emit('done')"
            />
        </div>
        <p class="text-muted-foreground">{{ t('paint.home_hint') }}</p>
    </section>
</template>
