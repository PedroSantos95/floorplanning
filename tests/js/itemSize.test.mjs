import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resizeItems } from '../../resources/js/editor/model/editItems.ts';
import { onPlan } from '../../resources/js/editor/model/footprint.ts';
import { distance } from '../../resources/js/editor/model/geometry.ts';
import {
    heldItems,
    heldSize,
    ITEM_AXES,
    outsideLimits,
    resized,
    sizeOf,
} from '../../resources/js/editor/model/itemSize.ts';
import { parseCentimetres } from '../../resources/js/editor/model/length.ts';
import {
    ITEM_SIDES,
    sideHandle,
    withSideMoved,
} from '../../resources/js/editor/model/resizeSide.ts';
import { snapSide } from '../../resources/js/editor/model/snapSide.ts';
import { EMPTY, freeze, itemOf } from './plans.mjs';

const read = (path) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LIBRARY = new Map(
    read('../../resources/library/catalogue.json').models.map((model) => [
        model.id,
        model,
    ]),
);
const TABLE = LIBRARY.get('dining-table-round');
const sizes = ({ width, depth, height }) => [width, depth, height];

await test('the server and the editor agree on the limits', () => {
    // SaveHomeTest.php sends the same cases to the server.
    const cases = Object.entries(read('../fixtures/item-sizes.json'));

    for (const [name, { model, size, outside, held }] of cases) {
        const { limits } = LIBRARY.get(model);

        assert.deepEqual(outsideLimits(size, limits), outside, name);
        assert.deepEqual(heldSize(size, limits), held, name);
    }
});

await test('without proportions one axis changes and stops at its limit', () => {
    const sofa = LIBRARY.get('sofa-two-seat');
    const to = (axis, length) => resized(sofa, axis, length, sofa, false);

    assert.deepEqual(to('width', 1800), {
        size: { width: 1800, depth: 900, height: 820 },
        range: { min: 1300, max: 2000 },
        isHeld: false,
    });
    assert.deepEqual(
        [to('width', 9999), to('width', -5), to('height', 1000.4)].map(
            ({ size, isHeld }) => [...sizes(size), isHeld],
        ),
        [
            [2000, 900, 820, true],
            [1300, 900, 820, true],
            [1600, 900, 1000, false],
        ],
    );
});

await test('in proportion all axes stop as soon as one is at its limit', () => {
    const to = (axis, length) => resized(TABLE, axis, length, TABLE, true);

    assert.deepEqual(to('width', 1140).size, {
        width: 1140,
        depth: 1140,
        height: 777,
    });
    // The height goes from 68 to 80 cm, so the width cannot reach 160 cm.
    assert.deepEqual(to('width', 1600), {
        size: { width: 1173, depth: 1173, height: 800 },
        range: { min: 997, max: 1173 },
        isHeld: true,
    });
    assert.deepEqual(sizes(to('depth', 100).size), [997, 997, 680]);
    assert.deepEqual(sizes(to('height', 800).size), [1173, 1173, 800]);
});

await test('proportions hold for every model, axis and length', () => {
    for (const model of LIBRARY.values()) {
        for (const axis of ITEM_AXES) {
            const { min, max } = model.limits[axis];
            let size = sizeOf(model);

            for (let step = 0; step <= 40; step++) {
                // Up and down, and beyond both limits.
                const share = ((step * 17) % 41) / 40;
                const wanted = min - 50 + share * (max - min + 100);
                const result = resized(size, axis, wanted, model, true);
                const factor = result.size[axis] / model[axis];

                size = result.size;
                assert.deepEqual(outsideLimits(size, model.limits), []);
                assert.equal(
                    result.isHeld,
                    Math.round(wanted) !== size[axis],
                    `${model.id} ${axis} ${wanted}`,
                );

                for (const other of ITEM_AXES) {
                    // Both are rounded, and it does not add up over the steps.
                    const error = 0.5 + (0.5 * model[other]) / model[axis];

                    assert.ok(
                        Math.abs(size[other] - model[other] * factor) <=
                            error + 1e-6,
                        `${model.id} ${axis} ${other}`,
                    );
                }
            }

            const back = resized(size, axis, model[axis], model, true);

            // A length that is much shorter than the others says less.
            if (model[axis] === Math.max(...sizes(model))) {
                assert.deepEqual(sizes(back.size), sizes(model));
            }
        }
    }
});

