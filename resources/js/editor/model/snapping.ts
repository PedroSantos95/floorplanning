import type { Point, Segment } from './geometry.ts';
import {
    add,
    direction,
    distance,
    distanceToSegment,
    dot,
    lineCrossing,
    middle,
    nearestOnSegment,
    pointAt,
    roundPoint,
    roundTo,
    scale,
    subtract,
} from './geometry.ts';
import type { Plan } from './plan.ts';
import { MIN_WALL_LENGTH, wallSegments } from './walls.ts';

export type SnapKind =
    | 'corner'
    | 'middle'
    | 'wall'
    | 'aligned'
    | 'direction'
    | 'none';

export type Snap = {
    /** Whole millimetres. */
    point: Point;
    kind: SnapKind;
    /** Lines that show why the point is here. */
    guides: Segment[];
};

export type SnapContext = {
    pointer: Point;
    /** Leave out whatever is being moved, or it snaps to itself. */
    plan: Plan;
    /** The fixed end of the wall being drawn or changed. */
    from?: Point;
    /** How far the pointer is pulled, in millimetres at the current zoom. */
    tolerance: number;
};

/** Finds a point to snap to, or nothing. */
export type SnapSource = (context: SnapContext) => Snap | undefined;

/** Lengths and free points land on whole centimetres. */
const STEP = 10;

/** A wall this close to a multiple of 45 degrees follows it. */
const ANGLE_TOLERANCE = (5 * Math.PI) / 180;

const DIAGONAL = Math.SQRT1_2;

/** Horizontal, vertical and the two diagonals. */
const DIRECTIONS: Point[] = [
    { x: 1, y: 0 },
    { x: DIAGONAL, y: DIAGONAL },
    { x: 0, y: 1 },
    { x: -DIAGONAL, y: DIAGONAL },
];

const snapToCorner: SnapSource = ({ pointer, plan, from, tolerance }) => {
    const corner = nearest(
        pointer,
        plan.vertices.filter((vertex) => !from || distance(vertex, from) > 1),
        // Closer than this, a split would leave a wall that is too short.
        Math.max(tolerance, MIN_WALL_LENGTH),
    );

    return (
        corner && {
            point: { x: corner.x, y: corner.y },
            kind: 'corner',
            guides: [],
        }
    );
};

const snapToWall: SnapSource = ({ pointer, plan, from, tolerance }) => {
    const [hit] = wallSegments(plan)
        .map(({ wall, segment }) => ({
            segment,
            away: distanceToSegment(pointer, segment),
            // Anywhere on a wall counts, however thick it looks.
            reach: Math.max(tolerance, wall.thickness / 2),
        }))
        .filter(({ away, reach }) => away <= reach)
        // A wall cannot lead back to the wall it starts on.
        .filter(({ segment }) => !from || distanceToSegment(from, segment) > 1)
        .sort((a, b) => a.away - b.away);

    if (!hit) {
        return undefined;
    }

    const { segment, reach } = hit;
    const centre = middle(segment.start, segment.end);
    const straight = from
        ? DIRECTIONS.map((towards) => lineCrossing(from, towards, segment))
        : [];
    const special = nearest(
        pointer,
        [centre, ...straight.filter((point) => point !== undefined)],
        reach,
    );

    if (special) {
        return {
            point: roundPoint(special),
            kind: special === centre ? 'middle' : 'wall',
            guides: [],
        };
    }

    const along = direction(segment.start, segment.end);
    const onWall = nearestOnSegment(pointer, segment);

    return {
        point: along
            ? pointAt(
                  segment.start,
                  along,
                  roundTo(distance(segment.start, onWall), STEP),
              )
            : roundPoint(onWall),
        kind: 'wall',
        guides: [],
    };
};

/**
 * Follow the nearest multiple of 45 degrees from the fixed end. On the way,
 * stop level with another corner, which makes it easy to close a room.
 */
const snapToDirection: SnapSource = ({ pointer, plan, from, tolerance }) => {
    if (!from || distance(from, pointer) === 0) {
        return undefined;
    }

    const offset = subtract(pointer, from);
    const [towards] = DIRECTIONS.flatMap((line) => [
        line,
        scale(line, -1),
    ]).sort((a, b) => dot(offset, b) - dot(offset, a));
    const length = dot(offset, towards);
    const onLine = add(from, scale(towards, length));
    const away = distance(pointer, onLine);

    if (away > Math.max(tolerance, Math.tan(ANGLE_TOLERANCE) * length)) {
        return undefined;
    }

    const levels = plan.vertices.flatMap(({ x, y }) =>
        [
            towards.x && (x - from.x) / towards.x,
            towards.y && (y - from.y) / towards.y,
        ]
            .filter((reach) => reach > 1)
            .map((reach) => ({
                corner: { x, y },
                off: Math.abs(reach - length),
                point: pointAt(from, towards, reach),
            })),
    );
    const [level] = levels
        .filter(({ off }) => off <= tolerance)
        .sort(
            (a, b) =>
                a.off - b.off ||
                distance(a.corner, a.point) - distance(b.corner, b.point),
        );

    if (level) {
        return {
            point: level.point,
            kind: 'aligned',
            guides: [
                { start: from, end: level.point },
                { start: level.corner, end: level.point },
            ],
        };
    }

    const point = pointAt(from, towards, roundTo(length, STEP));

    return { point, kind: 'direction', guides: [{ start: from, end: point }] };
};

/** Put a first point level with other corners. */
const snapToLevel: SnapSource = ({ pointer, plan, from, tolerance }) => {
    if (from) {
        return undefined;
    }

    const closest = (axis: 'x' | 'y') =>
        plan.vertices
            .filter(
                (vertex) => Math.abs(vertex[axis] - pointer[axis]) <= tolerance,
            )
            .sort((a, b) => distance(a, pointer) - distance(b, pointer))[0];

    const above = closest('x');
    const beside = closest('y');

    if (!above && !beside) {
        return undefined;
    }

    const free = roundPoint(pointer, STEP);
    const point = { x: above?.x ?? free.x, y: beside?.y ?? free.y };

    return {
        point,
        kind: 'aligned',
        guides: [above, beside]
            .filter((corner) => corner !== undefined)
            .map(({ x, y }) => ({ start: { x, y }, end: point })),
    };
};

/** The first source that finds something wins. */
export const SNAP_SOURCES: readonly SnapSource[] = [
    snapToCorner,
    snapToWall,
    snapToDirection,
    snapToLevel,
];

/** Where the pointer ends up. */
export function snap(
    context: SnapContext,
    sources: readonly SnapSource[] = SNAP_SOURCES,
): Snap {
    for (const source of sources) {
        const found = source(context);

        if (found) {
            return found;
        }
    }

    return {
        point: roundPoint(context.pointer, context.from ? 1 : STEP),
        kind: 'none',
        guides: [],
    };
}

/** The pointer itself, for when the user turns snapping off. */
export function withoutSnapping(pointer: Point): Snap {
    return { point: roundPoint(pointer), kind: 'none', guides: [] };
}

function nearest<T extends Point>(
    pointer: Point,
    points: T[],
    reach: number,
): T | undefined {
    return points
        .map((point) => ({ point, away: distance(pointer, point) }))
        .filter(({ away }) => away <= reach)
        .sort((a, b) => a.away - b.away)[0]?.point;
}
