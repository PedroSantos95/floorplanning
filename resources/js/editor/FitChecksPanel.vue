<script setup lang="ts">
import { CircleCheck, TriangleAlert, X } from '@lucide/vue';
import { computed, useId } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { Warning } from '@/editor/model/warnings';
import { warningKey } from '@/editor/model/warnings';
import type { HomeStore } from '@/editor/store/homeStore';
import { warningText } from '@/editor/warningTexts';
import { t } from '@/lib/i18n';

const { store, itemName } = defineProps<{
    store: HomeStore;
    /** The name of an item, by its id. */
    itemName: (id: string) => string;
}>();

const showsOnPlan = defineModel<boolean>('showsOnPlan', { required: true });

const emit = defineEmits<{
    close: [];
    /** The user wants to see this one on the plan. */
    show: [warning: Warning];
}>();

const id = useId();

const warnings = computed(() =>
    store.fitChecks.warnings.value.map((warning) => ({
        warning,
        key: warningKey(warning),
        text: warningText(warning, (selected) => itemName(selected.id)),
    })),
);
</script>

<template>
    <aside
        data-test="fit-panel"
        :aria-label="t('fit.title')"
        class="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background"
        @keydown.esc="emit('close')"
    >
        <div class="flex items-center justify-between py-2 pr-2 pl-4">
            <h2 class="font-medium">{{ t('fit.title') }}</h2>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8"
                :aria-label="t('fit.close')"
                data-test="fit-close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </div>

        <div class="flex items-center gap-2 border-b px-4 pb-3">
            <Checkbox
                :id="`${id}-shows`"
                v-model="showsOnPlan"
                data-test="fit-show"
            />
            <Label :for="`${id}-shows`">{{ t('fit.show_on_plan') }}</Label>
        </div>

        <p
            v-if="warnings.length === 0"
            role="status"
            data-test="fit-nothing"
            class="flex gap-2 p-4 text-sm text-muted-foreground"
        >
            <CircleCheck class="size-5 shrink-0" />
            {{ t('fit.nothing') }}
        </p>
        <template v-else>
            <p class="px-4 pt-3 pb-1 text-xs text-muted-foreground">
                {{ t('fit.click_hint') }}
            </p>
            <!-- The list scrolls by itself, so the plan stays where it is. -->
            <div class="relative min-h-0 flex-1">
                <ul
                    :aria-label="t('fit.title')"
                    data-test="fit-list"
                    class="absolute inset-0 [scrollbar-width:thin] overflow-y-auto px-2 pb-2 dark:scheme-dark"
                >
                    <li
                        v-for="{ warning, key, text } in warnings"
                        :key="key"
                        data-test="fit-warning"
                        :data-kind="warning.kind"
                        class="flex items-start rounded-md hover:bg-accent"
                    >
                        <button
                            type="button"
                            data-test="fit-warning-text"
                            class="flex min-w-0 flex-1 cursor-pointer gap-2 rounded-md p-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            @click="emit('show', warning)"
                        >
                            <TriangleAlert
                                class="mt-0.5 size-4 shrink-0 text-orange-600"
                            />
                            <span class="min-w-0 wrap-break-word">{{
                                text
                            }}</span>
                        </button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            class="mt-0.5 h-8 shrink-0 px-2 text-muted-foreground"
                            :aria-label="
                                t('fit.dismiss_label', { warning: text })
                            "
                            data-test="fit-dismiss"
                            @click="store.fitChecks.dismiss(warning)"
                        >
                            {{ t('fit.dismiss') }}
                        </Button>
                    </li>
                </ul>
            </div>
            <p class="border-t px-4 py-3 text-xs text-muted-foreground">
                {{ t('fit.dismiss_hint') }}
            </p>
        </template>
    </aside>
</template>
