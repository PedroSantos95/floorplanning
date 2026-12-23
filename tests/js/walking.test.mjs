import assert from 'node:assert/strict';
import test from 'node:test';
import { distance } from '../../resources/js/editor/model/geometry.ts';
import {
    canStandAt,
    ceilingsOf,
    defaultStart,
    placeToStand,
    walk,
    WALKER_RADIUS,
    wayOf,
} from '../../resources/js/editor/model/walking.ts';
import {
    eyeHeightOf,
    withEyeHeight,
    withHeight,
} from '../../resources/js/editor/model/walkSettings.ts';
import { EMPTY, planOf, ROOM, withOpenings } from './plans.mjs';

/** The walls of ROOM are 100 mm thick, so its floor starts at 50. */
const FACE = 50;
const NEAREST = FACE + WALKER_RADIUS;
const MIDDLE = { x: 2100, y: 1750 };

function isNear(actual, expected, message) {
    assert.ok(
        distance(actual, expected) < 1,
        message ??
            `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`,
    );
}

/** Walk in many short steps, as the frames of the view do. */
function walkFrames(plan, from, by, frames = 200) {
    let at = from;

    for (let frame = 0; frame < frames; frame++) {
        at = walk(plan, at, { x: by.x / frames, y: by.y / frames });
    }

    return at;
}

const door = (width, more = {}) =>
    withOpenings(ROOM, { type: 'door', width, offset: 2100, ...more });

await test('nothing is in the way on an empty floor', () => {
    isNear(walk(ROOM, MIDDLE, { x: 500, y: -300 }), { x: 2600, y: 1450 });
    isNear(walk(EMPTY, MIDDLE, { x: 9000, y: 0 }), { x: 11100, y: 1750 });
    assert.deepEqual(walk(ROOM, MIDDLE, { x: 0, y: 0 }), MIDDLE);
});

await test('straight into a wall stops at its face', () => {
    for (const go of [walk, walkFrames]) {
        isNear(go(ROOM, MIDDLE, { x: 0, y: -5000 }), { x: 2100, y: NEAREST });
        isNear(go(ROOM, MIDDLE, { x: -5000, y: 0 }), { x: NEAREST, y: 1750 });
    }
});

await test('at an angle only the part into the wall is lost', () => {
    for (const go of [walk, walkFrames]) {
        isNear(go(ROOM, { x: 1000, y: 1000 }, { x: 2000, y: -2000 }), {
            x: 3000,
            y: NEAREST,
        });
    }
});

await test('it slides along a slanted wall without slowing on its way', () => {
    const slanted = planOf(
        [
            [0, 0],
            [4000, 4000],
        ],
        [[0, 1]],
    );
    const from = { x: 2000, y: 1000 };
    const at = walk(slanted, from, { x: 0, y: 2000 });

    // Down is half along the wall and half into it.
    assert.ok(at.x > from.x + 400 && at.y > from.y + 400);
    assert.ok(canStandAt(slanted, at));
});

await test('a corner holds the walker and lets go again', () => {
    for (const go of [walk, walkFrames]) {
        const corner = go(ROOM, MIDDLE, { x: -9000, y: -9000 });

        isNear(corner, { x: NEAREST, y: NEAREST });
        isNear(go(ROOM, corner, { x: 1000, y: 0 }), {
            x: NEAREST + 1000,
            y: NEAREST,
        });
        isNear(go(ROOM, corner, { x: 800, y: 900 }), {
            x: NEAREST + 800,
            y: NEAREST + 900,
        });
    }
});

await test('a sharp corner lets go again too', () => {
    const wedge = planOf(
        [
            [0, 0],
            [6000, 0],
            [6000, 2000],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 0],
        ],
    );
    const from = { x: 5000, y: 900 };
    const deep = walkFrames(wedge, from, { x: -9000, y: -1500 });

    assert.ok(canStandAt(wedge, deep));
    assert.ok(deep.x < 3000);
    assert.ok(walkFrames(wedge, deep, { x: 2000, y: 500 }).x > deep.x + 1500);
});

