import assert from 'node:assert/strict';
import test from 'node:test';
import { footprintOf } from '../../resources/js/editor/model/footprint.ts';
import {
    signedArea,
    closedLine,
    encloses,
} from '../../resources/js/editor/model/geometry.ts';
import { doorSwing } from '../../resources/js/editor/model/openings.ts';
import { findReach } from '../../resources/js/editor/model/reach.ts';
import {
    findBlockedDoors,
    findWalkways,
} from '../../resources/js/editor/model/walkways.ts';
import { freeze, itemOf, planOf, ROOM, withOpenings } from './plans.mjs';

const MODELS = new Map([
    ['box', { layer: 'beside' }],
    ['bed-double', { layer: 'beside' }],
    ['rug-runner', { layer: 'under' }],
    ['ceiling-lamp-pendant', { layer: 'above' }],
]);

/** A door in the wall at the top, that opens into the room. */
const DOOR = { type: 'door', wallId: 'w0', offset: 700 };
const BEDROOM = freeze({
    ...withOpenings(ROOM, DOOR),
    rooms: [{ id: 'r0', x: 2100, y: 1750, name: 'bedroom' }],
});
/** Its floor runs from 50 to 4150 and from 50 to 3450. */
const FLOOR = 4100 * 3400;

const check = (items, { plan = BEDROOM, width = 600, before } = {}) =>
    findWalkways(
        { plan, items, settings: { walkwayWidth: width } },
        MODELS,
        before,
    );
const kinds = (...given) => check(...given).warnings.map(({ kind }) => kind);
const areaOf = (outlines) =>
    outlines.reduce((sum, points) => sum + signedArea(points), 0);
const isIn = (outlines, x, y) =>
    encloses(
        outlines.flatMap((points) => closedLine(points)),
        { x, y },
    );
/** It leaves a gap of this width to the wall on the right, and none on the left. */
const bedAcross = (gap, change = {}) =>
    itemOf({
        id: 'bed',
        libraryModelId: 'bed-double',
        x: 50 + (4100 - gap) / 2,
        y: 1800,
        width: 4100 - gap,
        depth: 900,
        ...change,
    });

await test('all floor of an empty room can be reached', () => {
    const { reach, warnings } = check([]);

    assert.deepEqual(warnings, []);
    assert.equal(reach.rooms.length, 1);
    assert.equal(reach.rooms[0].isEntered, true);
    assert.deepEqual(reach.rooms[0].unreached, []);
    assert.ok(Math.abs(areaOf(reach.rooms[0].reached) - FLOOR) < 0.02 * FLOOR);
});

await test('a gap of 550 mm is too narrow and one of 650 mm is wide enough', () => {
    const { warnings, reach } = check([bedAcross(550)]);

    assert.deepEqual(
        warnings.map(({ kind, roomName }) => [kind, roomName]),
        [['floor_cannot_be_reached', 'bedroom']],
    );
    assert.deepEqual(
        warnings[0].about.map(({ kind, id }) => `${kind} ${id}`).sort(),
        ['wall w0', 'wall w1', 'wall w2', 'wall w3'],
    );
    // Behind the bed, and not the side of the door.
    assert.ok(isIn(warnings[0].area, 2000, 3000));
    assert.ok(!isIn(warnings[0].area, 2000, 800));
    assert.ok(isIn(reach.rooms[0].reached, 2000, 800));
    assert.deepEqual(kinds([bedAcross(650)]), []);
});

await test('the width of the walkway counts', () => {
    assert.deepEqual(kinds([bedAcross(650)], { width: 900 }), [
        'floor_cannot_be_reached',
    ]);
    assert.deepEqual(kinds([bedAcross(950)], { width: 900 }), []);
    assert.deepEqual(kinds([bedAcross(550)], { width: 500 }), []);
});

/*
 * A gap between two long boxes across a room, at any angle and place. It
 * is the only way from the door to the other half.
 */
const HALL = freeze(
    withOpenings(
        planOf(
            [
                [0, 0],
                [5000, 0],
                [5000, 5500],
                [0, 5500],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 0],
            ],
        ),
        { type: 'door', wallId: 'w0', offset: 2500 },
    ),
);

