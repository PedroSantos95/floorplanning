import assert from 'node:assert/strict';
import test from 'node:test';
import {
    footprintOf,
    frontOf,
    overlapDepth,
    rotationFacing,
} from '../../resources/js/editor/model/footprint.ts';
import {
    distance,
    distanceToSegment,
    dot,
    subtract,
} from '../../resources/js/editor/model/geometry.ts';
import { findOverlaps } from '../../resources/js/editor/model/overlaps.ts';
import { snapMove } from '../../resources/js/editor/model/selection.ts';
import { snapItem } from '../../resources/js/editor/model/snapItem.ts';
import { snapSide } from '../../resources/js/editor/model/snapSide.ts';
import { flatFaces } from '../../resources/js/editor/model/wallOutlines.ts';
import { drawWall } from '../../resources/js/editor/model/walls.ts';
import { EMPTY, freeze, itemOf, planOf, ROOM } from './plans.mjs';

/** Pixels in the editor, and the zoom of most tests. */
const PULL = 12;
const TOLERANCE = PULL / 0.1;

/** What README.md promises: a snapped item is at most this far in a wall. */
const MOST_INSIDE = 1;

const MODELS = new Map([
    ['box', { layer: 'beside' }],
    ['rug', { layer: 'under' }],
    ['lamp', { layer: 'above' }],
]);

const SOFA = itemOf({ id: 'sofa', width: 1600, depth: 900 });

function drag(item, { plan = EMPTY, items = [], ...more } = {}) {
    return snapItem({
        item,
        others: { plan, items },
        models: MODELS,
        tolerance: TOLERANCE,
        ...more,
    });
}

const at = ({ x, y, rotation }) => [x, y, rotation];
const itemPlace = ({ x, y, rotation }) => ({ x, y, rotation });

/** Every guide from its left or upper end. */
const guidesOf = ({ snap }) =>
    snap.guides.map(({ start, end }) => {
        const ends = [start, end].sort((a, b) => a.x - b.x || a.y - b.y);

        return ends.flatMap(({ x, y }) => [Math.round(x), Math.round(y)]);
    });

/** How far the nearest corner is from the line of a face. Below 0 is inside. */
function gapTo(face, item) {
    return Math.min(
        ...footprintOf(item).map((corner) =>
            dot(subtract(corner, face.start), face.normal),
        ),
    );
}

function assertTouches(face, item, most = 2) {
    const gap = gapTo(face, item);

    assert.ok(gap >= -0.01 && gap <= most, `the gap is ${gap}`);
}

const faceOf = (plan, wallId, side) =>
    flatFaces(plan).find((one) => one.wallId === wallId && one.side === side);

/** A free wall of 5 m that goes down to the right at an angle. */
const slanted = (degrees, thickness = 100) =>
    planOf(
        [
            [0, 0],
            [
                Math.round(5000 * Math.cos((degrees * Math.PI) / 180)),
                Math.round(5000 * Math.sin((degrees * Math.PI) / 180)),
            ],
        ],
        [[0, 1]],
        { thickness, height: 2500 },
    );

await test('faces are the real ones, cut to fit at the corners', () => {
    const plan = freeze({
        ...ROOM,
        walls: ROOM.walls.map((wall, index) => ({
            ...wall,
            thickness: index === 3 ? 300 : 100,
        })),
    });
    const top = faceOf(plan, 'w0', 'right');

    assert.deepEqual(
        [top.start, top.end],
        [
            { x: 150, y: 50 },
            { x: 4150, y: 50 },
        ],
    );
    assert.deepEqual([top.normal.x || 0, top.normal.y], [0, 1]);
    assert.equal(flatFaces(plan), flatFaces(plan));
});

await test('an item goes flat against the face, with its back to the wall', () => {
    for (const [wanted, expected] of [
        [
            [2003, 560],
            [2000, 500, 0],
        ],
        [
            [3641, 1801],
            [3700, 1800, 90],
        ],
        [
            [2003, 2950],
            [2000, 3000, 180],
        ],
        [
            [561, 1801],
            [500, 1800, 270],
        ],
        // On the outside of the same wall.
        [
            [2003, -560],
            [2000, -500, 180],
        ],
    ]) {
        const [x, y] = wanted;
        const snapped = drag({ ...SOFA, x, y, rotation: 45 }, { plan: ROOM });

        assert.deepEqual(at(snapped), expected);
        assert.equal(snapped.snap.kind, 'wall');
    }
});

