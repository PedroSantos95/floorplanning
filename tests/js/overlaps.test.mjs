import assert from 'node:assert/strict';
import test from 'node:test';
import { addItems } from '../../resources/js/editor/model/editItems.ts';
import { footprintOf } from '../../resources/js/editor/model/footprint.ts';
import { signedArea } from '../../resources/js/editor/model/geometry.ts';
import { doorSwing } from '../../resources/js/editor/model/openings.ts';
import {
    findOverlaps as findIn,
    overlapWith as partsWith,
    TOUCHING,
    verticalRange,
} from '../../resources/js/editor/model/overlaps.ts';
import {
    showingView,
    toScreen,
} from '../../resources/js/editor/model/viewport.ts';
import { freeze, itemOf, planOf, ROOM, withOpenings } from './plans.mjs';

/** Everything here is a rectangle. Other shapes are in `outline.test.mjs`. */
const MODELS = new Map();
const findOverlaps = (home, before) => findIn(home, MODELS, before);
const overlapWith = (item, polygon) => partsWith(item, polygon, MODELS)?.[0];

/** Every warning as its kind and the ids of what it is about. */
const found = (items, plan = ROOM) =>
    findOverlaps({ plan, items }).warnings.map(({ kind, about }) =>
        [kind, ...about.map(({ id }) => id)].join(' '),
    );
const areaOf = ({ area }) =>
    Math.round(area.reduce((sum, part) => sum + Math.abs(signedArea(part)), 0));
const at = (id, x, y, change = {}) => itemOf({ id, x, y, ...change });

await test('an item in a wall is flagged with the part that is in it', () => {
    // The wall at the top is 100 thick, so its face is at y = 50.
    const { warnings } = findOverlaps({
        plan: ROOM,
        items: [at('a', 2000, 310)],
    });

    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].kind, 'item_overlaps_wall');
    assert.deepEqual(warnings[0].about, [{ kind: 'item', id: 'a' }]);
    assert.equal(areaOf(warnings[0]), 600 * 40);
});

await test('an item in a corner has one warning for both walls', () => {
    const { warnings } = findOverlaps({
        plan: ROOM,
        items: [at('a', 300, 300)],
    });

    assert.equal(warnings.length, 1);
    // 600 by 600, of which 550 by 550 is free.
    assert.equal(areaOf(warnings[0]), 600 * 600 - 550 * 550);
});

await test('two items that overlap give one warning with the shared area', () => {
    const items = [at('a', 1000, 1000), at('b', 1400, 1500)];
    const { warnings } = findOverlaps({ plan: ROOM, items });

    assert.deepEqual(found(items), ['items_overlap a b']);
    assert.equal(areaOf(warnings[0]), 200 * 100);
});

await test('an item completely inside another one is flagged', () => {
    const large = { width: 2000, depth: 1500 };

    assert.deepEqual(found([at('a', 2000, 1700, large), at('b', 2000, 1700)]), [
        'items_overlap a b',
    ]);
});

await test('items that only touch each other or a wall are not flagged', () => {
    assert.deepEqual(
        found([at('a', 350, 350), at('b', 950, 350), at('c', 950, 950)]),
        [],
    );
});

await test('the tolerance counts for walls, items and heights', () => {
    const both = (by) => [
        found([at('a', 2000, 350 - by)]),
        found([at('a', 1000, 1000), at('b', 1600 - by, 1000)]),
        found([
            at('a', 1000, 1000),
            at('b', 1000, 1000, { elevation: 600 - by }),
        ]),
    ];

    assert.deepEqual(both(TOUCHING), [[], [], []]);
    assert.deepEqual(both(TOUCHING + 1), [
        ['item_overlaps_wall a'],
        ['items_overlap a b'],
        ['items_overlap a b'],
    ]);
});

await test('only the corner of a turned item enters another one', () => {
    const turned = at('b', 0, 1000, { rotation: 37 });
    const reach = Math.max(...footprintOf(turned).map(({ x }) => x));
    const beside = (gap) => [
        at('a', 2000, 1000),
        { ...turned, x: 1700 - Math.round(reach) + gap },
    ];

    // Their bounds overlap in the second case of each pair, their shapes not.
    assert.deepEqual(found(beside(-10)), []);
    assert.deepEqual(found(beside(60)), ['items_overlap a b']);
    assert.deepEqual(
        found([
            at('a', 1000, 1000, { rotation: 45 }),
            at('b', 1650, 1650, { rotation: 45 }),
        ]),
        [],
    );
});

