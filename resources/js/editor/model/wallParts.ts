import type { Point } from './geometry.ts';
import {
    add,
    direction,
    dot,
    scale,
    signedArea,
    subtract,
} from './geometry.ts';
import { openingsOn, stretchOf } from './openings.ts';
import type { Opening, Plan, Wall } from './plan.ts';
import { triangulate } from './triangulate.ts';
import { wallOutlines } from './wallOutlines.ts';
import { wallSegments } from './wallSegments.ts';

/** A solid piece of a wall that stands straight up. In millimetres. */
export type WallPart = {
    /** Seen from above, clockwise on the screen and not rounded. */
    footprint: Point[];
    /** Above the floor. */
    bottom: number;
    top: number;
};

/**
 * Triangles in millimetres. Every point is three numbers: `x` of the plan, the
 * height above the floor and `y` of the plan. That is also the order of the 3D
 * scene, where the height is the second axis.
 */
export type Surface = {
    positions: number[];
    /** The direction in which each point faces, with length 1. */
    normals: number[];
};

/** Slivers with less than this, in square millimetres, are left out. */
const LEAST_AREA = 1;

const partsByPlan = new WeakMap<Plan, Map<string, WallPart[]>>();

/**
 * The solid parts of every wall, by wall id: beside its openings, above them
 * and below its windows. Parts of joined walls touch and do not overlap. The
 * same plan gives the same map.
 */
export function wallParts(plan: Plan): Map<string, WallPart[]> {
    const known = partsByPlan.get(plan);

    if (known) {
        return known;
    }

    const outlines = wallOutlines(plan);
    const parts = new Map(
        wallSegments(plan).flatMap(({ wall, segment }) => {
            const along = direction(segment.start, segment.end);

            return along
                ? [
                      [
                          wall.id,
                          cutWall(
                              wall,
                              // These run counterclockwise.
                              outlines.get(wall.id)!.toReversed(),
                              openingsOn(plan, wall.id),
                              (point) =>
                                  dot(subtract(point, segment.start), along),
                          ),
                      ] as const,
                  ]
                : [];
        }),
    );

    partsByPlan.set(plan, parts);

    return parts;
}

function cutWall(
    wall: Wall,
    outline: Point[],
    openings: Opening[],
    positionOf: (point: Point) => number,
): WallPart[] {
    const cuts = openings.map(stretchOf).flatMap(({ from, to }) => [from, to]);
    const points = withCuts(outline, [...new Set(cuts)], positionOf);
    const between = (from: number, to: number) =>
        points
            .filter(({ position }) => position >= from && position <= to)
            .map(({ point }) => point);

    const beside = [-Infinity, ...cuts, Infinity];
    const full = Array.from({ length: openings.length + 1 }, (_, index) => ({
        footprint: between(beside[2 * index], beside[2 * index + 1]),
        bottom: 0,
        top: wall.height,
    }));
    const around = openings.flatMap((opening) => {
        const { from, to } = stretchOf(opening);
        const footprint = between(from, to);

        return [
            { footprint, bottom: 0, top: opening.sill },
            {
                footprint,
                bottom: opening.sill + opening.height,
                top: wall.height,
            },
        ];
    });

    return [...full, ...around].filter(
        ({ footprint, bottom, top }) =>
            bottom < top && signedArea(footprint) > LEAST_AREA,
    );
}

/**
 * The outline with a point wherever a cut across the wall meets it. Both sides
 * of a cut then use the very same points.
 */
function withCuts(
    outline: Point[],
    cuts: number[],
    positionOf: (point: Point) => number,
): { point: Point; position: number }[] {
    return outline.flatMap((point, index) => {
        const next = outline[(index + 1) % outline.length];
        const position = positionOf(point);
        const length = positionOf(next) - position;

        return [
            { point, position },
            ...cuts
                .filter(
                    (cut) => (cut - position) * (cut - position - length) < 0,
                )
                .sort((a, b) => (a - b) * Math.sign(length))
                .map((cut) => ({
                    point: add(
                        point,
                        scale(subtract(next, point), (cut - position) / length),
                    ),
                    position: cut,
                })),
        ];
    });
}

type Band = { bottom: number; top: number };

/**
 * What can be seen of every wall, by wall id. Where two parts touch, also of
 * two walls, there is no face, so nothing flickers and nothing is missing when
 * one of them is higher. The undersides that stand on the floor are left out.
 */