await test('it touches the face of a thick wall and not the centre line', () => {
    const plan = planOf(
        [
            [0, 0],
            [5000, 0],
        ],
        [[0, 1]],
        {
            thickness: 375,
            height: 2500,
        },
    );
    const { y, rotation } = drag({ ...SOFA, x: 2500, y: 600 }, { plan });

    // The face is at 187.5, so half a millimetre is left.
    assert.deepEqual([y, rotation], [638, 0]);
});

await test('both sides of walls at any angle', () => {
    for (const degrees of [30, 7, 45, 63, 118, 151]) {
        const plan = slanted(degrees);

        for (const side of ['left', 'right']) {
            const face = faceOf(plan, 'w0', side);
            const half = (face.end.x - face.start.x) / 2;
            const middle = {
                x: face.start.x + half,
                y: face.start.y + (face.end.y - face.start.y) / 2,
            };
            const wanted = {
                ...SOFA,
                x: middle.x + face.normal.x * 520,
                y: middle.y + face.normal.y * 520,
            };
            const snapped = { ...wanted, ...drag(wanted, { plan }) };

            assertTouches(face, snapped);
            assert.ok(dot(frontOf(snapped), face.normal) > 0.99999);
            assert.ok(
                Number.isInteger(snapped.x) && Number.isInteger(snapped.y),
            );
        }
    }
});

await test('in a corner it touches both walls', () => {
    const wardrobe = itemOf({ width: 1000, depth: 600, x: 590, y: 400 });

    assert.deepEqual(at(drag(wardrobe, { plan: ROOM })), [550, 350, 0]);
    assert.equal(drag(wardrobe, { plan: ROOM }).snap.guides.length, 2);
});

await test('in a corner that is not square it touches both walls', () => {
    for (const degrees of [30, 60, 75, 110, 150]) {
        const angle = (degrees * Math.PI) / 180;
        const plan = planOf(
            [
                [5000, 0],
                [0, 0],
                [
                    Math.round(5000 * Math.cos(angle)),
                    Math.round(5000 * Math.sin(angle)),
                ],
            ],
            [
                [0, 1],
                [1, 2],
            ],
        );
        const [top, other] = flatFaces(plan).filter(({ normal, wallId }) =>
            wallId === 'w0' ? normal.y > 0 : dot(normal, { x: 1, y: 0 }) > 0,
        );
        // Flat on the first wall, 50 mm to the right of where it touches the other.
        const flat = itemOf({ width: 1000, depth: 600, x: 0, y: 351 });
        const beyond = gapTo(other, flat);
        const wanted = { ...flat, x: 50 - beyond / other.normal.x };
        const snapped = { ...wanted, ...drag(wanted, { plan }) };

        assert.equal(snapped.rotation, 0);
        assertTouches(top, snapped, 3);
        assertTouches(other, snapped, 3);
    }
});

await test('a wall comes before an item, and the nearer wall first', () => {
    const table = itemOf({ id: 'table', x: 1500, y: 1210 });
    // The item is 5 mm away and the wall 40 mm.
    const wanted = itemOf({ x: 1505, y: 390, width: 600, depth: 600 });
    const snapped = drag(wanted, { plan: ROOM, items: [table] });

    // The wall gives one direction and the item the other.
    assert.deepEqual(at(snapped), [1500, 350, 0]);
    assert.equal(snapped.snap.kind, 'wall');
    assert.equal(snapped.snap.guides.length, 2);

    const narrow = planOf(
        [
            [0, 0],
            [5000, 0],
            [0, 800],
            [5000, 800],
        ],
        [
            [0, 1],
            [2, 3],
        ],
    );
    const shelf = itemOf({ width: 1000, depth: 500, x: 2500 });

    assert.deepEqual(
        at(drag({ ...shelf, y: 390 }, { plan: narrow })),
        [2500, 300, 0],
    );
    assert.deepEqual(
        at(drag({ ...shelf, y: 410 }, { plan: narrow })),
        [2500, 500, 180],
    );
});

