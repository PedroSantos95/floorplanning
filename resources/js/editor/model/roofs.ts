import type { Floor } from './floors.ts';
import type { Point } from './geometry.ts';
import { add, closedLine, direction, scale } from './geometry.ts';
import type { Plan, Wall } from './plan.ts';
import { roomsOf } from './rooms.ts';
import { ceilingsOf } from './walking.ts';
import { wallFaces, wallOutlines } from './wallOutlines.ts';
import type { WallSide } from './wallSegments.ts';
import { cornersById } from './wallSegments.ts';

/** A flat piece of ceiling or roof. `height` is in millimetres. */
export type Cover = Floor & { height: number };

/** An upright piece of roof along a line, in millimetres. */
export type RoofStep = { line: Point[]; bottom: number; top: number };

/** How far a roof reaches into the walls: half of the thinnest there can be. */
const OVERLAP = 5;

/** Longer points at sharp corners are cut off, as a multiple of the overlap. */
const LONGEST_POINT = 5;

/** The ceilings of the rooms, and what closes the gap between them above a wall. */
export function coversOf(plan: Plan): Cover[] {
    const outlines = wallOutlines(plan);

    return [
        ...ceilingsOf(plan),
        ...wallsInside(plan).flatMap(({ wall, sides }) => {
            const height = Math.min(...sides.map((side) => side.ceiling));
            // Clockwise on the screen, like the rooms.
            const outline = outlines.get(wall.id)?.toReversed();

            return outline && wall.height < height
                ? [{ outline, holes: [], height }]
                : [];
        }),
    ];
}

/**
 * What keeps the sun out of the rooms from above. It is the ceilings, made a
 * little larger so that they sink into the walls. The ceilings themselves only
 * touch them, and light gets through such a seam in places.
 */
export function roofsOf(plan: Plan): Cover[] {
    return coversOf(plan).map(({ outline, holes, height }) => ({
        outline: grow(outline),
        holes: holes.map(grow),
        height,
    }));
}

/**
 * Where ceilings at different heights meet, the roof goes up from the lower to
 * the higher one. Between two rooms it does so along the wall, on the side of
 * the higher one. Two high rooms can also have a lower one at the end of the
 * wall between them. Then it goes up across that end.
 */
export function roofStepsOf(plan: Plan): RoofStep[] {
    const faces = wallFaces(plan);
    const corners = cornersById(plan);
    const inside = wallsInside(plan);
    const lowest = new Map<string, number>();

    for (const { wall, sides } of inside) {
        for (const id of [wall.start, wall.end]) {
            lowest.set(
                id,
                Math.min(
                    lowest.get(id) ?? Infinity,
                    ...sides.map(({ ceiling }) => ceiling),
                ),
            );
        }
    }

    return inside.flatMap(({ wall, sides }) => {
        const [low, high] = sides.toSorted((a, b) => a.ceiling - b.ceiling);
        const { left, right } = faces.get(wall.id)!;
        const step = (line: Point[], from: number, top: number) => {
            const bottom = Math.max(from, wall.height);

            return bottom < top
                ? [{ line: lengthen(line), bottom: bottom - OVERLAP, top }]
                : [];
        };

        return [
            ...step(
                high.side === 'left' ? left : right,
                low.ceiling,
                high.ceiling,
            ),
            ...step(
                [left.at(-1)!, corners.get(wall.start)!, right[0]],
                lowest.get(wall.start)!,
                low.ceiling,
            ),
            ...step(
                [right.at(-1)!, corners.get(wall.end)!, left[0]],
                lowest.get(wall.end)!,
                low.ceiling,
            ),
        ];
    });
}

/** Every wall with a room on both sides, or with the same one around it. */
function wallsInside(
    plan: Plan,
): { wall: Wall; sides: { side: WallSide; ceiling: number }[] }[] {
    const ceilings = ceilingsOf(plan);
    const sides = new Map<string, { side: WallSide; ceiling: number }[]>();

    // Both lists have the rooms in the same order.
    roomsOf(plan).forEach(({ walls }, at) =>
        walls.forEach(({ wallId, side }) =>
            sides.set(wallId, [
                ...(sides.get(wallId) ?? []),
                { side, ceiling: ceilings[at].height },
            ]),
        ),
    );

    return plan.walls.flatMap((wall) => {
        const found = sides.get(wall.id) ?? [];

        return found.length === 2 ? [{ wall, sides: found }] : [];
    });
}

/** Two steps that meet at a corner go through each other a little. */
function lengthen(line: Point[]): Point[] {
    const beyond = (end: Point, before: Point) =>
        add(end, scale(direction(before, end) ?? { x: 0, y: 0 }, OVERLAP));

    return [
        beyond(line[0], line[1]),
        ...line.slice(1, -1),
        beyond(line.at(-1)!, line.at(-2)!),
    ];
}

/**
 * Move every side of an outline outwards. Holes run the other way round, so
 * they get smaller.
 */
function grow(points: Point[]): Point[] {
    const outwards = closedLine(points).map(({ start, end }) => {
        const along = direction(start, end) ?? { x: 0, y: 0 };

        // The inside is on the right of a side that runs clockwise.
        return { x: along.y, y: -along.x };
    });

    return points.map((point, at) => {
        const before = outwards.at(at - 1)!;
        const after = outwards[at];
        const reach =
            OVERLAP /
            Math.max(
                1 + before.x * after.x + before.y * after.y,
                1 / LONGEST_POINT,
            );

        return {
            x: point.x + (before.x + after.x) * reach,
            y: point.y + (before.y + after.y) * reach,
        };
    });
}