function gapAt(gap, degrees, shift) {
    const angle = (degrees * Math.PI) / 180;
    const away = gap / 2 + 3500;

    return [-1, 1].map((side) =>
        itemOf({
            id: `box${side}`,
            // Not rounded, so that the gap is exactly as wide as it says.
            x: 2500 + shift.x + side * away * Math.cos(angle),
            y: 2800 + shift.y + side * away * Math.sin(angle),
            rotation: (degrees + 360) % 360,
            width: 7000,
            depth: 700,
        }),
    );
}

await test('the limit holds at every angle and between the cells', () => {
    for (const degrees of [0, 7, 15, 22.5, 33, 45, -12, -30, -45]) {
        for (const [x, y] of [
            [0, 0],
            [3, 11],
            [12.5, 12.5],
            [19, 6],
            [31, -8],
        ]) {
            const about = `${degrees} degrees, ${x} ${y}`;
            const found = (gap) =>
                kinds(gapAt(gap, degrees, { x, y }), { plan: HALL });

            for (const gap of [300, 550, 570]) {
                assert.deepEqual(
                    found(gap),
                    ['floor_cannot_be_reached'],
                    `${gap} at ${about}`,
                );
            }

            for (const gap of [600, 601, 625, 650]) {
                assert.deepEqual(found(gap), [], `${gap} at ${about}`);
            }
        }
    }
});

await test('a rotated bed is measured where its corners are', () => {
    // Its nearest corner decides how wide the gap to the wall is.
    const bed = bedAcross(0, { x: 0, width: 3700, rotation: 8 });
    const right = Math.max(...footprintOf(bed).map(({ x }) => x));
    const withGap = (gap) => [{ ...bed, x: 4150 - gap - right }];

    assert.deepEqual(kinds(withGap(550)), ['floor_cannot_be_reached']);
    assert.deepEqual(kinds(withGap(650)), []);
});

await test('people walk around an island', () => {
    const island = itemOf({ x: 2100, y: 1900, width: 1200, depth: 900 });
    const { warnings, reach } = check([island]);

    assert.deepEqual(warnings, []);
    assert.deepEqual(reach.rooms[0].unreached, []);
    // The island is a hole in the floor.
    assert.ok(!isIn(reach.rooms[0].reached, 2100, 1900));
    assert.ok(isIn(reach.rooms[0].reached, 2100, 3000));
});

await test('rugs and lamps on the ceiling do not block walking', () => {
    const rug = itemOf({
        id: 'rug',
        libraryModelId: 'rug-runner',
        x: 3800,
        y: 1800,
        width: 700,
        depth: 1500,
        height: 10,
    });
    const lamp = itemOf({
        id: 'lamp',
        libraryModelId: 'ceiling-lamp-pendant',
        x: 3800,
        y: 1800,
        height: 1500,
        mount: 'ceiling',
    });
    const shelf = itemOf({ id: 'shelf', x: 3800, y: 1800, elevation: 2000 });

    assert.deepEqual(kinds([bedAcross(650), rug, lamp, shelf]), []);
    assert.deepEqual(
        check([bedAcross(550), rug, lamp]).reach.rooms[0].unreached,
        check([bedAcross(550)]).reach.rooms[0].unreached,
    );
    // The same box on the floor is in the way.
    assert.deepEqual(kinds([bedAcross(650), { ...shelf, elevation: 0 }]), [
        'floor_cannot_be_reached',
    ]);
});

await test('only a part of about a square metre is a warning', () => {
    // Behind the bed the floor is 4.1 m wide.
    const behind = (depth) => kinds([bedAcross(0, { y: 3450 - depth - 450 })]);

    assert.deepEqual(behind(220), []);
    assert.deepEqual(behind(270), ['floor_cannot_be_reached']);
});

await test('a room without a door is reported once and not as floor', () => {
    const { warnings, reach } = check([bedAcross(550)], {
        plan: { ...BEDROOM, openings: [] },
    });

    assert.deepEqual(
        warnings.map(({ kind, area, isFloor }) => [kind, area, isFloor]),
        [['room_has_no_door', [], undefined]],
    );
    // A window is no way in.
    assert.deepEqual(
        kinds([], { plan: withOpenings(ROOM, { sill: 0, height: 2000 }) }),
        ['room_has_no_door'],
    );
    assert.ok(isIn(reach.rooms[0].unreached, 2000, 800));
});

