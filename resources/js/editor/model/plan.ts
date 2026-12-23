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
    /** Doors and windows. The server accepts only an empty list for now. */
    openings: never[];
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
};

export type HomeSettings = {
    /** Thickness of a new wall. */
    wallThickness: number;
    /** Height of a new wall. */
    wallHeight: number;
};

/** A home as the server sends it to the editor. */
export type Home = {
    id: number;
    name: string;
    plan: Plan;
    planVersion: number;
    settings: HomeSettings;
};
