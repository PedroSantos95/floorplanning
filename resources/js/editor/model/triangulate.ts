import type { Point } from './geometry.ts';
import { cross, subtract } from './geometry.ts';

/** Points this near to a line, in millimetres, lie on it. */
const TOUCHING = 1e-6;

/**
 * Cut a small closed shape without holes into triangles. The shape and the
 * triangles run clockwise on the screen. Every point stays the corner of a
 * triangle, also one in the middle of a straight side, so that two shapes that
 * share such a side leave no hairline between them.
 */
export function triangulate(points: Point[]): [Point, Point, Point][] {
    const left = [...points];
    const triangles: [Point, Point, Point][] = [];

    while (left.length > 2) {
        const index = left.findIndex((_, at) => isEar(left, at));

        // Only a shape that crosses itself has none. Take any corner then.
        const at = Math.max(0, index);

        triangles.push(cornerAt(left, at));
        left.splice(at, 1);
    }

    return triangles;
}

function cornerAt(points: Point[], at: number): [Point, Point, Point] {
    return [points.at(at - 1)!, points[at], points[(at + 1) % points.length]];
}

/** Whether the corner can be cut off without touching another point. */
function isEar(points: Point[], at: number): boolean {
    const corner = cornerAt(points, at);

    return (
        turn(corner) > TOUCHING &&
        !points.some(
            (point) => !corner.includes(point) && isCovered(point, corner),
        )
    );
}

function turn([a, b, c]: [Point, Point, Point]): number {
    return cross(subtract(b, a), subtract(c, b));
}

/** Inside the triangle or on its edge. */
function isCovered(point: Point, [a, b, c]: [Point, Point, Point]): boolean {
    return [
        [a, b],
        [b, c],
        [c, a],
    ].every(([from, to]) => turn([from, to, point]) >= -TOUCHING);
}
