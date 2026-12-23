import { router } from '@inertiajs/vue3';
import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef, toRaw } from 'vue';
import type {
    EyeHeightPreset,
    WalkSettings,
} from '@/editor/model/walkSettings';
import {
    eyeHeightOf,
    withEyeHeight,
    withHeight,
} from '@/editor/model/walkSettings';
import type { SaveState } from '@/editor/store/autosave';
import { createAutosave } from '@/editor/store/autosave';
import { sendUnversioned } from '@/editor/store/sendDocument';
import { update } from '@/routes/walking';

export type WalkSettingsStore = {
    settings: Readonly<ShallowRef<WalkSettings>>;
    /** The preset in use. It is not stored. */
    preset: ShallowRef<EyeHeightPreset>;
    /** The eye height of that preset, in millimetres. */
    eyeHeight: ComputedRef<number>;
    /** Both return false when the text is not a height that is allowed. */
    setHeight: (text: string) => boolean;
    setEyeHeight: (text: string) => boolean;
    saveState: Readonly<ShallowRef<SaveState>>;
    dispose: () => void;
};

/**
 * How tall the user is and the eye heights of walk mode. They belong to the
 * user, so they are the same in every home and not part of undo.
 */
export function createWalkSettings(stored: WalkSettings): WalkSettingsStore {
    const settings = shallowRef(toRaw(stored));
    const preset = shallowRef<EyeHeightPreset>('standing');
    const saveState = shallowRef<SaveState>({ status: 'saved' });

    const autosave = createAutosave<WalkSettings>({
        // The last change wins, so there are no versions to compare.
        version: 0,
        send: (document) => sendUnversioned(update(), document),
        onState: (state) => (saveState.value = state),
        // For the Back button, see `rememberInHistory` in homeStore.ts.
        onSaved: (document) =>
            router.replaceProp('walkSettings', () => document),
    });

    const change = (next: WalkSettings | undefined) => {
        if (!next) {
            return false;
        }

        settings.value = next;
        autosave.change(next);

        return true;
    };

    return {
        settings: shallowReadonly(settings),
        preset,
        eyeHeight: computed(() => eyeHeightOf(settings.value, preset.value)),
        setHeight: (text) => change(withHeight(settings.value, text)),
        setEyeHeight: (text) =>
            change(withEyeHeight(settings.value, preset.value, text)),
        saveState: shallowReadonly(saveState),
        dispose: () => autosave.dispose(),
    };
}