await test('a wall that ends in the room is walked around', () => {
    const plan = planOf(
        [
            [0, 0],
            [0, 2000],
        ],
        [[0, 1]],
    );
    const at = walkFrames(
        plan,
        { x: -1000, y: 2100 },
        { x: 2000, y: 200 },
        400,
    );

    assert.ok(at.x > 0);
});

await test('a doorway wider than the walker is open', () => {
    for (const go of [walk, walkFrames]) {
        isNear(go(door(800), MIDDLE, { x: 0, y: -3000 }), {
            x: 2100,
            y: -1250,
        });
    }

    // Also with the frame of the door in the way, which pushes it aside.
    const at = walkFrames(
        door(800),
        { x: 1900, y: 1000 },
        { x: 0, y: -3000 },
        400,
    );

    assert.ok(at.y < -1000);
});

await test('a doorway narrower than the walker is closed', () => {
    for (const width of [480, 499, 300]) {
        for (const x of [2100, 2050, 2101]) {
            const at = walkFrames(
                door(width),
                { x, y: 1000 },
                { x: 0, y: -3000 },
            );

            assert.ok(at.y > FACE, `${width} wide from ${x}`);
        }
    }

    assert.ok(walkFrames(door(520), MIDDLE, { x: 0, y: -3000 }).y < -1000);
});

await test('an open door leaf is not in the way', () => {
    // It stands in the room at x = 1700, from the wall to y = 850.
    const plan = door(800);

    isNear(walk(plan, { x: 1200, y: 500 }, { x: 1200, y: 0 }), {
        x: 2400,
        y: 500,
    });
});

await test('no window can be walked through, also one down to the floor', () => {
    for (const sill of [900, 100, 0]) {
        const plan = withOpenings(ROOM, {
            offset: 2100,
            width: 2000,
            height: 1500,
            sill,
        });

        for (const go of [walk, walkFrames]) {
            isNear(go(plan, MIDDLE, { x: 0, y: -4000 }), {
                x: 2100,
                y: NEAREST,
            });
        }
    }
});

await test('neither speed nor a long frame gets through a thin wall', () => {
    const thin = planOf(
        [
            [0, -5000],
            [0, 5000],
        ],
        [[0, 1]],
        { thickness: 10, height: 2500 },
    );

    for (const length of [100, 260, 700, 100_000]) {
        const at = walk(
            thin,
            { x: -300, y: 0 },
            { x: length, y: length / 100 },
        );

        assert.ok(at.x <= -254.9, `${length}: ${at.x}`);
    }
});

await test('random walks never touch or cross a wall', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Slanted and sharp walls, one of them thin, that end anywhere.
    const plan = planOf(
        [
            [0, 0],
            [5000, 700],
            [4300, 4200],
            [300, 3600],
            [2500, 2000],
            [3400, 900],
            [1200, 2600],
        ],
        [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
            [4, 5],
            [4, 6],
        ],
        { thickness: 20, height: 2500 },
    );

    for (let walker = 0; walker < 40; walker++) {
        let at = placeToStand(plan, {
            x: 1000 + random() * 3000,
            y: 1000 + random() * 2000,
        });

        for (let frame = 0; frame < 100; frame++) {
            const next = walk(plan, at, {
                x: (random() - 0.5) * 1400,
                y: (random() - 0.5) * 1400,
            });

            assert.ok(canStandAt(plan, next));
            // Nobody leaves the closed room.
            assert.ok(next.x > 0 && next.x < 5000);
            assert.ok(next.y > 0 && next.y < 4200);
            at = next;
        }
    }
});

await test('the way does not depend on how it is cut into frames', () => {
    const by = { x: 2800, y: -2100 };
    const slow = walkFrames(ROOM, { x: 600, y: 1500 }, by, 20);
    const fast = walkFrames(ROOM, { x: 600, y: 1500 }, by, 500);

    isNear(slow, fast);
});

await test('a diagonal way is not longer', () => {
    const facing = { x: 0, y: -1 };

    assert.deepEqual(wayOf(facing, 0, 0), { x: 0, y: 0 });
    isNear(wayOf(facing, 1, 0), { x: 0, y: -1 });

    // Right of someone who looks up on the plan.
    const right = wayOf(facing, 0, 1);

    assert.ok(right.x === 1 && Math.abs(right.y) === 0);

    const both = wayOf(facing, 1, 1);

    assert.ok(Math.abs(Math.hypot(both.x, both.y) - 1) < 1e-9);
    assert.ok(both.x > 0 && both.y < 0);
});

