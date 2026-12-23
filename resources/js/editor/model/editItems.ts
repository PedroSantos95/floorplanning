import { itemsBounds, normalRotation, turned } from './footprint.ts';
import type { Point } from './geometry.ts';
import { add, roundPoint, subtract } from './geometry.ts';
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
    placementOf: (item: Item) => Placement,
): ItemMove {
    let isChanged = false;
    let isOutside = false;

    const result = items.map((item) => {
        if (!ids.has(item.id)) {
            return item;
        }

        const { x, y, rotation } = placementOf(item);

        if (x === item.x && y === item.y && rotation === item.rotation) {
            return item;
        }

        isChanged = true;
        isOutside ||= !isInside({ x, y });

        return { ...item, x, y, rotation };
    });

    if (isOutside) {
        return { refused: 'outside' };
    }

    return { items: isChanged ? result : items };
}
