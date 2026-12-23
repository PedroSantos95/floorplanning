import assert from 'node:assert/strict';
import test from 'node:test';
import {
    moveCorners,
    moveWall,
    removeWalls,
    setWallLength,
    setWallSize,
} from '../../resources/js/editor/model/editWalls.ts';
import {
    doorSwing,
    dragOpening,
    flipDoors,
    freeStretch,
    lostOpenings,
    newOpeningAt,
    openingOutline,
    setOpeningSize,
    slideOpenings,
    wallNear,
} from '../../resources/js/editor/model/openings.ts';
import { drawWall, splitWall } from '../../resources/js/editor/model/walls.ts';
import {
    freeze,
    openingProblems,
    placesOf,
    planOf,
    ROOM,
    SIZE,
    withOpenings,
} from './plans.mjs';

const at = (x, y) => ({ x, y });
const ids = (...list) => new Set(list);
const DOOR = {
    id: 'new',
    type: 'door',
    width: 800,
    height: 2000,
    sill: 0,
    hinge: 'left',
    swing: 'right',
};

/** 4.20 m of wall. The walls at its ends are 100 mm thick. */
const room = (...openings) => freeze(withOpenings(ROOM, ...openings));

const drag = (plan, id, wallId, by, pointer = at(0, 0), tolerance) =>
    dragOpening(plan, id, wallId, { by, pointer }, tolerance);

await test('an opening stays between the walls at the ends of its wall', () => {
    assert.deepEqual(freeStretch(ROOM, 'w0'), { from: 50, to: 4150 });

    for (const [x, offset, limit] of [
        [-900, 450, 'end'],
        [1234, 1234, undefined],
        [4100, 3750, 'end'],
    ]) {
        const placed = newOpeningAt(ROOM, DOOR, 'w0', at(x, 0));

        assert.equal(placed.opening.offset, offset);
        assert.equal(placed.limit, limit);
    }

    // Nothing is in the way at a free end or where a wall goes straight on.
    const line = planOf(
        [
            [0, 0],
            [1000, 0],
            [2000, 0],
        ],
        [
            [0, 1],
            [1, 2],
        ],
    );
    assert.deepEqual(freeStretch(line, 'w0'), { from: 0, to: 1000 });
});

await test('a wall at a sharp corner takes more of its neighbour', () => {
    const plan = planOf(
        [
            [0, 0],
            [3000, 0],
            [2000, 2000],
        ],
        [
            [0, 1],
            [0, 2],
        ],
    );

    // 100 mm walls at 45 degrees: 50 / tan(22.5 degrees).
    assert.equal(Math.round(freeStretch(plan, 'w0').from), 121);
    assert.equal(freeStretch(plan, 'w0').to, 3000);
});

await test('a new one snaps to centimetres and to the middle', () => {
    const place = (x, tolerance) =>
        newOpeningAt(ROOM, DOOR, 'w0', at(x, 0), tolerance);

    assert.equal(place(1234, 100).opening.offset, 1230);
    assert.equal(place(1234).opening.offset, 1234);
    assert.equal(place(2170, 100).opening.offset, 2100);
    assert.equal(place(2170, 100).isMiddle, true);
});

await test('a new door opens to the side of the pointer', () => {
    // The room is below w0, which is the right-hand side of the wall.
    const inside = newOpeningAt(ROOM, DOOR, 'w0', at(1000, 40)).opening;
    const outside = newOpeningAt(ROOM, DOOR, 'w0', at(1000, -40)).opening;

    assert.deepEqual([inside.hinge, inside.swing], ['left', 'right']);
    assert.deepEqual([outside.hinge, outside.swing], ['right', 'left']);
});

await test('what does not fit is refused with the reason', () => {
    const tall = { ...DOOR, height: 2501 };
    const wide = { ...DOOR, width: 4101 };

    assert.deepEqual(newOpeningAt(ROOM, tall, 'w0', at(0, 0)), {
        refused: 'too_tall',
    });
    assert.deepEqual(newOpeningAt(ROOM, wide, 'w0', at(0, 0)), {
        refused: 'wall_too_short',
    });
    assert.deepEqual(
        newOpeningAt(
            room({ offset: 1300, width: 1900 }, { offset: 3200, width: 1000 }),
            DOOR,
            'w0',
            at(0, 0),
        ),
        { refused: 'no_room' },
    );
    assert.deepEqual(
        newOpeningAt(
            withOpenings(ROOM, ...Array(1000).fill({ wallId: 'w1' })),
            DOOR,
            'w0',
            at(0, 0),
        ),
        { refused: 'too_many' },
    );
});

