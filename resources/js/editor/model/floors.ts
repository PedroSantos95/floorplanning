import type { Point } from './geometry.ts';
import type { Plan } from './plan.ts';
import { roomsOf } from './rooms.ts';
import { wallOutlines } from './wallOutlines.ts';

/** A flat piece of floor, in millimetres and not rounded. */
export type Floor = { outline: Point[]; holes: Point[][] };

/**
 * The floor of every room, and the floor under each wall with an opening that
 * reaches down to it. A room ends at the inside of its walls, so without the
 * second one there would be a gap in every doorway. The rest of it lies hidden
 * under the wall.
 */
export function floorsOf(plan: Plan): Floor[] {
    const outlines = wallOutlines(plan);
    const open = new Set(
        plan.openings
            .filter(({ sill }) => sill === 0)
            .map(({ wallId }) => wallId),
    );

    return [
        ...roomsOf(plan).map(({ outline, holes }) => ({ outline, holes })),
        ...[...open].flatMap((wallId) => {
            const outline = outlines.get(wallId);

            return outline ? [{ outline, holes: [] }] : [];
        }),
    ];
}
