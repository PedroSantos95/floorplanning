<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onBeforeUnmount, onMounted } from 'vue';
import type { Item, Variant } from '@/editor/model/items';
import type { Home, Plan } from '@/editor/model/plan';
import SaveIndicator from '@/editor/SaveIndicator.vue';
import SaveProblemAlert from '@/editor/SaveProblemAlert.vue';
import { createHomeStore } from '@/editor/store/homeStore';
import PlanEditor from '@/editor/view2d/PlanEditor.vue';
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
const { saveState } = store;

let removeGuard: (() => void) | undefined;

onMounted(() => {
    removeGuard = guardLeaving(
        () => saveState.value.status !== 'saved',
        t('editor.leave'),
    );

    // With `npm run dev` the browser console can change the home:
    // homeStore.setPlan({ ...homeStore.plan.value, walls: [] })
    if (import.meta.env.DEV) {
        Object.assign(window, {
            homeStore: {
                ...store,
                setPlan: (plan: Plan) => store.run(() => ({ plan })),
                setItems: (items: Item[]) => store.run(() => ({ items })),
            },
        });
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

        <PlanEditor :store="store" :settings="home.settings" />
    </div>
</template>
