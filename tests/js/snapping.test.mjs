import assert from 'node:assert/strict';
import test from 'node:test';
import {
    snap,
    withoutSnapping,
} from '../../resources/js/editor/model/snapping.ts';
import { EMPTY, planOf, ROOM } from './plans.mjs';

const at = (x, y) => ({ x, y });

/** 120 mm is 12 pixels at the usual zoom. */
function snapped(pointer, { plan = ROOM, from, tolerance = 120 } = {}) {
    const { point, kind } = snap({ pointer, plan, from, tolerance });

    return [kind, point.x, point.y];
}

await test('a corner wins over the wall it is on', () => {
    assert.deepEqual(snapped(at(4100, 40)), ['corner', 4200, 0]);
});

await test('the pointer lands on a wall and on its middle', () => {
    assert.deepEqual(snapped(at(1003, 60)), ['wall', 1000, 0]);
    assert.deepEqual(snapped(at(2150, 60)), ['middle', 2100, 0]);
});

await test('a straight wall meets the opposite wall straight', () => {
    assert.deepEqual(snapped(at(1040, 3450), { from: at(1000, 0) }), [
        'wall',
        1000,
        3500,
    ]);
});

await test('a wall does not snap back to the wall it starts on', () => {
    assert.deepEqual(snapped(at(1004, 60), { from: at(1000, 0) }), [
        'direction',
        1000,
        60,
    ]);
});

await test('directions are pulled to multiples of 45 degrees', () => {
    const free = { plan: EMPTY, from: at(0, 0) };

    assert.deepEqual(snapped(at(3004, 100), free), ['direction', 3000, 0]);
    assert.deepEqual(snapped(at(-60, -2000), free), ['direction', 0, -2000]);

    for (const [x, y] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
    ]) {
        const [kind, endX, endY] = snapped(at(2050 * x, 1980 * y), free);

        assert.equal(kind, 'direction');
        assert.equal(Math.abs(endX), Math.abs(endY));
        assert.deepEqual([Math.sign(endX), Math.sign(endY)], [x, y]);
    }
});

await test('between the directions the angle is free', () => {
    assert.deepEqual(
        snapped(at(3000.4, 1200.6), { plan: EMPTY, from: at(0, 0) }),
        ['none', 3000, 1201],
    );
});

await test('a wall stops level with another corner', () => {
    const plan = planOf(
        [
            [3, 0],
            [4200, 0],
            [4200, 3500],
        ],
        [
            [0, 1],
            [1, 2],
        ],
    );

    assert.deepEqual(snapped(at(50, 3520), { plan, from: at(4200, 3500) }), [
        'aligned',
        3,
        3500,
    ]);
});

await test('a first point lines up with corners or falls on a centimetre', () => {
    assert.deepEqual(snapped(at(6004, 40)), ['aligned', 6000, 0]);
    assert.deepEqual(snapped(at(6004, 1996)), ['none', 6000, 2000]);
});

await test('nearer zoom pulls from less far, but a thick wall stays whole', () => {
    assert.deepEqual(snapped(at(6000, 40), { tolerance: 6 })[0], 'none');
    assert.deepEqual(snapped(at(1000, 45), { tolerance: 6 })[0], 'wall');
    assert.deepEqual(snapped(at(30, 0), { tolerance: 6 })[0], 'corner');
});

await test('without snapping only the rounding is left', () => {
    assert.deepEqual(withoutSnapping(at(4199.6, 1.2)).point, at(4200, 1));
});

await test('an added source takes part', () => {
    const point = at(7, 7);
    const source = () => ({ point, kind: 'corner', guides: [] });

    assert.equal(
        snap({ pointer: at(0, 0), plan: EMPTY, tolerance: 1 }, [source]).point,
        point,
    );
});