await test('items touch and line up, with a guide for each', () => {
    const sofa = { ...SOFA, x: 5000, y: 5000 };
    const table = itemOf({ id: 'table', width: 450, depth: 450 });
    const near = (x, y) => drag({ ...table, x, y }, { items: [sofa] });

    // Beside it, with the backs in one line.
    const beside = near(6060, 4790);
    assert.deepEqual(at(beside), [6025, 4775, 0]);
    assert.equal(beside.snap.kind, 'aligned');
    assert.deepEqual(guidesOf(beside), [
        // Along the side that they share, and along both backs.
        [5800, 4550, 5800, 5450],
        [4200, 4550, 6250, 4550],
    ]);

    // Beside it, level with its middle.
    assert.deepEqual(at(near(6060, 5030)), [6025, 5000, 0]);
    // In front of it, away from it, level with its left edge.
    assert.deepEqual(at(near(4440, 6204)), [4425, 6200, 0]);
    // Pulled out of it.
    assert.deepEqual(at(near(5960, 5030)), [6025, 5000, 0]);
});

await test('an item fits in the corner between two others', () => {
    const items = [
        itemOf({ id: 'a', x: 0, y: 0, width: 1000, depth: 600 }),
        itemOf({ id: 'b', x: 1000, y: -1000, width: 600, depth: 1000 }),
    ];

    assert.deepEqual(
        at(drag(itemOf({ x: 380, y: -640 }), { items })),
        [400, -600, 0],
    );
});

await test('items at an angle to each other touch without overlapping', () => {
    const other = itemOf({ id: 'o', rotation: 30, width: 1600, depth: 900 });

    for (let degrees = 0; degrees < 360; degrees += 10) {
        const angle = (degrees * Math.PI) / 180;
        const item = itemOf({ width: 700, depth: 500 });
        let away = 2000;

        while (
            overlapDepth(
                {
                    ...item,
                    x: away * Math.cos(angle),
                    y: away * Math.sin(angle),
                },
                other,
            ) < 40
        ) {
            away -= 5;
        }

        const wanted = {
            ...item,
            x: away * Math.cos(angle),
            y: away * Math.sin(angle),
        };
        const snapped = { ...wanted, ...drag(wanted, { items: [other] }) };

        assert.ok(overlapDepth(snapped, other) <= 0.01, `at ${degrees}`);
    }
});

await test('lining up with one item does not push it into another', () => {
    // Level with the far one would be 60 mm into the near one, at the corner.
    const near = itemOf({ id: 'near', x: 0, y: 1000 });
    const far = itemOf({ id: 'far', x: 560, y: 3000 });
    const wanted = itemOf({ x: 640, y: 1000 });
    const snapped = drag(wanted, { items: [near, far] });

    assert.deepEqual(at(snapped), [600, 1000, 0]);
});

await test('rugs and ceiling lamps line up but are not pushed away', () => {
    const table = itemOf({
        id: 'table',
        x: 3000,
        y: 3000,
        width: 1600,
        depth: 900,
    });
    const rug = itemOf({ libraryModelId: 'rug', width: 2000, depth: 1400 });
    const lamp = itemOf({ libraryModelId: 'lamp', width: 420, depth: 420 });

    for (const flat of [rug, lamp]) {
        // Just over the edge, where anything else would be moved out.
        const reach = (flat.width + table.width) / 2;
        const over = { ...flat, x: 3000 + reach - 50, y: 3570 };
        const snapped = drag(over, { items: [table] });

        assert.ok(overlapDepth({ ...over, ...snapped }, table) >= 50);
        // Level with its middle.
        assert.deepEqual(
            at(drag({ ...flat, x: 3040, y: 2990 }, { items: [table] })),
            [3000, 3000, 0],
        );
        // And the table is not pushed away from them.
        assert.deepEqual(
            at(
                drag(
                    { ...table, x: 3000 + reach - 50, y: 3600 },
                    { items: [{ ...flat, x: 3000, y: 3000 }] },
                ),
            ).slice(0, 1),
            [3000 + reach - 50],
        );
        assert.equal(
            drag({ ...flat, x: 2000, y: 60 + flat.depth / 2 }, { plan: ROOM })
                .y,
            50 + flat.depth / 2,
        );
    }

    const box = { ...rug, libraryModelId: 'box', x: 4750, y: 3570 };

    assert.equal(drag(box, { items: [table] }).x, 4800);
});

