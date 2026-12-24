import type { StoredPlanImage } from './planImage.ts';

/**
 * The plan of a home: one JSON document that is saved as a whole. The server
 * checks it in `app/Homes/PlanDocument.php`. Change both together. Limits for
 * both sides are in `limits.json`.
 *
 * Ids are UUIDs made in the browser. Lengths and coordinates are whole
 * millimetres. `x` grows to the right and `y` grows downwards.
 */
export type Plan = {
    schema: 1;
    vertices: Vertex[];
    walls: Wall[];
    openings: Opening[];
    /** Missing in plans from before rooms had names. */
    rooms?: RoomDetails[];
    /** Missing until the user changes the sun. */
    sun?: SunSettings;
    /** Missing until the user measures something, and never empty. */
    measurements?: Measurement[];
};

/** A corner. Walls that meet here refer to the same vertex. */
export type Vertex = {
    id: string;
    x: number;
    y: number;
};

export type Wall = {
    id: string;
    /** Vertex id. */
    start: string;
    /** Vertex id, never the same as `start`. */
    end: string;
    thickness: number;
    height: number;
    /** Of its left face alone, such as `#dfe6e0`. Else the room decides. */
    leftColour?: string;
    /** Of its right face alone. */
    rightColour?: string;
};

/** A door or a window on a wall. */
export type Opening = DoorOpening | WindowOpening;

export type DoorOpening = OnWall & {
    type: 'door';
    /** `left` is the end of the door nearest to the start of the wall. */
    hinge: 'left' | 'right';
    /**
     * The side of the wall to which the door opens, for someone who walks from
     * the start of the wall to its end.
     */
    swing: 'left' | 'right';
};

export type WindowOpening = OnWall & { type: 'window' };

/**
 * An opening stays within the length and the height of its wall and does not
 * overlap another one. The rules are in `openings.ts` and on the server.
 */
type OnWall = {
    id: string;
    wallId: string;
    /** From the start of the wall to the centre of the opening. */
    offset: number;
    width: number;
    height: number;
    /** From the floor to the bottom of the opening. Always 0 for a door. */
    sill: number;
};

/**
 * What the user has said about a room. Rooms themselves are worked out from the
 * walls in `rooms.ts` and are not stored. A room takes the first entry whose
 * point lies inside it. `followRooms.ts` keeps the points in their rooms, and
 * `paint.ts` has the defaults for how a room looks.
 */
export type RoomDetails = {
    id: string;
    x: number;
    y: number;
    name?: string;
    /** Of every wall face that looks into the room, such as `#dfe6e0`. */
    wallColour?: string;
    /** An id of `floorMaterials.json`, or `plain`. */
    floorMaterial?: string;
    /** Of the floor while it is `plain`. */
    floorColour?: string;
    /** Clockwise, in degrees. */
    floorRotation?: FloorRotation;
};

export type FloorRotation = 0 | 90 | 180 | 270;

/**
 * A distance the user has measured, as two different points. They are fixed: a
 * measurement does not follow the wall or item it was measured on. The rules
 * are in `measurements.ts`.
 */
export type Measurement = {
    id: string;
    start: { x: number; y: number };
    end: { x: number; y: number };
};

/**
 * What the user has set about the sun. `sun.ts` has the defaults for the rest
 * and works out where the sun stands. `latitude` and `longitude` come together.
 */
export type SunSettings = {
    /**
     * The direction of north on the plan, clockwise from the top, in whole
     * degrees from 0 to 359.
     */
    northDeg?: number;
    /** In degrees, positive to the north. */
    latitude?: number;
    /** In degrees, positive to the east. */
    longitude?: number;
    /** Such as `2026-06-21`. */
    date?: string;
    /** Since midnight, by the clock at that place. */
    timeMinutes?: number;
};

/**
 * The settings of a home, with the defaults filled in. The server checks them in
 * `app/Homes/SettingsDocument.php`. Change both together.
 */
export type HomeSettings = {
    /** Thickness of a new wall. */
    wallThickness: number;
    /** Height of a new wall. */
    wallHeight: number;
    /** A person needs a gap at least this wide to walk through. */
    walkwayWidth: number;
    /** Of every wall face that looks into no room, such as `#dfe6e0`. */
    outsideColour: string;
    /** Of all ceilings. */
    ceilingColour: string;
};

/** A home as the server sends it to the editor. */
export type Home = {
    id: number;
    name: string;
    plan: Plan;
    planVersion: number;
    settings: HomeSettings;
    settingsVersion: number;
    planImage: StoredPlanImage | null;
};
