import type { Point, Segment } from './geometry.ts';
import {
    add,
    cross,
    direction,
    distanceToSegment,
    dot,
    roundTo,
    scale,
    subtract,
} from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { DoorOpening, Opening, Plan, Wall } from './plan.ts';
import { segmentOf, sideways, wallSegments } from './wallSegments.ts';

/** The size of a new door and a new window. */
export const NEW_OPENING = {
    door: { width: 800, height: 2000, sill: 0 },
    window: { width: 1200, height: 1200, sill: 900 },
} as const satisfies Record<Opening['type'], OpeningSize>;

/** Without snapping turned off, an opening is a multiple of this from a corner. */
const STEP = 10;

/** How far into a wall another one can reach at a sharp corner. */
const REACH_LIMIT = 4;

const ARC_STEPS = 16;

export type OpeningSize = Pick<Opening, 'width' | 'height' | 'sill'>;

/** An opening that is not on a wall yet. */
export type LooseOpening =
    | Omit<DoorOpening, 'wallId' | 'offset'>
    | Omit<Exclude<Opening, DoorOpening>, 'wallId' | 'offset'>;

/** What an opening ran into and why it stopped there. */
export type OpeningLimit = 'end' | 'overlap';

/** Why an opening was not placed or changed. */
export type OpeningRefusal =
    | OpeningLimit
    | 'wall_too_short'
    | 'no_room'
    | 'too_tall'
    | 'too_many'
    | 'width'
    | 'height'
    | 'sill';

export type PlacedOpening = {
    opening: Opening;
    /** Set when it is not where the user pointed. */
    limit?: OpeningLimit;
    /** It snapped to the middle of the wall. */
    isMiddle: boolean;
};

export type OpeningEdit = { plan: Plan } | { refused: OpeningRefusal };

/** A stretch of a wall, as distances from its start. */
type Stretch = { from: number; to: number };

/**
 * The square root of a whole number, unlike `Math.hypot`, is exact enough to
 * agree with the server on whether an opening ends at the end of its wall.
 */
function lengthOf({ start, end }: Segment): number {
    return Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
}

/** Which part of its wall an opening takes, as distances from the start. */
export function stretchOf({ offset, width }: Opening): Stretch {
    return { from: offset - width / 2, to: offset + width / 2 };
}

/** The openings of a wall, from its start to its end. */
export function openingsOn(plan: Plan, wallId: string): Opening[] {
    return plan.openings
        .filter((opening) => opening.wallId === wallId)
        .sort((a, b) => a.offset - b.offset);
}

export function overlaps(a: Opening, b: Opening): boolean {
    return (
        a.wallId === b.wallId &&
        2 * Math.abs(a.offset - b.offset) < a.width + b.width
    );
}

/** Its two ends on the centre line of the wall. */
export function openingSegment(
    plan: Plan,
    opening: Opening,
): Segment | undefined {
    const segment = segmentOf(plan, opening.wallId);
    const along = segment && direction(segment.start, segment.end);

    if (!along) {
        return undefined;
    }

    const { from, to } = stretchOf(opening);

    return {
        start: add(segment.start, scale(along, from)),
        end: add(segment.start, scale(along, to)),
    };
}

/** The hole in the wall seen from above, at the thickness of the wall. */
export function openingOutline(plan: Plan, opening: Opening): Point[] {
    const segment = openingSegment(plan, opening);
    const wall = plan.walls.find(({ id }) => id === opening.wallId);

    if (!segment || !wall) {
        return [];
    }

    const across = scale(sideways(segment), wall.thickness / 2);

    return [
        add(segment.start, across),
        add(segment.end, across),
        subtract(segment.end, across),
        subtract(segment.start, across),
    ];
}

export type DoorSwing = {
    hinge: Point;
    /** From where the open door ends to where the closed one does. */
    arc: Point[];
    /** The quarter circle that has to stay free for the door to open. */
    area: Point[];
};

