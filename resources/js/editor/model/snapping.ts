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
import type { Item } from './items.ts';
import type { OutlinedModels } from './outline.ts';
import type { Plan } from './plan.ts';
import { MIN_WALL_LENGTH, wallSegments } from './walls.ts';

export type SnapKind =
    | 'corner'
    | 'middle'
    | 'wall'
    | 'itemCorner'
    | 'itemEdge'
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
    /** For sources that snap to items. The sources for walls do not. */
    items?: readonly Item[];
    /** What the library says about them. Without it they are rectangles. */
    models?: OutlinedModels;
    /** The fixed end of the wall being drawn or changed. */
    from?: Point;
    /** The fixed ends of the walls at a corner that has several. */
    neighbours?: Point[];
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
const snapToDirection: SnapSource = (context) =>
    context.from && followDirection(context, context.from, ANGLE_TOLERANCE);

/**
 * The same for a corner between several walls. It is only pulled from nearby,
 * or two walls would hold the corner where it is.
 */
const snapToNeighbour: SnapSource = (context) =>
    context.neighbours
        ?.flatMap((from) => followDirection(context, from, 0) ?? [])
        .sort(
            (a, b) =>
                distance(a.point, context.pointer) -
                distance(b.point, context.pointer),
        )[0];

function followDirection(
    { pointer, plan, tolerance }: SnapContext,
    from: Point,
    angle: number,
): Snap | undefined {
    if (distance(from, pointer) === 0) {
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

    if (away > Math.max(tolerance, Math.tan(angle) * length)) {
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
}

/**
 * For a wall that moves sideways. `origin` is a point on the wall before the
 * move and `normal` the way it moves. It stops in line with other corners.
 */
export function snapSideways(origin: Point, normal: Point): SnapSource {
    return ({ pointer, plan, tolerance }) => {
        const offset = dot(subtract(pointer, origin), normal);
        const [level] = plan.vertices
            .map((corner) => ({
                corner,
                reach: dot(subtract(corner, origin), normal),
            }))
            .filter(({ reach }) => Math.abs(reach - offset) <= tolerance)
            .sort(
                (a, b) =>
                    Math.abs(a.reach - offset) - Math.abs(b.reach - offset) ||
                    distance(a.corner, pointer) - distance(b.corner, pointer),
            );
        const point = pointAt(
            origin,
            normal,
            level ? level.reach : roundTo(offset, STEP),
        );

        return {
            point,
            kind: level ? 'aligned' : 'direction',
            guides: level
                ? [
                      {
                          start: { x: level.corner.x, y: level.corner.y },
                          end: point,
                      },
                  ]
                : [],
        };
    };
}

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
    snapToNeighbour,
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

export function nearest<T extends Point>(
    pointer: Point,
    points: T[],
    reach: number,
): T | undefined {
    return points
        .map((point) => ({ point, away: distance(pointer, point) }))
        .filter(({ away }) => away <= reach)
        .sort((a, b) => a.away - b.away)[0]?.point;
}
