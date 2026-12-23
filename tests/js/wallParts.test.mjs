import assert from 'node:assert/strict';
import test from 'node:test';
import { floorsOf } from '../../resources/js/editor/model/floors.ts';
import {
    encloses,
    closedLine,
    signedArea,
} from '../../resources/js/editor/model/geometry.ts';
import { openingBoxes } from '../../resources/js/editor/model/openingBoxes.ts';
import { doorSwing } from '../../resources/js/editor/model/openings.ts';
import { triangulate } from '../../resources/js/editor/model/triangulate.ts';
import {
    wallParts,
    wallSurfaces,
} from '../../resources/js/editor/model/wallParts.ts';
import { EMPTY, freeze, planOf, ROOM, SIZE, withOpenings } from './plans.mjs';

const BOTTOM_WALL = planOf(
    [
        [0, 0],
        [4000, 0],
    ],
    [[0, 1]],
);

/** Every part as its extent along x and its heights. */
function partsOf(plan, wallId = 'w0') {
    return wallParts(plan)
        .get(wallId)
        .map(({ footprint, bottom, top }) => {
            const xs = footprint.map(({ x }) => Math.round(x));

            return [Math.min(...xs), Math.max(...xs), bottom, top];
        })
        .sort((a, b) => a[0] - b[0] || a[2] - b[2]);
}

function trianglesOf(plan) {
    return [...wallSurfaces(plan).values()].flatMap(({ positions }) =>
        Array.from({ length: positions.length / 9 }, (_, triangle) =>
            [0, 1, 2].map((corner) =>
                positions.slice(
                    triangle * 9 + corner * 3,
                    triangle * 9 + corner * 3 + 3,
                ),
            ),
        ),
    );
}

/** Edges that only one triangle has, without those that stand on the floor. */
function openEdges(plan) {
    const keyOf = (point) =>
        point.map((value) => Math.round(value * 100)).join();
    const edges = new Map();

    for (const corners of trianglesOf(plan)) {
        corners.forEach((from, index) => {
            const to = corners[(index + 1) % 3];

            if (from[1] === 0 && to[1] === 0) {
                return;
            }

            const [there, back] = [
                `${keyOf(from)} ${keyOf(to)}`,
                `${keyOf(to)} ${keyOf(from)}`,
            ];

            if (edges.get(back) > 0) {
                edges.set(back, edges.get(back) - 1);
            } else {
                edges.set(there, (edges.get(there) ?? 0) + 1);
            }
        });
    }

    return [...edges].filter(([, count]) => count > 0).map(([key]) => key);
}

/** The space inside the triangles, which is negative when they face inwards. */
function volumeOf(plan) {
    return trianglesOf(plan).reduce(
        (sum, [a, b, c]) =>
            sum +
            (a[0] * (b[1] * c[2] - b[2] * c[1]) +
                a[1] * (b[2] * c[0] - b[0] * c[2]) +
                a[2] * (b[0] * c[1] - b[1] * c[0])) /
                6,
        0,
    );
}

function volumeOfParts(plan) {
    return [...wallParts(plan).values()]
        .flat()
        .reduce(
            (sum, { footprint, bottom, top }) =>
                sum + signedArea(footprint) * (top - bottom),
            0,
        );
}

function assertClosed(plan) {
    assert.deepEqual(openEdges(plan), []);

    const expected = volumeOfParts(plan);

    assert.ok(Math.abs(volumeOf(plan) - expected) < 1e-6 * expected);
}

await test('a wall without openings is one part', () => {
    assert.deepEqual(partsOf(BOTTOM_WALL), [[0, 4000, 0, 2500]]);
    assert.equal(wallParts(EMPTY).size, 0);
    assert.equal(wallSurfaces(EMPTY).size, 0);
});

await test('a door keeps the wall above it, a window also below it', () => {
    const plan = freeze(
        withOpenings(
            BOTTOM_WALL,
            { offset: 3000, width: 1000, height: 1200, sill: 900 },
            { type: 'door', offset: 1000 },
        ),
    );

    assert.deepEqual(partsOf(plan), [
        [0, 600, 0, 2500],
        [600, 1400, 2000, 2500],
        [1400, 2500, 0, 2500],
        [2500, 3500, 0, 900],
        [2500, 3500, 2100, 2500],
        [3500, 4000, 0, 2500],
    ]);
    assertClosed(plan);
});

await test('an opening as high as its wall leaves nothing above it', () => {
    const plan = withOpenings(BOTTOM_WALL, {
        type: 'door',
        offset: 1000,
        height: 2500,
    });

    assert.deepEqual(partsOf(plan), [
        [0, 600, 0, 2500],
        [1400, 4000, 0, 2500],
    ]);
    assertClosed(plan);
});

await test('openings at the ends and beside each other leave no slivers', () => {
    const plan = withOpenings(
        BOTTOM_WALL,
        { type: 'door', offset: 400 },
        { offset: 1400 },
        { offset: 3400 },
    );

    assert.deepEqual(partsOf(plan), [
        [0, 800, 2000, 2500],
        [800, 2000, 0, 900],
        [800, 2000, 2100, 2500],
        [2000, 2800, 0, 2500],
        [2800, 4000, 0, 900],
        [2800, 4000, 2100, 2500],
    ]);
    assertClosed(plan);
});

