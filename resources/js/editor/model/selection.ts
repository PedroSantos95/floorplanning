import type { HomeDocuments } from './documents.ts';
import type { EditRefusal } from './editWalls.ts';
import {
    moveCorners,
    moveWall,
    removeWalls,
    straightRun,
    wallsAt,
} from './editWalls.ts';
import type { Bounds, Point, Segment } from './geometry.ts';
import {
    add,
    distance,
    distanceToSegment,
    dot,
    middle,
    roundPoint,
    scale,
    subtract,
} from './geometry.ts';
import { moveItems, removeItems } from './editItems.ts';
import {
    measurementsOf,
    moveMeasurements,
    removeMeasurements,
} from './measurements.ts';
import { snapMeasure } from './measureSnap.ts';
import type { OpeningRefusal } from './openings.ts';
import {
    doorSwing,
    openingSegment,
    removeOpenings,
    slideOpenings,
} from './openings.ts';
import type { OutlinedModels } from './outline.ts';
import { itemAt, outlineOf } from './outline.ts';
import type { WallFace } from './paint.ts';
import type { Opening, Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomAt, roomsOf } from './rooms.ts';
import type { LayeredModels } from './snapItem.ts';
import { snapItem } from './snapItem.ts';
import type { Snap } from './snapping.ts';
import { snap, snapSideways } from './snapping.ts';
import type { NewId } from './walls.ts';
import { randomId } from './walls.ts';
import { segmentOf, sideways, wallSegments } from './wallSegments.ts';

/** What can be selected. README.md explains how to add a kind. */
export type SelectionKind =
    | 'measurement'
    | 'item'
    | 'corner'
    | 'opening'
    | 'wall'
    /** One side of a wall, see `faceId`. */
    | 'face'
    /** Rooms have no id. This is a side of one of their walls. */
    | 'room';

export type Selected = { kind: SelectionKind; id: string };

/** Why the selection was not moved, by what stopped it. */
export type MoveRefusal =
    | { refused: EditRefusal }
    | { openingRefused: OpeningRefusal };

type KindRules = {
    ids: (documents: HomeDocuments) => string[];
    /** What is at a point. `pixel` is the size of a pixel in millimetres. */
    at: (
        documents: HomeDocuments,
        point: Point,
        pixel: number,
        models: OutlinedModels,
    ) => string | undefined;
    /** What lies completely inside a rectangle. */
    inside: (
        documents: HomeDocuments,
        bounds: Bounds,
        models: OutlinedModels,
    ) => string[];
};

const CORNER_PIXELS = 10;
const WALL_PIXELS = 6;
const DOOR_LEAF_PIXELS = 5;
const ITEM_PIXELS = 5;
const MEASUREMENT_PIXELS = 5;