export function wallSurfaces(plan: Plan): Map<string, Surface> {
    const parts = wallParts(plan);
    const covers = new Map<string, Band[]>();
    const levels = new Map<string, number[]>();

    for (const part of [...parts.values()].flat()) {
        for (const [from, to] of sidesOf(part)) {
            push(covers, `${keyOf(from)} ${keyOf(to)}`, part);
            push(levels, keyOf(from), part.bottom);
            push(levels, keyOf(from), part.top);
        }
    }

    // A face has a corner wherever another one ends on its edge. Without that,
    // rounding leaves single pixels open between them.
    const levelsAt = (point: Point, { bottom, top }: Band) =>
        [...new Set(levels.get(keyOf(point)))]
            .filter((level) => level >= bottom && level <= top)
            .sort((a, b) => a - b);

    return new Map(
        [...parts].map(([wallId, own]) => {
            const surface: Surface = { positions: [], normals: [] };

            for (const part of own) {
                for (const [from, to] of sidesOf(part)) {
                    const covered =
                        covers.get(`${keyOf(to)} ${keyOf(from)}`) ?? [];

                    for (const band of without(part, covered)) {
                        addSide(
                            surface,
                            { point: from, levels: levelsAt(from, band) },
                            { point: to, levels: levelsAt(to, band) },
                        );
                    }
                }

                addLevel(surface, part.footprint, part.top, 1);

                if (part.bottom > 0) {
                    addLevel(surface, part.footprint, part.bottom, -1);
                }
            }

            return [wallId, surface];
        }),
    );
}

function sidesOf({ footprint }: WallPart): [Point, Point][] {
    return footprint.map((from, index) => [
        from,
        footprint[(index + 1) % footprint.length],
    ]);
}

/** Points of two walls on the same place can differ in the last digits. */
function keyOf({ x, y }: Point): string {
    return `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
}

function push<T>(lists: Map<string, T[]>, key: string, value: T): void {
    const list = lists.get(key);

    if (list) {
        list.push(value);
    } else {
        lists.set(key, [value]);
    }
}

/** What is left of a band when others are taken away. */
function without({ bottom, top }: Band, covered: Band[]): Band[] {
    return covered.reduce(
        (left, cover) =>
            left.flatMap((band) =>
                [
                    {
                        bottom: band.bottom,
                        top: Math.min(band.top, cover.bottom),
                    },
                    { bottom: Math.max(band.bottom, cover.top), top: band.top },
                ].filter((piece) => piece.bottom < piece.top),
            ),
        [{ bottom, top }],
    );
}

type Edge = { point: Point; levels: number[] };

/** An upright face between two edges. The outside is on the left. */
function addSide(surface: Surface, from: Edge, to: Edge): void {
    const along = direction(from.point, to.point);

    if (!along) {
        return;
    }

    const normal = [along.y, 0, -along.x];
    let low = 0;
    let high = 0;

    while (low < from.levels.length - 1 || high < to.levels.length - 1) {
        const start = { ...from.point, level: from.levels[low] };
        const end = { ...to.point, level: to.levels[high] };

        if (
            (from.levels[low + 1] ?? Infinity) <=
            (to.levels[high + 1] ?? Infinity)
        ) {
            low++;
            addTriangle(
                surface,
                [start, { ...from.point, level: from.levels[low] }, end],
                normal,
            );
        } else {
            high++;
            addTriangle(
                surface,
                [start, { ...to.point, level: to.levels[high] }, end],
                normal,
            );
        }
    }
}

/** A flat face that looks up (1) or down (-1). */
function addLevel(
    surface: Surface,
    footprint: Point[],
    level: number,
    facing: 1 | -1,
): void {
    for (const triangle of triangulate(footprint)) {
        const corners = triangle.map((point) => ({ ...point, level }));

        addTriangle(surface, facing === 1 ? corners.toReversed() : corners, [
            0,
            facing,
            0,
        ]);
    }
}

/** The corners run counterclockwise for someone who looks at the face. */
function addTriangle(
    { positions, normals }: Surface,
    corners: (Point & { level: number })[],
    normal: number[],
): void {
    for (const { x, y, level } of corners) {
        positions.push(x, level, y);
        normals.push(...normal);
    }
}
