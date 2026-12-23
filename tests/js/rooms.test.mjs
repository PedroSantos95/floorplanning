import assert from 'node:assert/strict';
import test from 'node:test';
import { formatArea } from '../../resources/js/editor/format.ts';
import {
    moveCorners,
    moveWall,
    removeWalls,
    setWallSize,
} from '../../resources/js/editor/model/editWalls.ts';
import {
    encloses,
    signedArea,
} from '../../resources/js/editor/model/geometry.ts';
import { setRoomName } from '../../resources/js/editor/model/roomNames.ts';
import {
    roomAt,
    roomsOf,
    totalArea,
} from '../../resources/js/editor/model/rooms.ts';
import { drawWall } from '../../resources/js/editor/model/walls.ts';
import { freeze, planOf, ROOM, SIZE, withOpenings } from './plans.mjs';

/** Two rooms of 3 m by 3 m that share the wall w6. */
const TWO_ROOMS = planOf(
    [
        [0, 0],
        [3000, 0],
        [6000, 0],
        [6000, 3000],
        [3000, 3000],
        [0, 3000],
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
);

const at = (x, y) => ({ x, y });
const areas = (plan) =>
    roomsOf(plan)
        .map(({ area }) => Math.round(area))
        .sort((a, b) => a - b);

/** Draw walls through these points. */
function draw(plan, ...points) {
    return points.slice(1).reduce((result, [x, y], index) => {
        const drawn = drawWall(result, at(...points[index]), at(x, y), SIZE);

        assert.ok(drawn.plan, drawn.refused);

        return freeze(drawn.plan);
    }, plan);
}

function moved(edit) {
    assert.ok(edit.plan, edit.refused);

    return freeze(edit.plan);
}

const name = (plan, x, y, text) =>
    freeze(setRoomName(plan, roomAt(plan, at(x, y)), text));
const nameAt = (plan, x, y) => roomAt(plan, at(x, y))?.details?.name;

await test('a room is measured to the inside faces of its walls', () => {
    const [room, ...others] = roomsOf(ROOM);

    assert.equal(others.length, 0);
    assert.equal(room.area, 4100 * 3400);
    assert.equal(formatArea(room.area), '13.9 m²');
    assert.deepEqual(room.label, at(2100, 1750));
    assert.deepEqual(room.holes, []);
    assert.equal(room.outline.length, 4);
    assert.equal(totalArea(ROOM), room.area);
});

await test('the direction in which walls were drawn does not matter', () => {
    const mixed = {
        ...ROOM,
        walls: ROOM.walls
            .map((wall, index) =>
                index % 2
                    ? { ...wall, start: wall.end, end: wall.start }
                    : wall,
            )
            .toReversed(),
    };

    assert.deepEqual(areas(mixed), [4100 * 3400]);
});

await test('every wall takes half of its own thickness', () => {
    const { plan } = setWallSize(ROOM, new Set(['w0']), { thickness: 300 });

    assert.deepEqual(areas(plan), [4100 * 3300]);
    // Half of a wall in a straight line is thicker.
    const step = planOf(
        [
            [0, 0],
            [2000, 0],
            [4000, 0],
            [4000, 3000],
            [0, 3000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 4],
            [4, 0],
        ],
    );
    const thicker = setWallSize(step, new Set(['w1']), { thickness: 300 });

    assert.deepEqual(areas(thicker.plan), [3900 * 2900 - 1950 * 100]);
});

await test('slanted walls are measured square to themselves', () => {
    const triangle = planOf(
        [
            [0, 0],
            [3000, 0],
            [0, 4000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 0],
        ],
    );
    // The inside circle of 3-4-5 has a radius of 1 m, here 50 mm less.
    const share = 0.95;

    assert.deepEqual(areas(triangle), [6_000_000 * share * share]);
});

await test('an L-shaped room has its label inside', () => {
    const plan = planOf(
        [
            [0, 0],
            [5000, 0],
            [5000, 1200],
            [1200, 1200],
            [1200, 5000],
            [0, 5000],
        ],
        [0, 1, 2, 3, 4, 5].map((index) => [index, (index + 1) % 6]),
    );
    const [room] = roomsOf(plan);

    assert.equal(Math.round(room.area), 4900 * 1100 + 1100 * 3800);
    assert.ok(encloses(room.lines, room.label));
    assert.ok(room.label.x < 1000 || room.label.y < 1000);
});

await test('two rooms share a wall', () => {
    assert.deepEqual(areas(TWO_ROOMS), [2900 * 2900, 2900 * 2900]);

    const divided = draw(ROOM, [2000, 0], [2000, 3500]);

    assert.deepEqual(areas(divided), [1900 * 3400, 2100 * 3400]);
    assert.ok(totalArea(divided) < totalArea(ROOM));
});

await test('a closed core is a hole in the room around it', () => {
    const corners = [
        [1500, 1000],
        [2500, 1000],
        [2500, 2000],
        [1500, 2000],
        [1500, 1000],
    ];
    const plan = draw(ROOM, ...corners);

    assert.deepEqual(areas(plan), [900 * 900, 4100 * 3400 - 1100 * 1100]);

    const outer = roomAt(plan, at(500, 500));

    assert.equal(outer.holes.length, 1);
    assert.equal(outer.walls.length, 8);
    assert.ok(signedArea(outer.outline) > 0);
    assert.ok(signedArea(outer.holes[0]) < 0);
    assert.ok(!encloses(outer.lines, at(2000, 1500)));
    assert.ok(encloses(outer.lines, outer.label));

    // A core in the core belongs to the core only.
    const deeper = draw(
        plan,
        ...corners.map(([x, y]) => [
            2000 + (x - 2000) * 0.4,
            1500 + (y - 1500) * 0.4,
        ]),
    );

    assert.deepEqual(areas(deeper), [
        300 * 300,
        900 * 900 - 500 * 500,
        4100 * 3400 - 1100 * 1100,
    ]);

    // A wall from the core to the room around it makes no difference.
    const tied = draw(plan, [0, 1500], [1500, 1500]);

    assert.equal(roomsOf(tied).length, 2);
    assert.equal(
        roomAt(tied, at(500, 500)).area,
        4100 * 3400 - 1100 * 1100 - 1400 * 100,
    );
});

await test('open walls make no room', () => {
    const open = removeWalls(ROOM, new Set(['w1']));

    assert.deepEqual(roomsOf(open), []);
    assert.equal(totalArea(open), 0);
    assert.deepEqual(roomsOf({ ...ROOM, vertices: [], walls: [] }), []);
    assert.deepEqual(roomsOf(planOf([[0, 0]], [])), []);
});

await test('a wall that ends in a room takes its own floor only', () => {
    const stub = draw(ROOM, [2000, 0], [2000, 1000]);

    assert.deepEqual(areas(stub), [4100 * 3400 - 950 * 100]);

    const loose = draw(ROOM, [1000, 1000], [2000, 1000]);

    assert.deepEqual(areas(loose), [4100 * 3400 - 1000 * 100]);
});

await test('there is no room without a floor', () => {
    for (const width of [60, 90, 600]) {
        const { plan } = setWallSize(
            planOf(
                [
                    [0, 0],
                    [width, 0],
                    [width, 600],
                    [0, 600],
                ],
                [
                    [0, 1],
                    [1, 2],
                    [2, 3],
                    [3, 0],
                ],
            ),
            new Set(['w0', 'w1', 'w2', 'w3']),
            { thickness: width === 600 ? 1000 : 100 },
        );

        assert.deepEqual(roomsOf(plan), [], `${width}`);
    }
});

await test('a stored plan that is not tidy does not stop the editor', () => {
    let seed = 7;
    const random = (below) => {
        seed = (seed * 48271) % 2147483647;

        return seed % below;
    };

    for (let round = 0; round < 200; round++) {
        const corners = Array.from({ length: 12 }, () => [
            random(8) * 500,
            random(8) * 500,
        ]);
        const walls = Array.from({ length: 25 }, () => [
            random(12),
            random(12),
        ]);
        const plan = planOf(corners, walls);

        for (const { area, label } of roomsOf(plan)) {
            assert.ok(area > 0);
            assert.ok(Number.isInteger(label.x) && Number.isInteger(label.y));
        }
    }
});

await test('rooms are worked out again only when walls change', () => {
    const before = roomsOf(TWO_ROOMS);
    const named = setRoomName(TWO_ROOMS, before[0], 'Bath');

    assert.equal(roomsOf(TWO_ROOMS), before);
    assert.equal(roomsOf(named)[0].outline, before[0].outline);
});

/** 3.00 m by 1.40 m. */
const NARROW = planOf(
    [
        [0, 0],
        [3000, 0],
        [3000, 1400],
        [0, 1400],
    ],
    [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
    ],
);

await test('a label stays clear of doors', () => {
    const plan = withOpenings(NARROW, { type: 'door', offset: 1500 });
    const [room] = roomsOf(plan);

    assert.deepEqual(roomsOf(NARROW)[0].label, at(1500, 700));
    assert.ok(room.label.x < 900 || room.label.x > 2100, `${room.label.x}`);
    assert.ok(encloses(room.lines, room.label));
});

await test('a name can be given, changed and removed', () => {
    const named = name(ROOM, 100, 100, '  Kitchen ');

    assert.equal(ROOM.rooms, undefined);
    assert.equal(named.rooms.length, 1);
    assert.deepEqual(
        { ...named.rooms[0], id: 0 },
        {
            id: 0,
            ...at(2100, 1750),
            name: 'Kitchen',
        },
    );
    assert.equal(name(named, 100, 100, 'Kitchen'), named);

    const other = name(named, 100, 100, 'Bath');

    assert.equal(nameAt(other, 100, 100), 'Bath');
    assert.equal(other.rooms[0].id, named.rooms[0].id);
    assert.deepEqual(name(other, 100, 100, ' ').rooms, []);
    assert.equal(name(ROOM, 100, 100, ' \u200b\u3164'), ROOM);
    assert.equal(name(ROOM, 1, 1, 'é'.repeat(80)).rooms[0].name.length, 60);
});

await test('names stay when a wall moves past the label', () => {
    const plan = name(
        name(TWO_ROOMS, 1000, 1000, 'Kitchen'),
        4000,
        1000,
        'Living',
    );

    for (const offset of [-2500, 2500]) {
        const edit = moved(
            moveCorners(
                plan,
                new Map([
                    ['v1', at(3000 + offset, 0)],
                    ['v4', at(3000 + offset, 3000)],
                ]),
            ),
        );

        assert.equal(nameAt(edit, 100, 1000), 'Kitchen');
        assert.equal(nameAt(edit, 5900, 1000), 'Living');
        assert.equal(edit.rooms.length, 2);
    }

    // The whole home moves away.
    const away = moved(
        moveCorners(
            plan,
            new Map(
                plan.vertices.map(({ id, x, y }) => [id, at(x + 20000, y)]),
            ),
        ),
    );

    assert.equal(nameAt(away, 21000, 1000), 'Kitchen');
    assert.equal(nameAt(away, 24000, 1000), 'Living');
});

await test('a corner dragged through a wall keeps the name', () => {
    const triangle = planOf(
        [
            [0, 0],
            [3000, 0],
            [1500, 3000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 0],
        ],
    );
    const plan = moved(
        moveCorners(
            name(triangle, 1500, 1000, 'Bath'),
            new Map([['v2', at(1500, -3000)]]),
        ),
    );

    assert.equal(nameAt(plan, 1500, -1000), 'Bath');
});

await test('the part with the label keeps the name', () => {
    const plan = name(ROOM, 100, 100, 'Kitchen');
    const left = draw(plan, [3000, 0], [3000, 3500]);

    assert.equal(nameAt(left, 100, 100), 'Kitchen');
    assert.equal(nameAt(left, 4000, 100), undefined);

    const right = draw(plan, [1000, 0], [1000, 3500]);

    assert.equal(nameAt(right, 100, 100), undefined);
    assert.equal(nameAt(right, 4000, 100), 'Kitchen');

    // The label has moved away from the middle, and its part gets the name.
    const small = withOpenings(NARROW, {
        type: 'door',
        offset: 1300,
        width: 700,
    });
    const { label } = roomAt(small, at(100, 100));
    const cut = draw(name(small, 100, 100, 'Bath'), [1800, 0], [1800, 1400]);

    assert.equal(nameAt(cut, label.x, label.y), 'Bath');
    assert.equal(roomsOf(cut).filter(({ details }) => details).length, 1);
});

await test('the name of a room with a core goes where the label is', () => {
    const plan = name(ROOM, 100, 100, 'Living');
    const core = (x, y, width, depth) =>
        draw(
            plan,
            [x, y],
            [x + width, y],
            [x + width, y + depth],
            [x, y + depth],
            [x, y],
        );

    // The label makes way for the walls of a small core while it is drawn.
    for (const small of [
        core(400, 400, 1000, 1000),
        core(1600, 1250, 1000, 1000),
    ]) {
        assert.equal(roomsOf(small).length, 2);
        assert.equal(nameAt(small, 100, 100), 'Living');
        assert.equal(small.rooms.length, 1);
    }

    const large = core(700, 600, 2800, 2300);

    assert.equal(nameAt(large, 100, 100), undefined);
    assert.equal(nameAt(large, 2100, 1750), 'Living');
});

await test('an opened room gets its name back when it is closed', () => {
    const plan = name(ROOM, 100, 100, 'Kitchen');
    const open = freeze(removeWalls(plan, new Set(['w1'])));

    assert.deepEqual(roomsOf(open), []);

    const closed = draw(open, [4200, 0], [4200, 3500]);

    assert.equal(nameAt(closed, 100, 100), 'Kitchen');
    // With its last wall the name goes too.
    assert.deepEqual(removeWalls(open, new Set(['w0', 'w2', 'w3'])).rooms, []);
    // Another home stands beside it, so only the walls of this one go.
    const beside = draw(plan, [9000, 0], [9500, 0]);
    const gone = removeWalls(beside, new Set(['w0', 'w1', 'w2', 'w3']));

    assert.deepEqual(gone.rooms, []);
});

await test('a room that grows over an opened one keeps its own name', () => {
    const plan = name(TWO_ROOMS, 1000, 1000, 'Kitchen');
    const open = freeze(removeWalls(plan, new Set(['w0'])));

    assert.equal(roomsOf(open).length, 1);
    assert.equal(open.rooms.length, 1);

    // The other room takes the space without a name.
    const grown = moved(
        moveCorners(
            open,
            new Map([
                ['v1', at(500, 0)],
                ['v4', at(500, 3000)],
            ]),
        ),
    );

    assert.equal(nameAt(grown, 1500, 1000), undefined);
    assert.deepEqual(grown.rooms, []);
});

await test('of two rooms that become one, the larger gives the name', () => {
    const wide = moved(moveWall(TWO_ROOMS, 'w6', 1000));
    const [small, large] = wide.vertices.some(({ x }) => x === 2000)
        ? [1000, 5000]
        : [5000, 1000];
    const plan = name(
        name(wide, large, 1000, 'Living'),
        small,
        1000,
        'Kitchen',
    );

    assert.equal(plan.rooms[0].name, 'Kitchen');

    const x = plan.vertices.find(({ id }) => id === 'v1').x;
    const one = freeze(removeWalls(plan, new Set(['w6'])));

    assert.equal(roomsOf(one).length, 1);
    assert.equal(nameAt(one, 1000, 1000), 'Living');

    // Both come back with the wall.
    const two = draw(one, [x, 0], [x, 3000]);

    assert.equal(nameAt(two, large, 1000), 'Living');
    assert.equal(nameAt(two, small, 1000), 'Kitchen');

    // A name that is changed or removed in between replaces both.
    assert.deepEqual(name(one, 1000, 1000, '').rooms, []);
});

await test('changes that leave the names alone keep the same list', () => {
    const plan = name(ROOM, 100, 100, 'Kitchen');

    assert.equal(moved(moveWall(plan, 'w1', -500)).rooms, plan.rooms);
});
