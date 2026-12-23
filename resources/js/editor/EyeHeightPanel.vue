<script setup lang="ts">
import { shallowRef, useId, useTemplateRef } from 'vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { formatHeight } from '@/editor/format';
import MeasureField from '@/editor/MeasureField.vue';
import limits from '@/editor/model/limits.json';
import type { EyeHeightPreset } from '@/editor/model/walkSettings';
import { EYE_HEIGHT_PRESETS } from '@/editor/model/walkSettings';
import type { WalkSettingsStore } from '@/editor/store/walkSettings';
import { t } from '@/lib/i18n';

const { store, showsKeys = false } = defineProps<{
    store: WalkSettingsStore;
    /** Show the keys that do the same while there is no pointer. */
    showsKeys?: boolean;
}>();

const emit = defineEmits<{
    /** The keyboard goes back to the view. */
    done: [];
}>();

const { settings, preset, eyeHeight } = store;

const id = useId();
const eyeField = useTemplateRef('eyeField');

defineExpose({
    focusEyeHeight: () =>
        (eyeField.value?.$el as HTMLElement | undefined)?.focus(),
});

/** The range that the typed height is not in. */
const missed = shallowRef<{ min: number; max: number }>();

function setHeight(text: string): boolean {
    const isUsed = store.setHeight(text);

    missed.value = isUsed ? undefined : limits.bodyHeight;

    return isUsed;
}

function setEyeHeight(text: string): boolean {
    const isUsed = store.setEyeHeight(text);

    missed.value = isUsed ? undefined : limits.eyeHeight;

    return isUsed;
}

function pick(next: EyeHeightPreset) {
    preset.value = next;
    emit('done');
}
</script>

<template>
    <section
        :aria-label="t('walk.settings')"
        data-test="eye-height-panel"
        class="grid gap-3 text-sm"
    >
        <div class="grid grid-cols-[1fr_7rem] items-center gap-2">
            <Label :for="`${id}-height`">{{ t('walk.height') }}</Label>
            <MeasureField
                :id="`${id}-height`"
                :value="formatHeight(settings.height)"
                :apply="setHeight"
                data-test="height"
                @done="emit('done')"
                @left="missed = undefined"
            />
        </div>
        <div
            role="group"
            :aria-label="t('walk.presets')"
            class="grid grid-cols-2 gap-1"
        >
            <Button
                v-for="(option, index) in EYE_HEIGHT_PRESETS"
                :key="option"
                type="button"
                variant="outline"
                size="sm"
                :aria-pressed="option === preset"
                :data-test="`preset-${option}`"
                class="aria-pressed:bg-sky-600 aria-pressed:text-white"
                @click="pick(option)"
            >
                {{ t(`walk.preset_${option}`) }}
                <kbd v-if="showsKeys" class="font-sans opacity-70">{{
                    index + 1
                }}</kbd>
            </Button>
        </div>
        <div class="grid grid-cols-[1fr_7rem] items-center gap-2">
            <Label :for="`${id}-eyes`">
                {{ t('walk.eye_height') }}
                <kbd v-if="showsKeys" class="font-sans opacity-70">E</kbd>
            </Label>
            <MeasureField
                :id="`${id}-eyes`"
                ref="eyeField"
                :key="preset"
                :value="formatHeight(eyeHeight)"
                :apply="setEyeHeight"
                data-test="eye-height"
                @done="emit('done')"
                @left="missed = undefined"
            />
        </div>
        <p
            v-if="missed"
            role="alert"
            data-test="height-problem"
            class="text-destructive"
        >
            {{
                t('walk.not_a_height', {
                    min: formatHeight(missed.min),
                    max: formatHeight(missed.max),
                })
            }}
        </p>
    </section>
</template>
