import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDistance } from '../../resources/js/editor/format.ts';
import { distance } from '../../resources/js/editor/model/geometry.ts';
import limits from '../../resources/js/editor/model/limits.json' with { type: 'json' };
import {
    addMeasurement,
    clearMeasurements,
    lengthOf,
    measurementsOf,
    moveMeasurementEnd,
    moveMeasurements,
    removeMeasurements,
} from '../../resources/js/editor/model/measurements.ts';
import {
    clearDistance,
    faceCorners,
    snapMeasure,
} from '../../resources/js/editor/model/measureSnap.ts';
import { findOverlaps } from '../../resources/js/editor/model/overlaps.ts';
import { roomsOf } from '../../resources/js/editor/model/rooms.ts';
import {
    moveSelected,
    snapMove,
} from '../../resources/js/editor/model/selection.ts';
import { hasSameShape } from '../../resources/js/editor/model/sun.ts';
import { drawWall } from '../../resources/js/editor/model/walls.ts';
import { EMPTY, freeze, itemOf, planOf, ROOM, SIZE } from './plans.mjs';

const at = (x, y) => ({ x, y });

/** 120 mm is 12 pixels at the usual zoom. */
function snapped(pointer, { plan = ROOM, items = [], ...more } = {}) {
    const { point, kind } = snapMeasure({
        pointer,
        plan,
        items,
        tolerance: 120,
        ...more,
    });

    return [kind, point.x, point.y];
}

const measured = (plan, ...lines) =>
    lines.reduce(
        (result, [a, b, c, d], index) =>
            addMeasurement(result, at(a, b), at(c, d), () => `m${index}`).plan,
        plan,
    );

const linesOf = (plan) =>
    measurementsOf(plan).map(({ start, end }) => [
        start.x,
        start.y,
        end.x,
        end.y,
    ]);

await test('a distance is in centimetres below one metre', () => {
    assert.deepEqual(
        [815, 40, 999.4, 999.6, 1000, 4100, 12345].map(formatDistance),
        ['81.5 cm', '4 cm', '99.9 cm', '1.00 m', '1.00 m', '4.10 m', '12.35 m'],
    );
});

await test('an end snaps to the faces of walls and not to their middle', () => {
    assert.deepEqual(snapped(at(80, 1234)), ['wall', 50, 1234]);
    assert.deepEqual(snapped(at(-90, 1234)), ['wall', -50, 1234]);
    assert.deepEqual(snapped(at(110, 120)), ['corner', 50, 50]);
    assert.deepEqual(snapped(at(-110, -60)), ['corner', -50, -50]);
    assert.deepEqual(snapped(at(1000.4, 1000.6)), ['none', 1000, 1001]);
    assert.deepEqual(snapped(at(80, 1234), { isFree: true }), [
        'none',
        80,
        1234,
    ]);
});

await test('a divided wall has no corner where its face goes straight on', () => {
    const { plan } = drawWall(ROOM, at(2000, 0), at(2000, 3500), SIZE);
    const corners = faceCorners(plan).map(({ x, y }) => `${x},${y}`);

    assert.equal(corners.includes('2000,-50'), false);
    assert.equal(corners.includes('1950,50'), true);
    assert.equal(corners.length, 12);
});

await test('an end snaps to corners and edges of items, also turned ones', () => {
    const items = [itemOf({ x: 2000, y: 1500, width: 1000 })];

    assert.deepEqual(snapped(at(1470, 1170), { items }), [
        'itemCorner',
        1500,
        1200,
    ]);
    assert.deepEqual(snapped(at(2100, 1150), { items }), [
        'itemEdge',
        2100,
        1200,
    ]);

    const turned = [itemOf({ x: 2000, y: 1500, width: 1000, rotation: 90 })];

    assert.deepEqual(snapped(at(1680, 1050), { items: turned }), [
        'itemCorner',
        1700,
        1000,
    ]);

    const leaning = [itemOf({ x: 2000, y: 1500, rotation: 45 })];

    assert.deepEqual(snapped(at(2000, 1060), { items: leaning }), [
        'itemCorner',
        2000,
        1076,
    ]);
    const [kind, x, y] = snapped(at(2250, 1250), { items: leaning });

    assert.equal(kind, 'itemEdge');
    assert.ok(Math.abs(x - 2000 + (1500 - y) - 424.26) < 1.5);
});

