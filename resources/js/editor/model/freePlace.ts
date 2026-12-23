import { footprintOf, isFlat, overlapDepth } from './footprint.ts';
import type { Point } from './geometry.ts';
import { closedLine, distance, encloses, roundPoint } from './geometry.ts';
import type { Item } from './items.ts';
import type { Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomAt, roomsOf } from './rooms.ts';

/** Between the places that are tried, in millimetres. */
const STEP = 250;
const REACH = 5000;

/**
 * Where to put an item that is placed with a button: near a point, in a room and
 * beside what stands there. Without a room or a free place it goes to the point
 * itself, because warnings never stop anyone.
 */
export function freePlace(
    item: Item,
    plan: Plan,
    items: readonly Item[],
    near: Point | undefined,
): Point {
    const here = near && roomAt(plan, near);
    const room =
        here ??
        roomsOf(plan).reduce<Room | undefined>(
            (largest, one) =>
                largest && largest.area >= one.area ? largest : one,
            undefined,
        );
    const start = roundPoint(
        (here || !room ? near : room.label) ?? { x: 0, y: 0 },
    );
    const floor = room && [room.outline, ...room.holes].flatMap(closedLine);
    const inTheWay = items.filter(
        (other) =>
            !isFlat(other) && !isFlat(item) && other.mount === item.mount,
    );
    const isFree = (at: Point) => {
        const placed = { ...item, ...at };

        return (
            (!floor ||
                footprintOf(placed).every((corner) =>
                    encloses(floor, corner),
                )) &&
            inTheWay.every((other) => overlapDepth(placed, other) <= 0)
        );
    };

    return placesAround(start).find(isFree) ?? start;
}

/** The nearest first. */
function placesAround(start: Point): Point[] {
    const steps = Array.from(
        { length: (2 * REACH) / STEP + 1 },
        (_, i) => i * STEP - REACH,
    );

    return steps
        .flatMap((x) => steps.map((y) => ({ x: start.x + x, y: start.y + y })))
        .sort((a, b) => distance(a, start) - distance(b, start));
}
