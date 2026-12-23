import type { HomeDocuments } from './documents.ts';
import { footprintOf, isFlat } from './footprint.ts';
import type { Bounds, Point } from './geometry.ts';
import {
    add,
    boundsOf,
    closedLine,
    cross,
    direction,
    dot,
    scale,
    signedArea,
    subtract,
} from './geometry.ts';
import type { Item } from './items.ts';
import type { Plan } from './plan.ts';
import { roomAt } from './rooms.ts';
import { hasSameShape } from './sun.ts';
import { wallParts } from './wallParts.ts';
import type { Warning } from './warnings.ts';

/**
 * How far two things may go into each other and still only touch, in
 * millimetres. Positions are whole millimetres, so things that stand against
 * each other at an angle are never exact.
 */
export const TOUCHING = 5;

/** Slivers with less than this, in square millimetres, are no overlap. */
const LEAST_AREA = 1;

/** Where the ceiling is when a home has no walls. */
const USUAL_CEILING = 2500;

/** Something that stands straight up, from `bottom` to `top` above the floor. */
type Solid = {
    footprint: readonly Point[];
    bounds: Bounds;
    bottom: number;
    top: number;
};

/** What was found, with what the next check needs to look only at changes. */
export type Overlaps = {
    warnings: readonly Warning[];
    checked: HomeDocuments;
};

/**
 * Every item that goes into a wall or into another item. Give the result of the
 * last check, and only the items that have changed since are looked at again,
 * against everything around them.
 */
export function findOverlaps(
    { plan, items }: HomeDocuments,
    before?: Overlaps,
): Overlaps {
    const checked = { plan, items };
    const known = new Set(
        before && hasSameShape(before.checked.plan, plan)
            ? before.checked.items
            : [],
    );
    const order = new Map(items.map(({ id }, index) => [id, index]));
    const unchanged = new Set(
        items.filter((item) => known.has(item)).map(({ id }) => id),
    );

    if (
        before &&
        unchanged.size === items.length &&
        known.size === items.length
    ) {
        return { warnings: before.warnings, checked };
    }

    const warnings = (before?.warnings ?? []).filter(({ about }) =>
        about.every(({ id }) => unchanged.has(id)),
    );
    const solids = items.map((item) =>
        isRug(item) ? undefined : solidOf(plan, item),
    );
    const walls = solidWalls(plan);

    items.forEach((item, index) => {
        const solid = solids[index];

        if (!solid || unchanged.has(item.id)) {
            return;
        }

        const area = walls.flatMap((wall) => overlap(solid, wall) ?? []);

        if (area.length > 0) {
            warnings.push({
                kind: 'item_overlaps_wall',
                about: [{ kind: 'item', id: item.id }],
                area,
            });
        }

        solids.forEach((other, otherIndex) => {
            // Of two items that have both changed, the first one looks.
            if (
                !other ||
                otherIndex === index ||
                (otherIndex < index && !unchanged.has(items[otherIndex].id))
            ) {
                return;
            }

            // The same way round, whichever of the two was moved.
            const [first, second] = [index, otherIndex].sort((a, b) => a - b);
            const area = overlap(solids[first]!, solids[second]!);

            if (area) {
                warnings.push({
                    kind: 'items_overlap',
                    about: [first, second].map((at) => ({
                        kind: 'item',
                        id: items[at].id,
                    })),
                    area,
                });
            }
        });
    });

    const place = ({ about }: Warning, at: number) =>
        about[at] ? order.get(about[at].id)! : -1;

    // The order must not depend on what was moved last.
    warnings.sort(
        (a, b) => place(a, 0) - place(b, 0) || place(a, 1) - place(b, 1),
    );

    return { warnings, checked };
}

/**
 * The part of a polygon that lies in an item, seen from above, or nothing when
 * they are apart or only touch. The polygon can be anything on the plan, such
 * as the footprint of another item or the area a door sweeps through. When it
 * bends inwards, `TOUCHING` counts from the shape around it.
 */
export function overlapWith(
    item: Item,
    polygon: readonly Point[],
): Point[] | undefined {
    return sharedArea(footprintOf(item), polygon);
}