await test('a room whose only door is blocked cannot be entered', () => {
    const wide = { width: 1600, depth: 600 };

    for (const [name, item, isBlocked] of [
        ['inside', itemOf({ x: 700, y: 360, ...wide }), true],
        [
            'in the doorway',
            itemOf({ x: 700, y: 0, width: 800, depth: 60 }),
            true,
        ],
        ['outside', itemOf({ x: 700, y: -360, ...wide }), true],
        ['far enough outside', itemOf({ x: 700, y: -960, ...wide }), false],
        [
            'beside it',
            itemOf({ x: 1450, y: 360, width: 600, depth: 600 }),
            false,
        ],
    ]) {
        const { warnings } = check([item]);

        assert.equal(
            warnings.some(({ kind }) => kind === 'room_cannot_be_entered'),
            isBlocked,
            name,
        );
        assert.ok(
            !warnings.some(({ kind }) => kind === 'floor_cannot_be_reached'),
            name,
        );
    }
});

await test('the state of a warning does not depend on the ids of the items', () => {
    // A copy of a variant has the same items with other ids, and what was
    // dismissed has to stay dismissed there.
    const stateWith = (id, change) =>
        check([
            itemOf({ id, x: 700, y: 360, width: 1600, depth: 600, ...change }),
        ]).warnings.find(({ kind }) => kind === 'room_cannot_be_entered').state;

    assert.equal(stateWith('original'), stateWith('copy'));
    assert.notEqual(stateWith('original'), stateWith('original', { y: 370 }));
});

await test('a door may be narrower than the walkway', () => {
    // The door is 800 wide, and a wheelchair needs 900 to move around.
    assert.deepEqual(kinds([], { width: 900 }), []);
});

/** Two rooms with a door between them, and one into the first. */
const FLAT = freeze({
    ...withOpenings(
        planOf(
            [
                [0, 0],
                [4000, 0],
                [8000, 0],
                [8000, 4000],
                [4000, 4000],
                [0, 4000],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 4],
                [4, 5],
                [5, 0],
                [1, 4],
            ],
        ),
        { type: 'door', wallId: 'w0', offset: 2000 },
        // It runs down, so its left side is the room on the right.
        { type: 'door', wallId: 'w6', offset: 2000, swing: 'left' },
    ),
    rooms: [
        { id: 'r0', x: 2000, y: 2000, name: 'hall' },
        { id: 'r1', x: 6000, y: 2000, name: 'study' },
    ],
});

await test('only rooms that have changed are worked out again', () => {
    const items = [
        itemOf({ id: 'a', x: 1000, y: 3000 }),
        itemOf({ id: 'b', x: 7000, y: 3000 }),
    ];
    const before = check(items, { plan: FLAT });
    const outlinesOf = ({ reach }, name) =>
        reach.rooms.find(({ room }) => room.details.name === name).reached;
    const moved = check([items[0], { ...items[1], x: 6900 }], {
        plan: FLAT,
        before,
    });

    assert.equal(outlinesOf(moved, 'hall'), outlinesOf(before, 'hall'));
    assert.notEqual(outlinesOf(moved, 'study'), outlinesOf(before, 'study'));

    const wider = check(items, { plan: FLAT, before, width: 700 });

    assert.notEqual(outlinesOf(wider, 'hall'), outlinesOf(before, 'hall'));

    // A new name is used without working anything out.
    const renamed = check(items, {
        plan: {
            ...FLAT,
            rooms: [{ ...FLAT.rooms[0], name: 'lobby' }, FLAT.rooms[1]],
        },
        before,
    });

    assert.equal(outlinesOf(renamed, 'lobby'), outlinesOf(before, 'hall'));
});

await test('the result of the last check never changes the answer', () => {
    let before;

    for (let step = 0; step < 40; step++) {
        const items = [
            itemOf({
                id: 'a',
                x: 3000 + step * 60,
                y: 2000,
                rotation: step * 9,
                width: 1200,
            }),
            itemOf({ id: 'b', x: 6500, y: 1500 + step * 30, width: 2600 }),
        ];
        const next = check(items, { plan: FLAT, before });

        assert.deepEqual(next.warnings, check(items, { plan: FLAT }).warnings);
        before = next;
    }
});

