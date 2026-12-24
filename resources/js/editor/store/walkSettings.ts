import { router } from '@inertiajs/vue3';
import type { ShallowRef } from 'vue';
import { shallowReadonly, shallowRef, toRaw } from 'vue';
import type { WalkSettings } from '@/editor/model/walkSettings';
import type { SaveState } from '@/editor/store/autosave';
import { createAutosave } from '@/editor/store/autosave';
import { sendUnversioned } from '@/editor/store/sendDocument';
import type { WalkHeights } from '@/editor/store/walkHeights';
import { createWalkHeights } from '@/editor/store/walkHeights';
import { update } from '@/routes/walking';

export type WalkSettingsStore = WalkHeights & {
    saveState: Readonly<ShallowRef<SaveState>>;
    dispose: () => void;
};

/**
 * How tall the user is and the eye heights of walk mode. They belong to the
 * user, so they are the same in every home and not part of undo.
 */
export function createWalkSettings(stored: WalkSettings): WalkSettingsStore {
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

    return {
        ...createWalkHeights(toRaw(stored), autosave.change),
        saveState: shallowReadonly(saveState),
        dispose: () => autosave.dispose(),
    };
}