/** Where a door moves when it opens. It starts at the face of the wall. */
export function doorSwing(
    plan: Plan,
    door: DoorOpening,
): DoorSwing | undefined {
    const segment = openingSegment(plan, door);
    const wall = plan.walls.find(({ id }) => id === door.wallId);

    if (!segment || !wall) {
        return undefined;
    }

    const isLeft = door.hinge === 'left';
    const out = scale(sideways(segment), door.swing === 'right' ? 1 : -1);
    const along = scale(
        direction(segment.start, segment.end)!,
        isLeft ? 1 : -1,
    );
    const hinge = add(
        isLeft ? segment.start : segment.end,
        scale(out, wall.thickness / 2),
    );
    const arc = Array.from({ length: ARC_STEPS + 1 }, (_, index) => {
        const turn = (index / ARC_STEPS) * (Math.PI / 2);

        return add(
            hinge,
            add(
                scale(out, Math.cos(turn) * door.width),
                scale(along, Math.sin(turn) * door.width),
            ),
        );
    });

    return { hinge, arc, area: [hinge, ...arc] };
}

/**
 * The part of a wall that openings can use. The walls it meets take a little
 * of both ends, because the length of a wall runs to the middle of its corners.
 */
export function freeStretch(plan: Plan, wallId: string): Stretch | undefined {
    const segments = wallSegments(plan);
    const own = segments.find(({ wall }) => wall.id === wallId);
    const along = own && direction(own.segment.start, own.segment.end);

    if (!along) {
        return undefined;
    }

    const reachAt = (cornerId: string, inwards: Point) =>
        Math.max(
            0,
            ...segments
                .filter(
                    ({ wall }) =>
                        wall.id !== wallId &&
                        (wall.start === cornerId || wall.end === cornerId),
                )
                .map(({ wall, segment: { start, end } }) => {
                    const towards =
                        wall.start === cornerId
                            ? direction(start, end)
                            : direction(end, start);
                    const slope = towards && Math.abs(cross(inwards, towards));

                    // Walls that go straight on do not get in the way.
                    if (!slope || slope < 0.01) {
                        return 0;
                    }

                    const reach =
                        (wall.thickness +
                            own.wall.thickness * dot(inwards, towards)) /
                        (2 * slope);

                    return Math.min(
                        reach,
                        (REACH_LIMIT *
                            Math.max(wall.thickness, own.wall.thickness)) /
                            2,
                    );
                }),
        );

    return {
        from: reachAt(own.wall.start, along),
        to: lengthOf(own.segment) - reachAt(own.wall.end, scale(along, -1)),
    };
}

/** The place nearest to `wanted` where an opening of this width is free. */
function nearestFree(
    { from, to }: Stretch,
    others: Opening[],
    width: number,
    wanted: number,
): { offset: number; limit?: OpeningLimit } | undefined {
    const taken = others.map(stretchOf).sort((a, b) => a.from - b.from);
    const gaps = [...taken, undefined].map((next, index) => {
        const previous = taken[index - 1];

        return {
            min: Math.ceil((previous?.to ?? from) + width / 2),
            max: Math.floor((next?.from ?? to) - width / 2),
            before: previous ? 'overlap' : 'end',
            after: next ? 'overlap' : 'end',
        } as const;
    });

    return gaps
        .filter(({ min, max }) => min <= max)
        .map(({ min, max, before, after }) =>
            wanted < min
                ? { offset: min, limit: before }
                : wanted > max
                  ? { offset: max, limit: after }
                  : { offset: roundTo(wanted), limit: undefined },
        )
        .sort(
            (a, b) => Math.abs(a.offset - wanted) - Math.abs(b.offset - wanted),
        )[0];
}

/**
 * Put an opening on a wall, as near to a point as there is room. With a
 * `tolerance` it snaps to the middle of the wall and to whole centimetres.
 */
