import type { Point } from './geometry.ts';
import {
    add,
    cross,
    direction,
    distance,
    middle,
    scale,
    subtract,
} from './geometry.ts';
import type { Plan } from './plan.ts';
import type { WallSide } from './wallSegments.ts';
import { wallSegments } from './wallSegments.ts';

/** How far a pointed corner may reach, in half thicknesses of the wall. */
const MITRE_LIMIT = 4;

/** One end of a wall, seen from the corner it stands on. */
type End = {
    towards: Point;
    half: number;
    length: number;
    /** Outline points on the clockwise side, starting next to the corner. */
    right: Point[];
    /** Outline points on the other side, starting next to the corner. */
    left: Point[];
};

/**
 * The outline of every wall at its real thickness, by wall id. Walls that meet
 * at a corner are cut to fit, so together they look like one piece. The
 * outlines share the corner itself and do not leave a gap.
 */
export function wallOutlines(plan: Plan): Map<string, Point[]> {
    return new Map(
        cutWalls(plan).map(({ id, segment, faces }) => [
            id,
            [segment.start, ...faces.right, segment.end, ...faces.left],
        ]),
    );
}

/**
 * The two faces of every wall, by wall id, as they are left after the walls are
 * cut to fit. Each runs clockwise around the wall: the right one from the start
 * of the wall to its end and the left one back.
 */
export function wallFaces(plan: Plan): Map<string, Record<WallSide, Point[]>> {
    return new Map(cutWalls(plan).map(({ id, faces }) => [id, faces]));
}

function cutWalls(plan: Plan) {
    const endsByCorner = new Map<string, { corner: Point; ends: End[] }>();
    const walls = wallSegments(plan).flatMap(({ wall, segment }) => {
        const towards = direction(segment.start, segment.end);

        if (!towards) {
            return [];
        }

        const end = (cornerId: string, corner: Point, sign: number): End => {
            const added: End = {
                towards: scale(towards, sign),
                half: wall.thickness / 2,
                length: distance(segment.start, segment.end),
                right: [],
                left: [],
            };
            const meeting = endsByCorner.get(cornerId) ?? { corner, ends: [] };

            meeting.ends.push(added);
            endsByCorner.set(cornerId, meeting);

            return added;
        };

        return [
            {
                id: wall.id,
                segment,
                start: end(wall.start, segment.start, 1),
                end: end(wall.end, segment.end, -1),
            },
        ];
    });

    for (const { corner, ends } of endsByCorner.values()) {
        joinEnds(corner, ends);
    }

    return walls.map(({ id, segment, start, end }) => ({
        id,
        segment,
        faces: {
            right: [...start.right, ...end.left.toReversed()],
            left: [...end.right, ...start.left.toReversed()],
        },
    }));
}

/** Fill in the outline points between each wall and the next one clockwise. */
function joinEnds(corner: Point, ends: End[]): void {
    const sorted = ends.toSorted((a, b) => angle(a.towards) - angle(b.towards));

    sorted.forEach((end, index) => {
        const next = sorted[(index + 1) % sorted.length];
        const right = add(corner, scale(quarterTurn(end.towards), end.half));
        const left = subtract(
            corner,
            scale(quarterTurn(next.towards), next.half),
        );
        const slope = cross(end.towards, next.towards);

        // A free end, or two walls that go straight on.
        if (Math.abs(slope) < 0.01) {
            end.right = [right];
            next.left = [left];

            return;
        }

        const between = subtract(left, right);
        const reach = cross(between, next.towards) / slope;
        const meeting = add(right, scale(end.towards, reach));
        const nextReach = cross(between, end.towards) / slope;

        // The inner side has no limit: the walls only stop overlapping there.
        if (
            (slope > 0 ||
                distance(corner, meeting) <=
                    MITRE_LIMIT * Math.max(end.half, next.half)) &&
            reach <= end.length &&
            nextReach <= next.length
        ) {
            end.right = [meeting];
            next.left = [meeting];

            return;
        }

        // Too pointed: cut the corner off. On the inner side of a wall that is
        // too short, the two walls overlap instead.
        const cut = slope < 0 ? [middle(right, left)] : [];
        end.right = [...cut, right];
        next.left = [...cut, left];
    });
}

function angle({ x, y }: Point): number {
    return Math.atan2(y, x);
}

function quarterTurn({ x, y }: Point): Point {
    return { x: -y, y: x };
}
