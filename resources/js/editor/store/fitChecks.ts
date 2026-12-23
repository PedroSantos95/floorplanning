import type { ComputedRef } from 'vue';
import { computed } from 'vue';
import type { StoredDocuments } from '../model/documents.ts';
import type { Item } from '../model/items.ts';
import type { Overlaps } from '../model/overlaps.ts';
import { findOverlaps } from '../model/overlaps.ts';
import type { Plan } from '../model/plan.ts';
import type { Dismissal, Warning } from '../model/warnings.ts';
import { dismiss, openWarnings } from '../model/warnings.ts';
import type { History } from './history.ts';

export type FitChecks = {
    /** What does not fit now, without what the user has dismissed. */
    warnings: ComputedRef<readonly Warning[]>;
    /** Accept a warning until one of its items changes. One undo step. */
    dismiss: (warning: Warning) => void;
};

/** The warnings follow the home by themselves, also in the middle of a drag. */
export function createFitChecks({
    plan,
    items,
    dismissals,
    run,
}: Pick<History<StoredDocuments>, 'run'> & {
    plan: Readonly<{ value: Plan }>;
    items: Readonly<{ value: Item[] }>;
    dismissals: Readonly<{ value: Dismissal[] }>;
}): FitChecks {
    const overlaps = computed<Overlaps>((before) =>
        findOverlaps({ plan: plan.value, items: items.value }, before),
    );

    return {
        warnings: computed(() =>
            openWarnings(
                overlaps.value.warnings,
                dismissals.value,
                items.value,
            ),
        ),
        dismiss: (warning) =>
            void run((home) => ({
                dismissals: dismiss(home.dismissals, warning, home.items),
            })),
    };
}