await test('a dragged window stops at the end and at another window', () => {
    const plan = room({ offset: 1000 }, { offset: 3000 });
    const by = (x) => drag(plan, 'o0', 'w0', at(x, 300));

    assert.deepEqual([by(-5000).opening.offset, by(-5000).limit], [650, 'end']);
    assert.deepEqual(
        [by(900).opening.offset, by(900).limit],
        [1800, 'overlap'],
    );
    assert.equal(by(500).opening.offset, 1500);
    assert.equal(by(500).limit, undefined);
    assert.deepEqual(placesOf(by(900).plan), [
        ['w0', 1800],
        ['w0', 3000],
    ]);
});

await test('a dragged window goes past another one when there is room', () => {
    const plan = room({ offset: 700 }, { offset: 2000 });

    assert.equal(drag(plan, 'o0', 'w0', at(1900, 0)).opening.offset, 3200);
});

await test('an opening goes to another wall and keeps its size', () => {
    const plan = room({ type: 'door', offset: 1000, width: 900 });
    const inside = drag(plan, 'o0', 'w2', at(0, 0), at(1000, 3480)).opening;
    const outside = drag(plan, 'o0', 'w2', at(0, 0), at(1000, 3520)).opening;

    // w2 runs from right to left, so the room is on its right-hand side too.
    assert.deepEqual(
        [inside.wallId, inside.offset, inside.width, inside.swing],
        ['w2', 3200, 900, 'right'],
    );
    assert.deepEqual([outside.hinge, outside.swing], ['right', 'left']);
    assert.deepEqual(
        drag(
            withOpenings(ROOM, { offset: 1000, width: 3600 }),
            'o0',
            'w1',
            at(0, 0),
            at(4200, 1000),
        ),
        { refused: 'wall_too_short' },
    );
});

await test('a door keeps its room on a wall in the same line', () => {
    // The two walls run towards each other.
    const line = planOf(
        [
            [0, 0],
            [3000, 0],
            [6000, 0],
        ],
        [
            [0, 1],
            [2, 1],
        ],
    );
    const plan = withOpenings(line, { type: 'door', offset: 1000 });
    const { plan: moved } = drag(plan, 'o0', 'w1', at(3000, 0), at(4000, 90));

    assert.deepEqual(placesOf(moved), [['w1', 2000]]);
    assert.deepEqual(doorSwing(moved, moved.openings[0]).hinge, at(3600, 50));
});

await test('the wall near a point is the current one until another is nearer', () => {
    const current = { wallId: 'w0', margin: 100 };

    assert.equal(wallNear(ROOM, at(1000, 250), 300), 'w0');
    assert.equal(wallNear(ROOM, at(1000, 350), 300), undefined);
    assert.equal(wallNear(ROOM, at(1000, 1700), 300, current), 'w0');
    assert.equal(wallNear(ROOM, at(1000, 3400), 300, current), 'w2');
    // Straight on past the corner both walls are equally near.
    assert.equal(wallNear(ROOM, at(4400, 0), 300, current), 'w0');
});

await test('several slide along their own walls or not at all', () => {
    const plan = room(
        { offset: 1000 },
        { offset: 2300 },
        { wallId: 'w1', offset: 1000 },
    );
    const all = ids('o0', 'o1', 'o2');

    assert.deepEqual(placesOf(slideOpenings(plan, all, at(100, 20)).plan), [
        ['w0', 1100],
        ['w0', 2400],
        ['w1', 1020],
    ]);
    assert.deepEqual(slideOpenings(plan, ids('o0'), at(110, 0)), {
        refused: 'overlap',
    });
    assert.deepEqual(slideOpenings(plan, all, at(-360, 0)), { refused: 'end' });
    assert.equal(slideOpenings(plan, ids('o0'), at(0, 50)).plan, plan);
});

