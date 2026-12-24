import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef } from 'vue';
import { t } from '../../lib/i18n.ts';
import type { StoredDocuments } from '../model/documents.ts';
import type { Item, Variant } from '../model/items.ts';
import { heldItems } from '../model/itemSize.ts';
import type { LibraryModel } from '../model/library.ts';
import type { Dismissal } from '../model/warnings.ts';
import type { Autosave, SaveAnswer, SaveState } from './autosave.ts';
import { combineSaveStates, createAutosave } from './autosave.ts';
import type { History, Steps } from './history.ts';

/** The documents that belong to one variant. The others are the home's. */
export type VariantDocuments = Pick<
    StoredDocuments,
    'items' | 'dismissals' | 'owned'
>;

export const VARIANT_KEYS = ['items', 'dismissals', 'owned'] as const;

export type VariantSummary = {
    id: number;
    name: string;
    /** As they are now, also when they are not saved yet. */
    items: Item[];
    owned: number[];
};

/** The answer to a request for a new variant. */
export type AddAnswer = { variant: Variant } | { problem: string };

/** What the server does. No function may reject. */
export type VariantRequests = {
    saveItems: (
        id: number,
        items: Item[],
        version: number,
    ) => Promise<SaveAnswer>;
    saveDismissals: (
        id: number,
        dismissals: Dismissal[],
        version: number,
    ) => Promise<SaveAnswer>;
    saveOwned: (
        id: number,
        owned: number[],
        version: number,
    ) => Promise<SaveAnswer>;
    /** Without a variant to copy the new one is empty. */
    add: (copyOf?: number) => Promise<AddAnswer>;
    /** These two return why it did not work, or nothing. */
    rename: (id: number, name: string) => Promise<string | undefined>;
    remove: (id: number) => Promise<string | undefined>;
    /** The home opens with this variant the next time. */
    rememberOpen: (id: number) => Promise<SaveAnswer>;
};

/** Managing the variants of the home. None of this is part of undo. */
export type Variants = {
    /** All of them, the oldest first. */
    list: ComputedRef<readonly VariantSummary[]>;
    /** The one that is edited. */
    current: ComputedRef<VariantSummary>;
    /** Edit another variant. Each has its own steps in undo and redo. */
    open: (id: number) => void;
    /**
     * These wait for the server. They return why it did not work, or nothing.
     * A new variant is opened. A copy has everything the original has now, so
     * that is saved first.
     */
    addEmpty: () => Promise<string | undefined>;
    duplicate: () => Promise<string | undefined>;
    rename: (id: number, name: string) => Promise<string | undefined>;
    /** Ask the user first. */
    remove: (id: number) => Promise<string | undefined>;
    /** One of these is going on, and another one has to wait. */
    isBusy: Readonly<ShallowRef<boolean>>;
};

/** A variant with everything that belongs to it while the page is open. */
type Session = {
    id: number;
    name: ShallowRef<string>;
    items: ShallowRef<Item[]>;
    dismissals: ShallowRef<Dismissal[]>;
    owned: ShallowRef<number[]>;
    saves: {
        items: Autosave<Item[]>;
        dismissals: Autosave<Dismissal[]>;
        owned: Autosave<number[]>;
    };
    saveState: ComputedRef<SaveState>;
    steps?: Steps<StoredDocuments>;
};

/**
 * The variants of the home that is open. Each saves its own documents with its
 * own versions for as long as the page is open, also while another one is
 * shown. So a save that is still waiting, and an answer that comes late, always
 * belong to the variant that was changed.
 */
