import { shallowRef } from 'vue';
import type { HomeDocuments } from '../model/documents.ts';
import type { ItemEdit, ItemRefusal } from '../model/editItems.ts';
import { addItems, copiesBeside, turnItems } from '../model/editItems.ts';
import type { Item } from '../model/items.ts';
import type { Selected } from '../model/selection.ts';
import { idsOf } from '../model/selection.ts';
import type { History } from './history.ts';
import type { Selection } from './selection.ts';

/**
 * What both views can do with items. Each change is one undo step. An answer
 * says why nothing was changed.
 */
export type ItemActions = {
    /** Add an item that has its place, and select it. */
    place: (item: Item) => ItemRefusal | undefined;
    /** Turn the selected items clockwise, as one group. */
    turn: (degrees: number) => ItemRefusal | undefined;
    /** Put copies of the selected items beside them and select the copies. */
    duplicate: () => ItemRefusal | undefined;
    /** Returns false when no item is selected. */
    copy: () => boolean;
    /** Every paste goes one place further from what was copied. */
    paste: () => ItemRefusal | undefined;
    canPaste: () => boolean;
    /**
     * Where the user has set «Keep proportions», by item id. Every other item
     * does what its model says. This is how the editor works on the item and not
     * part of the home, so it is neither saved nor undone.
     */
    keptProportions: Readonly<{ value: ReadonlyMap<string, boolean> }>;
    keepProportions: (ids: Iterable<string>, keeps: boolean) => void;
};

export function createItemActions({
    items,
    run,
    selection,
    select,
}: Selection &
    Pick<History<HomeDocuments>, 'run'> & {
        items: Readonly<{ value: Item[] }>;
    }): ItemActions {
    const keptProportions = shallowRef<ReadonlyMap<string, boolean>>(new Map());
    let copied: { items: Item[]; pasted: number } | undefined;

    /** Turns that follow each other start from the same items, see `turn`. */
    let turns:
        | { base: Item[]; result: Item[]; key: string; degrees: number }
        | undefined;

    const selected = () => {
        const ids = idsOf(selection.value, 'item');

        return items.value.filter(({ id }) => ids.has(id));
    };

    const apply = (edit: ItemEdit): ItemRefusal | undefined => {
        if ('refused' in edit) {
            return edit.refused;
        }

        run(() => edit);

        return undefined;
    };

    const add = (added: Item[]) => {
        if (added.length === 0) {
            return undefined;
        }

        const refused = apply(addItems(items.value, added));

        if (!refused) {
            select(added.map(({ id }): Selected => ({ kind: 'item', id })));
        }

        return refused;
    };

    return {
        place: (item) => add([item]),
        turn(degrees) {
            const ids = idsOf(selection.value, 'item');
            const key = [...ids].sort().join();
            // Otherwise rounding would move a group a little with every turn.
            const { base, degrees: before } =
                turns?.result === items.value && turns.key === key
                    ? turns
                    : { base: items.value, degrees: 0 };
            const total = before + degrees;
            const turned = turnItems(base, ids, total);
            const refused = apply(turned);

            if (!refused) {
                turns = { base, result: items.value, key, degrees: total };
            }

            return refused;
        },
        duplicate: () => add(copiesBeside(selected())),
        copy() {
            const originals = selected();

            if (originals.length > 0) {
                copied = { items: originals, pasted: 0 };
            }

            return originals.length > 0;
        },
        paste() {
            if (!copied) {
                return undefined;
            }

            const times = copied.pasted + 1;
            const refused = add(copiesBeside(copied.items, times));

            if (!refused) {
                copied.pasted = times;
            }

            return refused;
        },
        canPaste: () => copied !== undefined,
        keptProportions,
        keepProportions(ids, keeps) {
            keptProportions.value = new Map([
                ...keptProportions.value,
                ...[...ids].map((id) => [id, keeps] as const),
            ]);
        },
    };
}
