<script setup lang="ts">
import { Search, X } from '@lucide/vue';
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { LibraryDrags } from '@/editor/libraryDrag';
import type { LibraryCategory, LibraryModel } from '@/editor/model/library';
import { groupByCategory, searchLibrary } from '@/editor/model/library';
import { t } from '@/lib/i18n';

const { library, drags } = defineProps<{
    library: LibraryModel[];
    drags: LibraryDrags;
}>();

/** The picture follows the pointer until a view shows the item itself. */
const carried = computed(() => {
    const drag = drags.current.value;

    return drag && !drag.over ? drag : undefined;
});

const emit = defineEmits<{ close: [] }>();

const query = shallowRef('');

const labelOf = (category: LibraryCategory) =>
    t(`library.category_${category}`);

const groups = computed(() =>
    groupByCategory(searchLibrary(library, query.value, labelOf)),
);

const list = useTemplateRef('list');

// What was found is at the top, wherever the list was before.
watch(query, () => list.value?.scrollTo({ top: 0 }), { flush: 'post' });

/** The size in centimetres, for `library.size` and `library.size_label`. */
const sizeOf = ({ width, depth, height }: LibraryModel) => ({
    width: width / 10,
    depth: depth / 10,
    height: height / 10,
});

/** The first Escape clears the search and the next one closes the panel. */
function onEscape() {
    if (query.value) {
        query.value = '';
    } else {
        emit('close');
    }
}
</script>

<template>
    <aside
        data-test="library"
        :aria-label="t('library.title')"
        class="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background"
    >
        <div class="flex items-center justify-between py-2 pr-2 pl-4">
            <h2 class="font-medium">{{ t('library.title') }}</h2>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8"
                :aria-label="t('library.close')"
                data-test="library-close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </div>

        <p class="px-4 pb-2 text-xs text-muted-foreground">
            {{ t('library.drag_hint') }}
        </p>

        <div class="relative border-b px-3 pb-3">
            <Search
                class="pointer-events-none absolute top-2.5 left-6 size-4 text-muted-foreground"
            />
            <Input
                v-model="query"
                v-focus
                type="text"
                autocomplete="off"
                class="pl-9"
                :aria-label="t('library.search')"
                :placeholder="t('library.search_placeholder')"
                data-test="library-search"
                @keydown.esc.stop.prevent="onEscape"
            />
        </div>

        <!-- The list scrolls by itself, so the plan stays where it is. -->
        <div class="relative min-h-0 flex-1">
            <div
                ref="list"
                tabindex="0"
                role="region"
                :aria-label="t('library.title')"
                class="absolute inset-0 [scrollbar-width:thin] overflow-y-auto px-3 pb-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset dark:scheme-dark"
                data-test="library-list"
            >
                <section
                    v-for="{ category, models } in groups"
                    :key="category"
                    :data-test="`library-category-${category}`"
                >
                    <h3
                        class="sticky top-0 z-10 bg-background py-2 text-sm font-medium"
                    >
                        {{ labelOf(category) }}
                    </h3>
                    <ul class="grid grid-cols-2 gap-2">
                        <li
                            v-for="model in models"
                            :key="model.id"
                            :data-test="`library-model-${model.id}`"
                            class="cursor-grab rounded-lg border p-2 text-center select-none hover:border-sky-500 active:cursor-grabbing"
                            @pointerdown="drags.start(model, $event)"
                        >
                            <img
                                :src="model.pictureUrl"
                                alt=""
                                width="96"
                                height="96"
                                loading="lazy"
                                draggable="false"
                                class="mx-auto size-24"
                            />
                            <p class="mt-1 text-sm leading-tight">
                                {{ model.name }}
                            </p>
                            <p
                                class="mt-0.5 text-xs text-muted-foreground"
                                :title="t('library.size_label', sizeOf(model))"
                            >
                                {{ t('library.size', sizeOf(model)) }}
                            </p>
                        </li>
                    </ul>
                </section>

                <p
                    v-if="groups.length === 0"
                    role="status"
                    data-test="library-nothing"
                    class="py-6 text-center text-sm text-muted-foreground"
                >
                    {{
                        library.length === 0
                            ? t('library.empty')
                            : t('library.nothing_found', {
                                  query: query.trim(),
                              })
                    }}
                </p>
            </div>
        </div>

        <img
            v-if="carried"
            :src="carried.model.pictureUrl"
            alt=""
            data-test="library-carried"
            class="pointer-events-none fixed z-50 size-24 -translate-1/2 opacity-80"
            :style="{
                left: `${carried.clientX}px`,
                top: `${carried.clientY}px`,
            }"
        />
    </aside>
</template>
