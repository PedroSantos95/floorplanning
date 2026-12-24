import type { Point, Segment } from './geometry.ts';
import {
    add,
    closedLine,
    distance,
    distanceToSegment,
    dot,
    lineCrossing,
    nearestOnSegment,
    pointAt,
    roundPoint,
    scale,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import type { Item } from './items.ts';
import type { OutlinedModels } from './outline.ts';
import { fineOval, isOval, outlineOf } from './outline.ts';
import type { Plan } from './plan.ts';
import type { Snap, SnapContext, SnapKind, SnapSource } from './snapping.ts';
import { nearest, snap, withoutSnapping } from './snapping.ts';
import type { FlatFace } from './wallOutlines.ts';
import { flatFaces } from './wallOutlines.ts';
import { wallSegments } from './wallSegments.ts';

/*
 * What a measurement snaps to. A tape measure touches the face of a wall, so
 * nothing here uses the centre lines, which walls themselves snap to.
 */

/** Two faces this close to parallel have a clear distance between them. */
const PARALLEL = Math.cos((0.3 * Math.PI) / 180);

/** Millimetres. Nothing nearer to the start counts as the end. */
const SAME_PLACE = 1;

type Target<Kind extends SnapKind> = { kind: Kind };
type Corner = Point & Target<'corner' | 'itemCorner' | 'itemEdge'>;
type Edge = Segment &
    Target<'wall' | 'itemEdge'> & {
        /** The whole curve that the edge is a small piece of. */
        curve?: readonly Segment[];
    };

const NO_MODELS: OutlinedModels = new Map();

const cornersByPlan = new WeakMap<Plan, Corner[]>();

/** The corners of the walls as they are seen, at their real thickness. */
export function faceCorners(plan: Plan): Corner[] {
    const known = cornersByPlan.get(plan);

    if (known) {
        return known;
    }

    const byPlace = new Map<string, { point: Point; faces: FlatFace[] }>();

    for (const face of flatFaces(plan)) {
        for (const point of [face.start, face.end]) {
            const place = `${Math.round(point.x * 10)},${Math.round(point.y * 10)}`;
            const meeting = byPlace.get(place) ?? { point, faces: [] };

            meeting.faces.push(face);
            byPlace.set(place, meeting);
        }
    }

    const found = [...byPlace.values()]
        // Where a wall is only divided, its face goes straight on.
        .filter(
            ({ faces: [first, ...others] }) =>
                !others.some((face) => dot(first.normal, face.normal) > 0.999),
        )
        .map(({ point: { x, y } }): Corner => ({ x, y, kind: 'corner' }));

    cornersByPlan.set(plan, found);

    return found;
}

function cornersIn({
    plan,
    items = [],
    models = NO_MODELS,
}: SnapContext): Corner[] {
    return [
        ...faceCorners(plan),
        ...items.flatMap((item) =>
            isOval(item, models)
                ? endsOfOval(item).map((end): Corner => ({
                      ...end,
                      kind: 'itemEdge',
                  }))
                : outlineOf(item, models).map((corner): Corner => ({
                      ...corner,
                      kind: 'itemCorner',
                  })),
        ),
    ];
}

/** Where an oval is widest and deepest, to measure from one side to the other. */
function endsOfOval(item: Item): Point[] {
    const points = fineOval(item);

    return [0, 1, 2, 3].map((side) => points[(side * points.length) / 4]);
}

function edgesOf(item: Item, models: OutlinedModels): Edge[] {
    if (!isOval(item, models)) {
        return closedLine([...outlineOf(item, models)]).map((side) => ({
            ...side,
            kind: 'itemEdge',
        }));
    }

    const curve = closedLine(fineOval(item));

    return curve.map((side) => ({ ...side, kind: 'itemEdge', curve }));
}

function edgesIn({
    plan,
    items = [],
    models = NO_MODELS,
}: SnapContext): Edge[] {
    return [
        ...flatFaces(plan).map(({ start, end }): Edge => ({
            start,
            end,
            kind: 'wall',
        })),
        ...items.flatMap((item) => edgesOf(item, models)),
    ];
}

const snapToCorner: SnapSource = (context) => {
    const { pointer, from, tolerance } = context;
    const corner = nearest(
        pointer,
        cornersIn(context).filter((one) => !isStart(one, from)),
        tolerance,
    );

    return (
        corner && { point: roundPoint(corner), kind: corner.kind, guides: [] }
    );
};

/** On the way along an edge it stops where the measurement is at right angles. */
const snapToEdge: SnapSource = (context) => {
    const { pointer, from, tolerance } = context;
    const [edge] = edgesIn(context)
        .map((one) => ({ ...one, away: distanceToSegment(pointer, one) }))
        .filter(({ away }) => away <= tolerance)
        .sort((a, b) => a.away - b.away);

    if (!edge) {
        return undefined;
    }

    const square =
        from &&
        nearest(
            from,
            (edge.curve ?? [edge]).map((side) => nearestOnSegment(from, side)),
            Infinity,
        );
    const point =
        square &&
        !isStart(square, from) &&
        distance(square, pointer) <= tolerance
            ? square
            : nearestOnSegment(pointer, edge);

    return { point: roundPoint(point), kind: edge.kind, guides: [] };
};

/** Every whole millimetre, because a measurement is exact. */
const stayFree: SnapSource = ({ pointer }) => withoutSnapping(pointer);

const MEASURE_SOURCES: readonly SnapSource[] = [
    snapToCorner,
    snapToEdge,
    stayFree,
];

/**
 * Where an end of a measurement goes. `isStraight` keeps it level with or
 * straight above the other end, `from`. `isFree` turns snapping off.
 */
export function snapMeasure({
    isStraight = false,
    isFree = false,
    ...context
}: SnapContext & { isStraight?: boolean; isFree?: boolean }): Snap {
    if (isStraight && context.from) {
        return snapStraight(context, context.from, isFree);
    }

    return isFree
        ? withoutSnapping(context.pointer)
        : snap(context, MEASURE_SOURCES);
}

function snapStraight(
    context: SnapContext,
    from: Point,
    isFree: boolean,
): Snap {
    const offset = subtract(context.pointer, from);
    const along =
        Math.abs(offset.x) >= Math.abs(offset.y)
            ? { x: 1, y: 0 }
            : { x: 0, y: 1 };
    const reach = dot(offset, along);
    const onLine = add(from, scale(along, reach));
    const at = (point: Point) =>
        pointAt(from, along, dot(subtract(point, from), along));

    if (isFree) {
        return { point: at(onLine), kind: 'none', guides: [] };
    }

    const crossing = nearest(
        onLine,
        edgesIn(context).flatMap((edge) => {
            const point = lineCrossing(from, along, edge);

            return point && !isStart(point, from)
                ? [{ ...point, kind: edge.kind }]
                : [];
        }),
        context.tolerance,
    );

    if (crossing) {
        // Along a face it ends at a corner, where the next face crosses.
        const corner = nearest(crossing, cornersIn(context), SAME_PLACE);

        return {
            point: at(crossing),
            kind: corner?.kind ?? crossing.kind,
            guides: [],
        };
    }

    const level = nearest(
        onLine,
        cornersIn(context)
            .map((corner) => ({
                ...add(from, scale(along, dot(subtract(corner, from), along))),
                corner,
            }))
            .filter((point) => !isStart(point, from))
            // Of several at the same height, the nearest one shows why.
            .sort((a, b) => distance(a, a.corner) - distance(b, b.corner)),
        context.tolerance,
    );

    if (!level) {
        return { point: at(onLine), kind: 'none', guides: [] };
    }

    const { corner } = level;
    const point = at(level);

    return distance(level, corner) <= SAME_PLACE
        ? { point, kind: corner.kind, guides: [] }
        : {
              point,
              kind: 'aligned',
              guides: [{ start: { x: corner.x, y: corner.y }, end: point }],
          };
}

function isStart(point: Point, from: Point | undefined): boolean {
    return from !== undefined && distance(point, from) <= SAME_PLACE;
}

/**
 * The clear distance at a point between two walls that are parallel: from face
 * to face, at right angles. Of several pairs it is the one with the face that
 * is nearest to the point. Nothing when a wall is in between.
 */
export function clearDistance(plan: Plan, point: Point): Segment | undefined {
    const walls = wallSegments(plan);
    /** The faces that look at the point, from the nearest one on. */
    const facing = flatFaces(plan)
        .flatMap((face) => {
            const foot = lineCrossing(point, face.normal, face);
            const away = foot ? dot(subtract(point, foot), face.normal) : 0;

            return foot && away > 0 ? [{ face, foot, away }] : [];
        })
        .sort((a, b) => a.away - b.away);

    for (const { face, foot } of facing) {
        const opposite = facing.find(
            (other) => dot(other.face.normal, face.normal) <= -PARALLEL,
        );
        const end = opposite && lineCrossing(point, face.normal, opposite.face);

        if (
            end &&
            !walls.some(({ segment }) =>
                segmentCrossing({ start: foot, end }, segment),
            )
        ) {
            const start = roundPoint(foot);

            // Rounded as one length, so that two half millimetres do not add up.
            return {
                start,
                end: pointAt(
                    start,
                    face.normal,
                    Math.round(distance(foot, end)),
                ),
            };
        }
    }

    return undefined;
}
