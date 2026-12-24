import type { Point, Segment } from './geometry.ts';
import { closedLine, distance, encloses, signedArea } from './geometry.ts';
import { labelSpot } from './labelSpot.ts';
import { doorSwing } from './openings.ts';
import { hasPaint, paintOf } from './paint.ts';
import type { Plan, RoomDetails, Vertex, Wall } from './plan.ts';
import { wallFaces } from './wallOutlines.ts';
import type { WallSide } from './wallSegments.ts';
import { wallSegments } from './wallSegments.ts';

/** A space that is closed by walls. It is worked out and never stored. */
export type Room = {
    /**
     * The floor, along the inside faces of the walls. It runs clockwise on the
     * screen and is not rounded. A wall that ends in the room is left out of
     * it.
     */
    outline: Point[];
    /** Closed rooms and loose walls inside it. They run counterclockwise. */
    holes: Point[][];
    /** The area of the floor without the holes, in square millimetres. */
    area: number;
    /** The sides of walls that face the room. */
    walls: { wallId: string; side: WallSide }[];
    /** The centre lines of those walls. */
    lines: Segment[];
    /** Where its label goes, clear of walls and doors, in whole millimetres. */
    label: Point;
    /** What the user has said about it. */
    details?: RoomDetails;
};

/** What the walls alone say about a room. */
type Shape = Omit<Room, 'details'> & {
    centreLines: { segment: Segment; half: number }[];
};

/** One side of a wall, walked with the wall on the left. */
type Side = {
    wall: Wall;
    side: WallSide;
    from: string;
    to: string;
    segment: Segment;
};

const shapesByWalls = new WeakMap<
    readonly Wall[],
    { vertices: readonly Vertex[]; shapes: Shape[] }
>();
const roomsByPlan = new WeakMap<Plan, Room[]>();

/**
 * Every room of the plan. The same plan gives the same list, and the walls are
 * walked again only when they have changed.
 */
export function roomsOf(plan: Plan): Room[] {
    const known = roomsByPlan.get(plan);

    if (known) {
        return known;
    }

    const doors = plan.openings.flatMap((opening) => {
        const swing =
            opening.type === 'door' ? doorSwing(plan, opening) : undefined;

        return swing ? [{ lines: closedLine(swing.area), arc: swing.arc }] : [];
    });

    const rooms = shapesOf(plan).map(({ centreLines, ...shape }): Room => {
        const inside = doors.filter(({ arc }) =>
            encloses(shape.lines, arc[Math.floor(arc.length / 2)]),
        );
        const clear =
            inside.length > 0
                ? labelSpot(
                      centreLines,
                      inside.map(({ lines }) => lines),
                  )
                : undefined;

        return {
            ...shape,
            // In a small room the door may leave no place for it.
            label: clear && clear.space > 0 ? clear.point : shape.label,
            details: detailsOf(
                (plan.rooms ?? []).filter((entry) =>
                    encloses(shape.lines, entry),
                ),
            ),
        };
    });

    roomsByPlan.set(plan, rooms);

    return rooms;
}

/**
 * What is known about a room, from the entries that lie in it. After rooms are
 * joined there are several, those of the largest first. One that has no name
 * leaves the name to the next one, and so it is with the paint.
 */
function detailsOf(entries: RoomDetails[]): RoomDetails | undefined {
    const [first] = entries;
    const named = entries.find(({ name }) => name !== undefined) ?? first;
    const painted = entries.find(hasPaint) ?? first;

    return named === first && painted === first
        ? first
        : { ...first, name: named.name, ...paintOf(painted) };
}

/** The room at a point. Walls count half to the room on each side. */
export function roomAt(plan: Plan, point: Point): Room | undefined {
    return roomsOf(plan).find(({ lines }) => encloses(lines, point));
}

/** The floor of all rooms together, in square millimetres. */
export function totalArea(plan: Plan): number {
    return roomsOf(plan).reduce((sum, { area }) => sum + area, 0);
}

/** How far the floor goes on from a point, to both sides and up and down. */
export function spaceAround(
    { outline, holes }: Room,
    { x, y }: Point,
): { x: number; y: number } {
    const space = { x: Infinity, y: Infinity };

    for (const { start, end } of [outline, ...holes].flatMap(closedLine)) {
        if (start.y > y !== end.y > y) {
            const share = (y - start.y) / (end.y - start.y);
            const at = start.x + share * (end.x - start.x);

            space.x = Math.min(space.x, Math.abs(at - x));
        }

        if (start.x > x !== end.x > x) {
            const share = (x - start.x) / (end.x - start.x);
            const at = start.y + share * (end.y - start.y);

            space.y = Math.min(space.y, Math.abs(at - y));
        }
    }

    return space;
}

