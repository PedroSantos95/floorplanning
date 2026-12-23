<script setup lang="ts">
import { computed, shallowRef, useId } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { formatDegrees, formatTime } from '@/editor/format';
import MeasureField from '@/editor/MeasureField.vue';
import limits from '@/editor/model/limits.json';
import type { SunSettings } from '@/editor/model/plan';
import {
    CITIES,
    cityOf,
    isSunDate,
    parseLatitude,
    placeAt,
    setSun,
    sunOf,
} from '@/editor/model/sun';
import type { HomeStore } from '@/editor/store/homeStore';
import { t } from '@/lib/i18n';

const { store } = defineProps<{ store: HomeStore }>();

const shadows = defineModel<boolean>('shadows', { required: true });

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

/** Minutes between two places of the slider. */
const TIME_STEP = 5;
const LAST_TIME = 24 * 60 - TIME_STEP;

const id = useId();
const sun = computed(() => sunOf(store.plan.value));
const city = computed(() => cityOf(sun.value));
const hasDate = computed(() => store.plan.value.sun?.date !== undefined);
const isLatitudeWrong = shallowRef(false);

function change(next: Partial<SunSettings>, group?: symbol) {
    store.run(({ plan }) => ({ plan: setSun(plan, next) }), group);
}

/** One drag, or one key that is held, is one step in undo. */
let slide = Symbol('time');

function endSlide() {
    slide = Symbol('time');
}

function setTime(event: Event) {
    change(
        { timeMinutes: Number((event.target as HTMLInputElement).value) },
        slide,
    );
}

/** While a date is typed it can be a day in the year 2. That one is not used. */
function setDate(event: Event) {
    const { value } = event.target as HTMLInputElement;

    if (isSunDate(value)) {
        change({ date: value });
    }
}

function showDate(event: Event) {
    (event.target as HTMLInputElement).value = sun.value.date;
}

function pickCity(event: Event) {
    const { value } = event.target as HTMLSelectElement;
    const picked = CITIES.find((option) => option.id === value);

    if (picked) {
        change({ latitude: picked.latitude, longitude: picked.longitude });
    }
}

function setLatitude(text: string): boolean {
    const latitude = parseLatitude(text);

    isLatitudeWrong.value = latitude === undefined;

    if (latitude !== undefined && latitude !== sun.value.latitude) {
        change(placeAt(latitude));
    }

    return latitude !== undefined;
}
</script>

<template>
    <section
        :aria-label="t('sun.title')"
        data-test="sun-panel"
        class="grid gap-3 text-sm"
    >
        <div class="grid gap-2">
            <div class="flex justify-between">
                <Label :for="`${id}-time`">{{ t('sun.time') }}</Label>
                <output
                    :for="`${id}-time`"
                    class="tabular-nums"
                    data-test="sun-time-text"
                    >{{ formatTime(sun.timeMinutes) }}</output
                >
            </div>
            <input
                :id="`${id}-time`"
                type="range"
                min="0"
                :max="LAST_TIME"
                :step="TIME_STEP"
                :value="sun.timeMinutes"
                :aria-valuetext="formatTime(sun.timeMinutes)"
                data-test="sun-time"
                class="w-full cursor-pointer accent-sky-600"
                @input="setTime"
                @pointerdown="endSlide"
                @pointerup="endSlide"
                @keyup="endSlide"
                @blur="endSlide"
            />
        </div>
        <div class="grid grid-cols-[1fr_auto] items-center gap-2">
            <Label :for="`${id}-date`" class="flex h-7 items-center">{{
                t('sun.date')
            }}</Label>
            <Button
                v-if="hasDate"
                type="button"
                variant="ghost"
                size="sm"
                class="h-7 px-2"
                data-test="sun-today"
                @click="(change({ date: undefined }), emit('done'))"
            >
                {{ t('sun.today') }}
            </Button>
            <input
                :id="`${id}-date`"
                type="date"
                :min="`${limits.sunYear.min}-01-01`"
                :max="`${limits.sunYear.max}-12-31`"
                :value="sun.date"
                data-test="sun-date"
                class="col-span-2 h-8 w-full rounded-md border border-input bg-transparent px-2 tabular-nums shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:scheme-dark"
                @change="setDate"
                @blur="showDate"
                @keydown.enter.prevent="emit('done')"
                @keydown.esc.prevent="emit('done')"
            />
        </div>
        <div class="grid grid-cols-[1fr_7.5rem] items-center gap-2">
            <Label :for="`${id}-place`">{{ t('sun.place') }}</Label>
            <select
                :id="`${id}-place`"
                :value="city?.id ?? ''"
                data-test="sun-place"
                class="h-8 w-full rounded-md border border-input bg-background px-1 shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                @change="pickCity"
            >
                <option v-if="!city" value="">
                    {{ t('sun.other_place') }}
                </option>
                <option
                    v-for="option in CITIES"
                    :key="option.id"
                    :value="option.id"
                >
                    {{ t(`sun.city_${option.id}`) }}
                </option>
            </select>
            <Label :for="`${id}-latitude`">{{ t('sun.latitude') }}</Label>
            <MeasureField
                :id="`${id}-latitude`"
                :value="formatDegrees(sun.latitude)"
                :apply="setLatitude"
                data-test="sun-latitude"
                @done="emit('done')"
                @left="isLatitudeWrong = false"
            />
        </div>
        <p
            v-if="isLatitudeWrong"
            role="alert"
            data-test="sun-problem"
            class="text-destructive"
        >
            {{ t('sun.not_a_latitude') }}
        </p>
        <p v-else-if="!city" class="text-muted-foreground">
            {{ t('sun.clock_follows_sun') }}
        </p>
        <div class="flex items-center gap-2 border-t pt-3">
            <Checkbox
                :id="`${id}-shadows`"
                v-model="shadows"
                data-test="sun-shadows"
            />
            <Label :for="`${id}-shadows`">{{ t('sun.shadows') }}</Label>
        </div>
    </section>
</template>
