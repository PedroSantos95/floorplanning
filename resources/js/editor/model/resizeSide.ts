import { turned } from './footprint.ts';
import type { Point } from './geometry.ts';
import { add, scale } from './geometry.ts';
import type { ItemSize } from './itemSize.ts';
import type { Item, Placement } from './items.ts';

/** The sides as seen on the plan at rotation 0, where the front is below. */
export type ItemSide = 'back' | 'right' | 'front' | 'left';

/** The size that a side changes, and the way out of the item through it. */
const SIDES: Record<ItemSide, { axis: 'width' | 'depth'; out: Point }> = {
    back: { axis: 'depth', out: { x: 0, y: -1 } },
    right: { axis: 'width', out: { x: 1, y: 0 } },
    front: { axis: 'depth', out: { x: 0, y: 1 } },
    left: { axis: 'width', out: { x: -1, y: 0 } },
};

export const ITEM_SIDES = Object.keys(SIDES) as ItemSide[];

export function axisOf(side: ItemSide): 'width' | 'depth' {
    return SIDES[side].axis;
}

/** The direction on the plan in which a side is dragged to make it larger. */
export function outwards({ rotation }: Placement, side: ItemSide): Point {
    return turned(SIDES[side].out, rotation);
}

/**
 * Where the handle of a side is: in the middle of it, or `least` from the
 * middle of an item that is too small for that.
 */
export function sideHandle(item: Item, side: ItemSide, least: number): Point {
    const away = Math.max(item[axisOf(side)] / 2, least);

    return add(item, scale(outwards(item, side), away));
}

/**
 * The item at another size, with the side opposite to `side` where it was. Its
 * middle is not rounded. `centre` is where the middle was before rounding, so
 * that one resize after the other does not move the item bit by bit.
 */
export function withSideMoved(
    item: Item,
    side: ItemSide,
    size: Partial<ItemSize>,
    centre: Point = item,
): Item {
    const axis = axisOf(side);
    const longer = (size[axis] ?? item[axis]) - item[axis];
    const { x, y } = add(centre, scale(outwards(item, side), longer / 2));

    return { ...item, ...size, x, y };
}
