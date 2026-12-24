import floorMaterials from './floorMaterials.json' with { type: 'json' };
import { encloses } from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { FloorRotation, Plan, RoomDetails, Wall } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomsOf } from './rooms.ts';
import type { NewId } from './walls.ts';
import { randomId } from './walls.ts';
import type { WallSide } from './wallSegments.ts';

/** What the user has chosen for the walls and the floor of a room. */
export type RoomPaint = Pick<
    RoomDetails,
    'wallColour' | 'floorMaterial' | 'floorColour' | 'floorRotation'
>;

/** A floor with a texture. The server reads the same file. */
export type FloorMaterial = {
    id: string;
    /** What it looks like from far away. */
    colour: string;
    /** The size of the real floor on the texture, in millimetres. */
    width: number;
    depth: number;
};

/** How a floor looks, with the defaults filled in. */
export type FloorLook = {
    /** `plain`, or an id of `FLOOR_MATERIALS`. */
    material: string;
    /** The colour of a plain floor, or the average one of a texture. */
    colour: string;
    rotation: FloorRotation;
};

/** The floor that has one colour and no texture. */
export const PLAIN = 'plain';

export const FLOOR_MATERIALS: readonly FloorMaterial[] = floorMaterials;

/** Walls, a room and a floor that nobody has painted. */
export const DEFAULT_WALL_COLOUR = '#f1efea';
export const DEFAULT_FLOOR_COLOUR = '#cbb89c';

/** Colours to start from. Each has its name in `lang/en.json`. */
export const WALL_COLOURS = [
    { id: 'warm_white', colour: '#f1efea' },
    { id: 'white', colour: '#ffffff' },
    { id: 'sand', colour: '#e3d5bd' },
    { id: 'yellow', colour: '#ecd79a' },
    { id: 'terracotta', colour: '#c98a6b' },
    { id: 'rose', colour: '#e0bdb8' },
    { id: 'sage', colour: '#b4c2a9' },
    { id: 'green', colour: '#5f7a68' },
    { id: 'light_blue', colour: '#bcd0de' },
    { id: 'blue', colour: '#4f7396' },
    { id: 'grey', colour: '#c3c5c7' },
    { id: 'charcoal', colour: '#4a4d50' },
] as const;

const PAINT_KEYS = [
    'wallColour',
    'floorMaterial',
    'floorColour',
    'floorRotation',
] as const;

/** Only the paint of an entry, without what has not been chosen. */
export function paintOf(details: RoomPaint | undefined): RoomPaint {
    return Object.fromEntries(
        PAINT_KEYS.flatMap((key) =>
            details?.[key] === undefined ? [] : [[key, details[key]]],
        ),
    );
}

export function hasPaint(details: RoomPaint | undefined): boolean {
    return PAINT_KEYS.some((key) => details?.[key] !== undefined);
}

export function wallColourOf(room: Room | undefined): string {
    return room?.details?.wallColour ?? DEFAULT_WALL_COLOUR;
}

export function floorLook(room: Room | undefined): FloorLook {
    const details = room?.details;
    const texture = FLOOR_MATERIALS.find(
        ({ id }) => id === details?.floorMaterial,
    );

    return texture
        ? {
              material: texture.id,
              colour: texture.colour,
              rotation: details?.floorRotation ?? 0,
          }
        : {
              material: PLAIN,
              colour: details?.floorColour ?? DEFAULT_FLOOR_COLOUR,
              rotation: 0,
          };
}

/** The next direction of a floor, a quarter turn clockwise. */
export function turnedFloor(rotation: FloorRotation): FloorRotation {
    return ((rotation + 90) % 360) as FloorRotation;
}

/**
 * Paint a room. What was kept from other rooms that are now part of this one
 * gets the same paint, so that they look alike when they are divided again.
 */
export function setRoomPaint(
    plan: Plan,
    room: Room,
    paint: RoomPaint,
    newId: NewId = randomId,
): Plan {
    const change = paintOf(paint);
    const entries = plan.rooms ?? [];
    const isOwn = (entry: RoomDetails) => encloses(room.lines, entry);
    const isSame = (entry: RoomDetails) =>
        PAINT_KEYS.every(
            (key) => change[key] === undefined || change[key] === entry[key],
        );

    if (!room.details) {
        return {
            ...plan,
            rooms: [
                { id: newId(), ...room.label, ...change },
                ...entries,
            ].slice(0, limits.rooms),
        };
    }

    return entries.every((entry) => !isOwn(entry) || isSame(entry))
        ? plan
        : {
              ...plan,
              rooms: entries.map((entry) =>
                  isOwn(entry) ? { ...entry, ...change } : entry,
              ),
          };
}

/** One face of a wall. */
export type WallFace = { wallId: string; side: WallSide };

export function ownColour(
    wall: Wall | undefined,
    side: WallSide,
): string | undefined {
    return side === 'left' ? wall?.leftColour : wall?.rightColour;
}

/** The same wall with other colours of its own. Nothing takes one away. */
export function withOwnColours(
    { leftColour: _left, rightColour: _right, ...wall }: Wall,
    { left, right }: Partial<Record<WallSide, string>>,
): Wall {
    return {
        ...wall,
        ...(left && { leftColour: left }),
        ...(right && { rightColour: right }),
    };
}

/** Give one face its own colour. Without one it gets that of its room again. */
export function setFaceColour(
    plan: Plan,
    { wallId, side }: WallFace,
    colour: string | undefined,
): Plan {
    const wall = plan.walls.find(({ id }) => id === wallId);

    if (!wall || ownColour(wall, side) === colour) {
        return plan;
    }

    const painted = withOwnColours(wall, {
        left: wall.leftColour,
        right: wall.rightColour,
        [side]: colour,
    });

    return {
        ...plan,
        walls: plan.walls.map((one) => (one === wall ? painted : one)),
    };
}

/** The colour of both faces of every wall, by wall id. */
export function faceColours(
    plan: Plan,
    outsideColour: string,
): Map<string, Record<WallSide, string>> {
    const colours = new Map(
        plan.walls.map((wall) => [
            wall.id,
            {
                left: wall.leftColour ?? outsideColour,
                right: wall.rightColour ?? outsideColour,
            },
        ]),
    );
    const walls = new Map(plan.walls.map((wall) => [wall.id, wall]));

    for (const room of roomsOf(plan)) {
        for (const { wallId, side } of room.walls) {
            colours.get(wallId)![side] =
                ownColour(walls.get(wallId), side) ?? wallColourOf(room);
        }
    }

    return colours;
}
