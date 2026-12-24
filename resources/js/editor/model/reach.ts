import type { FloorGrid, Mask } from './floorGrid.ts';
import {
    centreOfCell,
    emptyMask,
    fillAround,
    fillInside,
    flood,
    gridOver,
    grown,
    outlinesOf,
    partsOf,
} from './floorGrid.ts';
import { isFlat } from './footprint.ts';
import type { Bounds, Point } from './geometry.ts';
import {
    add,
    boundsOf,
    direction,
    dot,
    middle,
    scale,
    subtract,
} from './geometry.ts';
import type { Item } from './items.ts';
import type { OutlinedModels } from './outline.ts';
import { outlineOf } from './outline.ts';
import { openingOutline, openingSegment } from './openings.ts';
import type { DoorOpening, Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomsOf } from './rooms.ts';
import type { LayeredModels } from './snapItem.ts';
import { isBeside } from './snapItem.ts';
import { wallParts } from './wallParts.ts';
import type { WallSide } from './wallSegments.ts';
import { sideways } from './wallSegments.ts';

/*
 * Which floor of a room a person can reach from its doors.
 *
 * The person is a circle as wide as the walkway. Small cells lie over the room,
 * and the circle can stand on a cell when nothing is nearer to its middle than
 * half the walkway. From the doors it walks from cell to cell, and everything
 * the circle covers on the way is reached.
 *
 * The distances are exact and only the places are limited to the cells. Half a
 * cell of slack makes up for that. A gap as wide as the walkway is therefore
 * never reported, whatever its angle and place, and one that is about 3 cm
 * narrower always is.
 */

/** The side of a cell, in millimetres. Very large rooms get larger ones. */
export const CELL = 25;

/** This is a room of 250 square metres. */
const MOST_CELLS = 400_000;

/**
 * Floor that cannot be reached is only a warning from about this size, in
 * square millimetres. The same counts for a room that cannot be entered.
 */
export const LEAST_FLOOR = 1_000_000;

/** Keeps a gap that is exactly wide enough open, in millimetres. */
const ROUNDING = 0.01;

/** Someone walks under things that begin this high above the floor. */
const HEADROOM = 2000;

/** What the library says about the models, by id. */
export type Models = LayeredModels & OutlinedModels;

export type RoomReach = {
    room: Room;
    /** The doors that lead into it, also from outside the home. */
    doors: readonly DoorOpening[];
    /** Somewhere in the room is a place where a person can get to. */
    isEntered: boolean;
    /**
     * Free floor as closed lines, clockwise around it and counterclockwise
     * around holes. Corners too small to stand in count as reached.
     */
    reached: readonly Point[][];
    unreached: readonly Point[][];
    /** The parts of `unreached` that are large enough for a warning. */
    parts: readonly Point[][];
    /** The items near its doors, which decide whether it can be entered. */
    atDoors: readonly Item[];
};

/** What was found, with what the next check needs to look only at changes. */
export type Reach = {
    rooms: readonly RoomReach[];
    /** Everything a room was worked out from, as text. */
    byInput: ReadonlyMap<string, RoomReach>;
};

/** A doorway with the floor a person needs before and behind it. */
type Doorway = {
    door: DoorOpening;
    centre: Point;
    along: Point;
    /** Into the room. */
    inwards: Point;
    /** From the middle of the wall to its face. */
    face: number;
    /** It leads out of the room, and not from one part of it to another. */
    isEntry: boolean;
    corners: Point[];
    bounds: Bounds;
};

/** Whether someone has to walk around an item. */
export function blocksWalking(item: Item, models: Models): boolean {
    return isBeside(item, models) && !isFlat(item) && item.elevation < HEADROOM;
}

/**
 * Look at every room. Give the result of the last check, and a room is worked
 * out again only when its walls, its doors, the items in it or the walkway have
 * changed.
 */
