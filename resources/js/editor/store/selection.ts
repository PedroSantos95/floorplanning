import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowRef } from 'vue';
import type { Item } from '../model/items.ts';
import type { Plan } from '../model/plan.ts';
import type { Selected } from '../model/selection.ts';
import { existing, isSame, selectable } from '../model/selection.ts';

export type Selection = {
    /** Only what still exists. It is not part of undo and is not saved. */
    selection: ComputedRef<readonly Selected[]>;
    select: (selection: readonly Selected[]) => void;
};

/**
 * What the user has selected, for both views. Something that is deleted leaves
 * the selection by itself and is back in it after an undo.
 */
export function createSelection(
    plan: Readonly<ShallowRef<Plan>>,
    items: Readonly<ShallowRef<Item[]>>,
): Selection {
    const chosen = shallowRef<readonly Selected[]>([]);

    return {
        // The same list as long as nothing in it has changed. Otherwise every
        // step of a drag would draw all that shows the selection again.
        selection: computed<readonly Selected[]>((before) => {
            const next = existing(
                { plan: plan.value, items: items.value },
                chosen.value,
            );

            return before?.length === next.length &&
                before.every((one, at) => isSame(one, next[at]))
                ? before
                : next;
        }),
        select(selection) {
            chosen.value = selectable(selection);
        },
    };
}
