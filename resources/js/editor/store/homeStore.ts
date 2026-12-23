import { router } from '@inertiajs/vue3';
import { useLocalStorage } from '@vueuse/core';
import type { ComputedRef, Ref, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef, toRaw } from 'vue';
import type { StoredDocuments } from '@/editor/model/documents';
import type { Point } from '@/editor/model/geometry';
import type { Item, Variant } from '@/editor/model/items';
import { heldItems } from '@/editor/model/itemSize';
import type { LibraryModel } from '@/editor/model/library';
import type { Home, HomeSettings, Plan } from '@/editor/model/plan';
import type {
    ImagePlacement,
    PlanImage,
    StoredPlanImage,
} from '@/editor/model/planImage';
import type { Dismissal } from '@/editor/model/warnings';
import type { Autosave, SaveState } from '@/editor/store/autosave';
import { combineSaveStates, createAutosave } from '@/editor/store/autosave';
import type { FitChecks } from '@/editor/store/fitChecks';
import { createFitChecks } from '@/editor/store/fitChecks';
import type { Command, HistoryState } from '@/editor/store/history';
import { createHistory } from '@/editor/store/history';
import type { ItemActions } from '@/editor/store/itemActions';
import { createItemActions } from '@/editor/store/itemActions';
import type { Selection } from '@/editor/store/selection';
import { createSelection } from '@/editor/store/selection';
import { sendDocument } from '@/editor/store/sendDocument';
import { deletePlanImage, sendPlanImage } from '@/editor/store/sendPlanImage';
import { t } from '@/lib/i18n';
import { save as savePlacement } from '@/routes/homes/image/placement';
import { save as savePlan } from '@/routes/homes/plan';
import { save as saveSettings } from '@/routes/homes/settings';
import { save as saveDismissals } from '@/routes/homes/variants/dismissals';
import { save as saveItems } from '@/routes/homes/variants/items';

export type HomeStore = Selection & {
    plan: Readonly<ShallowRef<Plan>>;
    items: Readonly<ShallowRef<Item[]>>;
    /** With the defaults for those the user has not changed. */
    settings: Readonly<ShallowRef<HomeSettings>>;
    /** The picture under the plan. Its placement changes with `run`. */
    planImage: Readonly<ShallowRef<PlanImage | undefined>>;
    saveState: ComputedRef<SaveState>;
    canUndo: ComputedRef<boolean>;
    canRedo: ComputedRef<boolean>;
    /**
     * The only way to change the home. The change is one step in undo and redo
     * and is saved shortly after. Give all commands of one drag the same
     * `group` to make them one step.
     */
    run: (command: Command<StoredDocuments>, group?: symbol) => boolean;
    undo: () => boolean;
    redo: () => boolean;
    /** Take back an unfinished drag. */
    cancel: (group: symbol) => boolean;
    /**
     * Whether things snap while they are dragged. Off is the same as holding Alt
     * all the time. It stays as the user left it, in this browser, and is not
     * part of the home.
     */
    snaps: Ref<boolean>;
    /** Place, turn, duplicate, copy and paste items, for both views. */
    itemActions: ItemActions;
    /** What does not fit. */
    fitChecks: FitChecks;
    /**
     * Send an image, which takes the place of the one there is. Ask the user
     * first. This and the removal cannot be undone. Both return why it did not
     * work, or nothing.
     */
    uploadPlanImage: (file: File, at: Point) => Promise<string | undefined>;
    removePlanImage: () => Promise<string | undefined>;
    /** One of these two is going on. */
    isImageBusy: Readonly<ShallowRef<boolean>>;
    dispose: () => void;
};

/**
 * The home being edited. Both views read it and change it through here. The
 * plan, the settings, the items and the dismissed warnings are saved apart, each
 * with its own version.
 */
