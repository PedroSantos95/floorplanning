import type { Point, Segment } from './geometry.ts';
import {
    distance,
    distanceToSegment,
    dot,
    roundPoint,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { Plan, Vertex, Wall } from './plan.ts';
import { reportWallChange } from './wallChanges.ts';

/** The shortest wall that can be drawn or left over by a split. */
export const MIN_WALL_LENGTH = 50;

/**
 * Points this close are the same corner, and a corner this close to a wall is
 * on it. It only absorbs the rounding to whole millimetres. Pulling the
 * pointer to a corner further away is the job of `snapping.ts`.
 */
export const SAME_PLACE = 1;

/** Why a wall was not drawn. */
export type WallRefusal =
    | 'too_short'
    | 'too_close'
    | 'duplicate'
    | 'outside'
    | 'too_many';

export type DrawnWall = {
    plan: Plan;
    start: Vertex;
    end: Vertex;
    /** The two ends were already connected, so this wall closed a loop. */
    closedLoop: boolean;
};

/** Makes the ids of new corners and walls. Tests pass their own. */
export type NewId = () => string;

export const randomId: NewId = () => crypto.randomUUID();

/** Look up corners by id. */
export function cornersById(plan: Plan): Map<string, Vertex> {
    return new Map(plan.vertices.map((vertex) => [vertex.id, vertex]));
}

/** The centre line of every wall. */
export function wallSegments(plan: Plan): { wall: Wall; segment: Segment }[] {
    const corners = cornersById(plan);

    return plan.walls.flatMap((wall) => {
        const start = corners.get(wall.start);
        const end = corners.get(wall.end);

        return start && end ? [{ wall, segment: { start, end } }] : [];
    });
}

/**
 * Split a wall at a corner that is already in the plan. The first part keeps
 * the wall's id and both parts keep everything else.
 */
export function splitWall(
    plan: Plan,
    wallId: string,
    cornerId: string,
    newId: NewId = randomId,
): Plan {
    const rest = newId();
    const split = {
        ...plan,
        walls: plan.walls.flatMap((wall) =>
            wall.id === wallId
                ? [
                      { ...wall, end: cornerId },
                      { ...wall, id: rest, start: cornerId },
                  ]
                : [wall],
        ),
    };

    return reportWallChange(plan, split, {
        type: 'split',
        wallId,
        newId: rest,
    });
}

/**
 * The corner at a point. A corner that is already there is used again. A new
 * one splits every wall it lies on, so that the walls are joined there.
 */
export function cornerAt(
    plan: Plan,
    point: Point,
    newId: NewId = randomId,
): { plan: Plan; corner: Vertex } {
    const existing = plan.vertices.find(
        (vertex) => distance(vertex, point) <= SAME_PLACE,
    );

    if (existing) {
        return { plan, corner: existing };
    }

    const corner = { id: newId(), ...roundPoint(point) };
    const withCorner = { ...plan, vertices: [...plan.vertices, corner] };

    return {
        corner,
        plan: wallSegments(plan)
            .filter(
                ({ segment }) =>
                    distanceToSegment(corner, segment) <= SAME_PLACE,
            )
            .reduce(
                (result, { wall }) =>
                    splitWall(result, wall.id, corner.id, newId),
                withCorner,
            ),
    };
}

/**
 * Draw a wall between two points and join it to what is there. It uses the
 * corners it meets again and splits the walls it ends on or crosses. The parts
 * that already have a wall are left out. The given plan is not changed.
 */
export function drawWall(
    plan: Plan,
    from: Point,
    to: Point,
    size: { thickness: number; height: number },
    newId: NewId = randomId,
): DrawnWall | { refused: WallRefusal } {
    if (distance(from, to) < MIN_WALL_LENGTH) {
        return { refused: 'too_short' };
    }

    if (![from, to].every(isInside)) {
        return { refused: 'outside' };
    }

    const first = cornerAt(plan, from, newId);
    const last = cornerAt(first.plan, to, newId);
    const start = first.corner;
    const end = last.corner;
    const line = { start, end };

    let joined = last.plan;

    for (const { segment } of wallSegments(joined)) {
        const crossing = segmentCrossing(line, segment);

        if (crossing) {
            joined = cornerAt(joined, crossing, newId).plan;
        }
    }

    const closedLoop = isConnected(joined, start.id, end.id);
    const along = subtract(end, start);
    const stops = joined.vertices
        .filter((vertex) => distanceToSegment(vertex, line) <= SAME_PLACE)
        .map((vertex) => ({
            vertex,
            position: dot(subtract(vertex, start), along),
        }))
        .sort((a, b) => a.position - b.position)
        .map(({ vertex }) => vertex);

    const added = stops.slice(1).flatMap((stop, index): Wall[] => {
        const previous = stops[index];

        return joined.walls.some((wall) => joins(wall, previous.id, stop.id))
            ? []
            : [{ id: newId(), start: previous.id, end: stop.id, ...size }];
    });

    if (added.length === 0) {
        return { refused: 'duplicate' };
    }

    const result = { ...joined, walls: [...joined.walls, ...added] };

    if (
        result.walls.length > limits.walls ||
        result.vertices.length > limits.vertices
    ) {
        return { refused: 'too_many' };
    }

    const before = new Set(plan.walls);
    const leavesStub = wallSegments(result).some(
        ({ wall, segment }) =>
            !before.has(wall) &&
            distance(segment.start, segment.end) < MIN_WALL_LENGTH,
    );

    return leavesStub
        ? { refused: 'too_close' }
        : { plan: result, start, end, closedLoop };
}

export function isInside({ x, y }: Point): boolean {
    const { min, max } = limits.coordinate;

    return Math.min(x, y) >= min && Math.max(x, y) <= max;
}

function joins(wall: Wall, a: string, b: string): boolean {
    return (
        (wall.start === a && wall.end === b) ||
        (wall.start === b && wall.end === a)
    );
}

/** Whether one can go from one corner to the other along walls. */
function isConnected(plan: Plan, from: string, to: string): boolean {
    const neighbours = new Map<string, string[]>();

    for (const { start, end } of plan.walls) {
        neighbours.set(start, [...(neighbours.get(start) ?? []), end]);
        neighbours.set(end, [...(neighbours.get(end) ?? []), start]);
    }

    const reached = new Set([from]);

    // A set also visits what is added while it is being read.
    for (const corner of reached) {
        for (const next of neighbours.get(corner) ?? []) {
            reached.add(next);
        }
    }

    return reached.has(to);
}