export function createVariants({
    variants,
    openId,
    library,
    requests,
    rememberVariants,
    rememberOpenId,
}: {
    variants: readonly Variant[];
    openId: number;
    library: readonly LibraryModel[];
    requests: VariantRequests;
    /** These two keep what the page was opened with up to date. */
    rememberVariants: (change: (stored: Variant[]) => Variant[]) => void;
    rememberOpenId: (id: number) => void;
}) {
    const models = new Map(library.map((model) => [model.id, model]));
    const isBusy = shallowRef(false);
    let isDisposed = false;

    const rememberVariant = (id: number, saved: Partial<Variant>) =>
        rememberVariants((stored) =>
            stored.map((variant) =>
                variant.id === id ? { ...variant, ...saved } : variant,
            ),
        );

    const createSession = (variant: Variant): Session => {
        const { id } = variant;
        const states = {
            items: shallowRef<SaveState>({ status: 'saved' }),
            dismissals: shallowRef<SaveState>({ status: 'saved' }),
            owned: shallowRef<SaveState>({ status: 'saved' }),
        };
        const remember = (saved: Partial<Variant>) =>
            rememberVariant(id, saved);

        return {
            id,
            name: shallowRef(variant.name),
            // The server refuses a size outside the limits, also one from
            // before they were made narrower. It is saved with the next change.
            items: shallowRef(heldItems(variant.items, models)),
            dismissals: shallowRef(variant.dismissals),
            owned: shallowRef(variant.owned),
            saves: {
                items: createAutosave({
                    version: variant.itemsVersion,
                    send: (items, version) =>
                        requests.saveItems(id, items, version),
                    onState: (state) => (states.items.value = state),
                    onSaved: (items, itemsVersion) =>
                        remember({ items, itemsVersion }),
                }),
                dismissals: createAutosave({
                    version: variant.dismissalsVersion,
                    send: (dismissals, version) =>
                        requests.saveDismissals(id, dismissals, version),
                    onState: (state) => (states.dismissals.value = state),
                    onSaved: (dismissals, dismissalsVersion) =>
                        remember({ dismissals, dismissalsVersion }),
                }),
                owned: createAutosave({
                    version: variant.ownedVersion,
                    send: (owned, version) =>
                        requests.saveOwned(id, owned, version),
                    onState: (state) => (states.owned.value = state),
                    onSaved: (owned, ownedVersion) =>
                        remember({ owned, ownedVersion }),
                }),
            },
            saveState: computed(() =>
                combineSaveStates([
                    states.items.value,
                    states.dismissals.value,
                    states.owned.value,
                ]),
            ),
        };
    };

    const disposeSession = ({ saves }: Session) => {
        saves.items.dispose();
        saves.dismissals.dispose();
        saves.owned.dispose();
    };

    const sessions = shallowRef(variants.map(createSession));
    const current = shallowRef(
        sessions.value.find(({ id }) => id === openId) ?? sessions.value[0],
    );

    // One request at a time, so that the last one is what the server keeps.
    // The user does not have to know when it fails.
    const rememberOpen = createAutosave<number>({
        version: 0,
        delay: 0,
        send: async (id) => {
            await requests.rememberOpen(id);

            return { result: 'saved', version: 0 };
        },
        onState: () => undefined,
    });

    let exchange: History<StoredDocuments>['exchange'] | undefined;
    let beforeOpening: () => void = () => undefined;

    const show = (next: Session) => {
        const before = current.value;

        if (next === before) {
            return;
        }

        beforeOpening();
        // First, so that the history finds the documents of the next one and
        // does not save them with the one before.
        current.value = next;
        before.steps = exchange?.(
            {
                items: next.items.value,
                dismissals: next.dismissals.value,
                owned: next.owned.value,
            },
            next.steps,
        );
        rememberOpenId(next.id);
    };

    const whileBusy = async (
        work: () => Promise<string | undefined>,
    ): Promise<string | undefined> => {
        if (isBusy.value) {
            return undefined;
        }

        isBusy.value = true;

        try {
            return await work();
        } finally {
            isBusy.value = false;
        }
    };

    const add = async (copyOf?: number) => {
        const answer = await requests.add(copyOf);

        if (isDisposed) {
            return undefined;
        }

        if ('problem' in answer) {
            return answer.problem;
        }

        const added = createSession(answer.variant);

        sessions.value = [...sessions.value, added];
        rememberVariants((stored) => [...stored, answer.variant]);
        show(added);

        return undefined;
    };

    const summary = ({ id, name, items, owned }: Session): VariantSummary => ({
        id,
        name: name.value,
        items: items.value,
        owned: owned.value,
    });

    const manage: Variants = {
        list: computed(() => sessions.value.map(summary)),
        current: computed(() => summary(current.value)),
        isBusy: shallowReadonly(isBusy),
        open(id) {
            const next = sessions.value.find((session) => session.id === id);

            if (next && next !== current.value && !isBusy.value) {
                show(next);
                rememberOpen.change(id);
            }
        },
        addEmpty: () => whileBusy(() => add()),
        duplicate: () =>
            whileBusy(async () => {
                const { id, saves } = current.value;
                const saved = await Promise.all([
                    saves.items.flush(),
                    saves.dismissals.flush(),
                    saves.owned.flush(),
                ]);

                if (isDisposed) {
                    return undefined;
                }

                return saved.every(Boolean) ? add(id) : t('variants.not_saved');
            }),
        rename: (id, name) =>
            whileBusy(async () => {
                const problem = await requests.rename(id, name);

                if (!problem && !isDisposed) {
                    sessions.value.find(
                        (session) => session.id === id,
                    )!.name.value = name;
                    rememberVariant(id, { name });
                }

                return problem;
            }),
        remove: (id) =>
            whileBusy(async () => {
                const problem = await requests.remove(id);

                if (problem || isDisposed) {
                    return problem;
                }

                const at = sessions.value.findIndex(
                    (session) => session.id === id,
                );
                const removed = sessions.value[at];
                const left = sessions.value.filter(
                    (session) => session !== removed,
                );

                disposeSession(removed);

                if (removed === current.value) {
                    const next = left[Math.max(0, at - 1)];

                    show(next);
                    rememberOpen.change(next.id);
                }

                sessions.value = left;
                rememberVariants((stored) =>
                    stored.filter((variant) => variant.id !== id),
                );

                return undefined;
            }),
    };

    return {
        manage,
        items: computed(() => current.value.items.value),
        dismissals: computed(() => current.value.dismissals.value),
        owned: computed(() => current.value.owned.value),
        saveState: computed(() =>
            combineSaveStates(
                sessions.value.map(({ saveState }) => saveState.value),
            ),
        ),
        /**
         * Show and save what the history has now for the open variant. Undo
         * and redo arrive here too, so they are saved like any other change.
         */
        receive({ items, dismissals, owned }: VariantDocuments) {
            const { saves, ...session } = current.value;

            if (items !== session.items.value) {
                session.items.value = items;
                saves.items.change(items);
            }

            if (dismissals !== session.dismissals.value) {
                session.dismissals.value = dismissals;
                saves.dismissals.change(dismissals);
            }

            if (owned !== session.owned.value) {
                session.owned.value = owned;
                saves.owned.change(owned);
            }
        },
        /** `opening` is called before another variant is shown. */
        connect(
            history: Pick<History<StoredDocuments>, 'exchange'>,
            opening: () => void,
        ) {
            exchange = history.exchange;
            beforeOpening = opening;
        },
        dispose() {
            isDisposed = true;
            sessions.value.forEach(disposeSession);
            rememberOpen.dispose();
        },
    };
}
