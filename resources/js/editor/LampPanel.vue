<script setup lang="ts">
import { Check, Minus } from '@lucide/vue';
import { computed, useId } from 'vue';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { Item } from '@/editor/model/items';
import type { LightSettings } from '@/editor/model/lamps';
import { LIGHT_COLOURS, lightOf } from '@/editor/model/lamps';
import limits from '@/editor/model/limits.json';
import { t } from '@/lib/i18n';

/** The light of the selected lamps, in the plan and in the 3D view. */
const { lamps } = defineProps<{ lamps: readonly Item[] }>();

const emit = defineEmits<{
    /** All changes of one drag have the same `group`. */
    change: [change: Partial<LightSettings>, group?: symbol];
    /** The keyboard goes back to the plan. */
    done: [];
}>();

/** Percent between two places of the slider. */
const STRENGTH_STEP = 5;

const id = useId();
const settings = computed(() => lamps.map(lightOf));

/** The value that all lamps share, or nothing. */
function shared<Key extends keyof LightSettings>(key: Key) {
    const values = new Set(settings.value.map((light) => light[key]));

    return values.size === 1 ? [...values][0] : undefined;
}

const isOn = computed(() => shared('isOn') ?? 'indeterminate');
const colour = computed(() => shared('colour'));
const strength = computed(() => shared('strength'));

const strengthText = computed(() =>
    strength.value === undefined ? t('editor.mixed') : `${strength.value}%`,
);

const COLOUR_LOOKS = {
    warm: 'bg-amber-300',
    neutral: 'bg-orange-50',
    cool: 'bg-sky-200',
};

/** One drag, or one key that is held, is one step in undo. */
let slide = Symbol('light');

function endSlide() {
    slide = Symbol('light');
}

function setStrength(event: Event) {
    emit(
        'change',
        { strength: Number((event.target as HTMLInputElement).value) },
        slide,
    );
}
</script>

<template>
    <section
        :aria-label="t('lamp.light')"
        data-test="lamp-panel"
        class="grid gap-3 text-sm"
    >
        <div class="flex items-center gap-2">
            <Checkbox
                :id="`${id}-on`"
                :model-value="isOn"
                data-test="lamp-on"
                @update:model-value="
                    (on) => (
                        emit('change', { isOn: on === true }),
                        emit('done')
                    )
                "
            >
                <Minus v-if="isOn === 'indeterminate'" class="size-3.5" />
                <Check v-else class="size-3.5" />
            </Checkbox>
            <Label :for="`${id}-on`">{{ t('lamp.on') }}</Label>
        </div>
        <div class="grid gap-2">
            <div class="flex justify-between">
                <Label :for="`${id}-strength`">{{ t('lamp.strength') }}</Label>
                <output
                    :for="`${id}-strength`"
                    class="tabular-nums"
                    data-test="lamp-strength-text"
                    >{{ strengthText }}</output
                >
            </div>
            <input
                :id="`${id}-strength`"
                type="range"
                :min="limits.lightStrength.min"
                :max="limits.lightStrength.max"
                :step="STRENGTH_STEP"
                :value="strength ?? 100"
                :aria-valuetext="strengthText"
                data-test="lamp-strength"
                class="w-full cursor-pointer accent-sky-600"
                @input="setStrength"
                @pointerdown="endSlide"
                @pointerup="endSlide"
                @keyup="endSlide"
                @blur="endSlide"
            />
        </div>
        <div
            role="group"
            :aria-label="t('lamp.colour')"
            class="grid grid-cols-3 gap-1.5"
        >
            <button
                v-for="option in LIGHT_COLOURS"
                :key="option"
                type="button"
                :aria-pressed="option === colour"
                :data-colour="option"
                data-test="lamp-colour"
                class="flex h-8 items-center justify-center gap-1.5 rounded-md border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-sky-600"
                @click="(emit('change', { colour: option }), emit('done'))"
            >
                <span
                    class="size-3 rounded-full border border-black/20"
                    :class="COLOUR_LOOKS[option]"
                />
                {{ t(`lamp.colour_${option}`) }}
            </button>
        </div>
    </section>
</template>