export function putOnWall(
    plan: Plan,
    opening: LooseOpening,
    wallId: string,
    point: Point,
    tolerance?: number,
): PlacedOpening | { refused: OpeningRefusal } {
    const wall = plan.walls.find(({ id }) => id === wallId);
    const segment = segmentOf(plan, wallId);
    const free = freeStretch(plan, wallId);
    const along = segment && direction(segment.start, segment.end);

    if (!wall || !free || !along) {
        return { refused: 'wall_too_short' };
    }

    if (opening.sill + opening.height > wall.height) {
        return { refused: 'too_tall' };
    }

    if (opening.width > free.to - free.from) {
        return { refused: 'wall_too_short' };
    }

    const { width } = opening;
    const pointed = dot(subtract(point, segment.start), along);
    const centre = lengthOf(segment) / 2;
    const isNearMiddle =
        tolerance !== undefined && Math.abs(pointed - centre) <= tolerance;
    const wanted = isNearMiddle
        ? roundTo(centre)
        : tolerance === undefined
          ? pointed
          : roundTo(pointed - width / 2, STEP) + width / 2;
    const others = openingsOn(plan, wallId).filter(
        ({ id }) => id !== opening.id,
    );
    const place = nearestFree(free, others, width, wanted);

    return place
        ? {
              opening: { ...opening, wallId, offset: place.offset },
              limit: place.limit,
              isMiddle: isNearMiddle && !place.limit,
          }
        : { refused: 'no_room' };
}

/**
 * The wall that is meant by a point near it. `current` is the wall an opening
 * is on now. It keeps the opening until another one is clearly nearer.
 */
export function wallNear(
    plan: Plan,
    point: Point,
    reach: number,
    current?: { wallId: string; margin: number },
): string | undefined {
    const walls = wallSegments(plan).map(({ wall, segment }) => ({
        id: wall.id,
        reach: Math.max(reach, wall.thickness / 2),
        away: distanceToSegment(point, segment),
    }));
    const own = walls.find(({ id }) => id === current?.wallId);
    const [nearest] = walls
        .filter((wall) => wall.away <= wall.reach)
        .sort((a, b) => a.away - b.away);

    return own && !(nearest && nearest.away < own.away - current!.margin)
        ? own.id
        : nearest?.id;
}

/** The side of a wall on which a point lies, for the swing of a door. */
export function sideOf(
    plan: Plan,
    wallId: string,
    point: Point,
): DoorOpening['swing'] {
    const segment = segmentOf(plan, wallId);

    return segment && dot(subtract(point, segment.start), sideways(segment)) < 0
        ? 'left'
        : 'right';
}

/** The same opening seen from the other side of the wall, or turned around. */
function turned<T extends LooseOpening>(opening: T): T {
    return opening.type === 'door'
        ? {
              ...opening,
              hinge: otherSide(opening.hinge),
              swing: otherSide(opening.swing),
          }
        : opening;
}

function otherSide(side: 'left' | 'right'): 'left' | 'right' {
    return side === 'left' ? 'right' : 'left';
}

/** Let a door swing to a side. It keeps its hand, as if it was turned around. */
function swungTo<T extends LooseOpening>(
    opening: T,
    side: DoorOpening['swing'],
): T {
    return opening.type === 'door' && opening.swing !== side
        ? turned(opening)
        : opening;
}

/** A new opening where the user points. A door swings to that side. */
export function newOpeningAt(
    plan: Plan,
    opening: LooseOpening,
    wallId: string,
    point: Point,
    tolerance?: number,
): PlacedOpening | { refused: OpeningRefusal } {
    return plan.openings.length >= limits.openings
        ? { refused: 'too_many' }
        : putOnWall(
              plan,
              swungTo(opening, sideOf(plan, wallId, point)),
              wallId,
              point,
              tolerance,
          );
}

/**
 * Drag an opening along its wall or onto another one. On a wall in the same
 * line a door opens to the same side as before. On any other wall it opens to
 * the side of the pointer.
 */
export function dragOpening(
    plan: Plan,
    openingId: string,
    wallId: string,
    { pointer, by }: { pointer: Point; by: Point },
    tolerance?: number,
): (PlacedOpening & { plan: Plan }) | { refused: OpeningRefusal } {
    const opening = plan.openings.find(({ id }) => id === openingId);
    const own = opening && openingSegment(plan, opening);
    const target = segmentOf(plan, wallId);

    if (!opening || !own || !target) {
        return { refused: 'wall_too_short' };
    }

    const centre = scale(add(own.start, own.end), 0.5);
    const moved = add(centre, by);
    const ways = dot(sideways(own), sideways(target));
    const isSameLine =
        Math.abs(ways) > 0.999 &&
        Math.abs(dot(subtract(centre, target.start), sideways(target))) <= 2;
    const placed =
        wallId === opening.wallId
            ? putOnWall(plan, opening, wallId, moved, tolerance)
            : putOnWall(
                  plan,
                  isSameLine
                      ? ways < 0
                          ? turned(opening)
                          : opening
                      : swungTo(opening, sideOf(plan, wallId, pointer)),
                  wallId,
                  isSameLine ? moved : pointer,
                  tolerance,
              );

    if ('refused' in placed) {
        return placed;
    }

    // Back where it began, the plan is the same, so that no undo step is left.
    const isBack =
        placed.opening.wallId === opening.wallId &&
        placed.opening.offset === opening.offset;

    return {
        ...placed,
        plan: isBack ? plan : withOpenings(plan, [placed.opening]),
    };
}