/** The heights an item takes. One on the ceiling hangs from wherever that is. */
export function verticalRange(
    plan: Plan,
    item: Item,
): { bottom: number; top: number } {
    if (item.mount === 'floor') {
        return { bottom: item.elevation, top: item.elevation + item.height };
    }

    const room = roomAt(plan, item);
    const around = room && new Set(room.walls.map(({ wallId }) => wallId));
    const heights = plan.walls
        .filter(({ id }) => !around || around.has(id))
        .map(({ height }) => height);
    const top = heights.length > 0 ? Math.max(...heights) : USUAL_CEILING;

    return { bottom: top - item.height, top };
}

/** It lies on the floor under everything else and is in nobody's way. */
export function isRug(item: Item): boolean {
    return item.mount === 'floor' && isFlat(item);
}

function solidOf(plan: Plan, item: Item): Solid {
    const footprint = footprintOf(item);

    return {
        footprint,
        bounds: boundsOf(footprint)!,
        ...verticalRange(plan, item),
    };
}

const wallsByPlan = new WeakMap<object, Solid[]>();

/** What there is of the walls, without doorways and the holes for windows. */
function solidWalls(plan: Plan): Solid[] {
    const parts = wallParts(plan);
    const known = wallsByPlan.get(parts);

    if (known) {
        return known;
    }

    const solids = [...parts.values()]
        .flat()
        .map((part) => ({ ...part, bounds: boundsOf(part.footprint)! }));

    wallsByPlan.set(parts, solids);

    return solids;
}

function overlap(item: Solid, other: Solid): Point[][] | undefined {
    if (
        !goesInto(item.bottom, item.top, other.bottom, other.top) ||
        // Most things are far apart, and this rules them out at once.
        !goesInto(
            item.bounds.minX,
            item.bounds.maxX,
            other.bounds.minX,
            other.bounds.maxX,
        ) ||
        !goesInto(
            item.bounds.minY,
            item.bounds.maxY,
            other.bounds.minY,
            other.bounds.maxY,
        )
    ) {
        return undefined;
    }

    const shared = sharedArea(item.footprint, other.footprint);

    return shared && [shared];
}

/** Whether two ranges share more than a touch. */
function goesInto(
    fromA: number,
    toA: number,
    fromB: number,
    toB: number,
): boolean {
    return Math.min(toA - fromB, toB - fromA) > TOUCHING;
}

/** `footprint` runs clockwise on the screen and bends inwards nowhere. */
function sharedArea(
    footprint: readonly Point[],
    polygon: readonly Point[],
): Point[] | undefined {
    if (
        hasGapAlong(footprint, footprint, polygon) ||
        hasGapAlong(polygon, footprint, polygon)
    ) {
        return undefined;
    }

    const shared = clip(polygon, footprint);

    return Math.abs(signedArea(shared)) > LEAST_AREA ? shared : undefined;
}

/**
 * The separating axis test for the sides of one polygon: whether two shapes
 * only touch or are apart, seen in the direction across one of its sides.
 */
function hasGapAlong(
    sides: readonly Point[],
    a: readonly Point[],
    b: readonly Point[],
): boolean {
    return closedLine([...sides]).some(({ start, end }) => {
        const along = direction(start, end);

        if (!along) {
            return false;
        }

        const across = { x: -along.y, y: along.x };
        const [fromA, toA] = rangeAlong(across, a);
        const [fromB, toB] = rangeAlong(across, b);

        return !goesInto(fromA, toA, fromB, toB);
    });
}

function rangeAlong(axis: Point, points: readonly Point[]): [number, number] {
    let from = Infinity;
    let to = -Infinity;

    for (const point of points) {
        const at = dot(axis, point);

        from = Math.min(from, at);
        to = Math.max(to, at);
    }

    return [from, to];
}

/** The part of a polygon on the inner side of every side of the other one. */
function clip(polygon: readonly Point[], by: readonly Point[]): Point[] {
    return closedLine([...by]).reduce<Point[]>(
        (left, { start, end }) => {
            const along = subtract(end, start);
            const inside = (point: Point) =>
                cross(along, subtract(point, start));

            return left.flatMap((point, index) => {
                const next = left[(index + 1) % left.length];
                const [here, there] = [inside(point), inside(next)];
                const kept = here >= 0 ? [point] : [];

                return here >= 0 === there >= 0
                    ? kept
                    : [
                          ...kept,
                          add(
                              point,
                              scale(
                                  subtract(next, point),
                                  here / (here - there),
                              ),
                          ),
                      ];
            });
        },
        [...polygon],
    );
}