await test('proportions of the user are kept instead of those of the model', () => {
    const oval = { width: 1600, depth: 800, height: 750 };
    const { size } = resized(oval, 'width', 1500, TABLE, true);

    // 80 is near the smallest depth, but the height stops first.
    assert.deepEqual(sizes(size), [1500, 750, 703]);
    assert.deepEqual(
        sizes(resized(oval, 'width', 1600, TABLE, true).size),
        sizes(oval),
    );
});

await test('sizes from before the limits are held when a home is opened', () => {
    const items = freeze([
        itemOf({ id: 'a', libraryModelId: 'sofa-two-seat', width: 5000 }),
        itemOf({ id: 'b' }),
        itemOf({ id: 'c', libraryModelId: 'gone', width: 19000 }),
    ]);
    const held = heldItems(items, LIBRARY);

    assert.deepEqual(sizes(held[0]), [2000, 750, 650]);
    assert.deepEqual([held[1], held[2]], [items[1], items[2]]);
    assert.equal(heldItems(held, LIBRARY), held);
});

await test('the opposite side stays, also turned and when a drag is long', () => {
    for (const rotation of [0, 37, 90, 200.5]) {
        for (const side of ITEM_SIDES) {
            const isWidth = side === 'left' || side === 'right';
            const away = side === 'right' || side === 'front' ? -1 : 1;
            const opposite = (item) =>
                onPlan(
                    item,
                    isWidth
                        ? { x: (away * item.width) / 2, y: 0 }
                        : { x: 0, y: (away * item.depth) / 2 },
                );
            const start = itemOf({ x: 1234, y: -567, rotation, width: 701 });
            let [item, centre] = [start, start];

            for (let step = 1; step <= 200; step++) {
                const length = 300 + ((step * 137) % 900);
                const moved = withSideMoved(
                    item,
                    side,
                    { [isWidth ? 'width' : 'depth']: length },
                    centre,
                );

                [item] = resizeItems([item], new Map([[item.id, moved]])).items;
                centre = moved;
                assert.ok(Number.isInteger(item.x) && Number.isInteger(item.y));
                // Half a millimetre in both directions.
                assert.ok(distance(opposite(item), opposite(start)) <= 0.7072);
            }
        }
    }
});

await test('a typed size keeps the middle, and nothing new is no change', () => {
    const items = freeze([itemOf({ id: 'a', x: 10, y: 20 }), itemOf()]);
    const size = { width: 601, depth: 400, height: 2000 };
    const { items: result } = resizeItems(items, new Map([['a', size]]));

    assert.deepEqual(result[0], { ...items[0], ...size });
    assert.equal(result[1], items[1]);
    assert.equal(
        resizeItems(items, new Map([['a', sizeOf(items[0])]])).items,
        items,
    );
    assert.deepEqual(
        resizeItems(items, new Map([['a', { ...size, x: 500001 }]])),
        { refused: 'outside' },
    );
});

await test('handles are on the sides, and further out on a small item', () => {
    const item = itemOf({ x: 1000, y: 1000, width: 800, depth: 100 });
    const at = (side) => {
        const { x, y } = sideHandle({ ...item, rotation: 90 }, side, 180);

        return [Math.round(x), Math.round(y)];
    };

    // Turned by 90 degrees the front faces left and the right side is below.
    assert.deepEqual(ITEM_SIDES.map(at), [
        [1180, 1000],
        [1000, 1400],
        [820, 1000],
        [1000, 600],
    ]);
});

await test('a dragged side stops at whole centimetres', () => {
    const others = { plan: EMPTY, items: [] };
    const at = (width) =>
        snapSide({
            item: itemOf({ width }),
            side: 'left',
            others,
            tolerance: 120,
        });

    assert.deepEqual(
        [at(1234.4), at(1235.1)],
        [{ length: 1230 }, { length: 1240 }],
    );
});

await test('a typed size is in centimetres unless it says otherwise', () => {
    assert.deepEqual(
        ['60', '81,5', '1', '1.6 m', '755mm', '220 cm'].map(parseCentimetres),
        [600, 815, 10, 1600, 755, 2200],
    );
    assert.deepEqual(['', '0', '-5', 'wide'].map(parseCentimetres), [
        undefined,
        undefined,
        undefined,
        undefined,
    ]);
});