/** In the order in which they are found under the pointer. */
const KINDS: Record<SelectionKind, KindRules> = {
    // First, because it is a thin line on top of everything else.
    measurement: {
        ids: ({ plan }) => measurementsOf(plan).map(({ id }) => id),
        at: ({ plan }, point, pixel) =>
            nearest(
                measurementsOf(plan).map((one) => ({
                    id: one.id,
                    away: distanceToSegment(point, one),
                    reach: MEASUREMENT_PIXELS * pixel,
                })),
            ),
        inside: ({ plan }, bounds) =>
            measurementsOf(plan)
                .filter(
                    ({ start, end }) =>
                        isWithin(start, bounds) && isWithin(end, bounds),
                )
                .map(({ id }) => id),
    },
    item: {
        ids: ({ items }) => items.map(({ id }) => id),
        at: ({ items }, point, pixel, models) =>
            itemAt(items, point, models, ITEM_PIXELS * pixel)?.id,
        inside: ({ items }, bounds, models) =>
            items
                .filter((item) =>
                    outlineOf(item, models).every((corner) =>
                        isWithin(corner, bounds),
                    ),
                )
                .map(({ id }) => id),
    },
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
    opening: {
        ids: ({ plan }) => plan.openings.map(({ id }) => id),
        at: ({ plan }, point, pixel) =>
            nearest(
                plan.openings.flatMap((opening) => {
                    const segment = openingSegment(plan, opening);
                    const wall = plan.walls.find(
                        ({ id }) => id === opening.wallId,
                    );

                    return segment && wall
                        ? [
                              {
                                  id: opening.id,
                                  away: distanceToSegment(point, segment),
                                  reach: Math.max(
                                      WALL_PIXELS * pixel,
                                      wall.thickness / 2,
                                  ),
                              },
                              ...doorLines(plan, opening).map((line) => ({
                                  id: opening.id,
                                  away: distanceToSegment(point, line),
                                  reach: DOOR_LEAF_PIXELS * pixel,
                              })),
                          ]
                        : [];
                }),
            ),
        inside: ({ plan }, bounds) =>
            plan.openings
                .filter((opening) => {
                    const segment = openingSegment(plan, opening);

                    return (
                        segment &&
                        isWithin(segment.start, bounds) &&
                        isWithin(segment.end, bounds)
                    );
                })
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
    // Only the 3D view shows the faces of a wall, so a click there finds them.
    face: {
        ids: ({ plan }) =>
            plan.walls.flatMap(({ id: wallId }) => [
                faceId({ wallId, side: 'left' }),
                faceId({ wallId, side: 'right' }),
            ]),
        at: () => undefined,
        inside: () => [],
    },
    // Not found under the pointer, because a drag on the floor draws the
    // rectangle. A click selects it, see `roomSelection`.
    room: {
        ids: ({ plan }) =>
            roomsOf(plan).flatMap(({ walls }) => walls.map(faceId)),
        at: () => undefined,
        inside: () => [],
    },
};

/** The side of a wall as the id of something selected. */
export function faceId({ wallId, side }: WallFace): string {
    return `${wallId}:${side}`;
}

/** What to select for the room at a point. Nothing outside all rooms. */
export function roomSelection(plan: Plan, point: Point): Selected[] {
    const room = roomAt(plan, point);

    return room ? [{ kind: 'room', id: faceId(room.walls[0]) }] : [];
}

/** A room and the face of a wall are only ever selected alone. */
export function selectable(selection: readonly Selected[]): Selected[] {
    return selection.length === 1
        ? [...selection]
        : selection.filter(({ kind }) => kind !== 'room' && kind !== 'face');
}

/** The room that is selected. */
export function selectedRoom(
    plan: Plan,
    selection: readonly Selected[],
): Room | undefined {
    const id = onlyOne(selection, 'room');

    return id === undefined
        ? undefined
        : roomsOf(plan).find(({ walls }) =>
              walls.some((face) => faceId(face) === id),
          );
}

/** The face of a wall that is selected. */
export function selectedFace(
    selection: readonly Selected[],
): WallFace | undefined {
    const id = onlyOne(selection, 'face');
    const [wallId, side] = id?.split(':') ?? [];

    return side === 'left' || side === 'right' ? { wallId, side } : undefined;
}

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
    models: OutlinedModels,
): Selected | undefined {
    for (const kind of kinds) {
        const id = KINDS[kind].at(documents, point, pixel, models);

        if (id !== undefined) {
            return { kind, id };
        }
    }

    return undefined;
}

export function findInside(
    documents: HomeDocuments,
    bounds: Bounds,
    models: OutlinedModels,
): Selected[] {
    return kinds.flatMap((kind) =>
        KINDS[kind]
            .inside(documents, bounds, models)
            .map((id) => ({ kind, id })),
    );
}

/** The wall, when a single wall and nothing else is selected. */
export function onlyWall(selection: readonly Selected[]): string | undefined {
    return onlyOne(selection, 'wall');
}

/** The door or window, when it is the only thing that is selected. */
export function onlyOpening(
    selection: readonly Selected[],
): string | undefined {
    return onlyOne(selection, 'opening');
}

/** The item, when it is the only thing that is selected. */
export function onlyItem(selection: readonly Selected[]): string | undefined {
    return onlyOne(selection, 'item');
}

/** The measurement, when it is the only thing that is selected. */
export function onlyMeasurement(
    selection: readonly Selected[],
): string | undefined {
    return onlyOne(selection, 'measurement');
}

function onlyOne(selection: readonly Selected[], kind: SelectionKind) {
    return selection.length === 1 && selection[0].kind === kind
        ? selection[0].id
        : undefined;
}

/**
 * Move everything selected. A single wall only moves sideways. Several things
 * together move freely and keep their shape. Doors and windows follow their
 * walls. Without a wall or a corner beside them, they slide along their walls.
 * What cannot move holds back everything else.
 */