await test('walls around a room close at the corners', () => {
    assertClosed(ROOM);
    assertClosed(
        withOpenings(
            ROOM,
            { offset: 2100 },
            { type: 'door', wallId: 'w1', offset: 1000 },
        ),
    );
});

await test('walls of other thickness and height close at the corners', () => {
    const plan = {
        ...ROOM,
        walls: ROOM.walls.map((wall, index) => ({
            ...wall,
            thickness: [100, 300, 60, 200][index],
            height: [2500, 1200, 2500, 3000][index],
        })),
    };

    assertClosed(plan);

    // The higher wall shows its end above the lower one, and only there.
    const heights = wallSurfaces(plan)
        .get('w0')
        .positions.filter((_, index) => index % 3 === 1);

    assert.deepEqual(
        [...new Set(heights)].sort((a, b) => a - b),
        [0, 1200, 2500],
    );
});

await test('slanted walls and three walls on a corner close', () => {
    assertClosed(
        withOpenings(
            planOf(
                [
                    [0, 0],
                    [3000, 1700],
                    [6100, 300],
                    [2500, 4400],
                ],
                [
                    [0, 1],
                    [1, 2],
                    [1, 3],
                    [3, 0],
                ],
            ),
            { offset: 1700, width: 900 },
            { type: 'door', wallId: 'w2', offset: 1200 },
        ),
    );
});

await test('two walls in one line have no face between them', () => {
    const plan = planOf(
        [
            [0, 0],
            [2000, 0],
            [4000, 0],
        ],
        [
            [0, 1],
            [1, 2],
        ],
    );
    const across = trianglesOf(plan).filter((corners) =>
        corners.every(([x]) => x === 2000),
    );

    assert.deepEqual(across, []);
    assertClosed(plan);
});

await test('an opening that reaches into the corner still closes', () => {
    // The door starts 30 mm from the corner, inside the crossing wall.
    const plan = withOpenings(ROOM, { type: 'door', offset: 430 });

    assert.ok(volumeOfParts(plan) < volumeOfParts(ROOM));
    assert.ok(
        Math.abs(volumeOf(plan) - volumeOfParts(plan)) <
            1e-6 * volumeOfParts(plan),
    );
});

await test('a triangle keeps a point in the middle of a side', () => {
    const points = [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
    ];
    const triangles = triangulate(points);

    assert.equal(triangles.length, 3);
    assert.ok(triangles.every((corners) => signedArea(corners) > 1));
    assert.equal(
        triangles.reduce((sum, corners) => sum + signedArea(corners), 0),
        10000,
    );
    // A shape that crosses itself ends too.
    assert.equal(
        triangulate([points[0], points[3], points[2], points[4]]).length,
        2,
    );
});

await test('the floor goes on under a doorway and not under a window', () => {
    assert.equal(floorsOf(ROOM).length, 1);
    assert.equal(floorsOf(withOpenings(ROOM, { offset: 2100 })).length, 1);

    const floors = floorsOf(
        withOpenings(ROOM, { type: 'door', wallId: 'w1', offset: 1000 }),
    );
    const lies = (x, y) =>
        floors.some(({ outline }) => encloses(closedLine(outline), { x, y }));

    // From the room, through the doorway, to just inside its outer face.
    assert.ok([4100, 4149, 4151, 4200, 4249].every((x) => lies(x, 1000.5)));
    assert.ok(!lies(4251, 1000.5));
});

await test('an open door hangs on its hinge on the side of its swing', () => {
    for (const hinge of ['left', 'right']) {
        for (const swing of ['left', 'right']) {
            const plan = withOpenings(BOTTOM_WALL, {
                type: 'door',
                offset: 2000,
                hinge,
                swing,
            });
            const [door] = plan.openings;
            const [leaf, ...rest] = openingBoxes(plan, door);
            const side = swing === 'right' ? 1 : -1;

            assert.equal(rest.length, 0);
            assert.equal(leaf.kind, 'leaf');
            assert.deepEqual([leaf.bottom, leaf.top], [0, 2000]);
            assert.equal(leaf.length, 800);
            // Half its thickness inside the hole, clear of the wall.
            assert.ok(
                Math.abs(leaf.centre.x - (hinge === 'left' ? 1620 : 2380)) <
                    1e-6,
            );
            assert.ok(Math.abs(leaf.centre.y - side * 450) < 1e-6);
            assert.ok(Math.abs(leaf.along.y) > 0.999);
            assert.equal(doorSwing(plan, door).hinge.y, side * 50);
        }
    }
});

await test('a window has a pane inside a frame that fills the hole', () => {
    const plan = withOpenings(BOTTOM_WALL, { offset: 2000 });
    const boxes = openingBoxes(plan, plan.openings[0]);
    const pane = boxes.find(({ kind }) => kind === 'pane');
    const xs = boxes.flatMap(({ centre, length }) => [
        centre.x - length / 2,
        centre.x + length / 2,
    ]);

    assert.equal(boxes.length, 5);
    assert.deepEqual([Math.min(...xs), Math.max(...xs)], [1400, 2600]);
    assert.equal(Math.min(...boxes.map(({ bottom }) => bottom)), 900);
    assert.equal(Math.max(...boxes.map(({ top }) => top)), 2100);
    assert.deepEqual([pane.bottom, pane.top], [950, 2050]);
    assert.ok(boxes.every(({ thickness }) => thickness < SIZE.thickness));
});
