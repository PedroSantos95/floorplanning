import type { HomeDocuments } from './documents.ts';
import {
    footprintOf,
    halfAlong,
    overlapDepth,
    rotationFacing,
    turned,
} from './footprint.ts';
import type { Point, Segment } from './geometry.ts';
import {
    add,
    cross,
    distance,
    dot,
    middle,
    nearestOnSegment,
    roundPoint,
    scale,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import type { Item, Placement } from './items.ts';
import type { LibraryModel } from './library.ts';
import type { Snap } from './snapping.ts';
import type { FlatFace } from './wallOutlines.ts';
import { flatFaces, isAlongside } from './wallOutlines.ts';
import { wallSegments } from './wallSegments.ts';

/** Millimetres. With nothing near, an item lands on whole centimetres. */
const STEP = 10;

/**
 * Millimetres. Far out a few pixels are metres, and an item would jump across a
 * room. This is reached only when more than about 50 metres are in view.
 */
const LONGEST_PULL = 500;

/** Only items with less than this between them line up, in millimetres. */
const NEIGHBOUR_REACH = 4000;

/**
 * An item this close to a wall stands against it, in millimetres. It absorbs
 * rounding and is less than `TOUCHING` in `overlaps.ts`, so a snapped item is
 * never flagged.
 */
const AGAINST = 2;

/** Faces that go on in one line are one wall, however it is divided. */
const SAME_FACE = { cosine: Math.cos(Math.PI / 180), step: 20 };

/** Sine of the smallest angle between two lines that can both hold an item. */
const LEAST_CROSSING = 0.17;

/** What snapping has to know about models, by their id. */
export type LayeredModels = ReadonlyMap<string, Pick<LibraryModel, 'layer'>>;

export type SnappedItem = Placement & {
    snap?: Snap;
    /** The wall it stands against. Hand it back as `before` in the same drag. */
    wall?: FlatFace;
};

/** A line on which the middle of the item can lie. */
type Line = {
    /** The middle is at `at` along this direction. */
    normal: Point;
    at: number;
    /** The item may be beyond the line, on the side of the normal, not before it. */
    blocks: boolean;
    /** What to draw once the middle of the item is known. */
    guide: (item: Item) => Segment;
};

/** How far a drag may pull, in millimetres. */
export function pullWithin(tolerance: number): number {
    return Math.min(tolerance, LONGEST_PULL);
}

/** What lies under or above other things does not have to stay beside them. */
export function isBeside(item: Item, models: LayeredModels): boolean {
    return (
        (models.get(item.libraryModelId)?.layer ??
            (item.mount === 'ceiling' ? 'above' : 'beside')) === 'beside'
    );
}

/**
 * Where an item goes while it is dragged. Everything that drags an item asks
 * this function: a drag on the plan, of one item or of a group by the item that
 * was grabbed, and a drag from the library.
 *
 * A wall comes first, then another wall or an item that fits with it, and an
 * item before the free place. The middle of the item never moves further than
 * the tolerance. The rules are in README.md, under "Where a dragged item goes".
 */
export function snapItem({
    item,
    from,
    before,
    keepsRotation = false,
    others,
    models,
    tolerance,
}: {
    /** The item at the place and with the rotation the pointer asks for. */
    item: Item;
    /** The item as it was when the drag began. Leave it out for a new one. */
    from?: Item;
    /** The last answer in this drag, so that it does not waver in a corner. */
    before?: Pick<SnappedItem, 'wall'>;
    /** For a group, which would be torn apart by a turn. */
    keepsRotation?: boolean;
    /** The home without what is being dragged. */
    others: HomeDocuments;
    models: LayeredModels;
    /** How near something has to be, in millimetres. */
    tolerance: number;
}): SnappedItem {
    const pull = pullWithin(tolerance);
    // Close up, a centimetre can be more than the item may move.
    const step = STEP * Math.SQRT1_2 <= pull ? STEP : 1;
    const free = roundPoint(item, step);
    const faces = flatFaces(others.plan);
    const isNear = (place: Point) => distance(place, item) <= pull;

    /** The place on one or two lines, when it is near enough. */
    const placeOn = (lines: readonly Line[]): Point | undefined =>
        [free, item]
            .map((start) => settle(meet(start, lines), lines))
            .find(isNear);

    const stoodAt = from
        ? faces.filter((face) => standsAt(from, face, pull))
        : [];
    const walls = faces
        .flatMap((face) => {
            const stands = stoodAt.some((one) => isSameFace(one, face));
            const standing = {
                ...item,
                rotation:
                    keepsRotation || stands
                        ? item.rotation
                        : rotationFacing(face.normal),
            };
            const line = faceLine(standing, face);
            const place = placeOn([line]);
            const isHeld =
                before?.wall !== undefined && isSameFace(before.wall, face);

            return place &&
                isAlongside(
                    { ...standing, ...place },
                    face,
                    // A wall that is only touched at its end turns nothing.
                    isHeld || stands || keepsRotation ? 0 : 0.5,
                )
                ? [
                      {
                          face,
                          standing,
                          line,
                          isHeld,
                          away: Math.abs(dot(item, line.normal) - line.at),
                      },
                  ]
                : [];
        })
        .sort((a, b) => Number(b.isHeld) - Number(a.isHeld) || a.away - b.away);
    const [wall] = walls;
    const standing = wall?.standing ?? item;
    const lines: Line[] = wall ? [wall.line] : [];

    /** Add the best line that crosses the first one within reach. */
    const addLine = <Candidate extends Line>(
        candidates: readonly Candidate[],
        isAllowed: (place: Point, line: Candidate) => boolean,
    ) => {
        const [first] = lines;

        if (lines.length === 2) {
            return;
        }

        const best = candidates
            .filter(
                ({ normal }) =>
                    !first ||
                    Math.abs(cross(first.normal, normal)) > LEAST_CROSSING,
            )
            .flatMap((line) => {
                const place = placeOn([...lines, line]);

                return place ? [{ line, place }] : [];
            })
            .sort((a, b) => distance(a.place, item) - distance(b.place, item))
            .find(({ line, place }) => isAllowed(place, line));

        if (best) {
            lines.push(best.line);
        }
    };

    if (wall) {
        addLine(
            faces.map((face) => faceLine(standing, face)),
            (place, { face }) => isAlongside({ ...standing, ...place }, face),
        );
    }

    if (lines.length < 2) {
        const near = neighbours(standing, others, pull);
        const isSolid = isBeside(item, models);
        const solid = near.filter((one) => isSolid && isBeside(one, models));
        const touching = solid.flatMap((one) => touchLines(standing, one));
        const level = near.flatMap((one) =>
            levelLines(standing, one, solid.includes(one)),
        );
        const overlapsNothingNew = (place: Point) =>
            solid.every(
                (one) =>
                    overlapDepth({ ...standing, ...place }, one) <=
                    Math.max(0.5, overlapDepth(standing, one)),
            );

        const touches = (place: Point, { other, normal }: ItemLine) =>
            isBefore({ ...standing, ...place }, other, normal);
        const touchesOnly = (place: Point, line: ItemLine) =>
            touches(place, line) && overlapsNothingNew(place);

        addLine(touching, touchesOnly);

        // Out of one item and into the next, which then moves it the other way.
        if (lines.length === 0) {
            addLine(touching, touches);
        }

        // Without a wall, items can hold it both ways.
        addLine(touching, touchesOnly);
        addLine(level, overlapsNothingNew);
        addLine(level, overlapsNothingNew);
    }

    if (lines.length === 0) {
        return { ...free, rotation: item.rotation };
    }

    const place = placeOn(lines)!;
    const placed = { ...standing, ...place };
    const guides = lines.map((line) => line.guide(placed));

    return {
        ...place,
        rotation: placed.rotation,
        ...(wall && { wall: wall.face }),
        snap: wall
            ? {
                  kind: 'wall',
                  point: roundPoint(middle(guides[0].start, guides[0].end)),
                  guides,
              }
            : { kind: 'aligned', point: place, guides },
    };
}

/** Whether an item stands at a wall, so that it keeps the way it faces there. */
function standsAt(item: Item, face: FlatFace, pull: number): boolean {
    const away = dot(subtract(item, face.start), face.normal);

    return (
        away > 0 &&
        (Math.abs(away - halfAlong(item, face.normal)) <= AGAINST ||
            // Turned on the spot, it is partly in the wall or a little off it.
            away <= item.depth / 2 + pull) &&
        isAlongside(item, face)
    );
}

/** Whether two faces go on in one line, such as on both sides of a corner. */
function isSameFace(a: FlatFace, b: FlatFace): boolean {
    return (
        a === b ||
        (dot(a.normal, b.normal) >= SAME_FACE.cosine &&
            [b.start, b.end].some(
                (point) =>
                    Math.abs(dot(subtract(point, a.start), a.normal)) <=
                    SAME_FACE.step,
            ))
    );
}

function faceLine(item: Item, face: FlatFace): Line & { face: FlatFace } {
    return {
        face,
        normal: face.normal,
        at: dot(face.start, face.normal) + halfAlong(item, face.normal),
        blocks: true,
        // The part of the wall that the item takes.
        guide: (placed) => {
            const [start, end] = extent(footprintOf(placed), face.along).map(
                (at) =>
                    nearestOnSegment(
                        add(
                            face.start,
                            scale(face.along, at - dot(face.start, face.along)),
                        ),
                        face,
                    ),
            );

            return { start, end };
        },
    };
}

type ItemLine = Line & { other: Item };

/** The items that are near enough to line up with, and not behind a wall. */
export function neighbours(
    item: Item,
    { plan, items }: HomeDocuments,
    pull: number,
): Item[] {
    const radius = ({ width, depth }: Item) => Math.hypot(width, depth) / 2;
    const near = items.filter(
        (other) =>
            distance(item, other) <=
            radius(item) + radius(other) + NEIGHBOUR_REACH + pull,
    );

    if (near.length === 0) {
        return near;
    }

    const walls = wallSegments(plan);

    return near.filter(
        (other) =>
            !walls.some(({ segment }) =>
                segmentCrossing({ start: item, end: other }, segment),
            ),
    );
}

const SIDES: readonly Point[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
];

/** The directions in which the sides of an item face. */
function sidesOf({ rotation }: Item): Point[] {
    return SIDES.map((side) => turned(side, rotation));
}

/** Whether their sides are parallel or square to each other. */
export function areParallel(a: Item, b: Item): boolean {
    const off = (((a.rotation - b.rotation) % 90) + 90) % 90;

    // Rotations are stored in tenths of a degree.
    return Math.min(off, 90 - off) < 0.15;
}

/** Beside another item, against one of its sides or one of its corners. */
function touchLines(item: Item, other: Item): ItemLine[] {
    return [
        ...sidesOf(other),
        ...(areParallel(item, other) ? [] : sidesOf(item)),
    ].map((normal) => {
        const edge = dot(other, normal) + halfAlong(other, normal);

        return {
            other,
            normal,
            at: edge + halfAlong(item, normal),
            blocks: true,
            guide: spanning(other, normal, edge),
        };
    });
}

/** Level with the middle or with an edge of another item. */
function levelLines(item: Item, other: Item, isSolid: boolean): ItemLine[] {
    if (!areParallel(item, other)) {
        return [];
    }

    return sidesOf(other)
        .slice(0, 2)
        .flatMap((normal) => {
            const centre = dot(other, normal);
            const [own, its] = [
                halfAlong(item, normal),
                halfAlong(other, normal),
            ];
            const level = (edge: number, at: number): ItemLine => ({
                other,
                normal,
                at,
                blocks: false,
                guide: spanning(other, normal, edge),
            });

            return [
                level(centre, centre),
                level(centre - its, centre - its + own),
                level(centre + its, centre + its - own),
                // One ends where the other begins. This would move a rug out of
                // what stands on it.
                ...(isSolid
                    ? [
                          level(centre - its, centre - its - own),
                          level(centre + its, centre + its + own),
                      ]
                    : []),
            ];
        });
}

/** A line at `edge` along the normal that is as long as both items together. */
export function spanning(other: Item, normal: Point, edge: number) {
    const along = { x: -normal.y, y: normal.x };

    return (item: Item): Segment => {
        const [from, to] = extent(
            [...footprintOf(item), ...footprintOf(other)],
            along,
        );
        const onLine = scale(normal, edge);

        return {
            start: add(onLine, scale(along, from)),
            end: add(onLine, scale(along, to)),
        };
    };
}

/** Whether one item is before the other in a direction, and not past its side. */
function isBefore(a: Item, b: Item, normal: Point): boolean {
    const along = { x: -normal.y, y: normal.x };

    return (
        Math.abs(dot(subtract(a, b), along)) <
        halfAlong(a, along) + halfAlong(b, along) - AGAINST
    );
}

function extent(points: readonly Point[], along: Point): [number, number] {
    const places = points.map((point) => dot(point, along));

    return [Math.min(...places), Math.max(...places)];
}

/** The nearest point on one line, or where two of them cross. Not rounded. */
function meet(point: Point, [first, second]: readonly Line[]): Point {
    if (!second) {
        return add(
            point,
            scale(first.normal, first.at - dot(point, first.normal)),
        );
    }

    const slope = cross(first.normal, second.normal);

    return {
        x: (first.at * second.normal.y - second.at * first.normal.y) / slope,
        y: (second.at * first.normal.x - first.at * second.normal.x) / slope,
    };
}

/**
 * Whole millimetres, on the side of the lines where nothing overlaps. At an
 * angle a gap of up to about a millimetre is left.
 */
function settle(point: Point, lines: readonly Line[]): Point {
    const rounded = roundPoint(point);
    let best = { place: rounded, cost: Infinity };

    for (let x = -2; x <= 2; x++) {
        for (let y = -2; y <= 2; y++) {
            const place = add(rounded, { x, y });
            const inside = lines.reduce(
                (sum, { normal, at, blocks }) =>
                    sum + (blocks ? Math.max(0, at - dot(place, normal)) : 0),
                0,
            );
            const cost = distance(place, point) + inside * 1000;

            if (cost < best.cost - 1e-6) {
                best = { place, cost };
            }
        }
    }

    return best.place;
}
