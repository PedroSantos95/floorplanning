import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    footprintOf,
    onPlan,
} from '../../resources/js/editor/model/footprint.ts';
import {
    closedLine,
    encloses,
    signedArea,
} from '../../resources/js/editor/model/geometry.ts';
import { snapMeasure } from '../../resources/js/editor/model/measureSnap.ts';
import {
    itemAt,
    outlineOf,
    outlineParts,
} from '../../resources/js/editor/model/outline.ts';
import { findOverlaps } from '../../resources/js/editor/model/overlaps.ts';
import {
    findAt,
    findInside,
} from '../../resources/js/editor/model/selection.ts';
import { snapItem } from '../../resources/js/editor/model/snapItem.ts';
import {
    findBlockedDoors,
    findWalkways,
} from '../../resources/js/editor/model/walkways.ts';
import { freeze, itemOf, planOf, withOpenings } from './plans.mjs';

const catalogue = JSON.parse(
    readFileSync(
        new URL('../../resources/library/catalogue.json', import.meta.url),
        'utf8',
    ),
);
const MODELS = new Map(catalogue.models.map((model) => [model.id, model]));

/** Walls 100 thick, so the floor runs from 50 to 5950 and from 50 to 4950. */
const HALL = freeze(
    planOf(
        [
            [0, 0],
            [6000, 0],
            [6000, 5000],
            [0, 5000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
        ],
    ),
);

/** A model of the library at its own size, or at another one. */
function place(id, x, y, change = {}) {
    const { width, depth, height, mount } = MODELS.get(id);

    return itemOf({
        id,
        libraryModelId: id,
        x,
        y,
        width,
        depth,
        height,
        mount,
        ...change,
    });
}

const warningsOf = (...items) =>
    findOverlaps({ plan: HALL, items }, MODELS).warnings;
const areaOf = (parts) =>
    parts.reduce((sum, part) => sum + Math.abs(signedArea(part)), 0);
const TABLE = place('dining-table-round', 3000, 2500);
const corner = (item, right, front) =>
    onPlan(item, { x: right * item.width, y: front * item.depth });

/** Move an item so that its back left corner is at a point. */
function withCornerAt(item, { x, y }) {
    const [back] = footprintOf(item);

    return { ...item, x: item.x + x - back.x, y: item.y + y - back.y };
}

/** The point of an oval in a direction of the item itself, and further out. */
function onOval(item, degrees, further = 0) {
    const angle = (degrees * Math.PI) / 180;
    const [a, b] = [item.width / 2, item.depth / 2];
    const out = Math.hypot(Math.cos(angle) / a, Math.sin(angle) / b);

    return onPlan(item, {
        x: a * Math.cos(angle) + ((Math.cos(angle) / a) * further) / out,
        y: b * Math.sin(angle) + ((Math.sin(angle) / b) * further) / out,
    });
}

await test('an armchair in the empty corner beside a round table is fine', () => {
    // As reported: 10 cm of floor between them, and only the boxes overlap.
    assert.deepEqual(
        warningsOf(
            place('dining-table-round', 2100, 3300),
            place('armchair-club', 3010, 2420),
        ),
        [],
    );

    // Its corner is 30 mm from the table and well inside the box around it.
    const armchair = withCornerAt(
        place('armchair-club', 0, 0),
        onOval(TABLE, 45, 30),
    );
    const [back] = footprintOf(armchair);

    assert.ok(back.x < corner(TABLE, 0.5, 0.5).x - 100);
    assert.deepEqual(warningsOf(TABLE, armchair), []);
    // The same place beside a table that fills its box.
    assert.equal(
        warningsOf(
            { ...TABLE, libraryModelId: 'dining-table-rectangular' },
            armchair,
        ).length,
        1,
    );
});

await test('a real overlap with a round table is flagged along its outline', () => {
    const armchair = withCornerAt(
        place('armchair-club', 0, 0),
        onOval(TABLE, 45, -100),
    );
    const [warning, ...others] = warningsOf(TABLE, armchair);

    assert.equal(warning.kind, 'items_overlap');
    assert.deepEqual(others, []);

    for (const { x, y } of warning.area.flat()) {
        assert.ok(Math.hypot(x - TABLE.x, y - TABLE.y) <= 550.01);
    }

    // The quarter of a circle that is beyond the corner, counted in points.
    const [back] = footprintOf(armchair);
    let points = 0;

    for (let x = back.x + 2.5; x < 3600; x += 5) {
        for (let y = back.y + 2.5; y < 3100; y += 5) {
            points += Math.hypot(x - TABLE.x, y - TABLE.y) < 550 ? 25 : 0;
        }
    }

    assert.ok(Math.abs(areaOf(warning.area) - points) < 0.05 * points);
});

await test('touching a round item is not flagged, in any direction', () => {
    const oval = { width: 1600, depth: 900 };

    for (const change of [{}, oval, { ...oval, rotation: 37 }]) {
        const table = { ...TABLE, ...change };

        for (let degrees = 5; degrees < 90; degrees += 10) {
            const stool = (further) =>
                withCornerAt(
                    place('box', 0, 0, {
                        width: 400,
                        depth: 400,
                        rotation: table.rotation,
                    }),
                    onOval(table, degrees, further),
                );
            const count = (further) => warningsOf(table, stool(further)).length;

            assert.deepEqual(
                [count(1), count(-2), count(-40)],
                [0, 0, 1],
                `${degrees} degrees on ${JSON.stringify(change)}`,
            );
        }
    }
});

await test('two round items are compared by their real distance', () => {
    const beside = (distance) =>
        warningsOf(
            TABLE,
            place(
                'coffee-table-round',
                TABLE.x + distance * Math.cos(0.7),
                TABLE.y + distance * Math.sin(0.7),
            ),
        ).length;

    // They are 550 and 400 from their middle to the side.
    assert.deepEqual([951, 947, 935].map(beside), [0, 0, 1]);
});

await test('a round item stands against a wall and goes into it', () => {
    const at = (x) => warningsOf({ ...TABLE, x }).length;

    assert.deepEqual([at(600), at(596), at(585)], [0, 0, 1]);
    // Turned, the box of an oval would be in the wall and the oval is not.
    const oval = { ...TABLE, width: 1600, depth: 900, rotation: 45, x: 710 };

    assert.ok(Math.min(...footprintOf(oval).map(({ x }) => x)) < -150);
    assert.deepEqual(warningsOf(oval), []);
});

await test('a coffee table fits in the corner of a sofa with a chaise', () => {
    const sofa = place('sofa-chaise', 3000, 2500);
    // The free part is at the front left, 1741 wide and 699 deep.
    const table = (x, y) =>
        place('coffee-table-rectangular', x, y, { rotation: 0 });

    assert.deepEqual(warningsOf(sofa, table(2700, 2950)), []);
    assert.equal(warningsOf(sofa, table(2700, 2700)).length, 1);
    assert.equal(warningsOf(sofa, table(3100, 2950)).length, 1);
    // Turned with the sofa, it still fits.
    const turned = { ...sofa, rotation: 120 };
    const { x, y } = onPlan(turned, { x: -300, y: 450 });

    assert.deepEqual(warningsOf(turned, { ...table(x, y), rotation: 120 }), []);
});

await test('the parts of an outline are the whole outline', () => {
    for (const id of ['sofa-chaise', 'dining-table-round', 'box']) {
        const item = place(id, 1000, 2000, { rotation: 33 });
        const outline = outlineOf(item, MODELS);
        const parts = outlineParts(item, MODELS);

        assert.equal(parts.length, id === 'sofa-chaise' ? 2 : 1);
        assert.ok(signedArea([...outline]) * signedArea([...parts[0]]) > 0);
        assert.ok(Math.abs(areaOf(parts) - areaOf([outline])) < 1);
    }
});

await test('a model that the library does not know is a rectangle', () => {
    const item = { ...TABLE, libraryModelId: 'gone' };

    assert.deepEqual(outlineOf(item, MODELS), footprintOf(item));
});

await test('someone walks past a round table that leaves room at its corner', () => {
    /*
     * The table is in the only way through, between two walls of boxes that
     * end beside its corners. A box as large as the table closes it.
     */
    const plan = {
        ...withOpenings(HALL, { type: 'door', wallId: 'w0', offset: 700 }),
        rooms: [],
    };
    const table = place('dining-table-round', 600, 2500);
    const cupboard = itemOf({
        id: 'cupboard',
        x: 3600 + 50,
        y: 3500,
        width: 4600,
        depth: 1000,
    });
    // From the table to the corner of the cupboard at (1350, 3000).
    const gap = Math.hypot(1350 - 600, 3000 - 2500) - 550;
    const kinds = (one, walkwayWidth) =>
        findWalkways(
            { plan, items: [one, cupboard], settings: { walkwayWidth } },
            MODELS,
        ).warnings.map(({ kind }) => kind);

    assert.ok(gap > 340 && gap < 360);
    assert.deepEqual(kinds(table, 300), []);
    assert.deepEqual(kinds(table, 420), ['floor_cannot_be_reached']);
    // The corner of its box is 200 mm from the cupboard.
    assert.deepEqual(
        kinds({ ...table, libraryModelId: 'dining-table-rectangular' }, 300),
        ['floor_cannot_be_reached'],
    );
});

await test('a door opens past the empty corner of a round table', () => {
    const plan = withOpenings(HALL, { type: 'door', offset: 3000 });
    const count = (item) => findBlockedDoors(plan, [item], MODELS).length;
    // The door turns around (2600, 0) and is 800 wide. Straight between its
    // hinge and the table there is some space left, or none.
    const away = (space) => {
        const out = (800 + space + 550) * Math.SQRT1_2;

        return { ...TABLE, x: 2600 + out, y: out };
    };

    assert.equal(count(away(100)), 0);
    assert.equal(
        count({ ...away(100), libraryModelId: 'dining-table-rectangular' }),
        1,
    );
    assert.equal(count(away(-100)), 1);
});

await test('the empty corner of a round table is not clicked', () => {
    const chair = place('chair-wood', 2000, 2500);
    const home = { plan: HALL, items: [TABLE, chair] };
    const inCorner = corner(TABLE, 0.45, 0.45);

    assert.equal(itemAt([TABLE], inCorner, MODELS), undefined);
    assert.equal(findAt(home, inCorner, 1, MODELS), undefined);
    assert.equal(findAt(home, onOval(TABLE, 45, -5), 1, MODELS).id, TABLE.id);
    // In the free corner of the sofa too.
    const sofa = place('sofa-chaise', 3000, 2500);

    assert.equal(itemAt([sofa], corner(sofa, -0.3, 0.3), MODELS), undefined);
    assert.ok(itemAt([sofa], corner(sofa, 0.3, 0.3), MODELS));
    assert.ok(itemAt([sofa], corner(sofa, -0.3, -0.3), MODELS));
});

await test('a rectangle around a turned round table selects it', () => {
    const table = { ...TABLE, rotation: 45 };
    const bounds = { minX: 2440, minY: 1940, maxX: 3560, maxY: 3060 };
    const inside = (item) =>
        findInside({ plan: HALL, items: [item] }, bounds, MODELS).length;

    assert.equal(inside(table), 1);
    assert.equal(
        inside({ ...table, libraryModelId: 'dining-table-rectangular' }),
        0,
    );
});

await test('a measurement goes to a round table and not to the air beside it', () => {
    const measure = (pointer, more = {}) => {
        const { point, kind } = snapMeasure({
            pointer,
            plan: HALL,
            items: [TABLE],
            models: MODELS,
            tolerance: 100,
            ...more,
        });

        return [kind, point.x, point.y];
    };

    assert.equal(measure(corner(TABLE, 0.5, 0.5))[0], 'none');
    // To its real edge, to the millimetre.
    const [kind, x, y] = measure(onOval(TABLE, 30, 60));

    assert.equal(kind, 'itemEdge');
    assert.ok(Math.abs(Math.hypot(x - 3000, y - 2500) - 550) <= 0.8);
    // Where it is widest, so that its width can be measured.
    assert.deepEqual(measure({ x: 3570, y: 2530 }), ['itemEdge', 3550, 2500]);
    assert.deepEqual(
        measure({ x: 2440, y: 2540 }, { from: { x: 3550, y: 2500 } }),
        ['itemEdge', 2450, 2500],
    );
    // The shortest way from a point, which is towards the middle.
    const from = { x: 4200, y: 3400 };
    const [, endX, endY] = measure({ x: 3480, y: 2800 }, { from });
    const length = Math.hypot(endX - from.x, endY - from.y);

    assert.ok(Math.abs(length - (1500 - 550)) < 1);
    // Level with the start, it stops at the curve.
    assert.deepEqual(
        measure(
            { x: 3500, y: 2760 },
            { from: { x: 4200, y: 2750 }, isStraight: true },
        ),
        ['itemEdge', Math.round(3000 + Math.sqrt(550 ** 2 - 250 ** 2)), 2750],
    );
});

await test('snapping still goes by the box, so that things stand in line', () => {
    const others = { plan: HALL, items: [TABLE] };
    const box = {
        ...others,
        items: [{ ...TABLE, libraryModelId: 'dining-table-rectangular' }],
    };

    for (const [x, y] of [
        [4005, 2510],
        [3010, 1620],
        [3980, 3300],
        [480, 1000],
    ]) {
        const item = place('chair-wood', x, y);
        const placeIn = (home) => {
            const { x, y, rotation } = snapItem({
                item,
                others: home,
                models: MODELS,
                tolerance: 100,
            });

            return [x, y, rotation];
        };

        assert.deepEqual(placeIn(others), placeIn(box));
    }
});

await test('the outline is worked out from the stored size, also after a change', () => {
    const grown = { ...TABLE, width: 1600 };
    const lines = closedLine([...outlineOf(grown, MODELS)]);

    assert.ok(encloses(lines, { x: 3790, y: 2500 }));
    assert.ok(!encloses(lines, { x: 3700, y: 2900 }));
    assert.ok(
        !encloses(closedLine([...outlineOf(TABLE, MODELS)]), {
            x: 3560,
            y: 2500,
        }),
    );
});
