import { distance, dot, subtract } from './geometry.ts';
import { withOwnColours } from './paint.ts';
import type { Plan } from './plan.ts';
import type { WallChange } from './wallChanges.ts';
import { segmentOf } from './wallSegments.ts';

/**
 * The faces of a wall keep their own colours. Both parts of a split wall have
 * them already. When two walls become one, each face looks like the longer of
 * the two did, and what lay on top of each other keeps what either had.
 */
export function paintFollowsWalls(
    before: Plan,
    after: Plan,
    change: WallChange,
): Plan {
    if (change.type !== 'merged') {
        return after;
    }

    const wall = after.walls.find(({ id }) => id === change.wallId);
    const now = segmentOf(after, change.wallId);
    const pieces = [change.wallId, change.otherId].flatMap((wallId) => {
        const piece = before.walls.find(({ id }) => id === wallId);
        const segment = segmentOf(before, wallId);

        if (!piece || !segment || !now) {
            return [];
        }

        const { leftColour: left, rightColour: right } = piece;
        const isTurned =
            dot(
                subtract(segment.end, segment.start),
                subtract(now.end, now.start),
            ) < 0;

        return [
            {
                length: distance(segment.start, segment.end),
                colours: isTurned
                    ? { left: right, right: left }
                    : { left, right },
            },
        ];
    });

    if (!wall || pieces.length < 2) {
        return after;
    }

    const [kept, other] = pieces;
    const colours =
        Math.abs(kept.length - other.length) < 1
            ? {
                  left: kept.colours.left ?? other.colours.left,
                  right: kept.colours.right ?? other.colours.right,
              }
            : (kept.length > other.length ? kept : other).colours;

    return colours.left === wall.leftColour &&
        colours.right === wall.rightColour
        ? after
        : {
              ...after,
              walls: after.walls.map((one) =>
                  one === wall ? withOwnColours(wall, colours) : one,
              ),
          };
}
