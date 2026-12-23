import type { HomeDocuments } from './documents.ts';
import type { EditRefusal } from './editWalls.ts';
import {
    moveCorners,
    moveWall,
    removeWalls,
    segmentOf,
    sideways,
    straightRun,
    wallsAt,
} from './editWalls.ts';
import type { Bounds, Point } from './geometry.ts';
import {
    add,
    distance,
    distanceToSegment,
    dot,
    middle,
    scale,
    subtract,
} from './geometry.ts';
import type { Plan } from './plan.ts';
import type { Snap } from './snapping.ts';
import { snap, snapSideways } from './snapping.ts';
import type { NewId } from './walls.ts';
import { randomId, wallSegments } from './walls.ts';

/** What can be selected. README.md explains how to add a kind. */
export type SelectionKind = 'corner' | 'wall';

export type Selected = { kind: SelectionKind; id: string };

type KindRules = {
    ids: (documents: HomeDocuments) => string[];
    /** What is at a point. `pixel` is the size of a pixel in millimetres. */
    at: (
        documents: HomeDocuments,
        point: Point,
        pixel: number,
    ) => string | undefined;
    /** What lies completely inside a rectangle. */
    inside: (documents: HomeDocuments, bounds: Bounds) => string[];
};

const CORNER_PIXELS = 10;
const WALL_PIXELS = 6;

/** In the order in which they are found under the pointer. */
const KINDS: Record<SelectionKind, KindRules> = {
    corner: {
        ids: ({ plan }) => plan.vertices.map(({ id }) => id),
        at: ({ plan }, point, pixel) => {
            // On a short wall the corners leave the middle third to the wall.
            const reach = new Map<string, number>();

            for (const { wall, segment } of wallSegments(plan)) {
                const third = distance(segment.start, segment.end) / 3;
                const own = Math.max(CORNER_PIXELS * pixel, wall.thickness / 2);

                for (const id of [wall.start, wall.end]) {
                    reach.set(
                        id,
                        Math.min(reach.get(id) ?? Infinity, own, third),
                    );
                }
            }

            return nearest(
                plan.vertices.map((vertex) => ({
                    id: vertex.id,
                    away: distance(vertex, point),
                    reach: reach.get(vertex.id) ?? CORNER_PIXELS * pixel,
                })),
            );
        },
        inside: ({ plan }, bounds) =>
            plan.vertices
                .filter((vertex) => isWithin(vertex, bounds))
                .map(({ id }) => id),
    },
    wall: {
        ids: ({ plan }) => plan.walls.map(({ id }) => id),
        at: ({ plan }, point, pixel) =>
            nearest(
                wallSegments(plan).map(({ wall, segment }) => ({
                    id: wall.id,
                    away: distanceToSegment(point, segment),
                    reach: Math.max(WALL_PIXELS * pixel, wall.thickness / 2),
                })),
            ),
        inside: ({ plan }, bounds) =>
            wallSegments(plan)
                .filter(
                    ({ segment }) =>
                        isWithin(segment.start, bounds) &&
                        isWithin(segment.end, bounds),
                )
                .map(({ wall }) => wall.id),
    },
};

const kinds = Object.keys(KINDS) as SelectionKind[];

export function isSame(a: Selected, b: Selected): boolean {
    return a.kind === b.kind && a.id === b.id;
}

export function idsOf(
    selection: readonly Selected[],
    kind: SelectionKind,
): Set<string> {
    return new Set(
        selection.filter((one) => one.kind === kind).map(({ id }) => id),
    );
}

/** The part of a selection that is still in the home. */
export function existing(
    documents: HomeDocuments,
    selection: readonly Selected[],
): Selected[] {
    const ids = new Map(
        [...new Set(selection.map(({ kind }) => kind))].map((kind) => [
            kind,
            new Set(KINDS[kind].ids(documents)),
        ]),
    );

    return selection.filter(({ kind, id }) => ids.get(kind)!.has(id));
}

export function findAt(
    documents: HomeDocuments,
    point: Point,
    pixel: number,
): Selected | undefined {
    for (const kind of kinds) {
        const id = KINDS[kind].at(documents, point, pixel);

        if (id !== undefined) {
            return { kind, id };
        }
    }

    return undefined;
}