await test('the end stops where the measurement is at right angles to an edge', () => {
    const items = [itemOf({ x: 2000, y: 1500 })];

    assert.deepEqual(snapped(at(60, 1480), { items, from: at(1700, 1400) }), [
        'wall',
        50,
        1400,
    ]);
    // Further along, it follows the pointer.
    assert.deepEqual(snapped(at(60, 1700), { items, from: at(1700, 1400) }), [
        'wall',
        50,
        1700,
    ]);
});

await test('Shift keeps it straight and still stops at faces and corners', () => {
    const straight = { from: at(1000, 1000), isStraight: true };

    assert.deepEqual(snapped(at(2500, 1300), straight), ['none', 2500, 1000]);
    assert.deepEqual(snapped(at(1200, 2000), straight), ['none', 1000, 2000]);
    assert.deepEqual(snapped(at(4100, 1300), straight), ['wall', 4150, 1000]);
    assert.deepEqual(snapped(at(4100, 1300), { ...straight, isFree: true }), [
        'none',
        4100,
        1000,
    ]);

    const items = [itemOf({ x: 2500, y: 2500 })];
    const level = snapMeasure({
        pointer: at(2230, 1100),
        plan: ROOM,
        items,
        tolerance: 120,
        ...straight,
    });

    assert.deepEqual(
        [level.kind, level.point, level.guides],
        [
            'aligned',
            at(2200, 1000),
            [{ start: at(2200, 2200), end: at(2200, 1000) }],
        ],
    );
    // Along a face it ends at the corner of the room.
    assert.deepEqual(
        snapped(at(4100, 200), { from: at(50, 50), isStraight: true }),
        ['corner', 4150, 50],
    );
    // Without a first point there is nothing to be level with.
    assert.deepEqual(snapped(at(80, 1234), { isStraight: true }), [
        'wall',
        50,
        1234,
    ]);
});

await test('between two walls it is the clear distance from face to face', () => {
    assert.deepEqual(clearDistance(ROOM, at(500, 1234)), {
        start: at(50, 1234),
        end: at(4150, 1234),
    });
    assert.deepEqual(clearDistance(ROOM, at(2000, 3000)), {
        start: at(2000, 3450),
        end: at(2000, 50),
    });
    assert.equal(clearDistance(ROOM, at(-500, 1000)), undefined);
    assert.equal(clearDistance(ROOM, at(20, 1000)), undefined);
    assert.equal(clearDistance(EMPTY, at(0, 0)), undefined);
});

await test('walls of an odd thickness round the clear distance only once', () => {
    const plan = planOf(
        [
            [0, 0],
            [0, 3000],
            [2000, 0],
            [2000, 3000],
        ],
        [
            [0, 1],
            [2, 3],
        ],
        { thickness: 115, height: 2500 },
    );

    assert.equal(lengthOf(clearDistance(plan, at(300, 1000))), 1885);
    assert.equal(lengthOf(clearDistance(plan, at(1700, 1000))), 1885);
});

await test('the clear distance is at right angles between walls that lean', () => {
    // Two parallel walls along 3-4-5 triangles, 1000 mm apart.
    const plan = planOf(
        [
            [0, 0],
            [3000, 4000],
            [800, -600],
            [3800, 3400],
        ],
        [
            [0, 1],
            [2, 3],
        ],
    );
    const { start, end } = clearDistance(plan, at(1900, 1700));

    assert.ok(Math.abs(distance(start, end) - 900) <= 1);
    assert.ok(
        Math.abs((end.x - start.x) * 0.6 + (end.y - start.y) * 0.8) <= 1.5,
    );
});

