import type { Point, Segment } from './geometry.ts';
import {
    add,
    boundsOf,
    closedLine,
    direction,
    distance,
    encloses,
    middle,
    nearestOnSegment,
    scale,
    segmentCrossing,
    subtract,
} from './geometry.ts';
import { openingOutline, openingSegment } from './openings.ts';
import type { DoorOpening, Plan } from './plan.ts';
import { roomAt, roomsOf } from './rooms.ts';
import { wallParts } from './wallParts.ts';
import { sideways } from './wallSegments.ts';

/** Seen from above, someone who walks is a circle. In millimetres. */
export const WALKER_RADIUS = 250;

/** Millimetres per second. */
export const WALKING_SPEED = 1400;
export const FAST_WALKING_SPEED = 2800;

/**
 * A long way is walked in steps of this. It is shorter than the radius, so the
 * middle of the walker never gets to the other side of a wall in one step,
 * however thin the wall is.
 */
const STEP = 100;

/** Touching a wall, allowing for rounding, is not walking into it. */
const TOUCHING = 0.01;

/** How often a step is pushed out of walls, for corners with several walls. */
const PUSHES = 12;

/** How far away a free place is looked for, and how closely. */
const SEARCH = { reach: 5000, step: 50, directions: 48 };

export type WalkStart = {
    point: Point;
    /** The direction in which the walker looks, with length 1. */
    facing: Point;
};

/** What nobody can walk through. */
type Obstacles = {
    /** Each one as a closed line. */
    shapes: Segment[][];
    /** The lines of all of them. */
    lines: Segment[];
};

const obstaclesByPlan = new WeakMap<Plan, Obstacles>();

/**
 * Walls are open where a door is, and nowhere else. The parts above a door
 * hang over the walker. A window that reaches down to the floor leaves no part
 * there, so windows are added. Open doors are not in the way: nobody can close
 * them yet, so one could shut off a part of a room.
 */
function obstaclesOf(plan: Plan): Obstacles {
    const known = obstaclesByPlan.get(plan);

    if (known) {
        return known;
    }

    const shapes = [
        ...[...wallParts(plan).values()]
            .flat()
            .filter(({ bottom }) => bottom === 0)
            .map(({ footprint }) => footprint),
        ...plan.openings
            .filter(({ type }) => type === 'window')
            .map((window) => openingOutline(plan, window)),
    ].map(closedLine);
    const obstacles = { shapes, lines: shapes.flat() };

    obstaclesByPlan.set(plan, obstacles);

    return obstacles;
}

/** Whether someone can stand at a point without touching a wall. */
export function canStandAt(plan: Plan, point: Point): boolean {
    const { shapes, lines } = obstaclesOf(plan);

    return (
        lines.every(
            (line) =>
                distance(point, nearestOnSegment(point, line)) >=
                WALKER_RADIUS - TOUCHING,
        ) && !shapes.some((shape) => encloses(shape, point))
    );
}

/**
 * Walk from a point where someone can stand. Only the part of the movement that
 * goes into a wall is taken away, so the walker slides along it.
 */
export function walk(plan: Plan, from: Point, by: Point): Point {
    const steps = Math.ceil(Math.hypot(by.x, by.y) / STEP);
    const step = scale(by, 1 / Math.max(1, steps));
    const { lines } = obstaclesOf(plan);
    let at = from;

    for (let count = 0; count < steps; count++) {
        const next = pushOut(lines, add(at, step));
        const way = next && { start: at, end: next };

        // In a gap that is too narrow there is no place to push the walker to,
        // and nobody is ever pushed through a wall.
        if (!way || lines.some((line) => segmentCrossing(way, line))) {
            break;
        }

        at = way.end;
    }

    return at;
}

/** Move a point that is a little too close to walls away from them. */
function pushOut(lines: Segment[], point: Point): Point | undefined {
    let at = point;

    for (let push = 0; push < PUSHES; push++) {
        let nearest: Point | undefined;
        let least = WALKER_RADIUS - TOUCHING;

        for (const line of lines) {
            const touched = nearestOnSegment(at, line);
            const away = distance(at, touched);

            if (away < least) {
                nearest = touched;
                least = away;
            }
        }

        if (!nearest) {
            return at;
        }

        const out = direction(nearest, at);

        if (!out) {
            return undefined;
        }

        at = add(nearest, scale(out, WALKER_RADIUS));
    }

    return undefined;
}

/**
 * The nearest place where someone can stand, in the same room if there is one.
 * Nothing when everything around the point is walls.
 */
export function placeToStand(plan: Plan, point: Point): Point | undefined {
    if (canStandAt(plan, point)) {
        return point;
    }

    const room = roomAt(plan, point);
    let elsewhere: Point | undefined;

    for (let away = SEARCH.step; away <= SEARCH.reach; away += SEARCH.step) {
        for (let index = 0; index < SEARCH.directions; index++) {
            const turn = (index / SEARCH.directions) * 2 * Math.PI;
            const place = add(point, {
                x: Math.cos(turn) * away,
                y: Math.sin(turn) * away,
            });
            const isHere = !room || encloses(room.lines, place);

            if ((isHere || !elsewhere) && canStandAt(plan, place)) {
                if (isHere) {
                    return place;
                }

                elsewhere = place;
            }
        }
    }

    return elsewhere;
}

/**
 * Where someone starts who has not picked a place: just inside the first door,
 * looking into the room. Without a door it is the middle of the largest room.
 */
export function defaultStart(plan: Plan): WalkStart {
    const door = plan.openings.find((opening) => opening.type === 'door');
    const start = door && insideDoor(plan, door);

    if (start) {
        return start;
    }

    const facing = { x: 0, y: -1 };
    const [largest] = roomsOf(plan).toSorted((a, b) => b.area - a.area);

    if (largest) {
        return { point: largest.label, facing };
    }

    const { minX, minY, maxX, maxY } = boundsOf(plan.vertices) ?? {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
    };

    return {
        point: middle({ x: minX, y: minY }, { x: maxX, y: maxY }),
        facing,
    };
}

function insideDoor(plan: Plan, door: DoorOpening): WalkStart | undefined {
    const segment = openingSegment(plan, door);
    const wall = plan.walls.find(({ id }) => id === door.wallId);

    if (!segment || !wall) {
        return undefined;
    }

    const away = wall.thickness / 2 + WALKER_RADIUS + 50;
    // Between two rooms, the side to which the door opens is the inside.
    const right = sideways(segment);
    const swing = door.swing === 'right' ? right : scale(right, -1);
    const sides = [swing, scale(swing, -1)].map((facing) => ({
        point: add(middle(segment.start, segment.end), scale(facing, away)),
        facing,
    }));

    return sides.find(({ point }) => roomAt(plan, point)) ?? sides[0];
}

/** The way someone goes who looks in a direction, with length 1 or 0. */
export function wayOf(facing: Point, forward: number, right: number): Point {
    const way = subtract(scale(facing, forward), {
        x: facing.y * right,
        y: -facing.x * right,
    });

    return direction({ x: 0, y: 0 }, way) ?? { x: 0, y: 0 };
}

/**
 * How high the ceiling of a room is: at its highest wall. A lower wall then
 * stays open at the top, like a counter between two rooms.
 */
export function ceilingsOf(
    plan: Plan,
): { outline: Point[]; holes: Point[][]; height: number }[] {
    const heights = new Map(plan.walls.map(({ id, height }) => [id, height]));

    return roomsOf(plan).map(({ outline, holes, walls }) => ({
        outline,
        holes,
        height: Math.max(...walls.map(({ wallId }) => heights.get(wallId)!)),
    }));
}
