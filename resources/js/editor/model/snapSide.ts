import type { HomeDocuments } from './documents.ts';
import { roundTo } from './geometry.ts';
import type { Item } from './items.ts';
import type { ItemSide } from './resizeSide.ts';
import { axisOf } from './resizeSide.ts';
import type { Snap } from './snapping.ts';

/** Millimetres. Without snapping a side can be anywhere. */
const STEP = 10;

/**
 * How long an item becomes while one of its sides is dragged, along the axis of
 * that side. Every drag of a side asks this function and nothing else does. It
 * can return another length, and a `snap` to show.
 *
 * The limits of the model are applied afterwards. When they do not allow the
 * length, the snap is not shown.
 */
export function snapSide({
    item,
    side,
}: {
    /**
     * The item with the side where the pointer wants it and the opposite one in
     * place, not rounded and not held within its limits.
     */
    item: Item;
    side: ItemSide;
    /** The home without this item. */
    others: HomeDocuments;
    /** How near something has to be, in millimetres. */
    tolerance: number;
}): { length: number; snap?: Snap } {
    return { length: roundTo(item[axisOf(side)], STEP) };
}