export function moveSelected(
    { plan, items }: HomeDocuments,
    selection: readonly Selected[],
    by: Point,
    newId: NewId = randomId,
): Partial<HomeDocuments> | MoveRefusal {
    const wallId = onlyWall(selection);
    const segment = wallId && segmentOf(plan, wallId);

    if (wallId && segment) {
        return moveWall(plan, wallId, dot(by, sideways(segment)), newId);
    }

    const movedItems = moveItems(items, idsOf(selection, 'item'), by);

    if ('refused' in movedItems) {
        return movedItems;
    }

    const measured = moveMeasurements(
        plan,
        idsOf(selection, 'measurement'),
        by,
    );

    if ('refused' in measured) {
        return measured;
    }

    const moving = movingCorners(plan, selection);

    if (moving.size === 0) {
        const moved = slideOpenings(
            measured.plan,
            idsOf(selection, 'opening'),
            by,
        );

        return 'refused' in moved
            ? { openingRefused: moved.refused }
            : { ...moved, ...movedItems };
    }

    const moved = moveCorners(
        measured.plan,
        new Map(
            plan.vertices
                .filter(({ id }) => moving.has(id))
                .map((vertex) => [vertex.id, add(vertex, by)]),
        ),
        newId,
    );

    return 'refused' in moved ? moved : { ...moved, ...movedItems };
}

/** Remove everything selected. Corners go with their last wall. */
export function removeSelected(
    { plan, items }: HomeDocuments,
    selection: readonly Selected[],
): Partial<HomeDocuments> {
    return {
        plan: removeWalls(
            removeOpenings(
                removeMeasurements(plan, idsOf(selection, 'measurement')),
                idsOf(selection, 'opening'),
            ),
            idsOf(selection, 'wall'),
        ),
        items: removeItems(items, idsOf(selection, 'item')),
    };
}

/**
 * How far a drag moves the selection once it has snapped. `grabbed` is where
 * the user took hold of it and `by` how far the pointer has moved since.
 */
export function snapMove({
    documents,
    selection,
    grabbed,
    by,
    models,
    tolerance,
}: {
    documents: HomeDocuments;
    selection: readonly Selected[];
    grabbed: Point;
    by: Point;
    models: LayeredModels & OutlinedModels;
    tolerance: number;
}): { by: Point; snap?: Snap } {
    const { plan } = documents;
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

    const measured = snapMeasurement({
        documents,
        selection,
        by,
        models,
        tolerance,
    });

    if (measured) {
        return measured;
    }

    const moving = movingCorners(plan, selection);
    const [anchor] = plan.vertices
        .filter(({ id }) => moving.has(id))
        .sort((a, b) => distance(a, grabbed) - distance(b, grabbed));

    if (!anchor) {
        return (
            snapGroupOfItems({
                documents,
                selection,
                grabbed,
                by,
                models,
                tolerance,
            }) ?? {
                by: roundPoint(by, 10),
            }
        );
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

/** A measurement on its own snaps by the end that is nearest to something. */
function snapMeasurement({
    documents: { plan, items },
    selection,
    by,
    models,
    tolerance,
}: Pick<
    Parameters<typeof snapMove>[0],
    'documents' | 'selection' | 'by' | 'models' | 'tolerance'
>): ReturnType<typeof snapMove> | undefined {
    const id = onlyMeasurement(selection);
    const measurement = measurementsOf(plan).find((one) => one.id === id);

    if (!measurement) {
        return undefined;
    }

    const [best] = [measurement.start, measurement.end]
        .map((end) => {
            const pointer = add(end, by);
            const found = snapMeasure({
                pointer,
                plan,
                items,
                models,
                tolerance,
            });

            return {
                by: subtract(found.point, end),
                snap: found,
                away: distance(found.point, pointer),
            };
        })
        .filter((one) => one.snap.kind !== 'none')
        .sort((a, b) => a.away - b.away);

    return best ? { by: best.by, snap: best.snap } : { by: roundPoint(by, 10) };
}

/**
 * Without walls and corners, a group snaps by the item that was grabbed. Nothing
 * turns, so the group keeps its shape.
 */
function snapGroupOfItems({
    documents,
    selection,
    grabbed,
    by,
    models,
    tolerance,
}: Parameters<typeof snapMove>[0]): ReturnType<typeof snapMove> | undefined {
    const ids = idsOf(selection, 'item');
    const items = documents.items.filter(({ id }) => ids.has(id));
    const item =
        itemAt(items, grabbed, models) ??
        items.sort((a, b) => distance(a, grabbed) - distance(b, grabbed))[0];

    if (!item) {
        return undefined;
    }

    const { snap: shown, ...place } = snapItem({
        item: { ...item, ...add(item, by) },
        keepsRotation: true,
        others: { ...documents, items: removeItems(documents.items, ids) },
        models,
        tolerance,
    });

    return { by: subtract(place, item), snap: shown };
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

/** The leaf and the arc of a door, which can be clicked too. */
function doorLines(plan: Plan, opening: Opening): Segment[] {
    const swing =
        opening.type === 'door' ? doorSwing(plan, opening) : undefined;

    return swing
        ? swing.area
              .slice(1)
              .map((end, index) => ({ start: swing.area[index], end }))
        : [];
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