await test('it turns only when it is first brought to a wall', () => {
    // Turned by hand to 15 degrees while it stood on the wall.
    const from = itemOf({
        width: 800,
        depth: 700,
        x: 2000,
        y: 400,
        rotation: 15,
    });
    const along = drag({ ...from, x: 2600, y: 420 }, { plan: ROOM, from });

    assert.equal(along.rotation, 15);
    assertTouches(faceOf(ROOM, 'w0', 'right'), { ...from, ...along });

    // A new drag from there keeps it too, also away and back in one drag.
    const later = { ...from, ...along };
    const again = drag({ ...later, x: 1500 }, { plan: ROOM, from: later });

    assert.equal(again.rotation, 15);
    assertTouches(faceOf(ROOM, 'w0', 'right'), { ...from, ...again });
    assert.equal(
        drag({ ...later, y: 1500 }, { plan: ROOM, from: later }).rotation,
        15,
    );
    // Another wall turns it, and so does this one when it comes from the room.
    assert.equal(
        drag({ ...later, x: 3790, y: 1800 }, { plan: ROOM, from: later })
            .rotation,
        90,
    );
    assert.equal(
        drag({ ...later, y: 410 }, { plan: ROOM, from: { ...later, y: 1500 } })
            .rotation,
        0,
    );
});

await test('turned on the spot it still stands at the wall, in it or off it', () => {
    for (const size of [
        { width: 1600, depth: 900 },
        { width: 960, depth: 2060 },
    ]) {
        const from = itemOf({
            ...size,
            x: 2000,
            y: 50 + size.depth / 2,
            rotation: 90,
        });

        assert.equal(
            drag({ ...from, x: 2300 }, { plan: ROOM, from }).rotation,
            90,
        );
    }
});

await test('a wall that is divided by another one is still the same wall', () => {
    const joined = drawWall(
        planOf(
            [
                [0, 0],
                [6000, 0],
            ],
            [[0, 1]],
        ),
        { x: 3000, y: 0 },
        { x: 3000, y: -3000 },
        { thickness: 100, height: 2500 },
    ).plan;

    assert.equal(joined.walls.length, 3);

    const from = itemOf({ x: 1000, y: 416, rotation: 15 });

    assert.equal(
        drag({ ...from, x: 5000 }, { plan: joined, from }).rotation,
        15,
    );
});

await test('in a corner it does not waver between the two walls', () => {
    const chair = itemOf({ width: 880, depth: 860 });
    let before;
    const rotations = [
        [1500, 500],
        [900, 490],
        [520, 520],
        [491, 540],
        [489, 500],
        [530, 485],
    ].map(([x, y]) => {
        before = drag({ ...chair, x, y }, { plan: ROOM, before });

        return before.rotation;
    });

    assert.deepEqual(rotations, [0, 0, 0, 0, 0, 0]);
    // Further along the other wall it turns.
    assert.equal(
        drag({ ...chair, x: 490, y: 1500 }, { plan: ROOM, before }).rotation,
        270,
    );
});

