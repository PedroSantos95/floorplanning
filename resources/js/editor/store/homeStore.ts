import { router } from '@inertiajs/vue3';
import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef, toRaw } from 'vue';
import type { Item, Variant } from '@/editor/model/items';
import type { Home, Plan } from '@/editor/model/plan';
import type { Autosave, SaveState } from '@/editor/store/autosave';
import { combineSaveStates, createAutosave } from '@/editor/store/autosave';
import { sendDocument } from '@/editor/store/sendDocument';
import { save as savePlan } from '@/routes/homes/plan';
import { save as saveItems } from '@/routes/homes/variants/items';

export type HomeStore = {
    plan: Readonly<ShallowRef<Plan>>;
    items: Readonly<ShallowRef<Item[]>>;
    saveState: ComputedRef<SaveState>;
    /** Replace the plan and save it shortly after. Never change it in place. */
    setPlan: (plan: Plan) => void;
    /** Replace the items and save them shortly after. */
    setItems: (items: Item[]) => void;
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

    return {
        plan: shallowReadonly(plan),
        items: shallowReadonly(items),
        saveState: computed(() =>
            combineSaveStates([planState.value, itemsState.value]),
        ),
        setPlan(value) {
            plan.value = value;
            planAutosave.change(value);
        },
        setItems(value) {
            items.value = value;
            itemsAutosave.change(value);
        },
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
