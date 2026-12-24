/** A position or a direction on the plan, in millimetres. `y` grows downwards. */
export type Point = { x: number; y: number };

export type Segment = { start: Point; end: Point };

export type Bounds = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};

export function add(a: Point, b: Point): Point {
    return { x: a.x + b.x, y: a.y + b.y };
}

export function subtract(a: Point, b: Point): Point {
    return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a: Point, factor: number): Point {
    return { x: a.x * factor, y: a.y * factor };
}

export function dot(a: Point, b: Point): number {
    return a.x * b.x + a.y * b.y;
}

/** Above zero when `b` lies clockwise of `a` on the screen. */
export function cross(a: Point, b: Point): number {
    return a.x * b.y - a.y * b.x;
}

export function distance(a: Point, b: Point): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

/** The direction from `a` to `b` with length 1, or nothing for equal points. */
export function direction(a: Point, b: Point): Point | undefined {
    const length = distance(a, b);

    return length === 0
        ? undefined
        : { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

export function middle(a: Point, b: Point): Point {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Whole millimetres. Halves round away from zero, so that both sides of a
 * 45 degree line round alike. Call it when a point is placed, not before.
 */
export function roundTo(value: number, step = 1): number {
    return Math.sign(value) * Math.round(Math.abs(value) / step) * step || 0;
}

export function roundPoint({ x, y }: Point, step = 1): Point {
    return { x: roundTo(x, step), y: roundTo(y, step) };
}

/** The point at `length` from `from`, in whole millimetres. */
export function pointAt(from: Point, towards: Point, length: number): Point {
    return add(from, roundPoint(scale(towards, length)));
}

export function nearestOnSegment(point: Point, { start, end }: Segment): Point {
    const along = subtract(end, start);
    const squared = dot(along, along);

    if (squared === 0) {
        return start;
    }

    const position = dot(subtract(point, start), along) / squared;

    return add(start, scale(along, Math.min(1, Math.max(0, position))));
}

export function distanceToSegment(point: Point, segment: Segment): number {
    return distance(point, nearestOnSegment(point, segment));
}

/** Where the endless line through `origin` crosses the segment. */
export function lineCrossing(
    origin: Point,
    towards: Point,
    { start, end }: Segment,
): Point | undefined {
    const along = subtract(end, start);
    const slope = cross(towards, along);

    // Parallel lines, allowing for the rounding of both directions.
    if (Math.abs(slope) < 1e-9 * Math.hypot(along.x, along.y)) {
        return undefined;
    }

    const position = cross(subtract(origin, start), towards) / -slope;

    return position < 0 || position > 1
        ? undefined
        : add(start, scale(along, position));
}

export function segmentCrossing(a: Segment, b: Segment): Point | undefined {
    const along = subtract(a.end, a.start);
    const point = lineCrossing(a.start, along, b);

    if (!point) {
        return undefined;
    }

    const position = dot(subtract(point, a.start), along) / dot(along, along);

    return position < 0 || position > 1 ? undefined : point;
}

/**
 * The area inside a closed line, in square millimetres. It is below zero when
 * the points run counterclockwise on the screen.
 */
export function signedArea(points: Point[]): number {
    return (
        points.reduce(
            (sum, point, index) =>
                sum + cross(point, points[(index + 1) % points.length]),
            0,
        ) / 2
    );
}

/** The lines between the points, and from the last one back to the first. */
export function closedLine(points: Point[]): Segment[] {
    return points.map((start, index) => ({
        start,
        end: points[(index + 1) % points.length],
    }));
}

/**
 * The part of a polygon on the right of a line that goes on in both directions.
 * That is the inner side for a side of a polygon that runs clockwise on the
 * screen.
 */
export function cutAlong(
    polygon: readonly Point[],
    { start, end }: Segment,
): Point[] {
    const along = subtract(end, start);
    const inside = (point: Point) => cross(along, subtract(point, start));

    return polygon.flatMap((point, index) => {
        const next = polygon[(index + 1) % polygon.length];
        const [here, there] = [inside(point), inside(next)];
        const kept = here >= 0 ? [point] : [];

        return here >= 0 === there >= 0
            ? kept
            : [
                  ...kept,
                  add(
                      point,
                      scale(subtract(next, point), here / (here - there)),
                  ),
              ];
    });
}

/**
 * Whether a point is inside closed lines. Inside a second line is outside
 * again, so holes work, and a line that goes back over itself does not count.
 */
export function encloses(lines: readonly Segment[], { x, y }: Point): boolean {
    let isInside = false;

    for (const { start, end } of lines) {
        if (
            start.y > y !== end.y > y &&
            x <
                start.x +
                    ((y - start.y) / (end.y - start.y)) * (end.x - start.x)
        ) {
            isInside = !isInside;
        }
    }

    return isInside;
}

export function boundsOf(points: readonly Point[]): Bounds | undefined {
    if (points.length === 0) {
        return undefined;
    }

    const bounds = {
        minX: Infinity,
        minY: Infinity,
        maxX: -Infinity,
        maxY: -Infinity,
    };

    for (const { x, y } of points) {
        bounds.minX = Math.min(bounds.minX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.maxY = Math.max(bounds.maxY, y);
    }

    return bounds;
}

/** The part of a segment inside the bounds. */
export function clipSegment(
    { start, end }: Segment,
    { minX, minY, maxX, maxY }: Bounds,
): Segment | undefined {
    const along = subtract(end, start);
    let from = 0;
    let to = 1;

    for (const [delta, room] of [
        [-along.x, start.x - minX],
        [along.x, maxX - start.x],
        [-along.y, start.y - minY],
        [along.y, maxY - start.y],
    ]) {
        if (delta === 0) {
            if (room < 0) {
                return undefined;
            }
        } else if (delta < 0) {
            from = Math.max(from, room / delta);
        } else {
            to = Math.min(to, room / delta);
        }
    }

    return from > to
        ? undefined
        : {
              start: add(start, scale(along, from)),
              end: add(start, scale(along, to)),
          };
}