await test('items standing against a wall at an angle only touch it', () => {
    const plan = planOf(
        [
            [0, 0],
            [3000, 2261],
        ],
        [[0, 1]],
    );
    const angle = (Math.atan2(2261, 3000) * 180) / Math.PI;
    const across = 50 + 300;
    const beside = (gap) =>
        at(
            'a',
            Math.round(
                1500 - Math.sin((angle * Math.PI) / 180) * (across + gap),
            ),
            Math.round(
                1130 + Math.cos((angle * Math.PI) / 180) * (across + gap),
            ),
            { rotation: Number(angle.toFixed(1)) },
        );

    assert.deepEqual(found([beside(0)], plan), []);
    assert.deepEqual(found([beside(-20)], plan), ['item_overlaps_wall a']);
});

await test('heights are compared', () => {
    const table = at('table', 2000, 1700, { height: 750 });
    const low = at('low', 2000, 1700, { height: 300 });
    const shelf = at('shelf', 2000, 1700, { elevation: 1200, height: 400 });

    assert.deepEqual(found([table, shelf]), []);
    assert.deepEqual(found([low, { ...table, elevation: 300 }]), []);
    assert.deepEqual(found([table, low]), ['items_overlap table low']);
});

await test('a lamp hangs from the ceiling of its room', () => {
    const lamp = at('lamp', 2000, 1700, { mount: 'ceiling', height: 900 });
    const table = at('table', 2000, 1700, { height: 750 });
    const tall = at('tall', 2000, 1700, { height: 2100 });

    assert.deepEqual(verticalRange(ROOM, lamp), { bottom: 1600, top: 2500 });
    assert.deepEqual(found([lamp, table]), []);
    assert.deepEqual(found([lamp, tall]), ['items_overlap lamp tall']);
    assert.deepEqual(found([{ ...lamp, y: 0 }]), ['item_overlaps_wall lamp']);

    // Under a lower ceiling the same lamp hangs into the table.
    const lower = {
        ...ROOM,
        walls: ROOM.walls.map((wall) => ({ ...wall, height: 1600 })),
    };

    assert.deepEqual(found([lamp, table], lower), ['items_overlap lamp table']);
    // Without walls there is still a ceiling.
    assert.deepEqual(
        found([lamp, table], { ...ROOM, walls: [], vertices: [] }),
        [],
    );
});

await test('rugs overlap nothing', () => {
    const rug = at('rug', 0, 0, { width: 3000, depth: 3000, height: 10 });

    assert.deepEqual(found([rug, at('a', 1000, 1000)]), []);
    assert.deepEqual(found([rug, { ...rug, id: 'other' }]), []);
});

await test('in a doorway an item is flagged only where there is wall', () => {
    const plan = withOpenings(ROOM, { type: 'door', offset: 2000 });
    const stands = (change) =>
        findOverlaps({ plan, items: [at('a', 2000, 0, change)] }).warnings;

    // The door is 800 wide and 2000 high.
    assert.deepEqual(stands({}), []);
    assert.deepEqual(stands({ width: 800, height: 2000 }), []);
    assert.equal(areaOf(stands({ width: 900 })[0]), 100 * 100);
    // Above the door there is wall again.
    assert.equal(areaOf(stands({ height: 2100 })[0]), 600 * 100);
});

await test('across a window an item is flagged below and above the opening', () => {
    // From 900 to 2100 above the floor.
    const plan = withOpenings(ROOM, { type: 'window', offset: 2000 });
    const across = (change) => found([at('a', 2000, 0, change)], plan);

    assert.deepEqual(across({ height: 600 }), ['item_overlaps_wall a']);
    assert.deepEqual(across({ elevation: 900, height: 1200 }), []);
    assert.deepEqual(across({ elevation: 900, height: 1300 }), [
        'item_overlaps_wall a',
    ]);
});

await test('a resized item is measured at its own size', () => {
    const items = [at('a', 1000, 1000), at('b', 1800, 1000)];

    assert.deepEqual(found(items), []);
    assert.deepEqual(found([items[0], { ...items[1], width: 1100 }]), [
        'items_overlap a b',
    ]);
});

await test('an item is compared with any polygon, such as the swing of a door', () => {
    const plan = withOpenings(ROOM, { type: 'door', offset: 2000 });
    const { area } = doorSwing(plan, plan.openings[0]);

    assert.equal(overlapWith(at('a', 3500, 3000), area), undefined);
    assert.ok(overlapWith(at('a', 2000, 400), area));
    // A hook around the item, which touches none of it.
    const hook = [
        [0, 0],
        [2000, 0],
        [2000, 100],
        [100, 100],
        [100, 2000],
        [0, 2000],
    ].map(([x, y]) => ({ x, y }));

    assert.equal(overlapWith(at('a', 1000, 1000), hook), undefined);
    assert.equal(
        Math.round(Math.abs(signedArea(overlapWith(at('a', 1000, 300), hook)))),
        600 * 100,
    );
});

