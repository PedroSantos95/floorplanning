import assert from 'node:assert/strict';
import test from 'node:test';
import {
    moveCorners,
    moveWall,
    removeWalls,
    setWallLength,
    setWallSize,
} from '../../resources/js/editor/model/editWalls.ts';
import { WALL_FOLLOWERS } from '../../resources/js/editor/model/wallChanges.ts';
import { distanceToSegment } from '../../resources/js/editor/model/geometry.ts';
import {
    drawWall,
    wallSegments,
} from '../../resources/js/editor/model/walls.ts';
import { freeze, planOf, ROOM, SIZE, wallsOf } from './plans.mjs';

freeze(ROOM);

/** Two rooms side by side that share the wall `w6`. */
const FLAT = freeze(
    planOf(
        [
            [0, 0],
            [4200, 0],
            [7200, 0],
            [7200, 3500],
            [4200, 3500],
            [0, 3500],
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
);

const at = (x, y) => ({ x, y });
const move = (plan, id, x, y) => moveCorners(plan, new Map([[id, at(x, y)]]));
const idsOf = (plan) => plan.walls.map(({ id }) => id);

/** Walls meet only at corners, and every corner has a wall. */
function assertJoined(plan) {
    const used = new Set(plan.walls.flatMap(({ start, end }) => [start, end]));

    assert.equal(used.size, plan.vertices.length);
    assert.ok(plan.vertices.every(({ id }) => used.has(id)));
    assert.equal(new Set(idsOf(plan)).size, plan.walls.length);
}

await test('a moved corner takes its walls along', () => {
    const { plan } = move(ROOM, 'v2', 5000, 4000);

    assert.deepEqual(wallsOf(plan), [
        [0, 0, 4200, 0],
        [4200, 0, 5000, 4000],
        [5000, 4000, 0, 3500],
        [0, 3500, 0, 0],
    ]);
    assert.deepEqual(idsOf(plan), idsOf(ROOM));
});

await test('a move that changes nothing returns the same plan', () => {
    assert.equal(move(ROOM, 'v2', 4200, 3500).plan, ROOM);
    assert.equal(moveWall(ROOM, 'w0', 0).plan, ROOM);
    assert.equal(setWallLength(ROOM, 'w0', 4200, 'end').plan, ROOM);
    assert.equal(setWallSize(ROOM, new Set(['w0']), SIZE).plan, ROOM);
    assert.equal(removeWalls(ROOM, new Set()), ROOM);
});

await test('a corner that lands on another corner joins it', () => {
    const open = planOf(
        [
            [0, 0],
            [3000, 0],
            [3000, 2000],
            [100, 2000],
            [1000, 1000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 4],
        ],
    );
    const { plan } = move(open, 'v4', 0, 0);

    assert.equal(plan.vertices.length, 4);
    assert.equal(plan.walls.length, 4);
    assertJoined(plan);
});

await test('two walls that land on each other become one', () => {
    const { plan } = move(ROOM, 'v2', 0, 0);

    // The diagonal of the room: both far walls now lie on the near ones.
    assert.equal(plan.vertices.length, 3);
    assert.deepEqual(idsOf(plan), ['w0', 'w2']);
    assertJoined(plan);
});

await test('a corner that lands on a wall splits it and joins there', () => {
    const { plan: withWall } = drawWall(
        ROOM,
        at(1000, 1000),
        at(3000, 1000),
        SIZE,
    );
    const corner = withWall.vertices.find(({ x }) => x === 3000);
    const { plan } = move(withWall, corner.id, 4200, 1000);

    assert.equal(plan.walls.length, 6);
    assert.equal(plan.walls[1].id, 'w1');
    assert.deepEqual(wallsOf(plan).slice(1, 3), [
        [4200, 0, 4200, 1000],
        [4200, 1000, 4200, 3500],
    ]);
    assertJoined(plan);
});

await test('walls that cross after a move are split where they cross', () => {
    const { plan: withWall } = drawWall(
        ROOM,
        at(1000, 1000),
        at(3000, 1000),
        SIZE,
    );
    const corner = withWall.vertices.find(({ x }) => x === 3000);
    const { plan } = move(withWall, corner.id, 6000, 1000);

    assert.equal(plan.walls.length, 7);
    assert.ok(plan.vertices.some(({ x, y }) => x === 4200 && y === 1000));
    assertJoined(plan);
});

await test('a slanted wall across several walls is joined to all', () => {
    const bars = planOf(
        [0, 700, 1400, 2100, 2800]
            .flatMap((x) => [
                [x, 0],
                [x, 3000],
            ])
            .concat([
                [-500, 5000],
                [3300, 5777],
            ]),
        [
            [0, 1],
            [2, 3],
            [4, 5],
            [6, 7],
            [8, 9],
            [10, 11],
        ],
    );
    const { plan } = moveCorners(
        bars,
        new Map([
            ['v10', at(-500, 1003)],
            ['v11', at(3300, 1780)],
        ]),
    );

    assert.equal(plan.walls.length, 5 * 2 + 6);
    assert.equal(plan.vertices.length, 12 + 5);
    assertJoined(plan);
});

await test('a split that shifts a slanted wall joins what it then meets', () => {
    // The corner is just over 1 mm from the longer wall and under it after
    // the wall is split and rounded at the first crossing.
    const { plan } = moveCorners(
        planOf(
            [
                [-937, 5046],
                [1645, 4339],
                [3346, 3875],
                [1000, 3000],
                [1010, 6000],
                [900, 1000],
            ],
            [
                [0, 5],
                [1, 2],
                [3, 4],
            ],
        ),
        new Map([['v5', at(3624, 3799)]]),
    );

    for (const { wall, segment } of wallSegments(plan)) {
        for (const vertex of plan.vertices) {
            if (vertex.id !== wall.start && vertex.id !== wall.end) {
                assert.ok(distanceToSegment(vertex, segment) > 1);
            }
        }
    }

    assertJoined(plan);
});

await test('moves that leave no room for a wall are refused', () => {
    assert.deepEqual(move(ROOM, 'v1', 0, 0), { refused: 'too_short' });
    assert.deepEqual(move(ROOM, 'v1', 20, 0), { refused: 'too_short' });
    assert.deepEqual(move(ROOM, 'v1', 500001, 0), { refused: 'outside' });
    assert.deepEqual(moveWall(ROOM, 'w0', 3500), { refused: 'too_short' });

    const { plan } = drawWall(ROOM, at(1000, 1000), at(3000, 1000), SIZE);
    const corner = plan.vertices.find(({ x }) => x === 3000);

    // 30 mm would stick out on the other side.
    assert.deepEqual(move(plan, corner.id, 4230, 1000), {
        refused: 'too_close',
    });
});

await test('a wall moves sideways and the room stays closed', () => {
    // `w1` goes down, so its sideways direction points left.
    assert.deepEqual(wallsOf(moveWall(ROOM, 'w1', -800).plan), [
        [0, 0, 5000, 0],
        [5000, 0, 5000, 3500],
        [5000, 3500, 0, 3500],
        [0, 3500, 0, 0],
    ]);
});

await test('walls at the ends keep their direction', () => {
    const slanted = planOf(
        [
            [0, 0],
            [4000, 0],
            [5000, 1000],
            [0, 1000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
        ],
    );

    assert.deepEqual(
        wallsOf(moveWall(slanted, 'w0', -500).plan)[0],
        [0, -500, 3500, -500],
    );
});

await test('an inner wall slides along the walls it stands on', () => {
    const { plan } = moveWall(FLAT, 'w6', -500);

    assert.deepEqual(wallsOf(plan)[6], [4700, 0, 4700, 3500]);
    assert.deepEqual(wallsOf(plan)[0], [0, 0, 4700, 0]);
    assertJoined(plan);
});

await test('a straight run of walls moves as one', () => {
    assert.deepEqual(wallsOf(moveWall(FLAT, 'w0', -500).plan), [
        [0, -500, 4200, -500],
        [4200, -500, 7200, -500],
        [7200, -500, 7200, 3500],
        [7200, 3500, 4200, 3500],
        [4200, 3500, 0, 3500],
        [0, 3500, 0, -500],
        [4200, -500, 4200, 3500],
    ]);
});

await test('a loose wall moves without changing its length', () => {
    const loose = planOf(
        [
            [0, 0],
            [3000, 4000],
        ],
        [[0, 1]],
    );

    assert.deepEqual(wallsOf(moveWall(loose, 'w0', 500).plan), [
        [-400, 300, 2600, 4300],
    ]);
});

await test('a new length moves the chosen end and keeps the room square', () => {
    assert.deepEqual(wallsOf(setWallLength(ROOM, 'w0', 5000, 'end').plan), [
        [0, 0, 5000, 0],
        [5000, 0, 5000, 3500],
        [5000, 3500, 0, 3500],
        [0, 3500, 0, 0],
    ]);
    assert.deepEqual(wallsOf(setWallLength(ROOM, 'w0', 5000, 'start').plan), [
        [-800, 0, 4200, 0],
        [4200, 0, 4200, 3500],
        [4200, 3500, -800, 3500],
        [-800, 3500, -800, 0],
    ]);
});

await test('a new length next to an inner wall moves the inner wall', () => {
    const { plan } = setWallLength(FLAT, 'w0', 4000, 'end');

    assert.deepEqual(wallsOf(plan)[0], [0, 0, 4000, 0]);
    assert.deepEqual(wallsOf(plan)[1], [4000, 0, 7200, 0]);
    assert.deepEqual(wallsOf(plan)[6], [4000, 0, 4000, 3500]);
});

await test('a length that is too short or too long is refused', () => {
    assert.deepEqual(setWallLength(ROOM, 'w0', 49, 'end'), {
        refused: 'too_short',
    });
    assert.deepEqual(setWallLength(ROOM, 'w0', 600000, 'end'), {
        refused: 'outside',
    });
});

await test('thickness and height change for all given walls', () => {
    const { plan } = setWallSize(ROOM, new Set(['w0', 'w2']), {
        thickness: 200,
    });

    assert.deepEqual(
        plan.walls.map(({ thickness }) => thickness),
        [200, 100, 200, 100],
    );
    assert.ok(plan.walls.every(({ height }) => height === 2500));
    assert.equal(plan.walls[1], ROOM.walls[1]);
    assert.deepEqual(setWallSize(ROOM, new Set(['w0']), { thickness: 9 }), {
        refused: 'thickness',
    });
    assert.deepEqual(setWallSize(ROOM, new Set(['w0']), { height: 10001 }), {
        refused: 'height',
    });
});

await test('removing an inner wall makes the outer walls whole', () => {
    const { plan: divided } = drawWall(ROOM, at(2000, 0), at(2000, 3500), SIZE);
    const plan = removeWalls(divided, new Set([divided.walls.at(-1).id]));

    assert.deepEqual(plan, ROOM);
});

await test('a straight corner stays between walls of another size', () => {
    const { plan: divided } = drawWall(ROOM, at(2000, 0), at(2000, 3500), SIZE);
    const { plan: thick } = setWallSize(divided, new Set(['w0']), {
        thickness: 200,
    });
    const plan = removeWalls(thick, new Set([divided.walls.at(-1).id]));

    assert.equal(plan.walls.length, 5);
    assert.equal(plan.walls[0].thickness, 200);
});

await test('corners without walls go, bent corners stay', () => {
    const one = removeWalls(ROOM, new Set(['w0']));
    assert.equal(one.vertices.length, 4);

    const two = removeWalls(ROOM, new Set(['w0', 'w1']));
    assert.deepEqual(
        two.vertices.map(({ id }) => id),
        ['v0', 'v2', 'v3'],
    );

    const none = removeWalls(ROOM, new Set(idsOf(ROOM)));
    assert.deepEqual([none.vertices, none.walls], [[], []]);
});

await test('what is attached to walls hears of every change', () => {
    const seen = [];
    const follower = (before, after, change) => {
        // Which walls meet something new is checked with the doors and windows.
        if (change.type !== 'joined') {
            seen.push(change);
            assert.notEqual(before, after);
        }

        return after;
    };

    const others = WALL_FOLLOWERS.splice(0, Infinity, follower);

    try {
        const { plan } = drawWall(ROOM, at(2000, 0), at(2000, 3500), SIZE);
        const inner = plan.walls.at(-1).id;
        const [first, second] = seen.splice(0);

        assert.deepEqual(
            [first.type, first.wallId, second.type, second.wallId],
            ['split', 'w0', 'split', 'w2'],
        );

        removeWalls(plan, new Set([inner]));
        assert.deepEqual(seen.splice(0), [
            { type: 'removed', wallId: inner },
            { type: 'merged', wallId: 'w0', otherId: first.newId },
            { type: 'merged', wallId: 'w2', otherId: second.newId },
        ]);

        moveWall(ROOM, 'w1', 100);
        assert.deepEqual(
            seen.splice(0),
            ['w0', 'w1', 'w2'].map((wallId) => ({ type: 'changed', wallId })),
        );

        move(ROOM, 'v2', 0, 0);
        assert.deepEqual(seen.splice(0).slice(2), [
            { type: 'merged', wallId: 'w0', otherId: 'w1' },
            { type: 'merged', wallId: 'w2', otherId: 'w3' },
        ]);
    } finally {
        WALL_FOLLOWERS.splice(0, Infinity, ...others);
    }
});
