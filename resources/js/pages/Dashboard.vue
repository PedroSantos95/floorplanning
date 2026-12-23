<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import { Ellipsis, House, Pencil, Plus, Trash2 } from '@lucide/vue';
import { ref } from 'vue';
import DeleteHomeDialog from '@/components/DeleteHomeDialog.vue';
import EmptyPage from '@/components/EmptyPage.vue';
import Heading from '@/components/Heading.vue';
import HomeNameDialog from '@/components/HomeNameDialog.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';
import { dashboard } from '@/routes';
import { show } from '@/routes/homes';
import type { HomeSummary } from '@/types';

defineProps<{ homes: HomeSummary[] }>();

defineOptions({
    layout: {
        breadcrumbs: [{ title: t('nav.homes'), href: dashboard() }],
    },
});

// The home a dialog is about stays set while the dialog closes.
const selected = ref<HomeSummary>();
const isNaming = ref(false);
const isDeleting = ref(false);

function openNaming(home?: HomeSummary) {
    selected.value = home;
    isNaming.value = true;
}

function openDeleting(home: HomeSummary) {
    selected.value = home;
    isDeleting.value = true;
}

const formatter = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
});
</script>

<template>
    <Head :title="t('nav.homes')" />

    <EmptyPage
        v-if="homes.length === 0"
        :title="t('nav.homes')"
        :empty-title="t('homes.empty_title')"
        :empty-description="t('homes.empty_description')"
        :icon="House"
    >
        <Button class="mt-4" @click="openNaming()">
            <Plus />{{ t('homes.create') }}
        </Button>
    </EmptyPage>

    <div v-else class="px-4 py-6">
        <div class="flex items-start justify-between gap-4">
            <Heading :title="t('nav.homes')" />
            <Button @click="openNaming()">
                <Plus />{{ t('homes.create') }}
            </Button>
        </div>

        <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <li
                v-for="home in homes"
                :key="home.id"
                class="relative flex items-center gap-4 rounded-xl border border-sidebar-border/70 p-4 transition-colors hover:bg-muted/40 dark:border-sidebar-border"
            >
                <House class="size-5 shrink-0 text-muted-foreground" />
                <div class="min-w-0 flex-1">
                    <!-- The link covers the card. The menu sits above it. -->
                    <Link
                        :href="show(home.id)"
                        class="block truncate font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                        >{{ home.name }}</Link
                    >
                    <p
                        v-if="home.updatedAt"
                        class="text-sm text-muted-foreground"
                    >
                        {{
                            t('homes.updated', {
                                time: formatter.format(
                                    new Date(home.updatedAt),
                                ),
                            })
                        }}
                    </p>
                </div>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="ghost"
                            size="icon"
                            class="relative"
                            :aria-label="
                                t('homes.actions', { name: home.name })
                            "
                        >
                            <Ellipsis />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem @select="openNaming(home)">
                            <Pencil />{{ t('homes.rename') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            variant="destructive"
                            @select="openDeleting(home)"
                        >
                            <Trash2 />{{ t('homes.delete') }}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </li>
        </ul>
    </div>

    <HomeNameDialog v-model:open="isNaming" :home="selected" />
    <DeleteHomeDialog
        v-if="selected"
        v-model:open="isDeleting"
        :home="selected"
    />
</template>
