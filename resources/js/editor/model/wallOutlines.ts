import { halfAlong } from './footprint.ts';
import type { Point, Segment } from './geometry.ts';
import {
    add,
    cross,
    direction,
    distance,
    dot,
    middle,
    scale,
    subtract,
} from './geometry.ts';
import type { Item } from './items.ts';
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

/** A face of a wall that an item can stand against. */
export type FlatFace = Segment & {
    wallId: string;
    side: WallSide;
    /** The way out of the wall, with length 1. */
    normal: Point;
    /** From `start` to `end`, with length 1. */
    along: Point;
};

const facesByPlan = new WeakMap<Plan, FlatFace[]>();

/**
 * Both faces of every wall as straight lines, as long as they are left at the
 * corners. A drag asks for them all the time, so they are kept for each plan.
 */
export function flatFaces(plan: Plan): FlatFace[] {
    const known = facesByPlan.get(plan);

    if (known) {
        return known;
    }

    const thicknesses = new Map(
        plan.walls.map(({ id, thickness }) => [id, thickness]),
    );
    const found = cutWalls(plan).flatMap(({ id, segment, faces }) =>
        (['right', 'left'] as const).flatMap((side): FlatFace[] => {
            const towards = direction(segment.start, segment.end)!;
            const along = side === 'right' ? towards : scale(towards, -1);
            const normal = quarterTurn(along);
            const origin = add(
                segment.start,
                scale(normal, thicknesses.get(id)! / 2),
            );
            // The point of a cut corner does not lie on the face.
            const places = faces[side]
                .map((point) => subtract(point, origin))
                .filter((offset) => Math.abs(dot(offset, normal)) < 0.01)
                .map((offset) => dot(offset, along));
            const [from, to] = [Math.min(...places), Math.max(...places)];

            return to - from >= 1
                ? [
                      {
                          wallId: id,
                          side,
                          normal,
                          along,
                          start: add(origin, scale(along, from)),
                          end: add(origin, scale(along, to)),
                      },
                  ]
                : [];
        }),
    );

    facesByPlan.set(plan, found);

    return found;
}

/**
 * Whether an item is beside a face and not past its end. `share` is how much of
 * the shorter of the two has to be, from 0 for any part to 1 for all of it.
 */
export function isAlongside(
    item: Item,
    { start, end, along }: FlatFace,
    share = 0,
): boolean {
    const half = halfAlong(item, along);
    const middleOfItem = dot(subtract(item, start), along);
    const length = distance(start, end);
    const shared =
        Math.min(length, middleOfItem + half) -
        Math.max(0, middleOfItem - half);

    return shared > Math.max(1, share * Math.min(length, 2 * half) - 1);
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
