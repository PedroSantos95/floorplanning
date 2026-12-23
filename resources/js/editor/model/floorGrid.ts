import type { Bounds, Point } from './geometry.ts';
import { closedLine } from './geometry.ts';

/**
 * Square cells over a part of the plan. A mask holds one number for each cell,
 * row by row, and 0 is no. A cell stands for the point in its middle.
 */
export type FloorGrid = {
    /** The top left corner, in millimetres. */
    x: number;
    y: number;
    /** The side of a cell, in millimetres. */
    cell: number;
    columns: number;
    rows: number;
};

export type Mask = Uint8Array;

/** A grid over the bounds, with cells that grow when there would be too many. */
export function gridOver(
    { minX, minY, maxX, maxY }: Bounds,
    smallestCell: number,
    mostCells: number,
): FloorGrid {
    const [width, height] = [maxX - minX, maxY - minY];
    const cell = Math.max(
        smallestCell,
        Math.sqrt((width * height) / mostCells),
        Math.max(width, height) / mostCells,
    );

    return {
        x: minX,
        y: minY,
        cell,
        columns: Math.max(1, Math.ceil(width / cell)),
        rows: Math.max(1, Math.ceil(height / cell)),
    };
}

export function emptyMask({ columns, rows }: FloorGrid): Mask {
    return new Uint8Array(columns * rows);
}

export function centreOfCell(grid: FloorGrid, index: number): Point {
    return {
        x: grid.x + ((index % grid.columns) + 0.5) * grid.cell,
        y: grid.y + (Math.floor(index / grid.columns) + 0.5) * grid.cell,
    };
}

/** Mark the cells inside closed lines. Inside a second line is outside again. */
export function fillInside(
    grid: FloorGrid,
    mask: Mask,
    outlines: readonly (readonly Point[])[],
): void {
    const crossings = new Map<number, number[]>();

    for (const { start, end } of outlines.flatMap((points) =>
        closedLine([...points]),
    )) {
        const [first, last] = cellsBetween(
            grid.y,
            grid,
            Math.min(start.y, end.y),
            Math.max(start.y, end.y),
            grid.rows,
        );

        for (let row = first; row <= last; row++) {
            const y = grid.y + (row + 0.5) * grid.cell;

            // Half open, so that a corner on the line counts once.
            if (start.y > y !== end.y > y) {
                const x =
                    start.x +
                    ((y - start.y) / (end.y - start.y)) * (end.x - start.x);
                const known = crossings.get(row);

                if (known) {
                    known.push(x);
                } else {
                    crossings.set(row, [x]);
                }
            }
        }
    }

    for (const [row, line] of crossings) {
        line.sort((a, b) => a - b);

        for (let index = 0; index + 1 < line.length; index += 2) {
            fillRow(grid, mask, row, line[index], line[index + 1]);
        }
    }
}

/**
 * Mark the cells within `reach` of a shape or inside it. The distance is exact
 * and is measured from the middle of a cell, so nothing adds up.
 */
export function fillAround(
    grid: FloorGrid,
    mask: Mask,
    shape: readonly Point[],
    reach: number,
): void {
    fillInside(grid, mask, [shape]);

    for (const { start, end } of closedLine([...shape])) {
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        const across =
            length > 0
                ? {
                      x: (-(end.y - start.y) / length) * reach,
                      y: ((end.x - start.x) / length) * reach,
                  }
                : { x: 0, y: 0 };
        const beside = closedLine([
            { x: start.x + across.x, y: start.y + across.y },
            { x: end.x + across.x, y: end.y + across.y },
            { x: end.x - across.x, y: end.y - across.y },
            { x: start.x - across.x, y: start.y - across.y },
        ]);
        const [first, last] = cellsBetween(
            grid.y,
            grid,
            Math.min(start.y, end.y) - reach,
            Math.max(start.y, end.y) + reach,
            grid.rows,
        );

        // Everything near a line is a shape without dents, so in each row it is
        // one run of cells: around both ends and in the rectangle between them.
        for (let row = first; row <= last; row++) {
            const y = grid.y + (row + 0.5) * grid.cell;
            let from = Infinity;
            let to = -Infinity;

            for (const point of [start, end]) {
                const half = Math.sqrt(reach ** 2 - (y - point.y) ** 2);

                if (half >= 0) {
                    from = Math.min(from, point.x - half);
                    to = Math.max(to, point.x + half);
                }
            }

            for (const side of beside) {
                if (side.start.y > y !== side.end.y > y) {
                    const x =
                        side.start.x +
                        ((y - side.start.y) / (side.end.y - side.start.y)) *
                            (side.end.x - side.start.x);

                    from = Math.min(from, x);
                    to = Math.max(to, x);
                }
            }

            if (from <= to) {
                fillRow(grid, mask, row, from, to);
            }
        }
    }
}

/** The cells that can be reached from the first ones, also diagonally. */
export function flood(
    { columns, rows }: FloorGrid,
    open: Mask,
    from: readonly number[],
): Mask {
    const reached = new Uint8Array(open.length);
    const queue = from.filter((index) => open[index]);

    queue.forEach((index) => (reached[index] = 1));

    while (queue.length > 0) {
        const index = queue.pop()!;
        const column = index % columns;
        const row = (index - column) / columns;

        for (let y = Math.max(0, row - 1); y <= row + 1 && y < rows; y++) {
            for (
                let x = Math.max(0, column - 1);
                x <= column + 1 && x < columns;
                x++
            ) {
                const next = y * columns + x;

                if (open[next] && !reached[next]) {
                    reached[next] = 1;
                    queue.push(next);
                }
            }
        }
    }

    return reached;
}

