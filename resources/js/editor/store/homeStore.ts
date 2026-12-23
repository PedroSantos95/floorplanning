import { router } from '@inertiajs/vue3';
import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef, toRaw } from 'vue';
import type { HomeDocuments } from '@/editor/model/documents';
import type { Item, Variant } from '@/editor/model/items';
import type { Home, Plan } from '@/editor/model/plan';
import type { Autosave, SaveState } from '@/editor/store/autosave';
import { combineSaveStates, createAutosave } from '@/editor/store/autosave';
import type { Command, HistoryState } from '@/editor/store/history';
import { createHistory } from '@/editor/store/history';
import type { ItemActions } from '@/editor/store/itemActions';
import { createItemActions } from '@/editor/store/itemActions';
import type { Selection } from '@/editor/store/selection';
import { createSelection } from '@/editor/store/selection';
import { sendDocument } from '@/editor/store/sendDocument';
import { save as savePlan } from '@/routes/homes/plan';
import { save as saveItems } from '@/routes/homes/variants/items';

export type HomeStore = Selection & {
    plan: Readonly<ShallowRef<Plan>>;
    items: Readonly<ShallowRef<Item[]>>;
    saveState: ComputedRef<SaveState>;
    canUndo: ComputedRef<boolean>;
    canRedo: ComputedRef<boolean>;
    /**
     * The only way to change the home. The change is one step in undo and redo
     * and is saved shortly after. Give all commands of one drag the same
     * `group` to make them one step.
     */
    run: (command: Command<HomeDocuments>, group?: symbol) => boolean;
    undo: () => boolean;
    redo: () => boolean;
    /** Take back an unfinished drag. */
    cancel: (group: symbol) => boolean;
    /** Place, turn, duplicate, copy and paste items, for both views. */
    itemActions: ItemActions;
    dispose: () => void;
};

/**
 * The home being edited. Both views read it and change it through here. The
 * plan and the items are saved apart, each with its own version.
 */
export function createHomeStore(home: Home, variant: Variant): HomeStore {
    const plan = shallowRef(toRaw(home.plan));
    const items = shallowRef(toRaw(variant.items));
    const planState = shallowRef<SaveState>({ status: 'saved' });
    const itemsState = shallowRef<SaveState>({ status: 'saved' });

    const planAutosave: Autosave<Plan> = createAutosave({
        version: home.planVersion,
        send: (document, version) =>
            sendDocument(savePlan(home.id), { version, plan: document }),
        onState: (state) => (planState.value = state),
        onSaved: (document, version) =>
            rememberInHistory('home', {
                plan: document,
                planVersion: version,
            }),
    });

    const itemsAutosave: Autosave<Item[]> = createAutosave({
        version: variant.itemsVersion,
        send: (document, version) =>
            sendDocument(saveItems({ home: home.id, variant: variant.id }), {
                version,
                items: document,
            }),
        onState: (state) => (itemsState.value = state),
        onSaved: (document, version) =>
            rememberInHistory('variant', {
                items: document,
                itemsVersion: version,
            }),
    });

    const historyState = shallowRef<HistoryState>({
        canUndo: false,
        canRedo: false,
    });

    // Undo and redo arrive here too, so they are saved like any other change.
    const history = createHistory<HomeDocuments>(
        { plan: plan.value, items: items.value },
        (current, state) => {
            historyState.value = state;

            if (current.plan !== plan.value) {
                plan.value = current.plan;
                planAutosave.change(current.plan);
            }

            if (current.items !== items.value) {
                items.value = current.items;
                itemsAutosave.change(current.items);
            }
        },
    );

    const selection = createSelection(plan, items);

    return {
        ...history,
        ...selection,
        itemActions: createItemActions({
            ...selection,
            items,
            run: history.run,
        }),
        canUndo: computed(() => historyState.value.canUndo),
        canRedo: computed(() => historyState.value.canRedo),
        plan: shallowReadonly(plan),
        items: shallowReadonly(items),
        saveState: computed(() =>
            combineSaveStates([planState.value, itemsState.value]),
        ),
        dispose() {
            planAutosave.dispose();
            itemsAutosave.dispose();
        },
    };
}

/**
 * Inertia keeps the page's props in the browser history and shows them again
 * when the user comes back with the Back button. Without this, that would be
 * the plan as it was first opened.
 */
function rememberInHistory(
    prop: 'home' | 'variant',
    saved: Partial<Home> | Partial<Variant>,
): void {
    router.replaceProp(prop, (current: unknown) => ({
        ...(current as Home | Variant),
        ...saved,
    }));
}