export function findReach(
    {
        plan,
        items,
        walkwayWidth,
    }: { plan: Plan; items: readonly Item[]; walkwayWidth: number },
    models: Models,
    before?: Reach,
): Reach {
    const byInput = new Map<string, RoomReach>();
    const blocking = items
        .filter((item) => blocksWalking(item, models))
        .map((item) => {
            const footprint = outlineOf(item, models);

            return { item, footprint, bounds: boundsOf(footprint)! };
        });
    const rooms = roomsOf(plan).map((room) => {
        const doorways = doorwaysOf(plan, room, walkwayWidth);
        const floor = boundsOf(room.outline)!;
        const near = blocking.filter(({ bounds }) =>
            [floor, ...doorways.map((doorway) => doorway.bounds)].some((area) =>
                isNear(bounds, area),
            ),
        );
        const walls = wallsAround(plan, room);
        const input = JSON.stringify([
            walkwayWidth,
            room.outline,
            room.holes,
            walls,
            doorways.map(({ door, corners, isEntry }) => [
                door.id,
                corners,
                isEntry,
            ]),
            near.map(({ footprint }) => footprint),
        ]);
        const known = before?.byInput.get(input);
        // The name of the room can have changed, and the ids of the items.
        const atDoors = near
            .filter(({ bounds }) =>
                doorways.some(
                    (doorway) =>
                        doorway.isEntry && isNear(bounds, doorway.bounds),
                ),
            )
            .map(({ item }) => item);
        const reach: RoomReach = {
            ...(known ??
                workOut(room, doorways, walkwayWidth / 2, [
                    walls,
                    near.map(({ footprint }) => footprint),
                ])),
            room,
            doors: doorways
                .filter(({ isEntry }) => isEntry)
                .map(({ door }) => door),
            atDoors,
        };

        byInput.set(input, reach);

        return reach;
    });

    return { rooms, byInput };
}

function workOut(
    room: Room,
    doorways: readonly Doorway[],
    half: number,
    [walls, footprints]: [Point[][], (readonly Point[])[]],
): Pick<RoomReach, 'isEntered' | 'reached' | 'unreached' | 'parts'> {
    const grid = gridOver(
        boundsOf([
            ...room.outline,
            ...doorways.flatMap(({ corners }) => corners),
        ])!,
        CELL,
        MOST_CELLS,
    );
    const { cell } = grid;
    const solids = [...walls, ...footprints];
    /** Where the middle of someone this wide cannot be. */
    const blockedFor = (halfWidth: number) => {
        const mask = emptyMask(grid);
        const reach = Math.max(0, halfWidth - cell / 2 - ROUNDING);

        for (const solid of solids) {
            fillAround(grid, mask, solid, reach);
        }

        return mask;
    };
    const floor = emptyMask(grid);
    const taken = emptyMask(grid);

    fillInside(grid, floor, [room.outline, ...room.holes]);
    footprints.forEach((footprint) => fillInside(grid, taken, [footprint]));

    const blocked = blockedFor(half);
    /** In the room, someone as wide as the walkway can stand here. */
    const standing = floor.map((isFloor, index) =>
        isFloor && !blocked[index] ? 1 : 0,
    );
    const open = standing.slice();
    const starts: number[] = [];
    const blockedInDoorways = new Map([[half, blocked]]);

    for (const doorway of doorways) {
        // A door may be narrower than the walkway, such as 80 cm for a
        // wheelchair that needs 90 cm to move around in the room.
        const own = Math.min(half, doorway.door.width / 2);
        const mask = blockedInDoorways.get(own) ?? blockedFor(own);

        blockedInDoorways.set(own, mask);
        passDoorway(grid, doorway, half, mask, open, starts);
    }

    const walked = flood(grid, open, starts);
    const centres = walked.map((isWalked, index) =>
        isWalked && standing[index] ? 1 : 0,
    );
    const isEntered = centres.includes(1);
    const covered = grown(grid, centres, half + cell);
    const unreached = floor.map((isFloor, index) =>
        isFloor && !taken[index] && !covered[index] ? 1 : 0,
    );
    const large = emptyMask(grid);

    for (const part of partsOf(grid, unreached)) {
        const area = part.length * cell ** 2;

        if (area >= LEAST_FLOOR) {
            part.forEach((index) => (large[index] = 1));
        } else if (area < half ** 2) {
            // Corners and slits that are not worth a mark.
            part.forEach((index) => (unreached[index] = 0));
        }
    }

    return {
        isEntered,
        reached: outlinesOf(
            grid,
            floor.map((isFloor, index) =>
                isFloor && !taken[index] && !unreached[index] ? 1 : 0,
            ),
        ),
        unreached: outlinesOf(grid, unreached),
        parts: outlinesOf(grid, large),
    };
}

