import { itemsBounds, normalRotation, turned } from './footprint.ts';
import type { Point } from './geometry.ts';
import { add, roundPoint, subtract } from './geometry.ts';
import type { ItemSize } from './itemSize.ts';
import type { Item, Placement } from './items.ts';
import limits from './limits.json' with { type: 'json' };
import type { NewId } from './walls.ts';
import { isInside, randomId } from './walls.ts';

/** Why a change was not made. */
export type ItemRefusal = 'outside' | 'too_many_items';

/** The same list comes back when nothing changed. */
export type ItemMove = { items: Item[] } | { refused: 'outside' };
export type ItemEdit = { items: Item[] } | { refused: ItemRefusal };

/** Between an item and its copy. */
const COPY_GAP = 100;

export function addItems(items: Item[], added: readonly Item[]): ItemEdit {
    if (added.length === 0) {
        return { items };
    }

    if (items.length + added.length > limits.items) {
        return { refused: 'too_many_items' };
    }

    return added.every((item) => isInside(item))
        ? { items: [...items, ...added] }
        : { refused: 'outside' };
}

/** Give one item another place, in whole millimetres. */
export function placeItem(
    items: Item[],
    id: string,
    placement: Partial<Placement>,
): ItemMove {
    return change(items, new Set([id]), (item) => {
        const { x, y, rotation } = { ...item, ...placement };

        return { ...roundPoint({ x, y }), rotation: normalRotation(rotation) };
    });
}

export function moveItems(
    items: Item[],
    ids: ReadonlySet<string>,
    by: Point,
): ItemMove {
    return change(items, ids, ({ x, y, rotation }) => ({
        ...roundPoint(add({ x, y }, by)),
        rotation,
    }));
}

/**
 * Turn items as one group around the middle of all of them. A single item turns
 * on the spot.
 */
export function turnItems(
    items: Item[],
    ids: ReadonlySet<string>,
    degrees: number,
): ItemMove {
    const bounds = itemsBounds(items.filter(({ id }) => ids.has(id)));

    if (!bounds) {
        return { items };
    }

    const centre = {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
    };

    return change(items, ids, (item) => ({
        ...roundPoint(
            ids.size === 1
                ? item
                : add(centre, turned(subtract(item, centre), degrees)),
        ),
        rotation: normalRotation(item.rotation + degrees),
    }));
}

/**
 * Give items another size, in whole millimetres. The middle stays where it is,
 * unless the change has a place too. The limits are in `itemSize.ts`.
 */
export function resizeItems(
    items: Item[],
    sizes: ReadonlyMap<string, ItemSize & Partial<Point>>,
): ItemMove {
    return change(items, new Set(sizes.keys()), (item) => {
        const { x, y, width, depth, height } = {
            ...item,
            ...sizes.get(item.id),
        };

        return { ...roundPoint({ x, y }), width, depth, height };
    });
}

export function removeItems(items: Item[], ids: ReadonlySet<string>): Item[] {
    return items.some(({ id }) => ids.has(id))
        ? items.filter(({ id }) => !ids.has(id))
        : items;
}

/**
 * Copies with ids of their own, to the right of the originals. `times` is how
 * many places further, so that the next copy goes beside the one before.
 */
export function copiesBeside(
    originals: readonly Item[],
    times = 1,
    newId: NewId = randomId,
): Item[] {
    const bounds = itemsBounds(originals);
    const step = bounds
        ? Math.ceil((bounds.maxX - bounds.minX) / 10 - 0.001) * 10 + COPY_GAP
        : 0;

    return originals.map((item) => ({
        ...item,
        id: newId(),
        x: item.x + step * times,
    }));
}

function change(
    items: Item[],
    ids: ReadonlySet<string>,
    changeOf: (item: Item) => Partial<Placement & ItemSize>,
): ItemMove {
    let isChanged = false;
    let isOutside = false;

    const result = items.map((item) => {
        if (!ids.has(item.id)) {
            return item;
        }

        const changed = { ...item, ...changeOf(item) };

        if (
            (Object.keys(changed) as (keyof Item)[]).every(
                (key) => changed[key] === item[key],
            )
        ) {
            return item;
        }

        isChanged = true;
        isOutside ||= !isInside(changed);

        return changed;
    });

    if (isOutside) {
        return { refused: 'outside' };
    }

    return { items: isChanged ? result : items };
}