await test('another size stays on the wall and off the others', () => {
    const plan = room({ offset: 700 }, { offset: 2500 });
    const size = (change) => setOpeningSize(plan, ids('o0'), change);

    // It grows from its centre and moves aside at the end of the wall.
    assert.equal(size({ width: 1500 }).plan.openings[0].offset, 800);
    assert.equal(size({ width: 1000 }).plan.openings[0].offset, 700);
    assert.equal(size({ width: 1850 }).plan.openings[0].offset, 975);
    assert.deepEqual(size({ width: 1852 }), { refused: 'no_room' });
    assert.deepEqual(size({ width: 99 }), { refused: 'width' });
    assert.deepEqual(size({ height: 1601 }), { refused: 'too_tall' });
    assert.deepEqual(size({ sill: 1301 }), { refused: 'too_tall' });
    assert.equal(size({ sill: 0 }).plan.openings[0].sill, 0);
    assert.equal(size({ width: 1200 }).plan, plan);
    assert.deepEqual(
        setOpeningSize(room({ offset: 700 }), ids('o0'), { width: 4101 }),
        { refused: 'wall_too_short' },
    );
});

await test('the swing of a door is a quarter circle beside the wall', () => {
    const plan = room({ type: 'door', offset: 1000 });
    const show = (changed) => {
        const { hinge, arc, area } = doorSwing(changed, changed.openings[0]);

        assert.equal(area.length, arc.length + 1);

        return [hinge, arc[0], arc.at(-1)].map(({ x, y }) => [
            Math.round(x),
            Math.round(y),
        ]);
    };

    assert.deepEqual(show(plan), [
        [600, 50],
        [600, 850],
        [1400, 50],
    ]);
    assert.deepEqual(show(flipDoors(plan, ids('o0'), 'hinge')), [
        [1400, 50],
        [1400, 850],
        [600, 50],
    ]);
    assert.deepEqual(show(flipDoors(plan, ids('o0'), 'swing')), [
        [600, -50],
        [600, -850],
        [1400, -50],
    ]);
    assert.deepEqual(openingOutline(plan, plan.openings[0]), [
        at(600, 50),
        at(1400, 50),
        at(1400, -50),
        at(600, -50),
    ]);
});

await test('openings move with their wall', () => {
    const plan = room({ offset: 1000 }, { wallId: 'w1', offset: 1000 });
    const moved = moveWall(plan, 'w0', 500).plan;

    // w1 lost 500 mm at its start. Its window stays where it is on the plan.
    assert.deepEqual(placesOf(moved), [
        ['w0', 1000],
        ['w1', 650],
    ]);
    assert.deepEqual(placesOf(moveWall(plan, 'w0', 300).plan)[1], ['w1', 700]);
});

await test('a wall between slanted ones takes its window straight along', () => {
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [4000, 0],
                [5000, 1000],
                [-1000, 1000],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 0],
            ],
        ),
        { offset: 1000 },
    );

    // 500 mm in, and off the wall that leans away from the corner.
    assert.deepEqual(placesOf(moveWall(plan, 'w0', -500).plan), [['w0', 621]]);
    assert.deepEqual(placesOf(moveWall(plan, 'w0', 500).plan), [['w0', 1500]]);
});

await test('a shorter wall pushes its window, then loses it', () => {
    const plan = room({ offset: 3000 });
    const shorten = (length) => setWallLength(plan, 'w0', length, 'end').plan;

    assert.deepEqual(placesOf(shorten(3700)), [['w0', 3000]]);
    assert.deepEqual(placesOf(shorten(3000)), [['w0', 2350]]);
    assert.deepEqual(placesOf(shorten(1300)), [['w0', 650]]);
    // The last centimetres are inside the walls at the ends.
    assert.deepEqual(placesOf(shorten(1200)), [['w0', 600]]);
    assert.deepEqual(placesOf(shorten(1199)), []);
    assert.deepEqual(lostOpenings(plan, shorten(1199)), [plan.openings[0]]);
});

