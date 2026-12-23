/** Synthetic plans for the tests of the editor. */
export const SIZE = { thickness: 100, height: 2500 };

export const EMPTY = { schema: 1, vertices: [], walls: [], openings: [] };

/** Corners as `[x, y]`, walls as the positions of their corners. */
export function planOf(corners, walls, size = SIZE) {
    return {
        ...EMPTY,
        vertices: corners.map(([x, y], index) => ({ id: `v${index}`, x, y })),
        walls: walls.map(([start, end], index) => ({
            id: `w${index}`,
            start: `v${start}`,
            end: `v${end}`,
            ...size,
        })),
    };
}

/** 4.20 m by 3.50 m. */
export const ROOM = planOf(
    [
        [0, 0],
        [4200, 0],
        [4200, 3500],
        [0, 3500],
    ],
    [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
    ],
);

/** Every wall as the coordinates of its two ends. */
export function wallsOf(plan) {
    const corners = new Map(plan.vertices.map((v) => [v.id, [v.x, v.y]]));

    return plan.walls.map((wall) => [
        ...corners.get(wall.start),
        ...corners.get(wall.end),
    ]);
}

/** Fail when a stored document is changed in place. */
export function freeze(value) {
    Object.values(value).forEach(
        (part) => typeof part === 'object' && part !== null && freeze(part),
    );

    return Object.freeze(value);
}
