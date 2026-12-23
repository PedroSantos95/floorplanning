<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onBeforeUnmount, onMounted } from 'vue';
import Heading from '@/components/Heading.vue';
import EyeHeightPanel from '@/editor/EyeHeightPanel.vue';
import type { WalkSettings } from '@/editor/model/walkSettings';
import SaveIndicator from '@/editor/SaveIndicator.vue';
import { createWalkSettings } from '@/editor/store/walkSettings';
import { t } from '@/lib/i18n';
import { guardLeaving } from '@/lib/leaveGuard';
import { edit } from '@/routes/walking';

const props = defineProps<{ walkSettings: WalkSettings }>();

defineOptions({
    layout: {
        breadcrumbs: [
            {
                title: t('walk.title'),
                href: edit(),
            },
        ],
    },
});

const store = createWalkSettings(props.walkSettings);
const { saveState } = store;

let removeGuard: (() => void) | undefined;

onMounted(() => {
    removeGuard = guardLeaving(
        () => saveState.value.status !== 'saved',
        t('walk.leave'),
    );
});

onBeforeUnmount(() => {
    removeGuard?.();
    store.dispose();
});
</script>

<template>
    <Head :title="t('walk.title')" />

    <h1 class="sr-only">{{ t('walk.title') }}</h1>

    <div class="space-y-6">
        <Heading
            variant="small"
            :title="t('walk.title')"
            :description="t('walk.description')"
        />
        <EyeHeightPanel :store="store" class="max-w-sm" />
        <SaveIndicator :state="saveState" />
    </div>
</template>
