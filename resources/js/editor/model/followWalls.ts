import type { Segment } from './geometry.ts';
import { distance, dot, roundTo, subtract } from './geometry.ts';
import { rehome, settleOpenings } from './openings.ts';
import type { Opening, Plan } from './plan.ts';
import type { WallChange } from './wallChanges.ts';
import { segmentOf } from './wallSegments.ts';

/**
 * Doors and windows follow their wall. They keep their place on the plan as
 * far as the wall allows it. `settleOpenings` says what happens when it does
 * not.
 */
export function openingsFollowWalls(
    before: Plan,
    after: Plan,
    change: WallChange,
): Plan {
    if (after.openings.length === 0) {
        return after;
    }

    const { wallId } = change;

    switch (change.type) {
        case 'removed':
            return after.openings.some((opening) => opening.wallId === wallId)
                ? {
                      ...after,
                      openings: after.openings.filter(
                          (opening) => opening.wallId !== wallId,
                      ),
                  }
                : after;
        case 'joined':
            return settleOpenings(after, wallId);
        case 'changed': {
            const from = segmentOf(before, wallId);
            const to = segmentOf(after, wallId);

            return settleOpenings(
                from && to
                    ? replace(after, [wallId], (opening) =>
                          withOffset(opening, offsetAfter(opening, from, to)),
                      )
                    : after,
                wallId,
            );
        }
        case 'split': {
            const { newId } = change;
            const first = segmentOf(after, wallId);
            const length = first ? distance(first.start, first.end) : 0;

            // One that lies across the cut goes to the part with its centre.
            return settle(
                replace(after, [wallId], (opening) =>
                    opening.offset <= length
                        ? opening
                        : {
                              ...opening,
                              wallId: newId,
                              offset: roundTo(opening.offset - length),
                          },
                ),
                [wallId, newId],
            );
        }
        case 'merged': {
            const wall = after.walls.find(({ id }) => id === wallId);
            const to = segmentOf(after, wallId);

            return settle(
                replace(after, [wallId, change.otherId], (opening) => {
                    const from = segmentOf(before, opening.wallId);

                    return wall && from && to
                        ? rehome(opening, from, wall, to)
                        : opening;
                }),
                [wallId],
            );
        }
    }
}

function settle(plan: Plan, wallIds: string[]): Plan {
    return wallIds.reduce(settleOpenings, plan);
}

function replace(
    plan: Plan,
    wallIds: string[],
    change: (opening: Opening) => Opening,
): Plan {
    return plan.openings.some(({ wallId }) => wallIds.includes(wallId))
        ? {
              ...plan,
              openings: plan.openings.map((opening) =>
                  wallIds.includes(opening.wallId) ? change(opening) : opening,
              ),
          }
        : plan;
}

function withOffset(opening: Opening, offset: number): Opening {
    return opening.offset === offset ? opening : { ...opening, offset };
}

/** An opening keeps its distance to the end of the wall that did not move. */
function offsetAfter({ offset }: Opening, from: Segment, to: Segment): number {
    const start = subtract(to.start, from.start);
    const end = subtract(to.end, from.end);

    // The end moved alone, or the whole wall moved.
    if (
        (start.x === 0 && start.y === 0) ||
        (start.x === end.x && start.y === end.y)
    ) {
        return offset;
    }

    const length = distance(to.start, to.end);
    const lengthBefore = distance(from.start, from.end);

    if ((end.x === 0 && end.y === 0) || length === 0 || lengthBefore === 0) {
        return roundTo(length - (lengthBefore - offset));
    }

    // Both ends moved, each its own way, as when a wall between two slanted
    // ones moves sideways. The opening goes straight across.
    const share = offset / lengthBefore;
    const centre = {
        x: from.start.x + (from.end.x - from.start.x) * share,
        y: from.start.y + (from.end.y - from.start.y) * share,
    };

    return roundTo(
        dot(subtract(centre, to.start), subtract(to.end, to.start)) / length,
    );
}
