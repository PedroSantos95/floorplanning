import type { HomeDocuments } from './documents.ts';
import { footprintOf, halfAlong } from './footprint.ts';
import type { Point, Segment } from './geometry.ts';
import { add, dot, middle, roundPoint, roundTo, scale } from './geometry.ts';
import type { Item } from './items.ts';
import type { ItemSide } from './resizeSide.ts';
import { axisOf, outwards } from './resizeSide.ts';
import { areParallel, neighbours, pullWithin, spanning } from './snapItem.ts';
import type { Snap } from './snapping.ts';
import { flatFaces, isAlongside } from './wallOutlines.ts';

/** Millimetres. With nothing near, a side stops at whole centimetres. */
const STEP = 10;

/** A side this close to parallel with a wall lies flat against it. */
const PARALLEL = Math.cos((0.3 * Math.PI) / 180);

/**
 * How long an item becomes while one of its sides is dragged, along the axis of
 * that side. Every drag of a side asks this function and nothing else does. It
 * can return another length, and a `snap` to show.
 *
 * The side stops at a wall that is parallel to it, or in line with an edge of
 * another item. The limits of the model are applied afterwards. When they do
 * not allow the length, the snap is not shown.
 */
export function snapSide({
    item,
    side,
    others,
    tolerance,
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
    const pull = pullWithin(tolerance);
    const wanted = item[axisOf(side)];
    const out = outwards(item, side);
    const [first, second] = footprintOf(item).toSorted(
        (a, b) => dot(b, out) - dot(a, out),
    );
    /** The side reaches a line that is `by` further out. */
    const reach = (by: number, guide: Segment, kind: Snap['kind']) => ({
        length: wanted + by,
        snap: {
            kind,
            point: roundPoint(
                add(middle(first, second), scale(out, by)) satisfies Point,
            ),
            guides: [guide],
        },
    });
    const nearest = (found: ReturnType<typeof reach>[]) =>
        found
            .filter(({ length }) => Math.abs(length - wanted) <= pull)
            .sort(
                (a, b) =>
                    Math.abs(a.length - wanted) - Math.abs(b.length - wanted),
            )[0];

    const wall = nearest(
        flatFaces(others.plan)
            .filter(
                (face) =>
                    dot(face.normal, out) <= -PARALLEL &&
                    isAlongside(item, face),
            )
            .map((face) => {
                // The corner that gets there first stops the side.
                const by = Math.min(
                    ...[first, second].map(
                        (corner) =>
                            dot(face.start, face.normal) * -1 +
                            dot(corner, face.normal),
                    ),
                );

                return reach(
                    by,
                    {
                        start: add(first, scale(out, by)),
                        end: add(second, scale(out, by)),
                    },
                    'wall',
                );
            }),
    );

    if (wall) {
        // Rounded down, so that it does not enter the wall.
        return { ...wall, length: Math.floor(wall.length + 1e-6) };
    }

    const edge = nearest(
        neighbours(item, others, pull)
            .filter((other) => areParallel(item, other))
            .flatMap((other) =>
                [-1, 1].map((sign) => {
                    const at = dot(other, out) + sign * halfAlong(other, out);

                    return reach(
                        at - dot(first, out),
                        spanning(other, out, at)(item),
                        'aligned',
                    );
                }),
            ),
    );

    return edge
        ? { ...edge, length: roundTo(edge.length) }
        : { length: roundTo(wanted, STEP) };
}
