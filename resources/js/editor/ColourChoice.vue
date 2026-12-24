<script setup lang="ts">
import { Check, Pipette } from '@lucide/vue';
import { computed } from 'vue';
import { WALL_COLOURS } from '@/editor/model/paint';
import { t } from '@/lib/i18n';

/** Ready colours and a picker for any other one. */
const { value, label } = defineProps<{
    /** Such as `#dfe6e0`. Nothing is marked without one. */
    value: string | undefined;
    /** What gets the colour, for people who cannot see it. */
    label: string;
}>();

const emit = defineEmits<{
    /** While the user drags in the picker, all have the same `group`. */
    pick: [colour: string, group?: symbol];
    /** The user has chosen one. */
    done: [];
}>();

const isOther = computed(
    () =>
        value !== undefined &&
        WALL_COLOURS.every(({ colour }) => colour !== value),
);

/** Everything from opening the picker to closing it is one step in undo. */
let group = Symbol('colour');

function preview(event: Event) {
    emit('pick', (event.target as HTMLInputElement).value, group);
}

function choose(event: Event) {
    const input = event.target as HTMLInputElement;

    emit('pick', input.value, group);
    group = Symbol('colour');
    // Otherwise undo and redo would be keys for the field.
    input.blur();
    emit('done');
}
</script>

<template>
    <div role="group" :aria-label="label" class="grid grid-cols-7 gap-1.5">
        <button
            v-for="{ id, colour } in WALL_COLOURS"
            :key="id"
            type="button"
            :aria-label="t(`paint.colour_${id}`)"
            :title="t(`paint.colour_${id}`)"
            :aria-pressed="colour === value"
            :data-colour="colour"
            data-test="colour"
            :style="{ backgroundColor: colour }"
            class="grid aspect-square place-items-center rounded-md border border-black/20 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-sky-600"
            @click="(emit('pick', colour), emit('done'))"
        >
            <Check
                v-if="colour === value"
                class="size-4 rounded-full bg-sky-600 p-0.5 text-white"
            />
        </button>
        <label
            :title="t('paint.other_colour')"
            class="relative grid aspect-square cursor-pointer place-items-center rounded-md border focus-within:ring-[3px] focus-within:ring-ring/50"
            :class="isOther ? 'border-black/20 ring-2 ring-sky-600' : ''"
            :style="isOther ? { backgroundColor: value } : undefined"
        >
            <Pipette
                class="size-4"
                :class="
                    isOther ? 'rounded-full bg-sky-600 p-0.5 text-white' : ''
                "
            />
            <input
                type="color"
                :value="value"
                :aria-label="t('paint.other_colour')"
                data-test="other-colour"
                class="absolute inset-0 size-full cursor-pointer opacity-0"
                @input="preview"
                @change="choose"
            />
        </label>
    </div>
</template>