function shapesOf(plan: Plan): Shape[] {
    const known = shapesByWalls.get(plan.walls);

    if (known?.vertices === plan.vertices) {
        return known.shapes;
    }

    const shapes = findShapes(plan);

    shapesByWalls.set(plan.walls, { vertices: plan.vertices, shapes });

    return shapes;
}

/**
 * Walking along the walls with the room always on the right gives one closed
 * walk around the inside of every room, and one around the outside of every
 * group of connected walls. The outside ones run the other way round. They are
 * holes in the room around the group, if there is one.
 *
 * Every side of a wall is walked exactly once, so this also ends for a stored
 * plan with walls that cross without a corner. Its rooms can be wrong.
 */
function findShapes(plan: Plan): Shape[] {
    const faces = wallFaces(plan);
    const walks = walkWalls(plan).map(({ sides, group }) => ({
        sides,
        group,
        lines: sides.map(({ segment }) => segment),
        area: signedArea(sides.map(({ segment }) => segment.start)),
        holes: [] as Side[][],
    }));
    const inner = walks
        .filter(({ area }) => area > 0)
        .sort((a, b) => a.area - b.area);

    for (const { sides, group, area, lines } of walks) {
        if (area <= 0) {
            inner
                .find(
                    (room) =>
                        room.group !== group &&
                        room.area > -area &&
                        encloses(room.lines, lines[0].start),
                )
                ?.holes.push(sides);
        }
    }

    const floorLine = (sides: Side[]) =>
        withoutRepeats(
            sides.flatMap(({ wall, side }) => faces.get(wall.id)![side]),
        );

    return walks.flatMap(({ sides, area: grossArea, holes }): Shape[] => {
        if (grossArea <= 0) {
            return [];
        }

        const all = [sides, ...holes].flat();
        const outline = floorLine(sides);
        const holeLines = holes.map(floorLine);
        const area = [outline, ...holeLines].reduce(
            (sum, points) => sum + signedArea(points),
            0,
        );
        const centreLines = all.map(({ wall, segment }) => ({
            segment,
            half: wall.thickness / 2,
        }));
        const { point, space } = labelSpot(centreLines);

        // Between thick walls close together there is no floor left.
        return area > 0 && space > 0
            ? [
                  {
                      outline,
                      holes: holeLines,
                      area,
                      walls: all.map(({ wall, side }) => ({
                          wallId: wall.id,
                          side,
                      })),
                      lines: all.map(({ segment }) => segment),
                      label: point,
                      centreLines,
                  },
              ]
            : [];
    });
}

/** The closed walks, each with the group of connected walls it belongs to. */
function walkWalls(plan: Plan): { sides: Side[]; group: number }[] {
    const pairs = wallSegments(plan)
        .filter(({ segment: { start, end } }) => distance(start, end) > 0)
        .map(({ wall, segment: { start, end } }): [Side, Side] => [
            {
                wall,
                side: 'right',
                from: wall.start,
                to: wall.end,
                segment: { start, end },
            },
            {
                wall,
                side: 'left',
                from: wall.end,
                to: wall.start,
                segment: { start: end, end: start },
            },
        ]);
    const back = new Map(
        pairs.flatMap(([there, again]) => [
            [there, again],
            [again, there],
        ]),
    );
    const leaving = Map.groupBy(back.keys(), ({ from }) => from);
    const next = new Map<Side, Side>();

    for (const sides of leaving.values()) {
        const clockwise = sides.toSorted((a, b) => angle(a) - angle(b));

        // Someone who arrives takes the first wall on the right.
        clockwise.forEach((side, index) =>
            next.set(back.get(side)!, clockwise.at(index - 1)!),
        );
    }

    const groups = groupCorners(leaving);
    const walked = new Set<Side>();

    return [...next.keys()].flatMap((first) => {
        const sides: Side[] = [];

        for (let side = first; !walked.has(side); side = next.get(side)!) {
            walked.add(side);
            sides.push(side);
        }

        return sides.length > 0
            ? [{ sides, group: groups.get(first.from)! }]
            : [];
    });
}

/** Give all corners that are connected by walls the same number. */
function groupCorners(leaving: Map<string, Side[]>): Map<string, number> {
    const groups = new Map<string, number>();

    for (const first of leaving.keys()) {
        if (groups.has(first)) {
            continue;
        }

        const reached = new Set([first]);

        // A set also visits what is added while it is being read.
        for (const corner of reached) {
            groups.set(corner, groups.get(first) ?? groups.size);
            leaving.get(corner)!.forEach(({ to }) => reached.add(to));
        }
    }

    return groups;
}

function angle({ segment: { start, end } }: Side): number {
    return Math.atan2(end.y - start.y, end.x - start.x);
}

function withoutRepeats(points: Point[]): Point[] {
    return points.filter(
        (point, index) => distance(point, points.at(index - 1)!) > 1e-6,
    );
}
