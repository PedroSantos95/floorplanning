/** Synthetic plans for the tests of the editor. */
export const SIZE = { thickness: 100, height: 2500 };

export const EMPTY = { schema: 1, vertices: [], walls: [], openings: [] };

/** The settings of a home that the 3D view draws. */
export const COLOURS = { outsideColour: '#aa0000', ceilingColour: '#f7f6f3' };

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

/** Openings with the ids o0, o1 and so on, by default windows on w0. */
export function withOpenings(plan, ...openings) {
    return {
        ...plan,
        openings: openings.map((opening, index) => ({
            id: `o${index}`,
            wallId: 'w0',
            ...(opening.type === 'door'
                ? {
                      width: 800,
                      height: 2000,
                      sill: 0,
                      hinge: 'left',
                      swing: 'right',
                  }
                : { type: 'window', width: 1200, height: 1200, sill: 900 }),
            ...opening,
        })),
    };
}

/** Every opening as its wall and offset. */
export function placesOf(plan) {
    return plan.openings.map(({ wallId, offset }) => [wallId, offset]);
}

/** The rules of `app/Homes/PlanDocument.php`, written on their own. */
export function openingProblems(plan) {
    const corners = new Map(plan.vertices.map((v) => [v.id, v]));
    const walls = new Map(plan.walls.map((w) => [w.id, w]));

    return plan.openings.flatMap((one, index) => {
        const wall = walls.get(one.wallId);

        if (!wall) {
            return ['wall'];
        }

        const [a, b] = [corners.get(wall.start), corners.get(wall.end)];
        const doubled = 4 * ((b.x - a.x) ** 2 + (b.y - a.y) ** 2);

        return [
            Number.isInteger(one.offset) || 'whole',
            2 * one.offset >= one.width || 'start',
            (2 * one.offset + one.width) ** 2 <= doubled || 'end',
            one.sill + one.height <= wall.height || 'height',
            plan.openings
                .slice(0, index)
                .every(
                    (other) =>
                        other.wallId !== one.wallId ||
                        2 * Math.abs(other.offset - one.offset) >=
                            other.width + one.width,
                ) || 'overlap',
        ].filter((problem) => problem !== true);
    });
}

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

/** A box of 60 cm at the origin, facing down. */
export function itemOf(change = {}) {
    return {
        id: 'i0',
        libraryModelId: 'box',
        x: 0,
        y: 0,
        rotation: 0,
        width: 600,
        depth: 600,
        height: 600,
        elevation: 0,
        mount: 'floor',
        ...change,
    };
}
