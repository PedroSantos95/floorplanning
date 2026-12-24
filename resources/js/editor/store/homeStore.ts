import { router } from '@inertiajs/vue3';
import { useLocalStorage } from '@vueuse/core';
import type { ComputedRef, Ref, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef, toRaw } from 'vue';
import { withCustomModels } from '@/editor/model/customModel';
import { customModelOf } from '@/editor/model/productItem';
import type { StoredDocuments } from '@/editor/model/documents';
import type { Point } from '@/editor/model/geometry';
import type { Item, Variant } from '@/editor/model/items';
import type { LibraryModel } from '@/editor/model/library';
import type { Home, HomeSettings, Plan } from '@/editor/model/plan';
import { hasSameShape } from '@/editor/model/sun';
import type {
    ImagePlacement,
    PlanImage,
    StoredPlanImage,
} from '@/editor/model/planImage';
import type { Autosave, SaveState } from '@/editor/store/autosave';
import { combineSaveStates, createAutosave } from '@/editor/store/autosave';
import type { FitChecks } from '@/editor/store/fitChecks';
import { createFitChecks } from '@/editor/store/fitChecks';
import type { Command, HistoryState } from '@/editor/store/history';
import { createHistory } from '@/editor/store/history';
import type { ItemActions } from '@/editor/store/itemActions';
import { createItemActions } from '@/editor/store/itemActions';
import type { ProductList } from '@/editor/store/productList';
import type { Selection } from '@/editor/store/selection';
import { createSelection } from '@/editor/store/selection';
import { sendDocument } from '@/editor/store/sendDocument';
import { deletePlanImage, sendPlanImage } from '@/editor/store/sendPlanImage';
import { variantRequests } from '@/editor/store/sendVariant';
import type { Variants } from '@/editor/store/variants';
import { createVariants, VARIANT_KEYS } from '@/editor/store/variants';
import { t } from '@/lib/i18n';
import { save as savePlacement } from '@/routes/homes/image/placement';
import { save as savePlan } from '@/routes/homes/plan';
import { save as saveSettings } from '@/routes/homes/settings';

export type HomeStore = Selection & {
    plan: Readonly<ShallowRef<Plan>>;
    /**
     * The plan for whoever does not need the sun or the measurements. It stays
     * the same object while only those change, such as all the time while the
     * user drags the sun. They can be old in it, so never start a command
     * from it.
     */
    planShape: ComputedRef<Plan>;
    /** The furniture of the variant that is open. */
    items: Readonly<ShallowRef<Item[]>>;
    /** With the defaults for those the user has not changed. */
    settings: Readonly<ShallowRef<HomeSettings>>;
    /** The furniture arrangements of the home, one of which is open. */
    variants: Variants;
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
    /** The products of the user, which items refer to. */
    products: ProductList;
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
 * plan, the settings, the items, the dismissed warnings and the owned products are
 * saved apart, each with its own version. The plan and the settings are the same for every variant.
 */
export function createHomeStore(
    home: Home,
    storedVariants: Variant[],
    openVariantId: number,
    library: readonly LibraryModel[],
    products: ProductList,
): HomeStore {
    const models = withCustomModels(library, (item) =>
        customModelOf(item, products.byId.value),
    );
    const plan = shallowRef(toRaw(home.plan));
    const planShape = computed<Plan>((before) =>
        before && hasSameShape(before, plan.value) ? before : plan.value,
    );
    const planState = shallowRef<SaveState>({ status: 'saved' });

    const planAutosave: Autosave<Plan> = createAutosave({
        version: home.planVersion,
        send: (document, version) =>
            sendDocument(savePlan(home.id), { version, plan: document }),
        onState: (state) => (planState.value = state),
        onSaved: (document, version) =>
            rememberHome({ plan: document, planVersion: version }),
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
            rememberHome({ settings: document, settingsVersion: version }),
    });

    const variants = createVariants({
        variants: toRaw(storedVariants),
        openId: openVariantId,
        library,
        requests: variantRequests(home.id),
        rememberVariants: (change) =>
            router.replaceProp('variants', (stored: unknown) =>
                change(stored as Variant[]),
            ),
        rememberOpenId: (id) => router.replaceProp('openVariantId', id),
    });
    const { items, dismissals, owned } = variants;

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
                rememberHome({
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
    const { replace, exchange, ...history } = createHistory<StoredDocuments>(
        {
            plan: plan.value,
            items: items.value,
            settings: settings.value,
            dismissals: dismissals.value,
            owned: owned.value,
            planImage: planImage.value,
        },
        (current, state) => {
            historyState.value = state;

            if (current.plan !== plan.value) {
                plan.value = current.plan;
                planAutosave.change(current.plan);
            }

            if (current.settings !== settings.value) {
                settings.value = current.settings;
                settingsAutosave.change(current.settings);
            }

            variants.receive(current);

            if (current.planImage && current.planImage !== planImage.value) {
                planImage.value = current.planImage;
                imageAutosave?.change(current.planImage.placement);
            }
        },
        VARIANT_KEYS,
    );

    const selection = createSelection(plan, items);
    const fitChecks = createFitChecks({
        plan: planShape,
        items,
        settings,
        dismissals,
        models,
        run: history.run,
    });

    variants.connect({ exchange }, () => selection.select([]));

    /** Show what the server has now. The steps for the old image go away. */
    const changeImage = (stored: StoredPlanImage | null) => {
        if (!isDisposed) {
            showImage(stored);
            replace('planImage', planImage.value);
            rememberHome({ planImage: stored });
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
        products,
        canUndo: computed(() => historyState.value.canUndo),
        canRedo: computed(() => historyState.value.canRedo),
        plan: shallowReadonly(plan),
        planShape,
        items,
        settings: shallowReadonly(settings),
        variants: variants.manage,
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
                settingsState.value,
                variants.saveState.value,
                imageState.value,
                { status: isImageBusy.value ? 'saving' : 'saved' },
            ]),
        ),
        dispose() {
            isDisposed = true;
            imageAutosave?.dispose();
            planAutosave.dispose();
            settingsAutosave.dispose();
            fitChecks.dispose();
            variants.dispose();
        },
    };
}

/**
 * Inertia keeps the page's props in the browser history and shows them again
 * when the user comes back with the Back button. Without this, that would be
 * the plan as it was first opened.
 */
function rememberHome(saved: Partial<Home>): void {
    router.replaceProp('home', (current: unknown) => ({
        ...(current as Home),
        ...saved,
    }));
}
