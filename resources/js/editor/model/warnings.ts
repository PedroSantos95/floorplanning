import type { Point } from './geometry.ts';
import type { Item } from './items.ts';
import limits from './limits.json' with { type: 'json' };
import type { Selected } from './selection.ts';

/**
 * Every kind of fit check. The server has the same list in
 * `app/Homes/DismissalsDocument.php`, and `warningTexts.ts` the sentence for
 * each. README.md explains how to add one.
 */
export type WarningKind = 'item_overlaps_wall' | 'items_overlap';

/**
 * Something that does not fit. It is worked out from the home and not stored,
 * and it never keeps the user from doing anything.
 */
export type Warning = {
    kind: WarningKind;
    /**
     * What it is about, in the order of the sentence. A click on the warning
     * selects these. The same warning has the same ids every time.
     */
    about: readonly Selected[];
    /** What to shade on the plan, in millimetres and not rounded. */
    area: readonly (readonly Point[])[];
};

/** The space an item takes. */
export type ItemSpace = Pick<
    Item,
    'id' | 'x' | 'y' | 'rotation' | 'width' | 'depth' | 'height' | 'elevation'
>;

/**
 * A warning that the user has seen and accepts. It is saved with the variant
 * and counts for as long as the items take the same space. The server checks
 * it in `app/Homes/DismissalsDocument.php`. Change both together.
 */
export type Dismissal = {
    kind: WarningKind;
    /** The ids of what the warning is about. */
    ids: string[];
    /** The items among them, as they were at the time. */
    places: ItemSpace[];
};

/** Tells one warning from another. The order of its ids carries no meaning. */
export function warningKey(warning: Warning | Dismissal): string {
    const ids =
        'ids' in warning ? warning.ids : warning.about.map(({ id }) => id);

    return [warning.kind, ...ids.toSorted()].join(' ');
}

/** The warnings that the user has not dismissed. */
export function openWarnings(
    warnings: readonly Warning[],
    dismissals: readonly Dismissal[],
    items: readonly Item[],
): readonly Warning[] {
    if (dismissals.length === 0) {
        return warnings;
    }

    const dismissed = new Map(
        dismissals.map((dismissal) => [warningKey(dismissal), dismissal]),
    );
    const byId = new Map(items.map((item) => [item.id, item]));

    return warnings.filter(
        (warning) =>
            !dismissed
                .get(warningKey(warning))
                ?.places.every((place) => isStillAt(place, byId)),
    );
}

/**
 * Accept a warning as it is now. What was accepted before about items that are
 * gone is left out, and the oldest ones when there are too many.
 */
export function dismiss(
    dismissals: readonly Dismissal[],
    warning: Warning,
    items: readonly Item[],
): Dismissal[] {
    const key = warningKey(warning);
    const byId = new Map(items.map((item) => [item.id, item]));
    const ids = warning.about.map(({ id }) => id);

    return [
        ...dismissals.filter(
            (dismissal) =>
                warningKey(dismissal) !== key &&
                dismissal.places.every(({ id }) => byId.has(id)),
        ),
        {
            kind: warning.kind,
            ids,
            places: ids.flatMap((id) => {
                const item = byId.get(id);

                return item ? [spaceOf(item)] : [];
            }),
        },
    ].slice(-limits.dismissals);
}

function spaceOf(item: Item): ItemSpace {
    const { id, x, y, rotation, width, depth, height, elevation } = item;

    return { id, x, y, rotation, width, depth, height, elevation };
}

function isStillAt(place: ItemSpace, items: ReadonlyMap<string, Item>) {
    const item = items.get(place.id);

    return (
        item !== undefined &&
        (Object.keys(place) as (keyof ItemSpace)[]).every(
            (key) => place[key] === item[key],
        )
    );
}