/** The cells within `reach` millimetres of a marked one. */
export function grown(
    { cell, columns, rows }: FloorGrid,
    mask: Mask,
    reach: number,
): Mask {
    const most = Math.floor(reach / cell);
    const far = most + 1;
    const result = new Uint8Array(mask.length);
    /** Cells to the nearest marked one in the same column. */
    const away = new Uint16Array(mask.length).fill(far);

    for (let index = 0; index < mask.length; index++) {
        away[index] = mask[index]
            ? 0
            : index < columns
              ? far
              : Math.min(far, away[index - columns] + 1);
    }

    for (let index = mask.length - columns - 1; index >= 0; index--) {
        away[index] = Math.min(away[index], away[index + columns] + 1);
    }

    /** How far that column reaches to both sides, by the cells to it. */
    const sideways = Array.from({ length: far }, (_, up) =>
        Math.floor(Math.sqrt((reach / cell) ** 2 - up ** 2)),
    );

    for (let row = 0; row < rows; row++) {
        const start = row * columns;

        for (let column = 0; column < columns; column++) {
            const up = away[start + column];

            if (up < far) {
                const from = Math.max(start, start + column - sideways[up]);
                const to = Math.min(
                    start + columns,
                    start + column + sideways[up] + 1,
                );

                result.fill(1, from, to);
            }
        }
    }

    return result;
}

/** Marked cells that share a side belong together. */
export function partsOf({ columns }: FloorGrid, mask: Mask): number[][] {
    const seen = new Uint8Array(mask.length);
    const parts: number[][] = [];

    for (let first = 0; first < mask.length; first++) {
        if (!mask[first] || seen[first]) {
            continue;
        }

        const part = [first];

        seen[first] = 1;

        // The list grows while it is being read.
        for (let at = 0; at < part.length; at++) {
            const index = part[at];
            const column = index % columns;

            for (const next of [
                index - columns,
                index + columns,
                column > 0 ? index - 1 : -1,
                column < columns - 1 ? index + 1 : -1,
            ]) {
                if (next >= 0 && mask[next] && !seen[next]) {
                    seen[next] = 1;
                    part.push(next);
                }
            }
        }

        parts.push(part);
    }

    return parts;
}

/**
 * The lines around the marked cells, in millimetres. They run clockwise on the
 * screen, and counterclockwise around a hole.
 */
export function outlinesOf(grid: FloorGrid, mask: Mask): Point[][] {
    const { columns, rows, cell } = grid;
    const across = columns + 1;
    /** The sides of cells that start at a corner, by where they end. */
    const sides = new Map<number, number[]>();
    const add = (from: number, to: number) => {
        const known = sides.get(from);

        if (known) {
            known.push(to);
        } else {
            sides.set(from, [to]);
        }
    };

    for (let index = 0; index < mask.length; index++) {
        if (!mask[index]) {
            continue;
        }

        const column = index % columns;
        const row = (index - column) / columns;
        const corner = row * across + column;

        if (row === 0 || !mask[index - columns]) {
            add(corner, corner + 1);
        }

        if (column === columns - 1 || !mask[index + 1]) {
            add(corner + 1, corner + across + 1);
        }

        if (row === rows - 1 || !mask[index + columns]) {
            add(corner + across + 1, corner + across);
        }

        if (column === 0 || !mask[index - 1]) {
            add(corner + across, corner);
        }
    }

    const outlines: Point[][] = [];

    for (const first of sides.keys()) {
        while (sides.get(first)!.length > 0) {
            const corners: number[] = [];
            let at = first;
            let way = 0;

            do {
                const next = sides.get(at)!;
                // Where two cells meet at a corner only, stay with the same one.
                const turn = next.indexOf(at + rightOf(way, across));
                const [to] = next.splice(Math.max(0, turn), 1);

                if (to - at !== way) {
                    corners.push(at);
                    way = to - at;
                }

                at = to;
            } while (at !== first);

            outlines.push(
                corners.map((corner) => ({
                    x: grid.x + (corner % across) * cell,
                    y: grid.y + Math.floor(corner / across) * cell,
                })),
            );
        }
    }

    return outlines;
}

/** The next step after a turn to the right, as a difference of corners. */
function rightOf(way: number, across: number): number {
    return way === 1 ? across : way === across ? -1 : way === -1 ? -across : 1;
}

function fillRow(
    grid: FloorGrid,
    mask: Mask,
    row: number,
    from: number,
    to: number,
): void {
    const [first, last] = cellsBetween(grid.x, grid, from, to, grid.columns);

    if (first <= last) {
        mask.fill(1, row * grid.columns + first, row * grid.columns + last + 1);
    }
}

/** The first and the last cell with their middle in a range. */
function cellsBetween(
    origin: number,
    { cell }: FloorGrid,
    from: number,
    to: number,
    count: number,
): [number, number] {
    return [
        Math.max(0, Math.ceil((from - origin) / cell - 0.5)),
        Math.min(count - 1, Math.floor((to - origin) / cell - 0.5)),
    ];
}
