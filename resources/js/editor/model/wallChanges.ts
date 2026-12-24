import { paintFollowsWalls } from './followPaint.ts';
import { openingsFollowWalls } from './followWalls.ts';
import type { Plan } from './plan.ts';

/** What happened to a wall. */
export type WallChange =
    /** An end moved, or its thickness or height is another one. */
    | { type: 'changed'; wallId: string }
    /** `wallId` keeps the part at its start, `newId` is the rest. */
    | { type: 'split'; wallId: string; newId: string }
    /** `otherId` is gone. It is now part of `wallId`, or lay on top of it. */
    | { type: 'merged'; wallId: string; otherId: string }
    | { type: 'removed'; wallId: string }
    /** Other walls may now meet it at one of its corners. Comes last. */
    | { type: 'joined'; wallId: string };

/**
 * Takes along what is attached to a wall. It gets the plan before and after
 * the change, so it can measure both, and returns the plan to go on with.
 */
export type WallFollower = (
    before: Plan,
    after: Plan,
    change: WallChange,
) => Plan;

/**
 * What is attached to walls adds itself here, such as doors and windows. Every
 * rule that changes a wall reports it, so a follower sees all of them in the
 * order in which they happen, within the same undo step.
 */
export const WALL_FOLLOWERS: WallFollower[] = [
    openingsFollowWalls,
    paintFollowsWalls,
];

export function reportWallChange(
    before: Plan,
    after: Plan,
    change: WallChange,
): Plan {
    return WALL_FOLLOWERS.reduce(
        (plan, follow) => follow(before, plan, change),
        after,
    );
}

/** Report every wall at these corners as `joined`. */
export function reportWallsMeet(
    plan: Plan,
    corners: ReadonlySet<string>,
): Plan {
    return plan.walls
        .filter(({ start, end }) => corners.has(start) || corners.has(end))
        .reduce(
            (result, { id }) =>
                reportWallChange(plan, result, { type: 'joined', wallId: id }),
            plan,
        );
}