await test('nothing is further from the pointer than the tolerance', () => {
    let seed = 7;
    const random = (most) => {
        seed = (seed * 16807) % 2147483647;

        return (seed / 2147483647) * most;
    };
    const plan = drawWall(
        ROOM,
        { x: 0, y: 2000 },
        { x: 4200, y: 900 },
        {
            thickness: 150,
            height: 2500,
        },
    ).plan;
    const items = Array.from({ length: 12 }, (_, index) =>
        itemOf({
            id: `i${index}`,
            x: Math.round(random(4200)),
            y: Math.round(random(3500)),
            rotation: [0, 90, 345.3, 14.7][index % 4],
            width: 300 + Math.round(random(900)),
        }),
    );
    let snaps = 0;

    for (const scale of [0.002, 0.02, 0.1, 0.5, 2]) {
        const tolerance = PULL / scale;

        for (let time = 0; time < 1500; time++) {
            const wanted = itemOf({
                x: random(5000) - 400,
                y: random(4300) - 400,
                rotation: Math.round(random(3599)) / 10,
                width: 300 + Math.round(random(1500)),
                depth: 300 + Math.round(random(700)),
            });
            const snapped = drag(wanted, { plan, items, tolerance });

            snaps += snapped.snap ? 1 : 0;
            assert.ok(
                distance(snapped, wanted) <= Math.min(tolerance, 500) + 1e-6 ||
                    // Only the rounding to whole millimetres.
                    (!snapped.snap && distance(snapped, wanted) <= 0.71),
                `${distance(snapped, wanted)} at ${scale}`,
            );
            assert.ok(
                Number.isInteger(snapped.x) && Number.isInteger(snapped.y),
            );

            if (snapped.wall) {
                const gap = gapTo(snapped.wall, { ...wanted, ...snapped });

                assert.ok(gap >= -MOST_INSIDE, `${-gap} in the wall`);
            }
        }
    }

    assert.ok(snaps > 1000);
});

await test('a snapped item gives no warning in the fit checks', () => {
    for (let degrees = 1; degrees < 180; degrees += 3) {
        const plan = slanted(degrees, 115);
        const face = faceOf(plan, 'w0', degrees % 2 ? 'left' : 'right');
        const middle = {
            x: (face.start.x + face.end.x) / 2,
            y: (face.start.y + face.end.y) / 2,
        };
        const place = (id, along, out, size) => {
            const wanted = itemOf({
                id,
                ...size,
                x: middle.x + face.along.x * along + face.normal.x * out,
                y: middle.y + face.along.y * along + face.normal.y * out,
            });

            return (items) => ({
                ...wanted,
                ...itemPlace(drag(wanted, { plan, items })),
            });
        };
        const sofa = place('a', 0, 400, { width: 1600, depth: 900 })([]);
        const table = place('b', 1000, 260, { width: 450, depth: 450 })([sofa]);

        assert.ok(overlapDepth(sofa, table) > -2, 'they touch');
        assert.deepEqual(
            findOverlaps({ plan, items: [sofa, table] }, new Map()).warnings,
            [],
            `at ${degrees} degrees`,
        );
    }
});

await test('with nothing near it lands on whole centimetres', () => {
    const wanted = itemOf({ x: 1234.4, y: 987.6, rotation: 33 });

    assert.deepEqual(drag(wanted), { x: 1230, y: 990, rotation: 33 });
    // Close up a centimetre would be a jump.
    assert.deepEqual(drag(wanted, { tolerance: 6 }), {
        x: 1234,
        y: 988,
        rotation: 33,
    });
});

await test('items behind a wall or far away are not lined up with', () => {
    const wall = planOf(
        [
            [0, 0],
            [5000, 0],
        ],
        [[0, 1]],
    );
    const wanted = itemOf({ x: 2530, y: 1500 });

    assert.equal(
        drag(wanted, {
            plan: wall,
            items: [itemOf({ id: 'b', x: 2500, y: 900 })],
        }).x,
        2500,
    );
    assert.equal(
        drag(wanted, {
            plan: wall,
            items: [itemOf({ id: 'b', x: 2500, y: -900 })],
        }).snap,
        undefined,
    );
    assert.equal(
        drag(wanted, { items: [itemOf({ id: 'b', x: 2500, y: 9000 })] }).snap,
        undefined,
    );
});

await test('a group snaps by the grabbed item and is not turned', () => {
    const items = freeze([
        itemOf({ id: 'a', x: 2000, y: 1500, rotation: 90, width: 1000 }),
        itemOf({ id: 'b', x: 3000, y: 1700 }),
    ]);
    const { by, snap } = snapMove({
        documents: { plan: ROOM, items },
        selection: items.map(({ id }) => ({ kind: 'item', id })),
        grabbed: { x: 2000, y: 1500 },
        by: { x: 3, y: -930 },
        models: MODELS,
        tolerance: TOLERANCE,
    });

    // Its side of 100 cm stands square to the wall.
    assert.deepEqual(by, { x: 0, y: -950 });
    assert.equal(snap.kind, 'wall');
});

