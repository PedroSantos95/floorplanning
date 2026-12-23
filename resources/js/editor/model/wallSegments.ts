import type { Point, Segment } from './geometry.ts';
import { direction } from './geometry.ts';
import type { Plan, Vertex, Wall } from './plan.ts';

/** A side of a wall for someone who walks from its start to its end. */
export type WallSide = 'left' | 'right';

/** Look up corners by id. */
export function cornersById(plan: Plan): Map<string, Vertex> {
    return new Map(plan.vertices.map((vertex) => [vertex.id, vertex]));
}

/** The centre line of every wall. */
export function wallSegments(plan: Plan): { wall: Wall; segment: Segment }[] {
    const corners = cornersById(plan);

    return plan.walls.flatMap((wall) => {
        const start = corners.get(wall.start);
        const end = corners.get(wall.end);

        return start && end ? [{ wall, segment: { start, end } }] : [];
    });
}

export function segmentOf(plan: Plan, wallId: string): Segment | undefined {
    const wall = plan.walls.find(({ id }) => id === wallId);
    const start = plan.vertices.find(({ id }) => id === wall?.start);
    const end = plan.vertices.find(({ id }) => id === wall?.end);

    return start && end && { start, end };
}

/**
 * The direction in which a wall moves, square to the wall itself. It points to
 * the right-hand side of someone who walks from its start to its end.
 */
export function sideways({ start, end }: Segment): Point {
    const along = direction(start, end) ?? { x: 1, y: 0 };

    return { x: -along.y || 0, y: along.x };
}
