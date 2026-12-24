import type { ComputedRef } from 'vue';
import { computed } from 'vue';
import type { StoredDocuments } from '../model/documents.ts';
import type { Item } from '../model/items.ts';
import type { Overlaps } from '../model/overlaps.ts';
import { findOverlaps } from '../model/overlaps.ts';
import limits from '../model/limits.json' with { type: 'json' };
import type { HomeSettings, Plan } from '../model/plan.ts';
import type { Models, RoomReach } from '../model/reach.ts';
import { hasSameShape } from '../model/sun.ts';
import type { Walkways } from '../model/walkways.ts';
import { findWalkways } from '../model/walkways.ts';
import type { Dismissal, Warning } from '../model/warnings.ts';
import { dismiss, openWarnings } from '../model/warnings.ts';
import type { History } from './history.ts';
import { createSettled } from './settled.ts';

export type FitChecks = {
    /** What does not fit now, without what the user has dismissed. */
    warnings: ComputedRef<readonly Warning[]>;
    /** Which floor a person can get to, as it was before a drag began. */
    reach: ComputedRef<readonly RoomReach[]>;
    /** Accept a warning until what it is about changes. One undo step. */
    dismiss: (warning: Warning) => void;
    /** Returns false when it is not a width that is allowed. One undo step. */
    setWalkwayWidth: (width: number) => boolean;
    dispose: () => void;
};

/**
 * The warnings follow the home by themselves. Overlaps do so in the middle of a
 * drag too. Doors and walkways take longer and wait until it has ended.
 */
export function createFitChecks(
    {
        plan,
        items,
        settings,
        dismissals,
        models,
        run,
    }: Pick<History<StoredDocuments>, 'run'> & {
        plan: Readonly<{ value: Plan }>;
        items: Readonly<{ value: Item[] }>;
        settings: Readonly<{ value: HomeSettings }>;
        dismissals: Readonly<{ value: Dismissal[] }>;
        models: Models;
    },
    pointers?: EventTarget,
): FitChecks {
    const overlaps = computed<Overlaps>((before) =>
        findOverlaps({ plan: plan.value, items: items.value }, models, before),
    );

    const shape = computed<Plan>((before) =>
        before && hasSameShape(before, plan.value) ? before : plan.value,
    );
    const settled = createSettled(
        () => [shape.value, items.value, settings.value.walkwayWidth] as const,
        pointers,
    );
    // A product that gets a custom model gives its items another shape, and that
    // is asked for in `models`. It comes at once, because it is not a drag.
    const walkways = computed<Walkways | undefined>((before) => {
        const home = settled.value.value;

        return (
            home &&
            findWalkways(
                {
                    plan: home[0],
                    items: home[1],
                    settings: { walkwayWidth: home[2] },
                },
                models,
                before,
            )
        );
    });

    /** An item that is gone since is in nobody's way. */
    const walkwayWarnings = computed(() => {
        const ids = new Set(items.value.map(({ id }) => id));

        return (walkways.value?.warnings ?? []).filter(({ about }) =>
            about.every(({ kind, id }) => kind !== 'item' || ids.has(id)),
        );
    });

    return {
        warnings: computed(() => [
            ...openWarnings(
                overlaps.value.warnings,
                dismissals.value,
                items.value,
            ),
            // These belong to the home as it was when they were found.
            ...openWarnings(
                walkwayWarnings.value,
                dismissals.value,
                settled.value.value?.[1] ?? [],
            ),
        ]),
        reach: computed(() => walkways.value?.reach.rooms ?? []),
        dismiss: (warning) =>
            void run((home) => ({
                dismissals: dismiss(home.dismissals, warning, home.items),
            })),
        setWalkwayWidth: (width) => {
            const { min, max } = limits.walkwayWidth;

            if (width < min || width > max) {
                return false;
            }

            run((home) =>
                home.settings.walkwayWidth === width
                    ? {}
                    : { settings: { ...home.settings, walkwayWidth: width } },
            );

            return true;
        },
        dispose: settled.dispose,
    };
}