/** Slide openings along their own walls, for the arrow keys and for several. */
export function slideOpenings(
    plan: Plan,
    ids: ReadonlySet<string>,
    by: Point,
): OpeningEdit {
    const moved = plan.openings
        .filter(({ id }) => ids.has(id))
        .flatMap((opening) => {
            const segment = segmentOf(plan, opening.wallId);
            const along = segment && direction(segment.start, segment.end);
            const step = along ? roundTo(dot(by, along)) : 0;

            return step === 0
                ? []
                : [{ ...opening, offset: opening.offset + step }];
        });

    if (moved.length === 0) {
        return { plan };
    }

    const result = withOpenings(plan, moved);

    for (const opening of moved) {
        const { from, to } = stretchOf(opening);
        const free = freeStretch(plan, opening.wallId)!;

        if (from < free.from || to > free.to) {
            return { refused: 'end' };
        }

        if (hasOverlap(result, opening)) {
            return { refused: 'overlap' };
        }
    }

    return { plan: result };
}

/**
 * Give openings another size. A wider one moves aside when it would hang over
 * the end of the wall or another opening, but does not jump over one.
 */
export function setOpeningSize(
    plan: Plan,
    ids: ReadonlySet<string>,
    size: Partial<OpeningSize>,
): OpeningEdit {
    for (const key of ['width', 'height', 'sill'] as const) {
        const { min, max } = SIZE_LIMITS[key];
        const value = size[key];

        if (value !== undefined && (value < min || value > max)) {
            return { refused: key };
        }
    }

    let result = plan;

    for (const opening of plan.openings.filter(({ id }) => ids.has(id))) {
        const next = { ...opening, ...size };
        const wall = plan.walls.find(({ id }) => id === opening.wallId)!;

        if (next.sill + next.height > wall.height) {
            return { refused: 'too_tall' };
        }

        if (next.width !== opening.width) {
            const others = openingsOn(result, wall.id).filter(
                ({ id }) => id !== opening.id,
            );
            const free = freeStretch(plan, wall.id)!;
            const before = others.filter((o) => o.offset < opening.offset);
            const after = others.filter((o) => o.offset > opening.offset);
            const place = nearestFree(
                {
                    from: before.length
                        ? stretchOf(before.at(-1)!).to
                        : free.from,
                    to: after.length ? stretchOf(after[0]).from : free.to,
                },
                [],
                next.width,
                opening.offset,
            );

            // A smaller one always fits where the larger one was.
            if (place) {
                next.offset = place.offset;
            } else if (next.width > opening.width) {
                return {
                    refused: others.length > 0 ? 'no_room' : 'wall_too_short',
                };
            }
        }

        if (
            next.width !== opening.width ||
            next.height !== opening.height ||
            next.sill !== opening.sill
        ) {
            result = withOpenings(result, [next]);
        }
    }

    return { plan: result };
}

const SIZE_LIMITS = {
    width: limits.openingWidth,
    height: limits.openingHeight,
    sill: limits.openingSill,
};

/** Put the hinge on the other side, or let the door open to the other room. */
export function flipDoors(
    plan: Plan,
    ids: ReadonlySet<string>,
    what: 'hinge' | 'swing',
): Plan {
    return withOpenings(
        plan,
        plan.openings.flatMap((opening) =>
            opening.type === 'door' && ids.has(opening.id)
                ? [{ ...opening, [what]: otherSide(opening[what]) }]
                : [],
        ),
    );
}