await test('a dragged side stops at a wall, and level with another item', () => {
    const side = (item, name, more) =>
        snapSide({
            item,
            side: name,
            others: { plan: EMPTY, items: [], ...more },
            tolerance: TOLERANCE,
        });
    const shelf = itemOf({ x: 2000, y: 1000, width: 1000, depth: 1840 });

    // The back is at 80 and the wall at 50.
    const wall = side(shelf, 'back', { plan: ROOM });
    assert.equal(wall.length, 1870);
    assert.equal(wall.snap.kind, 'wall');
    assert.deepEqual(wall.snap.point, { x: 2000, y: 50 });

    const other = itemOf({ id: 'o', x: 4000, y: 1500 });
    const level = side(shelf, 'front', { items: [other] });
    assert.equal(level.length, 1720);
    assert.equal(level.snap.kind, 'aligned');
    assert.equal(side(shelf, 'right', { items: [other] }).snap, undefined);
    assert.deepEqual(side({ ...shelf, width: 1003 }, 'right'), {
        length: 1000,
    });
});

await test('a side dragged to a wall at 30 degrees does not enter it', () => {
    const plan = slanted(30, 115);
    const face = faceOf(plan, 'w0', 'left');
    const item = itemOf({
        rotation: rotationFacing(face.normal),
        width: 900,
        depth: 700,
        x: (face.start.x + face.end.x) / 2 + face.normal.x * 400,
        y: (face.start.y + face.end.y) / 2 + face.normal.y * 400,
    });
    const { length, snap } = snapSide({
        item,
        side: 'back',
        others: { plan, items: [] },
        tolerance: TOLERANCE,
    });
    const by = length - item.depth;
    const moved = {
        ...item,
        depth: length,
        x: item.x - (face.normal.x * by) / 2,
        y: item.y - (face.normal.y * by) / 2,
    };

    assert.equal(snap.kind, 'wall');
    assertTouches(face, moved);
});

await test('it stays quick with 200 items and 100 walls', () => {
    let plan = EMPTY;

    for (let row = 0; row <= 4; row++) {
        plan = drawWall(
            plan,
            { x: 0, y: row * 4000 },
            { x: 40000, y: row * 4000 },
            { thickness: 100, height: 2500 },
        ).plan;
    }

    for (let column = 0; column <= 10; column++) {
        plan = drawWall(
            plan,
            { x: column * 4000, y: 0 },
            { x: column * 4000, y: 16000 },
            { thickness: 100, height: 2500 },
        ).plan;
    }

    const items = Array.from({ length: 200 }, (_, index) =>
        itemOf({
            id: `i${index}`,
            x: 500 + (index % 20) * 1950,
            y: 700 + Math.floor(index / 20) * 1500,
        }),
    );

    assert.ok(plan.walls.length >= 90);

    const times = Array.from({ length: 200 }, (_, index) => {
        const start = performance.now();

        drag(
            { ...SOFA, x: 300 + index * 190, y: 5000 + index * 13 },
            { plan, items },
        );

        return performance.now() - start;
    }).sort((a, b) => a - b);

    // A frame has 16 ms. This leaves room for a slow computer.
    assert.ok(times[100] < 8, `half of the calls take ${times[100]} ms`);
    console.log(
        `median ${times[100].toFixed(2)} ms, 95% ${times[190].toFixed(2)} ms`,
    );
});

await test('the sides of an item reach the wall and not only its corners', () => {
    const face = faceOf(slanted(30), 'w0', 'right');
    const { x, y } = {
        x: (face.start.x + face.end.x) / 2 + face.normal.x * 460,
        y: (face.start.y + face.end.y) / 2 + face.normal.y * 460,
    };
    const item = { ...SOFA, x, y };
    const snapped = { ...item, ...drag(item, { plan: slanted(30) }) };
    const [left, right] = footprintOf(snapped);

    assert.ok(distanceToSegment(left, face) < 2.5);
    assert.ok(distanceToSegment(right, face) < 2.5);
});