/** The same numbers every time. */
function randomFrom(seed) {
    let state = seed;

    return (from, to) => {
        state = (state * 1103515245 + 12345) % 2147483648;

        return from + Math.floor((state / 2147483648) * (to - from + 1));
    };
}

const crowd = (random, count) =>
    Array.from({ length: count }, (_, index) =>
        at(`i${index}`, random(-500, 4700), random(-500, 4000), {
            rotation: random(0, 359),
            width: random(100, 900),
            depth: random(100, 900),
            height: random(20, 2400),
            mount: random(0, 5) === 0 ? 'ceiling' : 'floor',
        }),
    );

await test('checking only what changed finds the same as checking everything', () => {
    const random = randomFrom(7);
    let documents = freeze({
        plan: withOpenings(ROOM, { offset: 2000 }),
        items: crowd(random, 40),
    });
    let last = findOverlaps(documents);

    assert.ok(last.warnings.length > 20);

    for (let step = 0; step < 150; step++) {
        const { plan, items } = documents;
        const one = random(0, items.length - 1);
        const changed = [
            () => ({
                plan,
                items: items.map((item, index) =>
                    index === one || index === one + 3
                        ? { ...item, x: item.x + random(-400, 400) }
                        : item,
                ),
            }),
            () => ({ plan, items: items.filter((_, index) => index !== one) }),
            () => ({
                plan,
                items: addItems(items, [
                    { ...items[one], id: `n${step}`, x: random(0, 4000) },
                ]).items,
            }),
            () => ({
                plan: {
                    ...plan,
                    vertices: plan.vertices.map((vertex, index) =>
                        index === 0
                            ? { ...vertex, y: random(-300, 300) }
                            : vertex,
                    ),
                },
                items,
            }),
            () => ({ plan: { ...plan, sun: { northDeg: step } }, items }),
        ][step % 5]();

        documents = freeze(changed);
        last = findOverlaps(documents, last);
        assert.deepEqual(last.warnings, findOverlaps(documents).warnings);
    }
});

await test('warnings that did not change stay the same objects', () => {
    const items = [
        at('a', 1000, 1000),
        at('b', 1200, 1000),
        at('c', 3000, 3000),
    ];
    const before = findOverlaps({ plan: ROOM, items });
    const moved = findOverlaps(
        { plan: ROOM, items: [items[0], items[1], { ...items[2], x: 2900 }] },
        before,
    );

    assert.equal(moved.warnings[0], before.warnings[0]);
    assert.equal(
        findOverlaps({ plan: { ...ROOM, sun: { northDeg: 3 } }, items }, before)
            .warnings,
        before.warnings,
    );
});

await test('the overlap is as large as counting points says', () => {
    const random = randomFrom(3);
    const inside = (item, x, y) => {
        const turn = (-item.rotation * Math.PI) / 180;
        const [dx, dy] = [x - item.x, y - item.y];

        return (
            Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn)) <
                item.width / 2 &&
            Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn)) < item.depth / 2
        );
    };

    for (let round = 0; round < 60; round++) {
        const [a, b] = crowd(random, 2).map((item) => ({
            ...item,
            x: item.x % 500,
            y: item.y % 500,
        }));
        const shared = overlapWith(a, footprintOf(b));
        let points = 0;

        for (let x = -1200; x < 1200; x += 10) {
            for (let y = -1200; y < 1200; y += 10) {
                points += inside(a, x, y) && inside(b, x, y) ? 1 : 0;
            }
        }

        const area = shared ? Math.abs(signedArea(shared)) : 0;

        assert.ok(
            Math.abs(area - points * 100) < 9000,
            `${round}: ${area} and ${points * 100}`,
        );
    }
});

await test('a plan shows a warning without moving more than needed', () => {
    const size = { width: 1100, height: 800 };
    const view = { x: 100, y: 100, scale: 0.1 };
    const box = (minX, minY, side = 1000) => ({
        minX,
        minY,
        maxX: minX + side,
        maxY: minY + side,
    });
    const isSeen = (bounds, seen) => {
        const from = toScreen(seen, { x: bounds.minX, y: bounds.minY });
        const to = toScreen(seen, { x: bounds.maxX, y: bounds.maxY });

        return from.x >= 0 && from.y >= 0 && to.x <= 840 && to.y <= 800;
    };

    assert.equal(showingView(box(1000, 1000), view, size), view);

    for (const bounds of [box(9000, 1000), box(-9000, -20000)]) {
        const seen = showingView(bounds, view, size);

        assert.equal(seen.scale, view.scale);
        assert.ok(isSeen(bounds, seen));
    }

    const large = showingView(box(0, 0, 30000), view, size);

    assert.ok(large.scale < view.scale && isSeen(box(0, 0, 30000), large));
    // Far away, the plan comes closer.
    assert.ok(
        showingView(box(0, 0), { ...view, scale: 0.005 }, size).scale > 0.03,
    );
});