await test('a wall in between and walls that are not parallel give none', () => {
    // Right and left are parallel, but a leaning wall stands between them.
    const plan = planOf(
        [
            [0, 0],
            [0, 3000],
            [4000, 0],
            [4000, 3000],
            [1500, 200],
            [2500, 2800],
        ],
        [
            [0, 1],
            [2, 3],
            [4, 5],
        ],
    );

    assert.equal(clearDistance(plan, at(500, 1500)), undefined);
    assert.equal(clearDistance(plan, at(3500, 1500)), undefined);
    // Below that wall the way is free.
    assert.equal(lengthOf(clearDistance(plan, at(500, 2950))), 3900);
});

await test('measurements are added once, moved and removed', () => {
    freeze(ROOM);

    const plan = freeze(
        measured(ROOM, [50, 50, 4150, 50], [0, 0, 100, 0], [0, 9, 0, 99]),
    );

    assert.equal(measured(plan, [4150, 50, 50, 50]), plan);
    assert.deepEqual(addMeasurement(plan, at(1, 1), at(1.2, 1)), {
        refused: 'same_place',
    });
    assert.deepEqual(addMeasurement(plan, at(1, 1), at(500001, 1)), {
        refused: 'outside',
    });

    const moved = moveMeasurements(plan, new Set(['m1']), at(5, 7)).plan;

    assert.deepEqual(linesOf(moved)[1], [5, 7, 105, 7]);
    assert.equal(measurementsOf(moved)[0], measurementsOf(plan)[0]);
    assert.equal(moveMeasurements(plan, new Set(), at(5, 7)).plan, plan);
    assert.deepEqual(moveMeasurements(plan, new Set(['m1']), at(5e5, 0)), {
        refused: 'outside',
    });

    const longer = moveMeasurementEnd(plan, 'm1', 'end', at(200, 0)).plan;

    assert.deepEqual(linesOf(longer)[1], [0, 0, 200, 0]);
    // One end never lands on the other.
    assert.equal(moveMeasurementEnd(plan, 'm1', 'end', at(0, 0)).plan, plan);

    const fewer = removeMeasurements(plan, new Set(['m1']));

    assert.equal(measurementsOf(fewer).length, 2);
    assert.equal(removeMeasurements(plan, new Set(['x'])), plan);
    // Without any, the plan is as it was.
    assert.deepEqual(clearMeasurements(plan), ROOM);
    assert.equal(clearMeasurements(ROOM), ROOM);
});

await test('there is a limit of measurements', () => {
    const full = {
        ...ROOM,
        measurements: Array.from({ length: limits.measurements }, (_, x) => ({
            id: `m${x}`,
            start: at(x, 0),
            end: at(x, 10),
        })),
    };

    assert.deepEqual(addMeasurement(full, at(0, 0), at(9, 9)), {
        refused: 'too_many',
    });
});

await test('nothing else sees a measurement', () => {
    const plan = measured(ROOM, [2000, 50, 2000, 3450]);
    const items = [itemOf({ x: 2000, y: 1500 })];

    assert.equal(hasSameShape(ROOM, plan), true);
    assert.equal(roomsOf(plan).length, 1);
    assert.equal(roomsOf(plan)[0].area, roomsOf(ROOM)[0].area);
    assert.deepEqual(findOverlaps({ plan, items }, new Map()).warnings, []);

    const move = {
        selection: [{ kind: 'item', id: 'i0' }],
        grabbed: at(2000, 1500),
        by: at(-296, 0),
        models: new Map(),
        tolerance: 120,
    };

    assert.deepEqual(
        snapMove({ ...move, documents: { plan, items } }),
        snapMove({ ...move, documents: { plan: ROOM, items } }),
    );
});

await test('a measurement stays where it is when its wall moves', () => {
    const plan = measured(ROOM, [50, 1000, 4150, 1000]);
    const moved = moveSelected(
        { plan, items: [] },
        [{ kind: 'wall', id: 'w1' }],
        at(800, 0),
    );

    assert.equal(moved.plan.vertices[1].x, 5000);
    assert.deepEqual(linesOf(moved.plan), [[50, 1000, 4150, 1000]]);
});