await test('a walker in a wall gets a place beside it, in the same room', () => {
    assert.deepEqual(placeToStand(ROOM, MIDDLE), MIDDLE);

    const beside = placeToStand(ROOM, { x: 60, y: 1750 });

    assert.ok(canStandAt(ROOM, beside));
    assert.ok(beside.x >= NEAREST - 1);

    // A wall appears exactly where someone stands.
    const divided = planOf(
        [
            [0, 0],
            [2100, 0],
            [4200, 0],
            [4200, 3500],
            [2100, 3500],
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
    );
    const place = placeToStand(divided, MIDDLE);

    assert.ok(canStandAt(divided, place));
    assert.ok(distance(place, MIDDLE) < 400);
});

await test('there is no place to stand inside a huge wall', () => {
    const block = planOf(
        [
            [-20_000, 0],
            [20_000, 0],
        ],
        [[0, 1]],
        { thickness: 20_000, height: 2500 },
    );

    assert.equal(placeToStand(block, { x: 0, y: 0 }), undefined);
});

await test('without a choice the walk starts just inside the first door', () => {
    // The door opens to the outside, and the inside is still the room.
    for (const swing of ['left', 'right']) {
        const { point, facing } = defaultStart(door(800, { swing }));

        assert.ok(canStandAt(ROOM, point));
        isNear(point, { x: 2100, y: 350 });
        isNear(facing, { x: 0, y: 1 });
    }

    const { point } = defaultStart(ROOM);

    assert.ok(canStandAt(ROOM, point));
    assert.deepEqual(defaultStart(EMPTY).point, { x: 0, y: 0 });
});

await test('a ceiling lies at the highest wall of its room', () => {
    const [ceiling, ...others] = ceilingsOf({
        ...ROOM,
        walls: ROOM.walls.map((wall, index) =>
            index === 1 ? { ...wall, height: 1100 } : wall,
        ),
    });

    assert.equal(others.length, 0);
    assert.equal(ceiling.height, 2500);
    assert.equal(ceiling.outline.length, 4);
    assert.deepEqual(ceilingsOf(EMPTY), []);
});

const SETTINGS = {
    height: 1700,
    eyeHeights: { standing: null, seated: 1200, child: 1000, wheelchair: 1150 },
};

await test('standing eyes follow the height until they are typed', () => {
    assert.equal(eyeHeightOf(SETTINGS, 'standing'), 1598);

    const short = withHeight(SETTINGS, '155');

    assert.equal(short.height, 1550);
    assert.equal(eyeHeightOf(short, 'standing'), 1457);
    assert.equal(eyeHeightOf(short, 'seated'), 1200);

    const typed = withEyeHeight(short, 'standing', '1900');

    assert.equal(eyeHeightOf(typed, 'standing'), 1900);
    assert.equal(typed.height, 1550);
    assert.equal(eyeHeightOf(withHeight(typed, '180'), 'standing'), 1692);
});

await test('every preset can be changed on its own', () => {
    const changed = withEyeHeight(SETTINGS, 'child', '95');

    assert.deepEqual(changed.eyeHeights, {
        ...SETTINGS.eyeHeights,
        child: 950,
    });
    assert.equal(SETTINGS.eyeHeights.child, 1000);
});

await test('a height is read in centimetres, metres and millimetres', () => {
    for (const text of ['165', '1.65', '1,65 m', '1650', '165 cm', '165.0']) {
        assert.equal(withHeight(SETTINGS, text)?.height, 1650, text);
    }

    for (const text of ['', 'tall', '49', '2501', '0', '-170', '9']) {
        assert.equal(withHeight(SETTINGS, text), undefined, text);
    }

    assert.equal(withEyeHeight(SETTINGS, 'child', '29'), undefined);
    assert.equal(withEyeHeight(SETTINGS, 'child', '30').eyeHeights.child, 300);
});