export function findInside(
    documents: HomeDocuments,
    bounds: Bounds,
): Selected[] {
    return kinds.flatMap((kind) =>
        KINDS[kind].inside(documents, bounds).map((id) => ({ kind, id })),
    );
}

/** The wall, when a single wall and nothing else is selected. */
export function onlyWall(selection: readonly Selected[]): string | undefined {
    return selection.length === 1 && selection[0].kind === 'wall'
        ? selection[0].id
        : undefined;
}

/**
 * Move everything selected. A single wall only moves sideways. Several things
 * together move freely and keep their shape.
 */
export function moveSelected(
    { plan }: HomeDocuments,
    selection: readonly Selected[],
    by: Point,
    newId: NewId = randomId,
): Partial<HomeDocuments> | { refused: EditRefusal } {
    const wallId = onlyWall(selection);
    const segment = wallId && segmentOf(plan, wallId);

    if (wallId && segment) {
        return moveWall(plan, wallId, dot(by, sideways(segment)), newId);
    }

    const moving = movingCorners(plan, selection);

    return moveCorners(
        plan,
        new Map(
            plan.vertices
                .filter(({ id }) => moving.has(id))
                .map((vertex) => [vertex.id, add(vertex, by)]),
        ),
        newId,
    );
}

/** Remove everything selected. Corners go with their last wall. */
export function removeSelected(
    { plan }: HomeDocuments,
    selection: readonly Selected[],
): Partial<HomeDocuments> {
    return { plan: removeWalls(plan, idsOf(selection, 'wall')) };
}

/**
 * How far a drag moves the selection once it has snapped. `grabbed` is where
 * the user took hold of it and `by` how far the pointer has moved since.
 */
export function snapMove({
    plan,
    selection,
    grabbed,
    by,
    tolerance,
}: {
    plan: Plan;
    selection: readonly Selected[];
    grabbed: Point;
    by: Point;
    tolerance: number;
}): { by: Point; snap?: Snap } {
    const wallId = onlyWall(selection);
    const segment = wallId && segmentOf(plan, wallId);

    if (wallId && segment) {
        const origin = middle(segment.start, segment.end);
        const normal = sideways(segment);
        const snapped = snap(
            {
                pointer: add(origin, scale(normal, dot(by, normal))),
                plan: withoutCorners(plan, straightRun(plan, wallId).corners),
                tolerance,
            },
            [snapSideways(origin, normal)],
        );

        return { by: subtract(snapped.point, origin), snap: snapped };
    }

    const moving = movingCorners(plan, selection);
    const [anchor] = plan.vertices
        .filter(({ id }) => moving.has(id))
        .sort((a, b) => distance(a, grabbed) - distance(b, grabbed));

    if (!anchor) {
        return { by };
    }

    const fixed =
        moving.size === 1 ? wallsAt(plan, anchor.id).map(({ far }) => far) : [];
    const snapped = snap({
        pointer: add(anchor, by),
        plan: withoutCorners(plan, moving),
        from: fixed.length === 1 ? fixed[0] : undefined,
        neighbours: fixed,
        tolerance,
    });

    return { by: subtract(snapped.point, anchor), snap: snapped };
}

function movingCorners(plan: Plan, selection: readonly Selected[]) {
    const walls = idsOf(selection, 'wall');

    return new Set([
        ...idsOf(selection, 'corner'),
        ...plan.walls
            .filter(({ id }) => walls.has(id))
            .flatMap(({ start, end }) => [start, end]),
    ]);
}

function withoutCorners(plan: Plan, ids: ReadonlySet<string>): Plan {
    return {
        ...plan,
        vertices: plan.vertices.filter(({ id }) => !ids.has(id)),
        walls: plan.walls.filter(
            ({ start, end }) => !ids.has(start) && !ids.has(end),
        ),
    };
}

function nearest(
    found: { id: string; away: number; reach: number }[],
): string | undefined {
    return found
        .filter(({ away, reach }) => away <= reach)
        .sort((a, b) => a.away - b.away)[0]?.id;
}

function isWithin({ x, y }: Point, { minX, minY, maxX, maxY }: Bounds) {
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
}
