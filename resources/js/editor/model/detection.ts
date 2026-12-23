import { turned } from './footprint.ts';
import type { Point, Segment } from './geometry.ts';
import {
    add,
    cross,
    direction,
    distance,
    distanceToSegment,
    dot,
    middle,
    nearestOnSegment,
    roundPoint,
    roundTo,
    scale,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { OpeningSize } from './openings.ts';
import { freeStretch, NEW_OPENING, putOnWall } from './openings.ts';
import type { HomeSettings, Opening, Plan } from './plan.ts';
import type { PlanImage } from './planImage.ts';
import { imageToPlan, shownScale } from './planImage.ts';
import { roomAt, roomsOf } from './rooms.ts';
import type { Size } from './viewport.ts';
import type { NewId } from './walls.ts';
import { drawWall, MIN_WALL_LENGTH, randomId } from './walls.ts';
import { segmentOf, sideways, wallSegments } from './wallSegments.ts';

/**
 * Turns what the AI has read from a plan image into walls, doors and windows.
 *
 * 1. `readDetection` checks the answer. It stays in pixels of the image as it
 *    was sent, so the image can still be moved, turned and scaled.
 * 2. `placeDetection` puts it on the plan where the image lies now and tidies
 *    it: straight walls, shared corners, no doubles.
 * 3. `addDetection` adds that to a plan, or puts it in the place of its walls.
 */
export type Detection = {
    /** Of the image as sent, in pixels. */
    size: Size;
    walls: (Segment & { thickness: number })[];
    openings: {
        type: Opening['type'];
        /** The position of its wall in `walls`. */
        wall: number;
        centre: Point;
        width: number;
    }[];
};

/** What was found, on the plan and in millimetres. */
export type PlacedDetection = {
    /** Between two corners. A wall that others meet has several. */
    pieces: Piece[];
    openings: FoundOpening[];
    /** All of it on an empty plan. */
    plan: Plan;
    counts: { walls: number; doors: number; windows: number };
};

type Piece = Segment & { thickness: number };

type FoundOpening = {
    type: Opening['type'];
    centre: Point;
    width: number;
    /** The direction of its wall. */
    along: Point;
};

/** A wall while it is being tidied. */
type Line = {
    /** The position of the wall in the answer. */
    index: number;
    start: Point;
    end: Point;
    thickness: number;
    /** The direction in which a straight wall runs. */
    axis?: 'x' | 'y';
};

/** An answer with more than this is no plan of a home. */
const MOST_ENTRIES = 500;

/** Points may lie this far outside the image, as a part of its longest side. */
const OUTSIDE = 0.01;

/** Walls that lean no more than this are meant to be straight, in degrees. */
const STRAIGHT = 3;

/** How well the AI finds a point, in pixels. */
const PIXELS_OFF = 3;

/** A wall that ends within so many pixels of another one meets it. */
const JOIN_PIXELS = 8;

/** The same in millimetres, at least and at most. */
const JOIN = { min: 100, max: 200 };

/**
 * Straight walls this close to one line are on it. Walls that are nearer to
 * each other cannot meet a third one, because a wall is not shorter than this.
 */
const LINE_UP = MIN_WALL_LENGTH;

/** Shorter walls are marks on the drawing. */
const SHORTEST = 100;

/** The thickness is used when it is at least so many pixels and in this range. */
const CLEAR_PIXELS = 3;
const CLEAR_THICKNESS = { min: 40, max: 600 };

/** An opening keeps at least this part of its width, or it does not fit. */
const KEEPS_WIDTH = 0.7;

/** Points closer than this are the same, before they are rounded. */
const SAME = 2;

/** The size of the image as the AI gets it, the same as in `AiImage`. */
export function sentSize({ width, height }: Size): Size {
    const factor = Math.min(1, limits.detectionSide / Math.max(width, height));

    return {
        width: Math.max(1, Math.round(width * factor)),
        height: Math.max(1, Math.round(height * factor)),
    };
}

/**
 * Check an answer of the AI like any other input. Gives nothing when there are
 * no walls, too many, or walls outside the image. Openings that make no sense
 * are left out.
 */
export function readDetection(
    answer: unknown,
    size: Size,
): Detection | undefined {
    const { walls: rawWalls, openings: rawOpenings } = asRecord(answer);

    if (
        !Array.isArray(rawWalls) ||
        !Array.isArray(rawOpenings) ||
        rawWalls.length === 0 ||
        rawWalls.length > MOST_ENTRIES ||
        rawOpenings.length > MOST_ENTRIES
    ) {
        return undefined;
    }

    const margin = OUTSIDE * Math.max(size.width, size.height);
    const isOnImage = ({ x, y }: Point) =>
        x >= -margin &&
        y >= -margin &&
        x <= size.width + margin &&
        y <= size.height + margin;

    const walls = rawWalls.map(asRecord).flatMap((wall) => {
        const start = { x: wall.x1, y: wall.y1 };
        const end = { x: wall.x2, y: wall.y2 };

        return isPoint(start) &&
            isPoint(end) &&
            isNumber(wall.thickness) &&
            isOnImage(start) &&
            isOnImage(end)
            ? [{ start, end, thickness: wall.thickness }]
            : [];
    });

    if (walls.length < rawWalls.length) {
        return undefined;
    }

    const openings = rawOpenings
        .map(asRecord)
        .flatMap(({ type, wall, x, y, width }) => {
            const centre = { x, y };

            return (type === 'door' || type === 'window') &&
                isNumber(wall) &&
                walls[wall] !== undefined &&
                isPoint(centre) &&
                isOnImage(centre) &&
                isNumber(width) &&
                width > 0
                ? [{ type, wall, centre, width } as const]
                : [];
        });

    return { size, walls, openings };
}

/**
 * Put what was found on the plan, where the image lies now. The image needs its
 * scale for that. Gives nothing when no wall is left.
 */
export function placeDetection(
    image: PlanImage,
    detection: Detection,
    settings: HomeSettings,
): PlacedDetection | undefined {
    if (image.placement.mmPerPixel === null) {
        return undefined;
    }

    const { size } = detection;
    const perPixel = (shownScale(image) * image.width) / size.width;
    const raw = detection.walls.map((wall, index): Line => ({
        index,
        start: imageToPlan(image, wall.start, size),
        end: imageToPlan(image, wall.end, size),
        thickness: thicknessOf(wall.thickness, perPixel, settings),
    }));

    // Most walls of a plan are square to each other. They are tidied as if they
    // ran along the axes. A plan that was turned on purpose is turned back.
    const skew = skewOf(raw);
    const back = Math.abs(skew) <= STRAIGHT ? 0 : skew;
    const lay = (point: Point) => turnAround(point, image.placement, -skew);
    const putBack = (point: Point) => turnAround(point, image.placement, back);

    const lines = tidy(
        raw.map((line) => ({
            ...line,
            start: lay(line.start),
            end: lay(line.end),
        })),
        perPixel,
    );
    const { pieces, used } = cutAtCorners(lines);
    const openings = detection.openings.flatMap(
        ({ type, wall, centre, width }): FoundOpening[] => {
            const line = lines.find(({ index }) => index === wall);
            const along = line && direction(line.start, line.end);
            const seen = lay(imageToPlan(image, centre, size));
            const on = line && nearestOnSegment(seen, line);

            return along && on && distance(on, seen) <= reachOf(line, perPixel)
                ? [
                      {
                          type,
                          centre: putBack(on),
                          width: roundTo(width * perPixel, 10),
                          along: turned(along, back),
                      },
                  ]
                : [];
        },
    );

    const found = {
        pieces: pieces.map((piece) => ({
            ...piece,
            start: roundPoint(putBack(piece.start)),
            end: roundPoint(putBack(piece.end)),
        })),
        openings,
    };
    const drawn = draw(EMPTY_PLAN, found, settings, randomId);

    if ('refused' in drawn || drawn.plan.walls.length === 0) {
        return undefined;
    }

    const count = (type: Opening['type']) =>
        drawn.plan.openings.filter((opening) => opening.type === type).length;

    return {
        ...found,
        plan: drawn.plan,
        counts: { walls: used, doors: count('door'), windows: count('window') },
    };
}

/**
 * - `add`: the walls of the plan stay. New ones join them, and what is there
 *   already is not added a second time.
 * - `replace`: they go, with their doors and windows. The name of a room stays
 *   when there is a room at its place again. The sun stays too.
 */
export type AddMode = 'add' | 'replace';

/** Add what was found to a plan as ordinary walls, doors and windows. */
export function addDetection(
    plan: Plan,
    found: PlacedDetection,
    mode: AddMode,
    settings: HomeSettings,
    newId: NewId = randomId,
): { plan: Plan } | { refused: 'outside' | 'too_many' } {
    if (mode === 'add') {
        return draw(plan, found, settings, newId);
    }

    const drawn = draw(
        { ...plan, vertices: [], walls: [], openings: [], rooms: undefined },
        found,
        settings,
        newId,
    );

    if ('refused' in drawn) {
        return drawn;
    }

    const { rooms: _none, ...result } = drawn.plan;

    return { plan: plan.rooms ? withNames(result, plan) : result };
}

/** Keep the names whose place is in a room again, one for each room. */
function withNames(plan: Plan, before: Plan): Plan {
    const shown = roomsOf(before).flatMap(({ details }) => details ?? []);
    const named = new Set();

    return {
        ...plan,
        rooms: shown.filter((entry) => {
            const room = roomAt(plan, entry);
            const isFree = room !== undefined && !named.has(room);

            named.add(room);

            return isFree;
        }),
    };
}

const EMPTY_PLAN: Plan = { schema: 1, vertices: [], walls: [], openings: [] };

function draw(
    before: Plan,
    { pieces, openings }: Pick<PlacedDetection, 'pieces' | 'openings'>,
    { wallHeight: height }: HomeSettings,
    newId: NewId,
): { plan: Plan } | { refused: 'outside' | 'too_many' } {
    let plan = before;

    for (const { start, end, thickness } of pieces) {
        const drawn = drawWall(
            plan,
            joinTo(before, start),
            joinTo(before, end),
            { thickness, height },
            newId,
        );

        if (!('refused' in drawn)) {
            plan = drawn.plan;
        } else if (
            drawn.refused === 'too_many' ||
            drawn.refused === 'outside'
        ) {
            return { refused: drawn.refused };
        }
    }

    for (const opening of openings) {
        if (plan.openings.length >= limits.openings) {
            return { refused: 'too_many' };
        }

        plan = putOpening(plan, opening, newId);
    }

    return { plan };
}

/** A corner or a wall this close is meant, so that no sliver is left over. */
function joinTo(plan: Plan, point: Point): Point {
    const near = (place: Point) => distance(place, point) < MIN_WALL_LENGTH;

    return (
        nearest(plan.vertices.filter(near), point) ??
        nearest(
            wallSegments(plan)
                .map(({ segment }) => nearestOnSegment(point, segment))
                .filter(near),
            point,
        ) ??
        point
    );
}

/** Put an opening on the wall at its place, or leave it out. */
function putOpening(plan: Plan, found: FoundOpening, newId: NewId): Plan {
    const { type, centre, along } = found;
    const [target] = wallSegments(plan)
        .filter(({ segment }) => {
            const towards = direction(segment.start, segment.end);

            return towards && Math.abs(cross(towards, along)) < 0.1;
        })
        .map(({ wall, segment }) => ({
            wall,
            away: distanceToSegment(centre, segment),
        }))
        .filter(({ away }) => away <= JOIN.min)
        .sort((a, b) => a.away - b.away);
    const free = target && freeStretch(plan, target.wall.id);

    if (!free) {
        return plan;
    }

    const { wall } = target;
    const size: OpeningSize = NEW_OPENING[type];
    const height = Math.min(size.height, wall.height - size.sill);
    const width = Math.min(found.width, Math.floor(free.to - free.from));

    if (
        width < found.width * KEEPS_WIDTH ||
        width < limits.openingWidth.min ||
        width > limits.openingWidth.max ||
        height < limits.openingHeight.min
    ) {
        return plan;
    }

    const base = { id: newId(), width, height, sill: size.sill };
    const placed = putOnWall(
        plan,
        type === 'door'
            ? {
                  ...base,
                  type,
                  hinge: 'left',
                  swing: swingInside(plan, wall.id, centre),
              }
            : { ...base, type },
        wall.id,
        centre,
        0,
    );

    if ('refused' in placed) {
        return plan;
    }

    // Pushed far aside, it would stand where there is none.
    const segment = segmentOf(plan, wall.id)!;
    const seen = distance(segment.start, nearestOnSegment(centre, segment));

    return Math.abs(placed.opening.offset - seen) > width / 2
        ? plan
        : { ...plan, openings: [...plan.openings, placed.opening] };
}

/** A door in an outside wall opens into the room. */
function swingInside(
    plan: Plan,
    wallId: string,
    centre: Point,
): 'left' | 'right' {
    const segment = segmentOf(plan, wallId)!;
    const { thickness } = plan.walls.find(({ id }) => id === wallId)!;
    const aside = scale(sideways(segment), thickness / 2 + SHORTEST);

    return !roomAt(plan, add(centre, aside)) &&
        roomAt(plan, subtract(centre, aside))
        ? 'left'
        : 'right';
}

/** What was read when that is clear, and otherwise that of a new wall. */
function thicknessOf(
    pixels: number,
    perPixel: number,
    { wallThickness }: HomeSettings,
): number {
    const thickness = roundTo(pixels * perPixel, 10);

    return pixels >= CLEAR_PIXELS &&
        thickness >= CLEAR_THICKNESS.min &&
        thickness <= CLEAR_THICKNESS.max
        ? thickness
        : wallThickness;
}

/** From -45 up to 45 degrees, because a square plan looks alike at every 90. */
function quarter(degrees: number): number {
    return degrees - 90 * Math.round(degrees / 90);
}

function slopeOf({ start, end }: Segment): number {
    return (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
}

/** How far the plan as a whole is turned, going by most of its walls. */
function skewOf(walls: Segment[]): number {
    const slopes = walls.map((wall) => ({
        slope: quarter(slopeOf(wall)),
        length: distance(wall.start, wall.end),
    }));
    const near = (slope: number) =>
        slopes
            .map((one) => ({ ...one, off: quarter(one.slope - slope) }))
            .filter(({ off }) => Math.abs(off) <= STRAIGHT);
    const [main] = slopes
        .map(({ slope }) => ({ slope, length: total(near(slope)) }))
        .sort(
            (a, b) =>
                b.length - a.length || Math.abs(a.slope) - Math.abs(b.slope),
        );
    const alike = near(main.slope).sort((a, b) => a.off - b.off);
    const half = total(alike) / 2;
    let passed = 0;
    const median = alike.find(({ length }) => (passed += length) >= half);

    return quarter(main.slope + (median?.off ?? 0));
}

function total(parts: { length: number }[]): number {
    return parts.reduce((sum, { length }) => sum + length, 0);
}

function turnAround(point: Point, centre: Point, degrees: number): Point {
    return degrees === 0
        ? point
        : add(centre, turned(subtract(point, centre), degrees));
}

function lengthOf({ start, end }: Segment): number {
    return distance(start, end);
}

/** How far from the end of a wall another one may be to meet it. */
function reachOf({ thickness }: Line, perPixel: number): number {
    return (
        Math.min(JOIN.max, Math.max(JOIN.min, JOIN_PIXELS * perPixel)) +
        thickness / 2
    );
}

function tidy(walls: Line[], perPixel: number): Line[] {
    const lines = walls
        .filter((line) => lengthOf(line) >= SHORTEST)
        .map((line) => straighten(line, perPixel));

    lineUp(lines, 'x');
    lineUp(lines, 'y');
    joinEnds(lines, perPixel);

    // Straight walls come first, so that slanted ones take over their corners.
    return lines
        .filter((line) => lengthOf(line) >= SHORTEST)
        .sort((a, b) => Number(!a.axis) - Number(!b.axis));
}

/** Make a wall that hardly leans run along an axis. */
function straighten(line: Line, perPixel: number): Line {
    const { start, end } = line;
    const across = subtract(end, start);
    const axis = Math.abs(across.x) >= Math.abs(across.y) ? 'x' : 'y';
    const other = axis === 'x' ? 'y' : 'x';
    const lean = Math.abs(across[other]);
    const length = Math.abs(across[axis]);

    // A few pixels are a large angle on a short wall.
    const isStraight =
        lean <= length * Math.tan((STRAIGHT * Math.PI) / 180) ||
        (lean <= PIXELS_OFF * perPixel && lean <= length / 5);

    if (!isStraight) {
        return line;
    }

    const at = middle(start, end)[other];

    return {
        ...line,
        axis,
        start: { ...start, [other]: at },
        end: { ...end, [other]: at },
    };
}

/** Put straight walls that are nearly in one line on that line. */
function lineUp(lines: Line[], axis: 'x' | 'y'): void {
    const other = axis === 'x' ? 'y' : 'x';
    const sorted = lines
        .filter((line) => line.axis === axis)
        .sort((a, b) => a.start[other] - b.start[other]);

    while (sorted.length > 0) {
        const first = sorted[0].start[other];
        const next = sorted.findIndex(
            (line) => line.start[other] - first >= LINE_UP,
        );
        const group = sorted.splice(0, next < 0 ? sorted.length : next);
        const isExact = group.at(-1)!.start[other] === first;
        const at = isExact
            ? first
            : group.reduce(
                  (sum, line) => sum + line.start[other] * lengthOf(line),
                  0,
              ) / group.reduce((sum, line) => sum + lengthOf(line), 0);

        for (const line of group) {
            line.start = { ...line.start, [other]: at };
            line.end = { ...line.end, [other]: at };
        }
    }
}

const ENDS = ['start', 'end'] as const;

/**
 * Let walls that nearly meet share a corner. Straight walls only get longer or
 * shorter for it. Slanted ones go to the corners of the straight ones.
 */
function joinEnds(lines: Line[], perPixel: number): void {
    const straight = lines.filter(({ axis }) => axis);
    const slanted = lines.filter(({ axis }) => !axis);
    const isJoined = (line: Line, point: Point) =>
        lines.some(
            (other) =>
                other !== line &&
                ENDS.some((end) => distance(other[end], point) <= SAME),
        );

    // All of these look at the walls as they were, so the order is the same.
    const crossings = straight.flatMap((line) =>
        ENDS.map((end) => ({
            line,
            end,
            to: meetingPoint(
                line,
                end,
                straight.filter((other) => other.axis !== line.axis),
                perPixel,
            ),
        })),
    );

    for (const { line, end, to } of crossings) {
        line[end] = to ?? line[end];
    }

    for (const line of straight) {
        const other = line.axis === 'x' ? 'y' : 'x';
        const sameLine = straight.filter(
            (one) =>
                one !== line &&
                one.axis === line.axis &&
                one.start[other] === line.start[other],
        );

        for (const end of ENDS) {
            if (!isJoined(line, line[end])) {
                line[end] =
                    nearestEnd(line, end, sameLine, perPixel) ?? line[end];
            }
        }
    }

    for (const line of slanted) {
        const others = lines.filter((other) => other !== line);

        for (const end of ENDS) {
            line[end] =
                nearestEnd(line, end, straight, perPixel) ??
                nearestEnd(line, end, others, perPixel) ??
                meetingPoint(line, end, others, perPixel) ??
                line[end];
        }
    }

    for (const line of straight) {
        for (const end of ENDS) {
            if (!isJoined(line, line[end])) {
                line[end] =
                    meetingPoint(line, end, slanted, perPixel) ?? line[end];
            }
        }
    }
}

/** The nearest end of another wall that this end can reach. */
function nearestEnd(
    line: Line,
    end: (typeof ENDS)[number],
    others: Line[],
    perPixel: number,
): Point | undefined {
    return nearest(
        others.flatMap((other) =>
            ENDS.map((one) => other[one]).filter(
                (point) =>
                    distance(point, line[end]) <= reachOf(other, perPixel),
            ),
        ),
        line[end],
    );
}

/**
 * Where a wall crosses another one near its end, when it is made a little
 * longer or shorter and the other one too.
 */
function meetingPoint(
    line: Line,
    end: (typeof ENDS)[number],
    others: Line[],
    perPixel: number,
): Point | undefined {
    return nearest(
        others.flatMap((other) => {
            const crossing = segmentCrossing(
                longer(line, reachOf(other, perPixel)),
                longer(other, reachOf(line, perPixel)),
            );

            return crossing &&
                distance(crossing, line[end]) <= reachOf(other, perPixel)
                ? [crossing]
                : [];
        }),
        line[end],
    );
}

function longer({ start, end }: Segment, by: number): Segment {
    const step = scale(direction(start, end) ?? { x: 0, y: 0 }, by);

    return { start: subtract(start, step), end: add(end, step) };
}

function nearest(points: Point[], to: Point): Point | undefined {
    return points.toSorted((a, b) => distance(a, to) - distance(b, to))[0];
}

/**
 * Cut walls wherever they meet, so that each piece runs from corner to corner.
 * A piece that two walls share is there once. `used` counts the walls of which
 * something is left.
 */
function cutAtCorners(lines: Line[]): { pieces: Piece[]; used: number } {
    const corners: Point[] = [];
    const cornerAt = (point: Point) => {
        const known = nearest(corners, point);

        if (known && distance(known, point) < MIN_WALL_LENGTH) {
            return known;
        }

        corners.push(point);

        return point;
    };

    const ends = lines.map((line) => ({
        line,
        start: cornerAt(line.start),
        end: cornerAt(line.end),
    }));

    for (const [index, line] of lines.entries()) {
        for (const other of lines.slice(index + 1)) {
            const crossing = segmentCrossing(line, other);

            if (crossing) {
                cornerAt(crossing);
            }
        }
    }

    const pieces: Piece[] = [];
    let used = 0;

    for (const { line, start, end } of ends) {
        const along = subtract(end, start);
        const stops = [
            start,
            ...corners
                .filter(
                    (corner) =>
                        corner !== start &&
                        corner !== end &&
                        distanceToSegment(corner, { start, end }) <= SAME,
                )
                .sort(
                    (a, b) =>
                        dot(subtract(a, start), along) -
                        dot(subtract(b, start), along),
                ),
            end,
        ];
        const added = stops.slice(1).flatMap((stop, index): Piece[] => {
            const from = stops[index];

            return from === stop ||
                pieces.some(
                    (piece) =>
                        (piece.start === from && piece.end === stop) ||
                        (piece.start === stop && piece.end === from),
                )
                ? []
                : [{ start: from, end: stop, thickness: line.thickness }];
        });

        pieces.push(...added);
        used += added.length > 0 ? 1 : 0;
    }

    return { pieces, used };
}

function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : {};
}

function isNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isPoint(point: { x: unknown; y: unknown }): point is Point {
    return isNumber(point.x) && isNumber(point.y);
}