export function removeOpenings(plan: Plan, ids: ReadonlySet<string>): Plan {
    const openings = plan.openings.filter(({ id }) => !ids.has(id));

    return openings.length === plan.openings.length
        ? plan
        : { ...plan, openings };
}

/** The same plan with these openings in the place of the ones with their ids. */
function withOpenings(plan: Plan, changed: Opening[]): Plan {
    if (changed.length === 0) {
        return plan;
    }

    const byId = new Map(changed.map((opening) => [opening.id, opening]));

    return {
        ...plan,
        openings: plan.openings.map(
            (opening) => byId.get(opening.id) ?? opening,
        ),
    };
}

function hasOverlap(plan: Plan, opening: Opening): boolean {
    return plan.openings.some(
        (other) => other.id !== opening.id && overlaps(other, opening),
    );
}

/** Take a new wall, offset and direction over from another wall. */
export function rehome(
    opening: Opening,
    from: Segment,
    wall: Wall,
    to: Segment,
): Opening {
    const before = direction(from.start, from.end);
    const after = direction(to.start, to.end);

    if (!before || !after) {
        return { ...opening, wallId: wall.id };
    }

    const centre = add(from.start, scale(before, opening.offset));

    return {
        ...(dot(before, after) < 0 ? turned(opening) : opening),
        wallId: wall.id,
        offset: roundTo(dot(subtract(centre, to.start), after)),
    };
}

/**
 * Make the openings of a wall fit after the wall has changed. They move aside
 * as little as possible and keep their order. What cannot fit is removed,
 * starting with what hangs over the end the most.
 */
export function settleOpenings(plan: Plan, wallId: string): Plan {
    const all = plan.openings.filter((opening) => opening.wallId === wallId);

    if (all.length === 0) {
        return plan;
    }

    const wall = plan.walls.find(({ id }) => id === wallId);
    const segment = segmentOf(plan, wallId);
    const length = segment ? lengthOf(segment) : 0;
    const free = freeStretch(plan, wallId) ?? { from: 0, to: 0 };
    const whole = { from: 0, to: length };
    const over = (opening: Opening) => {
        const { from, to } = stretchOf(opening);

        return Math.max(-from, to - length, 0);
    };
    let kept = all.filter(
        ({ sill, height, width }) =>
            wall && sill + height <= wall.height && width <= length,
    );
    let settled: Opening[] | undefined;

    while (!(settled = arrange(kept, free) ?? arrange(kept, whole))) {
        const worst = kept.reduce((a, b) => (over(b) >= over(a) ? b : a));

        kept = kept.filter((opening) => opening !== worst);
    }

    const byId = new Map(settled.map((opening) => [opening.id, opening]));

    if (all.every((opening) => byId.get(opening.id) === opening)) {
        return plan;
    }

    return {
        ...plan,
        openings: plan.openings.flatMap((opening) =>
            opening.wallId === wallId
                ? (byId.get(opening.id) ?? [])
                : [opening],
        ),
    };
}

/** Push openings into a stretch and off each other, or nothing if too wide. */
function arrange(
    openings: Opening[],
    { from, to }: Stretch,
): Opening[] | undefined {
    const sorted = openings.toSorted((a, b) => a.offset - b.offset);
    const offsets: number[] = [];
    let edge = from;

    for (const { offset, width } of sorted) {
        offsets.push(Math.max(offset, Math.ceil(edge + width / 2)));
        edge = offsets.at(-1)! + width / 2;
    }

    edge = to;

    for (let index = sorted.length - 1; index >= 0; index--) {
        const half = sorted[index].width / 2;

        offsets[index] = Math.min(offsets[index], Math.floor(edge - half));
        edge = offsets[index] - half;
    }

    return sorted.length > 0 && edge < from
        ? undefined
        : sorted.map((opening, index) =>
              opening.offset === offsets[index]
                  ? opening
                  : { ...opening, offset: offsets[index] },
          );
}

/** The openings that a change to the walls has removed. */
export function lostOpenings(before: Plan, after: Plan): Opening[] {
    const ids = new Set(after.openings.map(({ id }) => id));

    return before.openings.filter(({ id }) => !ids.has(id));
}