export function createHomeStore(
    home: Home,
    variant: Variant,
    library: readonly LibraryModel[],
): HomeStore {
    const models = new Map(library.map((model) => [model.id, model]));
    const plan = shallowRef(toRaw(home.plan));
    const items = shallowRef(
        // The server refuses a size outside the limits, also one from before
        // they were made narrower. It is saved with the next change.
        heldItems(toRaw(variant.items), models),
    );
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

    const settings = shallowRef(toRaw(home.settings));
    const settingsState = shallowRef<SaveState>({ status: 'saved' });

    const settingsAutosave: Autosave<HomeSettings> = createAutosave({
        version: home.settingsVersion,
        send: (document, version) =>
            sendDocument(saveSettings(home.id), {
                version,
                settings: document,
            }),
        onState: (state) => (settingsState.value = state),
        onSaved: (document, version) =>
            rememberInHistory('home', {
                settings: document,
                settingsVersion: version,
            }),
    });

    const dismissals = shallowRef(toRaw(variant.dismissals));
    const dismissalsState = shallowRef<SaveState>({ status: 'saved' });

    const dismissalsAutosave: Autosave<Dismissal[]> = createAutosave({
        version: variant.dismissalsVersion,
        send: (document, version) =>
            sendDocument(
                saveDismissals({ home: home.id, variant: variant.id }),
                { version, dismissals: document },
            ),
        onState: (state) => (dismissalsState.value = state),
        onSaved: (document, version) =>
            rememberInHistory('variant', {
                dismissals: document,
                dismissalsVersion: version,
            }),
    });

    const planImage = shallowRef<PlanImage>();
    const imageState = shallowRef<SaveState>({ status: 'saved' });
    const isImageBusy = shallowRef(false);
    let imageAutosave: Autosave<ImagePlacement> | undefined;
    let isDisposed = false;

    /** Each image has its own placement and version on the server. */
    const showImage = (stored: StoredPlanImage | null) => {
        imageAutosave?.dispose();
        imageAutosave = undefined;
        imageState.value = { status: 'saved' };

        if (!stored) {
            planImage.value = undefined;

            return;
        }

        const { placementVersion, ...image } = toRaw(stored);

        planImage.value = image;
        imageAutosave = createAutosave({
            version: placementVersion,
            send: (document, version) =>
                sendDocument(
                    savePlacement({ home: home.id, planImage: image.id }),
                    { version, placement: document },
                ),
            onState: (state) => (imageState.value = state),
            onSaved: (placement, version) =>
                rememberInHistory('home', {
                    planImage: {
                        ...image,
                        placement,
                        placementVersion: version,
                    },
                }),
        });
    };

    showImage(home.planImage);

    const historyState = shallowRef<HistoryState>({
        canUndo: false,
        canRedo: false,
    });

    // Undo and redo arrive here too, so they are saved like any other change.
    const { replace, ...history } = createHistory<StoredDocuments>(
        {
            plan: plan.value,
            items: items.value,
            settings: settings.value,
            dismissals: dismissals.value,
            planImage: planImage.value,
        },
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

            if (current.settings !== settings.value) {
                settings.value = current.settings;
                settingsAutosave.change(current.settings);
            }

            if (current.dismissals !== dismissals.value) {
                dismissals.value = current.dismissals;
                dismissalsAutosave.change(current.dismissals);
            }

            if (current.planImage && current.planImage !== planImage.value) {
                planImage.value = current.planImage;
                imageAutosave?.change(current.planImage.placement);
            }
        },
    );

    const selection = createSelection(plan, items);
    const fitChecks = createFitChecks({
        plan,
        items,
        settings,
        dismissals,
        models,
        run: history.run,
    });

    /** Show what the server has now. The steps for the old image go away. */
    const changeImage = (stored: StoredPlanImage | null) => {
        if (!isDisposed) {
            showImage(stored);
            replace('planImage', planImage.value);
            rememberInHistory('home', { planImage: stored });
        }
    };

    const whileBusy = async (work: () => Promise<string | undefined>) => {
        if (isImageBusy.value) {
            return t('plan_image.working');
        }

        isImageBusy.value = true;

        try {
            return await work();
        } finally {
            isImageBusy.value = false;
        }
    };

    return {
        ...history,
        ...selection,
        // The server does not know it, so it is read after the page is there.
        snaps: useLocalStorage('editor.snapping', true, {
            initOnMounted: true,
        }),
        itemActions: createItemActions({
            ...selection,
            items,
            run: history.run,
        }),
        fitChecks,
        canUndo: computed(() => historyState.value.canUndo),
        canRedo: computed(() => historyState.value.canRedo),
        plan: shallowReadonly(plan),
        items: shallowReadonly(items),
        settings: shallowReadonly(settings),
        planImage: shallowReadonly(planImage),
        isImageBusy: shallowReadonly(isImageBusy),
        uploadPlanImage: (file, at) =>
            whileBusy(async () => {
                const answer = await sendPlanImage(
                    home.id,
                    file,
                    at,
                    planImage.value?.id,
                );

                if ('problem' in answer) {
                    return answer.problem;
                }

                changeImage(answer.image);

                return undefined;
            }),
        removePlanImage: () =>
            whileBusy(async () => {
                if (
                    planImage.value &&
                    !(await deletePlanImage(home.id, planImage.value.id))
                ) {
                    return t('plan_image.remove_failed');
                }

                changeImage(null);

                return undefined;
            }),
        saveState: computed(() =>
            combineSaveStates([
                planState.value,
                itemsState.value,
                settingsState.value,
                dismissalsState.value,
                imageState.value,
                { status: isImageBusy.value ? 'saving' : 'saved' },
            ]),
        ),
        dispose() {
            isDisposed = true;
            imageAutosave?.dispose();
            planAutosave.dispose();
            itemsAutosave.dispose();
            settingsAutosave.dispose();
            fitChecks.dispose();
            dismissalsAutosave.dispose();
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
