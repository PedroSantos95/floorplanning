import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef } from 'vue';
import type { EyeHeightPreset, WalkSettings } from '../model/walkSettings.ts';
import {
    eyeHeightOf,
    withEyeHeight,
    withHeight,
} from '../model/walkSettings.ts';

/** How high someone looks from in a walk, wherever that is kept. */
export type WalkHeights = {
    settings: Readonly<ShallowRef<WalkSettings>>;
    /** The preset in use. It is not stored. */
    preset: ShallowRef<EyeHeightPreset>;
    /** The eye height of that preset, in millimetres. */
    eyeHeight: ComputedRef<number>;
    /** Both return false when the text is not a height that is allowed. */
    setHeight: (text: string) => boolean;
    setEyeHeight: (text: string) => boolean;
};

export function createWalkHeights(
    stored: WalkSettings,
    save: (settings: WalkSettings) => void,
): WalkHeights {
    const settings = shallowRef(stored);
    const preset = shallowRef<EyeHeightPreset>('standing');

    const change = (next: WalkSettings | undefined) => {
        if (!next) {
            return false;
        }

        settings.value = next;
        save(next);

        return true;
    };

    return {
        settings: shallowReadonly(settings),
        preset,
        eyeHeight: computed(() => eyeHeightOf(settings.value, preset.value)),
        setHeight: (text) => change(withHeight(settings.value, text)),
        setEyeHeight: (text) =>
            change(withEyeHeight(settings.value, preset.value, text)),
    };
}
