import { roomsFollowWalls } from './followRooms.ts';
import type { Point } from './geometry.ts';
import {
    add,
    cross,
    direction,
    distance,
    distanceToSegment,
    dot,
    pointAt,
    roundPoint,
    scale,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { Plan, Vertex, Wall } from './plan.ts';
import { reportWallChange, reportWallsMeet } from './wallChanges.ts';
import type { NewId, WallRefusal } from './walls.ts';
import {
    isInside,
    MIN_WALL_LENGTH,
    randomId,
    SAME_PLACE,
    splitWall,
} from './walls.ts';
import {
    cornersById,
    segmentOf,
    sideways,
    wallSegments,
} from './wallSegments.ts';

export type WallEnd = 'start' | 'end';

/** Why a change was not made. */
export type EditRefusal =
    | WallRefusal
    | 'thickness'
    | 'height'
    /** A door or window on the wall reaches higher. */
    | 'below_opening';

/** The same plan object comes back when nothing changed. */
export type WallEdit = { plan: Plan } | { refused: EditRefusal };

/** Two directions closer than this are the same line. */
const PARALLEL = 0.01;

/** Below this, sliding along a neighbour would carry a corner far away. */
const MIN_LEAN = 0.25;

/**
 * Move corners to new places. Every wall that meets there follows. A corner
 * that lands on another corner joins it, one that lands on a wall splits it,
 * and walls that now cross are split where they cross.
 */
export function moveCorners(
    plan: Plan,
    places: ReadonlyMap<string, Point>,
    newId: NewId = randomId,
): WallEdit {
    const moved = new Set(
        plan.vertices
            .filter((vertex) => {
                const place = places.get(vertex.id);

                return place && (place.x !== vertex.x || place.y !== vertex.y);
            })
            .map(({ id }) => id),
    );

    if (moved.size === 0) {
        return { plan };
    }

    const isMoved = ({ start, end }: Wall) =>
        moved.has(start) || moved.has(end);
    let result: Plan = {
        ...plan,
        vertices: plan.vertices.map((vertex) =>
            moved.has(vertex.id)
                ? { ...vertex, ...roundPoint(places.get(vertex.id)!) }
                : vertex,
        ),
    };

    if (!result.vertices.every((vertex) => isInside(vertex))) {
        return { refused: 'outside' };
    }

    for (const wall of plan.walls.filter(isMoved)) {
        result = reportWallChange(plan, result, {
            type: 'changed',
            wallId: wall.id,
        });
    }

    for (const id of moved) {
        result = joinCorners(result, id);
    }

    if (hasShortWall(result, isMoved)) {
        return { refused: 'too_short' };
    }

    result = joinWalls(result, moved, newId);

    if (
        result.walls.length > limits.walls ||
        result.vertices.length > limits.vertices
    ) {
        return { refused: 'too_many' };
    }

    const before = new Set(plan.walls);

    if (hasShortWall(result, (wall) => !before.has(wall))) {
        return { refused: 'too_close' };
    }

    const corners = new Set(plan.vertices.map(({ id }) => id));
    const met = result.vertices.filter(
        ({ id }) => moved.has(id) || !corners.has(id),
    );

    return {
        plan: roomsFollowWalls(
            plan,
            reportWallsMeet(result, new Set(met.map(({ id }) => id))),
            newId,
        ),
    };
}

/**
 * Move a wall sideways, parallel to itself. The walls at its ends keep their
 * direction and get longer or shorter. A straight run of walls moves as one,
 * because a part of it cannot move without bending the rest.
 */
export function moveWall(
    plan: Plan,
    wallId: string,
    offset: number,
    newId: NewId = randomId,
): WallEdit {
    return offset === 0
        ? { plan }
        : moveCorners(plan, slide(plan, wallId, offset), newId);
}

/**
 * Give a wall another length by moving one of its ends. The wall that crosses
 * that end moves along sideways, so a rectangular room stays rectangular.
 */
export function setWallLength(
    plan: Plan,
    wallId: string,
    length: number,
    movingEnd: WallEnd,
    newId: NewId = randomId,
): WallEdit {
    const wall = plan.walls.find(({ id }) => id === wallId);
    const segment = segmentOf(plan, wallId);
    const fixed = segment?.[movingEnd === 'end' ? 'start' : 'end'];
    const moving = segment?.[movingEnd];
    const towards = fixed && moving && direction(fixed, moving);

    if (!wall || !towards) {
        return { plan };
    }

    if (length < MIN_WALL_LENGTH) {
        return { refused: 'too_short' };
    }

    const target = pointAt(fixed, towards, length);
    const cornerId = wall[movingEnd];
    const across = wallsAt(plan, cornerId).filter(
        (other) => Math.abs(cross(towards, other.towards)) >= PARALLEL,
    );
    const places = areOneLine(across.map((other) => other.towards))
        ? slide(
              plan,
              across[0].wall.id,
              dot(
                  subtract(target, moving),
                  sideways(segmentOf(plan, across[0].wall.id)!),
              ),
          )
        : new Map<string, Point>();

    return moveCorners(plan, places.set(cornerId, target), newId);
}

/**
 * Give walls another thickness or height. A wall stays as high as its doors
 * and windows, because lowering it would silently take them away.
 */
export function setWallSize(
    plan: Plan,
    wallIds: ReadonlySet<string>,
    size: Partial<Pick<Wall, 'thickness' | 'height'>>,
): WallEdit {
    const { wallThickness, wallHeight } = limits;

    if (size.thickness !== undefined && !fits(size.thickness, wallThickness)) {
        return { refused: 'thickness' };
    }

    if (size.height !== undefined && !fits(size.height, wallHeight)) {
        return { refused: 'height' };
    }

    const changed = plan.walls
        .map((wall) => ({ wall, next: { ...wall, ...size } }))
        .filter(
            ({ wall, next }) =>
                wallIds.has(wall.id) &&
                (wall.thickness !== next.thickness ||
                    wall.height !== next.height),
        );

    if (changed.length === 0) {
        return { plan };
    }

    const byId = new Map(changed.map(({ next }) => [next.id, next]));

    if (
        plan.openings.some(({ wallId, sill, height }) => {
            const wall = byId.get(wallId);

            return wall && sill + height > wall.height;
        })
    ) {
        return { refused: 'below_opening' };
    }

    const result = {
        ...plan,
        walls: plan.walls.map((wall) => byId.get(wall.id) ?? wall),
    };

    return {
        plan: changed.reduce(
            (current, { wall }) =>
                reportWallChange(plan, current, {
                    type: 'changed',
                    wallId: wall.id,
                }),
            result,
        ),
    };
}

/** Remove walls and tidy the corners they leave behind. */
export function removeWalls(plan: Plan, wallIds: ReadonlySet<string>): Plan {
    const removed = plan.walls.filter(({ id }) => wallIds.has(id));

    if (removed.length === 0) {
        return plan;
    }

    const without = removed.reduce(
        (current, wall) =>
            reportWallChange(plan, current, {
                type: 'removed',
                wallId: wall.id,
            }),
        { ...plan, walls: plan.walls.filter(({ id }) => !wallIds.has(id)) },
    );

    return roomsFollowWalls(
        plan,
        [...new Set(removed.flatMap(({ start, end }) => [start, end]))].reduce(
            tidyCorner,
            without,
        ),
    );
}

/**
 * Remove a corner without walls. A corner between exactly two walls in a
 * straight line goes too, and the two become one. Walls of a different
 * thickness or height stay two, or one of them would change its size.
 */
function tidyCorner(plan: Plan, cornerId: string): Plan {
    const meeting = wallsAt(plan, cornerId);
    const vertices = plan.vertices.filter(({ id }) => id !== cornerId);

    if (meeting.length === 0) {
        return { ...plan, vertices };
    }

    if (meeting.length !== 2) {
        return plan;
    }

    const [kept, other] = meeting;
    const corner = cornersById(plan).get(cornerId)!;

    if (
        kept.wall.thickness !== other.wall.thickness ||
        kept.wall.height !== other.wall.height ||
        !isStraight(kept.far, corner, other.far)
    ) {
        return plan;
    }

    const merged = {
        ...plan,
        vertices,
        walls: plan.walls
            .filter((wall) => wall !== other.wall)
            .map((wall) =>
                wall === kept.wall
                    ? withCorner(wall, cornerId, other.far.id)
                    : wall,
            ),
    };

    return reportWallChange(plan, merged, {
        type: 'merged',
        wallId: kept.wall.id,
        otherId: other.wall.id,
    });
}

/** Where the corners of a wall and its straight run go when it moves. */
function slide(plan: Plan, wallId: string, offset: number): Map<string, Point> {
    const segment = segmentOf(plan, wallId);
    const places = new Map<string, Point>();

    if (!segment) {
        return places;
    }

    const normal = sideways(segment);
    const run = straightRun(plan, wallId);
    const corners = cornersById(plan);

    for (const id of run.corners) {
        const others = wallsAt(plan, id)
            .filter(({ wall }) => !run.walls.has(wall.id))
            .map(({ towards }) => towards);
        const lean = areOneLine(others) ? dot(others[0], normal) : 0;
        const by =
            Math.abs(lean) >= MIN_LEAN
                ? scale(others[0], offset / lean)
                : scale(normal, offset);

        places.set(id, add(corners.get(id)!, roundPoint(by)));
    }

    return places;
}

/** The wall with all walls that go straight on from its ends. */
export function straightRun(
    plan: Plan,
    wallId: string,
): { walls: Set<string>; corners: Set<string> } {
    const walls = new Set<string>();
    const corners = new Set<string>();
    const byId = cornersById(plan);

    const follow = (wall: Wall, from: Vertex, at: Vertex) => {
        walls.add(wall.id);
        corners.add(at.id);

        const next = wallsAt(plan, at.id).find(
            (other) =>
                !walls.has(other.wall.id) && isStraight(from, at, other.far),
        );

        if (next) {
            follow(next.wall, at, next.far);
        }
    };

    const wall = plan.walls.find(({ id }) => id === wallId);
    const start = wall && byId.get(wall.start);
    const end = wall && byId.get(wall.end);

    if (start && end) {
        follow(wall, start, end);
        follow(wall, end, start);
    }

    return { walls, corners };
}

/** The moved corner takes the place of a corner that is already there. */
function joinCorners(plan: Plan, cornerId: string): Plan {
    const corner = plan.vertices.find(({ id }) => id === cornerId);
    const there =
        corner &&
        plan.vertices.find(
            (vertex) =>
                vertex !== corner && distance(vertex, corner) <= SAME_PLACE,
        );

    if (!there) {
        return plan;
    }

    const joined = {
        ...plan,
        vertices: plan.vertices
            .filter((vertex) => vertex !== there)
            .map((vertex) =>
                vertex === corner ? { ...there, id: cornerId } : vertex,
            ),
        walls: plan.walls.map((wall) => withCorner(wall, there.id, cornerId)),
    };

    if (there.x === corner.x && there.y === corner.y) {
        return joined;
    }

    // Taking the other place moves the ends of its walls by a millimetre.
    return plan.walls
        .filter(({ start, end }) => start === cornerId || end === cornerId)
        .reduce(
            (result, { id }) =>
                reportWallChange(plan, result, { type: 'changed', wallId: id }),
            joined,
        );
}

/**
 * Join the walls at the moved corners to what they meet. Rounding the corner of
 * a split shifts a slanted wall a little, which can bring it to another corner.
 * So this goes on until nothing new meets, or until a piece is too short, which
 * is refused anyway.
 */
function joinWalls(plan: Plan, moved: ReadonlySet<string>, newId: NewId): Plan {
    const joined = dropDoubles(splitWhereWallsMeet(plan, moved, newId));
    const before = new Set(plan.walls);
    const changed = joined.walls.filter((wall) => !before.has(wall));

    return changed.length === 0 ||
        hasShortWall(joined, (wall) => !before.has(wall)) ||
        joined.walls.length > limits.walls
        ? joined
        : joinWalls(
              joined,
              new Set(changed.flatMap(({ start, end }) => [start, end])),
              newId,
          );
}

/**
 * Split walls at every corner that lies on them and wherever they cross. Only
 * the walls at the moved corners can meet something new.
 */
function splitWhereWallsMeet(
    plan: Plan,
    moved: ReadonlySet<string>,
    newId: NewId,
): Plan {
    const segments = wallSegments(plan);
    const isMoved = ({ start, end }: Wall) =>
        moved.has(start) || moved.has(end);
    const fresh: Vertex[] = [];

    for (const line of segments.filter(({ wall }) => isMoved(wall))) {
        for (const { segment } of segments) {
            const crossing = segmentCrossing(line.segment, segment);

            if (
                crossing &&
                ![...plan.vertices, ...fresh].some(
                    (vertex) => distance(vertex, crossing) <= SAME_PLACE,
                )
            ) {
                fresh.push({ id: newId(), ...roundPoint(crossing) });
            }
        }
    }

    const vertices = [...plan.vertices, ...fresh];
    const movedOrFresh = [
        ...plan.vertices.filter(({ id }) => moved.has(id)),
        ...fresh,
    ];
    let result: Plan = { ...plan, vertices };

    for (const { wall, segment } of segments) {
        const along = subtract(segment.end, segment.start);
        const stops = (isMoved(wall) ? vertices : movedOrFresh)
            .filter(
                (vertex) =>
                    vertex.id !== wall.start &&
                    vertex.id !== wall.end &&
                    distanceToSegment(vertex, segment) <= SAME_PLACE,
            )
            .map(({ id, x, y }) => ({
                id,
                position: dot(subtract({ x, y }, segment.start), along),
            }))
            .sort((a, b) => a.position - b.position);
        let rest = wall.id;

        for (const stop of stops) {
            const id = newId();

            result = splitWall(result, rest, stop.id, () => id);
            rest = id;
        }
    }

    return result;
}

/** Of several walls between the same two corners, keep the first. */
function dropDoubles(plan: Plan): Plan {
    const kept = new Map<string, Wall>();
    let result = plan;

    for (const wall of plan.walls) {
        const key = [wall.start, wall.end].sort().join();
        const first = kept.get(key);

        if (first) {
            result = reportWallChange(
                result,
                {
                    ...result,
                    walls: result.walls.filter(({ id }) => id !== wall.id),
                },
                { type: 'merged', wallId: first.id, otherId: wall.id },
            );
        } else {
            kept.set(key, wall);
        }
    }

    return result;
}

type MeetingWall = {
    wall: Wall;
    /** The corner at its other end. */
    far: Vertex;
    /** The direction away from the corner. */
    towards: Point;
};

export function wallsAt(plan: Plan, cornerId: string): MeetingWall[] {
    const corners = cornersById(plan);
    const corner = corners.get(cornerId);

    return plan.walls.flatMap((wall) => {
        if (wall.start !== cornerId && wall.end !== cornerId) {
            return [];
        }

        const far = corners.get(
            wall.start === cornerId ? wall.end : wall.start,
        );
        const towards = corner && far && direction(corner, far);

        return towards ? [{ wall, far, towards }] : [];
    });
}

function withCorner(wall: Wall, from: string, to: string): Wall {
    return wall.start !== from && wall.end !== from
        ? wall
        : {
              ...wall,
              start: wall.start === from ? to : wall.start,
              end: wall.end === from ? to : wall.end,
          };
}

/** Whether `b` lies on the straight line between `a` and `c`. */
function isStraight(a: Point, b: Point, c: Point): boolean {
    return distanceToSegment(b, { start: a, end: c }) <= SAME_PLACE;
}

/** Whether there is a direction and all of them share its line. */
function areOneLine(directions: Point[]): boolean {
    return (
        directions.length > 0 &&
        directions.every(
            (towards) => Math.abs(cross(directions[0], towards)) < PARALLEL,
        )
    );
}

function hasShortWall(plan: Plan, among: (wall: Wall) => boolean): boolean {
    return wallSegments(plan).some(
        ({ wall, segment }) =>
            among(wall) &&
            distance(segment.start, segment.end) < MIN_WALL_LENGTH,
    );
}

function fits(value: number, { min, max }: { min: number; max: number }) {
    return value >= min && value <= max;
}
