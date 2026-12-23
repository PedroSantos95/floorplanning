import type { Point } from './geometry.ts';
import type { Item } from './items.ts';
import type { Plan } from './plan.ts';
import { roomAt, roomsOf } from './rooms.ts';
import { ceilingsOf } from './walking.ts';

/** Where a lamp hangs while a home has no walls at all, in millimetres. */
const NO_WALLS = 2500;

/**
 * How high the ceiling is at a point, in millimetres. Outside every room it
 * counts as high as the highest wall.
 */
export function ceilingAt(plan: Plan, point: Point): number {
    const room = roomAt(plan, point);

    if (room) {
        // Both lists have the rooms in the same order.
        return ceilingsOf(plan)[roomsOf(plan).indexOf(room)].height;
    }

    return highestCeiling(plan);
}

export function highestCeiling({ walls }: Plan): number {
    return walls.length > 0
        ? Math.max(...walls.map(({ height }) => height))
        : NO_WALLS;
}

/**
 * How high the lowest point of an item is above the floor, in millimetres. An
 * item on the ceiling hangs from it by the top.
 */
export function bottomOf(plan: Plan, item: Item): number {
    return item.mount === 'ceiling'
        ? ceilingAt(plan, item) - item.height
        : item.elevation;
}
