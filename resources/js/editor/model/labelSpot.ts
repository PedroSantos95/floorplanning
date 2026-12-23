import type { Point, Segment } from './geometry.ts';
import {
    boundsOf,
    distance,
    distanceToSegment,
    encloses,
    middle,
    roundPoint,
} from './geometry.ts';

/** A place this far from everything is free enough. */
const COMFORT = 1000;

/** How much space it is worth to be a millimetre nearer to the middle. */
const PULL = 0.1;

/** The search stops at squares of this half size, in millimetres. */
const PRECISION = 25;

/** No room needs this many. It only keeps the search from taking long. */
const MAX_SQUARES = 5000;

export type Spot = {
    /** In whole millimetres. */
    point: Point;
    /** How far it is from the nearest wall or door. Below zero is on one. */
    space: number;
};

/**
 * The best place for a label inside a room: near its middle, with space around
 * it. `walls` are the centre lines of all walls along the room or in it, with
 * half their thickness. `keepOut` are closed shapes to stay off, such as the
 * space a door needs.
 *
 * It looks at squares and splits those that can still hold a better place.
 */
export function labelSpot(
    walls: readonly { segment: Segment; half: number }[],
    keepOut: readonly (readonly Segment[])[] = [],
): Spot {
    const lines = walls.map(({ segment }) => segment);
    const bounds = boundsOf(lines.map(({ start }) => start)) ?? {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
    };
    const centre = middleOf(lines) ?? {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
    };

    const spaceAt = (point: Point): number => {
        let space = Infinity;

        if (encloses(lines, point)) {
            for (const { segment, half } of walls) {
                space = Math.min(
                    space,
                    distanceToSegment(point, segment) - half,
                );
            }
        } else {
            space = -distanceTo(lines, point);
        }

        for (const shape of keepOut) {
            const away = distanceTo(shape, point);

            space = Math.min(space, encloses(shape, point) ? -away : away);
        }

        return space;
    };

    const worth = (space: number, fromCentre: number) =>
        Math.min(space, COMFORT) - PULL * Math.max(0, fromCentre);

    const look = (at: Point) => {
        const point = roundPoint(at);
        const space = spaceAt(point);

        return { point, space, worth: worth(space, distance(point, centre)) };
    };

    let best = look(centre);
    let half = Math.max(
        Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2,
        Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 64,
    );
    let squares: Point[] = [];

    if (half > 0 && best.space < COMFORT) {
        for (
            let x = bounds.minX + half;
            x < bounds.maxX + half;
            x += 2 * half
        ) {
            for (
                let y = bounds.minY + half;
                y < bounds.maxY + half;
                y += 2 * half
            ) {
                squares.push({ x, y });
            }
        }
    }

    for (let seen = 0; squares.length > 0 && seen < MAX_SQUARES;) {
        const reach = half * Math.SQRT2;
        const looked = squares.map((square) => ({ square, ...look(square) }));

        seen += squares.length;
        best = looked.reduce((a, b) => (b.worth > a.worth ? b : a), best);
        half /= 2;
        squares =
            half < PRECISION
                ? []
                : looked
                      .filter(
                          ({ square, space }) =>
                              worth(
                                  space + reach,
                                  distance(square, centre) - reach,
                              ) >
                              best.worth + 1,
                      )
                      .flatMap(({ square: { x, y } }) => [
                          { x: x - half, y: y - half },
                          { x: x + half, y: y - half },
                          { x: x - half, y: y + half },
                          { x: x + half, y: y + half },
                      ]);
    }

    return { point: best.point, space: best.space };
}

function distanceTo(lines: readonly Segment[], point: Point): number {
    let nearest = Infinity;

    for (const line of lines) {
        nearest = Math.min(nearest, distanceToSegment(point, line));
    }

    return nearest;
}

/** The centre of gravity of the space inside closed lines. */
function middleOf(lines: readonly Segment[]): Point | undefined {
    const origin = lines[0]?.start;
    let doubled = 0;
    let x = 0;
    let y = 0;

    for (const { start, end } of lines) {
        const a = { x: start.x - origin.x, y: start.y - origin.y };
        const b = { x: end.x - origin.x, y: end.y - origin.y };
        const part = a.x * b.y - a.y * b.x;
        const { x: midX, y: midY } = middle(a, b);

        doubled += part;
        x += (part * midX * 2) / 3;
        y += (part * midY * 2) / 3;
    }

    return doubled === 0
        ? undefined
        : { x: origin.x + x / doubled, y: origin.y + y / doubled };
}
