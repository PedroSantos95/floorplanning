import { cross, distance, subtract } from './geometry.ts';
import type { Bulb } from './lamps.ts';
import { openingsOn, stretchOf } from './openings.ts';
import type { Plan } from './plan.ts';
import { wallSegments } from './wallSegments.ts';

/*
 * What the walls leave of the light of a lamp.
 *
 * Only a few lamps have real shadows. Without this the light of all others would
 * go through the walls, and no room next to a lamp would be dark. It looks from
 * the bulb in every direction of the plan and says how far the light gets, so
 * the 3D view has to compare only one distance and one slope for each lamp.
 */

/** Directions around a bulb, the first along `x` and then towards `y`. */
export const LAMP_DIRECTIONS = 1024;

/** Numbers for each direction, see `lampWalls`. */
export const LAMP_WALL_NUMBERS = 4;

/** Farther than any lamp shines, in millimetres. */
const FAR = 1e6;

/** A slope is steeper than this only right below or above the bulb. */
const STEEP = 1e4;

/** A gap between the solid parts of a wall that light goes through. */
type Gap = { from: number; to: number; bottom: number; top: number };

type Barrier = {
    length: number;
    gaps: readonly Gap[];
    height: number;
};

/**
 * For each direction four numbers: how far the light gets at any height, the
 * lowest and the highest slope at which it goes on from there, and how far it
 * gets then. Distances are along the floor and in millimetres. A slope is the
 * height above the bulb over the distance. It goes on through an open door, a
 * window and over a low wall, and stops at the middle of a wall. Behind the
 * first gap every wall counts as solid up to its top.
 */
export function lampWalls(
    plan: Plan,
    { point, height }: Bulb,
    reach: number,
): Float32Array {
    const count = LAMP_DIRECTIONS;
    const first = new Float64Array(count).fill(FAR);
    const second = new Float64Array(count).fill(FAR);
    const firstWall: (Barrier | undefined)[] = [];
    const along = new Float64Array(count);

    for (const { wall, segment } of wallSegments(plan)) {
        const start = subtract(segment.start, point);
        const side = subtract(segment.end, segment.start);
        const length = distance(segment.start, segment.end);
        // Which way round and how far away the line of the wall is.
        const turn = cross(start, side);

        if (length === 0 || Math.abs(turn) / length > reach) {
            continue;
        }

        const from = Math.atan2(start.y, start.x);
        const to = Math.atan2(start.y + side.y, start.x + side.x);
        // The bulb sees a wall under less than half a turn.
        const span = Math.atan2(Math.sin(to - from), Math.cos(to - from));
        const step = (2 * Math.PI) / count;
        const [low, high] =
            span < 0 ? [from + span, from] : [from, from + span];
        const barrier: Barrier = {
            length,
            height: wall.height,
            gaps: openingsOn(plan, wall.id).map((opening) => ({
                ...stretchOf(opening),
                bottom: opening.sill,
                top: opening.sill + opening.height,
            })),
        };

        for (
            let index = Math.ceil(low / step);
            index <= Math.floor(high / step);
            index++
        ) {
            const direction = {
                x: Math.cos(index * step),
                y: Math.sin(index * step),
            };
            const across = cross(direction, side);

            if (Math.abs(across) < 1e-9) {
                continue;
            }

            const away = turn / across;
            const at = ((index % count) + count) % count;

            if (away < 0) {
                continue;
            }

            if (away < first[at]) {
                second[at] = first[at];
                first[at] = away;
                firstWall[at] = barrier;
                along[at] = (cross(start, direction) / across) * length;
            } else if (away < second[at]) {
                second[at] = away;
            }
        }
    }

    const result = new Float32Array(count * LAMP_WALL_NUMBERS);

    for (let at = 0; at < count; at++) {
        const wall = firstWall[at];
        const gap = wall && gapAt(wall, along[at]);

        result.set(
            [
                first[at],
                gap ? slope(gap.bottom - height, first[at]) : STEEP,
                gap ? slope(gap.top - height, first[at]) : -STEEP,
                second[at],
            ],
            at * LAMP_WALL_NUMBERS,
        );
    }

    return result;
}

function slope(rise: number, away: number): number {
    return Math.max(-STEEP, Math.min(STEEP, rise / Math.max(away, 1)));
}

/** Where light gets past a wall: through an opening, or else over the top. */
function gapAt(
    { gaps, height }: Barrier,
    along: number,
): Pick<Gap, 'bottom' | 'top'> {
    return (
        gaps.find(({ from, to }) => along > from && along < to) ?? {
            bottom: height,
            top: Infinity,
        }
    );
}
