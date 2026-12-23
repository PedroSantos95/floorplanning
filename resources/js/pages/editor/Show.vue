<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onBeforeUnmount, onMounted } from 'vue';
import type { Variant } from '@/editor/model/items';
import type { Home } from '@/editor/model/plan';
import SaveIndicator from '@/editor/SaveIndicator.vue';
import SaveProblemAlert from '@/editor/SaveProblemAlert.vue';
import { createHomeStore } from '@/editor/store/homeStore';
import { t } from '@/lib/i18n';
import { guardLeaving } from '@/lib/leaveGuard';
import { dashboard } from '@/routes';
import { show } from '@/routes/homes';

const props = defineProps<{ home: Home; variant: Variant }>();

defineOptions({
    layout: ({ home }: { home: Home }) => ({
        breadcrumbs: [
            { title: t('nav.homes'), href: dashboard() },
            { title: home.name, href: show(home.id) },
        ],
    }),
});

const store = createHomeStore(props.home, props.variant);
const { plan, items, saveState } = store;

let removeGuard: (() => void) | undefined;

onMounted(() => {
    removeGuard = guardLeaving(
        () => saveState.value.status !== 'saved',
        t('editor.leave'),
    );

    // With `npm run dev` the browser console can change the home:
    // homeStore.setPlan({ ...homeStore.plan.value, walls: [] })
    if (import.meta.env.DEV) {
        Object.assign(window, { homeStore: store });
    }
});

onBeforeUnmount(() => {
    removeGuard?.();
    store.dispose();
});

/** Give up the unsaved changes and load what is stored. */
function reload() {
    removeGuard?.();
    window.location.reload();
}
</script>

<template>
    <Head :title="home.name" />

    <div class="flex flex-1 flex-col gap-4 p-4">
        <header class="flex items-center gap-3">
            <h1 class="truncate text-xl font-semibold tracking-tight">
                {{ home.name }}
            </h1>
            <span class="text-sm text-muted-foreground">{{
                variant.name
            }}</span>
            <SaveIndicator :state="saveState" class="ml-auto shrink-0" />
        </header>

        <SaveProblemAlert
            v-if="saveState.problem"
            :problem="saveState.problem"
            @reload="reload"
        />

        <!-- The 2D plan and the 3D view go here. -->
        <div
            data-test="editor-contents"
            class="grid min-h-80 flex-1 place-items-center rounded-xl border border-sidebar-border/70 bg-muted/40 p-6 text-sm text-muted-foreground dark:border-sidebar-border"
        >
            {{
                plan.walls.length || items.length
                    ? t('editor.contents', {
                          walls: plan.walls.length,
                          items: items.length,
                      })
                    : t('editor.empty')
            }}
        </div>
    </div>
</template>