/** Open the cells of a doorway, and begin on the far side of an entry. */
function passDoorway(
    grid: FloorGrid,
    { door, centre, along, inwards, face, isEntry, corners }: Doorway,
    half: number,
    blocked: Mask,
    open: Mask,
    starts: number[],
): void {
    const inside = emptyMask(grid);

    fillInside(grid, inside, [corners]);

    inside.forEach((isInside, index) => {
        if (!isInside || blocked[index]) {
            return;
        }

        const from = subtract(centreOfCell(grid, index), centre);

        if (Math.abs(dot(from, along)) <= door.width / 2) {
            open[index] = 1;

            if (isEntry && dot(from, inwards) <= -(face + half)) {
                starts.push(index);
            }
        }
    });
}

function doorwaysOf(plan: Plan, room: Room, walkwayWidth: number): Doorway[] {
    const { cell } = gridOver(boundsOf(room.outline)!, CELL, MOST_CELLS);
    const sides = Map.groupBy(room.walls, ({ wallId }) => wallId);
    const thickness = new Map(
        plan.walls.map((wall) => [wall.id, wall.thickness]),
    );

    return plan.openings.flatMap((door): Doorway[] => {
        const facing = sides.get(door.wallId);
        const segment =
            door.type === 'door' && facing && openingSegment(plan, door);
        const along = segment && direction(segment.start, segment.end);

        if (door.type !== 'door' || !segment || !along) {
            return [];
        }

        const centre = middle(segment.start, segment.end);
        const inwards = towards(sideways(segment), facing[0].side);
        const face = thickness.get(door.wallId)! / 2;
        const out = scale(along, door.width / 2);
        const deep = scale(inwards, face + walkwayWidth / 2 + 2 * cell);
        const corners = [
            add(add(centre, out), deep),
            add(subtract(centre, out), deep),
            subtract(subtract(centre, out), deep),
            subtract(add(centre, out), deep),
        ];

        return [
            {
                door,
                centre,
                along,
                inwards,
                face,
                isEntry: new Set(facing.map(({ side }) => side)).size === 1,
                corners,
                bounds: boundsOf(corners)!,
            },
        ];
    });
}

/** Towards one side of a wall, from the direction to its right. */
function towards(right: Point, side: WallSide): Point {
    return side === 'right' ? right : scale(right, -1);
}

/** What stands on the floor of the walls of a room, open where a door is. */
function wallsAround(plan: Plan, room: Room): Point[][] {
    const parts = wallParts(plan);
    const ids = new Set(room.walls.map(({ wallId }) => wallId));

    return [
        ...[...ids].flatMap((id) =>
            (parts.get(id) ?? [])
                .filter(({ bottom }) => bottom === 0)
                .map(({ footprint }) => footprint),
        ),
        // A window down to the floor leaves no wall there, but nobody walks
        // through it.
        ...plan.openings
            .filter(({ type, wallId }) => type === 'window' && ids.has(wallId))
            .map((window) => openingOutline(plan, window)),
    ];
}

/** Whether two rectangles touch or overlap. */
export function isNear(a: Bounds, b: Bounds): boolean {
    return (
        a.minX <= b.maxX &&
        b.minX <= a.maxX &&
        a.minY <= b.maxY &&
        b.minY <= a.maxY
    );
}