await test('of several, the one at the moving end is removed first', () => {
    const plan = room({ offset: 3000, width: 1000 }, { offset: 1000 });

    assert.deepEqual(
        setWallLength(plan, 'w0', 2400, 'end').plan.openings.map(
            ({ id, offset }) => [id, offset],
        ),
        [
            ['o0', 1850],
            ['o1', 750],
        ],
    );
    assert.deepEqual(
        setWallLength(plan, 'w0', 2100, 'end').plan.openings.map(
            ({ id }) => id,
        ),
        ['o1'],
    );
    assert.deepEqual(
        setWallLength(plan, 'w0', 2100, 'start').plan.openings.map(
            ({ id }) => id,
        ),
        ['o0'],
    );
});

await test('a removed wall takes its openings along', () => {
    const plan = room({ offset: 1000 }, { wallId: 'w1', offset: 1000 });

    assert.deepEqual(placesOf(removeWalls(plan, ids('w0'))), [['w1', 1000]]);
});

await test('a wall is not made lower than its openings', () => {
    const plan = room({ offset: 1000 });

    assert.deepEqual(setWallSize(plan, ids('w0'), { height: 2099 }), {
        refused: 'below_opening',
    });
    assert.ok(setWallSize(plan, ids('w0'), { height: 2100 }).plan);
    assert.ok(setWallSize(plan, ids('w1'), { height: 1000 }).plan);
});

await test('after a split each opening stays where it is on the plan', () => {
    const plan = room({ offset: 1000 }, { type: 'door', offset: 3000 });
    const { plan: split } = drawWall(plan, at(2000, 0), at(2000, 3500), SIZE);
    const [, second] = split.openings;

    assert.deepEqual(placesOf(split)[0], ['w0', 1000]);
    assert.notEqual(second.wallId, 'w0');
    assert.equal(second.offset, 1000);
    assert.deepEqual([second.hinge, second.swing], ['left', 'right']);

    // Without the inner wall the two parts are one again.
    assert.deepEqual(
        placesOf(removeWalls(split, ids(split.walls.at(-1).id))),
        placesOf(plan),
    );
});

await test('an opening across a split moves beside the new wall', () => {
    const plan = room({ offset: 1900 });
    const draw = (x) => drawWall(plan, at(x, 0), at(x, 3500), SIZE).plan;

    // Its centre is on the first part, 50 mm of the new wall are in the way.
    assert.deepEqual(placesOf(draw(2000)), [['w0', 1350]]);
    assert.equal(draw(1800).openings[0].offset, 650);
    assert.notEqual(draw(1800).openings[0].wallId, 'w0');

    // Neither part of a short wall has room for it.
    const short = withOpenings(
        planOf(
            [
                [0, 0],
                [2000, 0],
            ],
            [[0, 1]],
        ),
        { offset: 1000 },
    );
    assert.deepEqual(
        drawWall(short, at(1000, 0), at(1000, 900), SIZE).plan.openings,
        [],
    );
});

await test('a wall joined to the end of another moves its window aside', () => {
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [2000, 0],
            ],
            [[0, 1]],
        ),
        {
            offset: 1400,
        },
    );

    assert.deepEqual(
        placesOf(drawWall(plan, at(2000, 0), at(2000, 900), SIZE).plan),
        [['w0', 1350]],
    );
});

await test('walls that become one can run in opposite directions', () => {
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [3000, 0],
                [6000, 0],
                [3000, 2000],
            ],
            [
                [0, 1],
                [2, 1],
                [1, 3],
            ],
        ),
        { offset: 1000 },
        { type: 'door', wallId: 'w1', offset: 1000, swing: 'left' },
    );
    const before = doorSwing(plan, plan.openings[1]);
    const merged = removeWalls(plan, ids('w2'));
    const [, door] = merged.openings;

    assert.equal(merged.walls.length, 1);
    assert.deepEqual(placesOf(merged), [
        ['w0', 1000],
        ['w0', 5000],
    ]);
    assert.deepEqual([door.hinge, door.swing], ['right', 'right']);
    assert.deepEqual(doorSwing(merged, door).hinge, before.hinge);
});

