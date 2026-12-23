import type { HomeDocuments } from './documents.ts';
import { roundPoint } from './geometry.ts';
import type { Item, Placement } from './items.ts';
import type { Snap } from './snapping.ts';

/** Millimetres. Without snapping an item can be anywhere. */
const STEP = 10;

/**
 * Where an item goes while it is dragged. Everything that drags an item asks
 * this function: a drag on the plan, of one item or of a group by the item that
 * was grabbed, and a drag from the library.
 *
 * It may change the place and the rotation, and return a `snap` to show. In a
 * group only the place counts, because the group keeps its shape.
 */
export function snapItem({
    item,
}: {
    /** The item at the place and with the rotation the pointer asks for. */
    item: Item;
    /** The home without what is being dragged. */
    others: HomeDocuments;
    /** How near something has to be, in millimetres. */
    tolerance: number;
}): Placement & { snap?: Snap } {
    return { ...roundPoint(item, STEP), rotation: item.rotation };
}