const blocked = (items, plan = FLAT) =>
    findBlockedDoors(plan, items, MODELS).map(({ about, roomName }) =>
        [...about.map(({ id }) => id), roomName].join(' '),
    );

await test('an item in the swing of a door blocks it', () => {
    // The second door is in the wall at x 4000, from y 1600 to 2400.
    const wardrobe = itemOf({ id: 'w', x: 4500, y: 2000 });
    const [warning] = findBlockedDoors(FLAT, [wardrobe], MODELS);

    assert.deepEqual(blocked([wardrobe]), ['w o1 study']);
    assert.deepEqual(warning.area, [doorSwing(FLAT, FLAT.openings[1]).area]);

    // Flipped to the other side it is free.
    const flipped = {
        ...FLAT,
        openings: [
            FLAT.openings[0],
            { ...FLAT.openings[1], swing: 'right', hinge: 'right' },
        ],
    };

    assert.deepEqual(blocked([wardrobe], flipped), []);
    assert.deepEqual(blocked([{ ...wardrobe, x: 3500 }], flipped), [
        'w o1 hall',
    ]);
});

await test('an item in the doorway blocks it from either side', () => {
    const inDoorway = itemOf({ id: 'd', x: 3850, y: 2000, width: 250 });
    const [warning] = findBlockedDoors(FLAT, [inDoorway], MODELS);

    assert.deepEqual(blocked([inDoorway]), ['d o1 study']);
    assert.equal(warning.area.length, 2);
    // Against the wall beside the door, or only touching the doorway.
    assert.deepEqual(blocked([{ ...inDoorway, x: 3825 }]), []);
    assert.deepEqual(blocked([itemOf({ x: 4350, y: 2705 })]), []);
});

await test('what lies flat or hangs above a door does not block it', () => {
    const at = { x: 4500, y: 2000 };
    const lamp = { ...at, mount: 'ceiling' };

    assert.deepEqual(blocked([itemOf({ ...at, height: 10 })]), []);
    assert.deepEqual(blocked([itemOf({ ...lamp, height: 300 })]), []);
    // The ceiling is at 2500 and the door is 2000 high.
    assert.deepEqual(blocked([itemOf({ ...lamp, height: 900 })]), [
        'i0 o1 study',
    ]);
});

await test('a door without a named room has no name', () => {
    const plan = { ...FLAT, rooms: [FLAT.rooms[0]] };
    const item = itemOf({ id: 'a', x: 4500, y: 2000 });

    // The room behind the door gives the name when the first one has none.
    assert.equal(findBlockedDoors(plan, [item], MODELS)[0].roomName, 'hall');
    assert.equal(
        findBlockedDoors({ ...FLAT, rooms: [] }, [item], MODELS)[0].roomName,
        undefined,
    );
});

await test('a wall that ends in a room and a door in it are walked around', () => {
    // A wall from the left to 1 m before the right side, with a door.
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [4200, 0],
                [4200, 5000],
                [0, 5000],
                [0, 2500],
                [3700, 2500],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 4],
                [4, 0],
                [4, 5],
            ],
        ),
        DOOR,
        { type: 'door', wallId: 'w5', offset: 1500 },
    );

    // 450 beside the end of the wall is too narrow, but the door is not.
    assert.deepEqual(kinds([], { plan }), []);
    assert.deepEqual(kinds([], { plan, width: 900 }), []);
    assert.deepEqual(
        kinds([], { plan: { ...plan, openings: plan.openings.slice(0, 1) } }),
        ['floor_cannot_be_reached'],
    );
    // A door from one part of a room to another does not lead into it.
    assert.deepEqual(
        kinds([], { plan: { ...plan, openings: plan.openings.slice(1) } }),
        ['room_has_no_door'],
    );
});

await test('a very large room does not get more cells than there is time for', () => {
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [90000, 0],
                [90000, 60000],
                [0, 60000],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 0],
            ],
        ),
        DOOR,
    );
    const { rooms } = findReach({ plan, items: [], walkwayWidth: 600 }, MODELS);

    assert.equal(rooms[0].isEntered, true);
    assert.deepEqual(kinds([], { plan }), []);
});