await test('a wall that lands on another brings its openings', () => {
    // A room of which w2, below, is dragged onto w0. They run opposite ways.
    const plan = room(
        { offset: 1000 },
        { type: 'door', wallId: 'w2', offset: 1000 },
        { wallId: 'w2', offset: 3300, height: 1500 },
    );
    const move = (changed) =>
        moveCorners(
            changed,
            new Map([
                ['v2', at(4200, 0)],
                ['v3', at(0, 0)],
            ]),
        );

    // A room cannot be folded up, because its other walls get no length.
    assert.deepEqual(move(plan), { refused: 'too_short' });

    const apart = withOpenings(
        planOf(
            [
                [0, 0],
                [4200, 0],
                [4200, 2000],
                [0, 2000],
            ],
            [
                [0, 1],
                [2, 3],
            ],
        ),
        { offset: 1000 },
        { type: 'door', wallId: 'w1', offset: 1000 },
    );

    const { plan: joined } = move(apart);

    assert.deepEqual(placesOf(joined), [
        ['w0', 1000],
        ['w0', 3200],
    ]);
    assert.deepEqual(
        [joined.openings[1].hinge, joined.openings[1].swing],
        ['right', 'left'],
    );

    // On a lower wall there is no place for the door.
    const lower = {
        ...apart,
        openings: [apart.openings[1]],
        walls: apart.walls.map((wall) =>
            wall.id === 'w0' ? { ...wall, height: 1900 } : wall,
        ),
    };
    assert.deepEqual(placesOf(move(lower).plan), []);
});

await test('splitting reports to the openings without a new wall too', () => {
    const plan = room({ offset: 3000 });
    const corner = { id: 'mid', x: 2000, y: 0 };
    const split = splitWall(
        { ...plan, vertices: [...plan.vertices, corner] },
        'w0',
        'mid',
        () => 'rest',
    );

    assert.deepEqual(placesOf(split), [['rest', 1000]]);
});

await test('random changes never leave an opening the server refuses', () => {
    let seed = 7;
    const random = (from, to) => {
        seed = (seed * 48271) % 2147483647;

        return from + Math.floor((seed / 2147483647) * (to - from + 1));
    };
    let next = 0;
    const newId = () => `n${next++}`;
    let changes = 0;

    for (let round = 0; round < 60; round++) {
        let plan = freeze(
            withOpenings(
                ROOM,
                ...ROOM.walls.map(({ id }, index) => ({
                    wallId: id,
                    offset: random(700, 2700),
                    type: index % 2 ? 'door' : 'window',
                })),
            ),
        );

        for (let step = 0; step < 25; step++) {
            const wall = plan.walls[random(0, plan.walls.length - 1)];
            const corner = plan.vertices[random(0, plan.vertices.length - 1)];
            const point = at(random(-1000, 6000), random(-1000, 5000));
            const opening = plan.openings[random(0, plan.openings.length - 1)];

            if (!wall) {
                break;
            }

            const result = [
                () => moveCorners(plan, new Map([[corner.id, point]]), newId),
                () => moveWall(plan, wall.id, random(-900, 900), newId),
                () =>
                    setWallLength(
                        plan,
                        wall.id,
                        random(50, 5000),
                        ['start', 'end'][random(0, 1)],
                        newId,
                    ),
                () => drawWall(plan, corner, point, SIZE, newId),
                () => ({ plan: removeWalls(plan, new Set([wall.id])) }),
                () => {
                    const placed = newOpeningAt(
                        plan,
                        { ...DOOR, id: newId(), width: random(100, 1500) },
                        wall.id,
                        point,
                        random(0, 1) ? 100 : undefined,
                    );

                    return placed.opening
                        ? {
                              plan: {
                                  ...plan,
                                  openings: [...plan.openings, placed.opening],
                              },
                          }
                        : placed;
                },
                () =>
                    opening
                        ? dragOpening(plan, opening.id, wall.id, {
                              pointer: point,
                              by: at(random(-900, 900), random(-900, 900)),
                          })
                        : {},
                () =>
                    opening
                        ? setOpeningSize(plan, new Set([opening.id]), {
                              width: random(100, 2500),
                          })
                        : {},
            ][random(0, 7)]();

            if (result.plan) {
                plan = freeze(result.plan);
                changes++;
                assert.deepEqual(openingProblems(plan), []);
            }
        }
    }

    assert.ok(changes > 500, String(changes));
});
