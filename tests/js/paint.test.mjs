import assert from 'node:assert/strict';
import test from 'node:test';
import {
    moveCorners,
    moveWall,
    removeWalls,
} from '../../resources/js/editor/model/editWalls.ts';
import { floorsOf } from '../../resources/js/editor/model/floors.ts';
import {
    DEFAULT_FLOOR_COLOUR,
    DEFAULT_WALL_COLOUR,
    faceColours,
    FLOOR_MATERIALS,
    floorLook,
    PLAIN,
    setFaceColour,
    setRoomPaint,
    turnedFloor,
    WALL_COLOURS,
    wallColourOf,
} from '../../resources/js/editor/model/paint.ts';
import { setRoomName } from '../../resources/js/editor/model/roomNames.ts';
import { roomAt, roomsOf } from '../../resources/js/editor/model/rooms.ts';
import { hasSameShape, setSun } from '../../resources/js/editor/model/sun.ts';
import { surfaceOutlines } from '../../resources/js/editor/model/surfaceOutlines.ts';
import { wallSurfaces } from '../../resources/js/editor/model/wallParts.ts';
import { drawWall } from '../../resources/js/editor/model/walls.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import messages from '../../lang/en.json' with { type: 'json' };
import { EMPTY, freeze, planOf, ROOM, SIZE, withOpenings } from './plans.mjs';

const BLUE = '#4f7396';
const WHITE = '#ffffff';
const RED = '#cc0000';
const OUTSIDE = '#aaaaaa';

/** Two rooms of 3 m by 3 m that share the wall w6, at x = 3000. */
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
const room = (plan, x, y = 1500) => roomAt(plan, at(x, y));
const paint = (plan, x, change, y = 1500) =>
    freeze(setRoomPaint(plan, room(plan, x, y), change));
const wallColour = (plan, x) => wallColourOf(room(plan, x));
const floor = (plan, x) => floorLook(room(plan, x)).material;
const edited = (edit) => {
    assert.ok(edit.plan, edit.refused);

    return freeze(edit.plan);
};
const draw = (plan, from, to) =>
    edited(drawWall(plan, at(...from), at(...to), SIZE));

/** The side of a wall that looks into the room at a point. */
const sideOf = (plan, wallId, x, y = 1500) =>
    room(plan, x, y).walls.find((wall) => wall.wallId === wallId).side;
const other = (side) => (side === 'left' ? 'right' : 'left');

const PAINTED = paint(
    paint(freeze(TWO_ROOMS), 1000, {
        wallColour: BLUE,
        floorMaterial: 'oak-parquet',
        floorRotation: 90,
    }),
    5000,
    { wallColour: WHITE, floorMaterial: 'white-tiles' },
);

await test('a wall shows the colour of each room on its own side', () => {
    const colours = faceColours(PAINTED, OUTSIDE);
    const side = sideOf(PAINTED, 'w6', 1000);

    assert.equal(colours.get('w6')[side], BLUE);
    assert.equal(colours.get('w6')[other(side)], WHITE);

    // Every wall of the room, and the colour of the home outside.
    for (const { wallId, side: inside } of room(PAINTED, 1000).walls) {
        assert.equal(colours.get(wallId)[inside], BLUE);

        if (wallId !== 'w6') {
            assert.equal(colours.get(wallId)[other(inside)], OUTSIDE);
        }
    }
});

await test('a home that nobody has painted looks as it did before', () => {
    const colours = faceColours(TWO_ROOMS, OUTSIDE);

    assert.deepEqual(colours.get('w6'), {
        left: DEFAULT_WALL_COLOUR,
        right: DEFAULT_WALL_COLOUR,
    });
    assert.deepEqual(floorLook(room(TWO_ROOMS, 1000)), {
        material: PLAIN,
        colour: DEFAULT_FLOOR_COLOUR,
        rotation: 0,
    });

    // A material from a newer version of the app does not stop the editor.
    assert.equal(
        floorLook({ details: { floorMaterial: 'lava' } }).material,
        PLAIN,
    );
});

await test('one face can have its own colour, until it is taken away', () => {
    const face = { wallId: 'w6', side: sideOf(PAINTED, 'w6', 1000) };
    const plan = freeze(setFaceColour(PAINTED, face, RED));

    assert.equal(faceColours(plan, OUTSIDE).get('w6')[face.side], RED);
    assert.equal(faceColours(plan, OUTSIDE).get('w6')[other(face.side)], WHITE);

    // It does not change with its room.
    const green = paint(plan, 1000, { wallColour: '#00aa00' });

    assert.equal(faceColours(green, OUTSIDE).get('w6')[face.side], RED);

    const back = setFaceColour(plan, face, undefined);

    assert.deepEqual(back, PAINTED);
    assert.equal(setFaceColour(back, face, undefined), back);
    assert.equal(
        setFaceColour(plan, { wallId: 'gone', side: 'left' }, RED),
        plan,
    );
});

await test('paint is stored only as far as it was chosen, and keeps the name', () => {
    const blue = paint(freeze(ROOM), 1000, { wallColour: BLUE });
    const [entry] = blue.rooms;

    assert.deepEqual(Object.keys(entry).sort(), ['id', 'wallColour', 'x', 'y']);
    assert.equal(
        setRoomPaint(blue, room(blue, 1000), { wallColour: BLUE }),
        blue,
    );

    const named = freeze(setRoomName(blue, room(blue, 1000), 'Kitchen'));

    assert.equal(named.rooms.length, 1);
    assert.equal(room(named, 1000).details.name, 'Kitchen');
    assert.equal(wallColour(named, 1000), BLUE);

    // Without its name the room is still blue.
    const unnamed = setRoomName(named, room(named, 1000), '');

    assert.equal('name' in unnamed.rooms[0], false);
    assert.equal(wallColour(unnamed, 1000), BLUE);
});

await test('a floor turns by a quarter and comes back', () => {
    assert.deepEqual([0, 90, 180, 270].map(turnedFloor), [90, 180, 270, 0]);
});

await test('rooms keep their paint when the wall between them moves', () => {
    for (const by of [1000, -1000, 2700, -2700]) {
        const plan = edited(moveWall(PAINTED, 'w6', by));
        const [left, right] = [Math.min, Math.max].map((pick) =>
            pick(...roomsOf(plan).map(({ label }) => label.x)),
        );

        assert.equal(wallColour(plan, left), BLUE, `${by}`);
        assert.equal(floor(plan, left), 'oak-parquet');
        assert.equal(floorLook(room(plan, left)).rotation, 90);
        assert.equal(wallColour(plan, right), WHITE);
        assert.equal(floor(plan, right), 'white-tiles');
    }

    const corner = edited(
        moveCorners(PAINTED, new Map([['v0', at(-500, -900)]])),
    );

    assert.equal(wallColour(corner, 1000), BLUE);
});

await test('all parts of a divided room keep the paint, one keeps the name', () => {
    const named = freeze(setRoomName(PAINTED, room(PAINTED, 1000), 'Living'));
    const plan = draw(
        draw(named, [1000, 0], [1000, 3000]),
        [0, 1500],
        [1000, 1500],
    );

    for (const [x, y] of [
        [500, 700],
        [500, 2300],
        [2000, 1500],
    ]) {
        assert.equal(wallColourOf(room(plan, x, y)), BLUE);
        assert.equal(floorLook(room(plan, x, y)).material, 'oak-parquet');
        assert.equal(floorLook(room(plan, x, y)).rotation, 90);
    }

    assert.equal(
        roomsOf(plan).filter(({ details }) => details?.name === 'Living')
            .length,
        1,
    );
    assert.equal(wallColour(plan, 5000), WHITE);

    const ids = plan.rooms.map(({ id }) => id);

    assert.equal(new Set(ids).size, ids.length);

    // From then on each part is painted on its own.
    const half = paint(plan, 500, { wallColour: RED }, 700);

    assert.equal(wallColourOf(room(half, 500, 2300)), BLUE);
});

await test('a joined room looks like the larger one, and both come back', () => {
    const wide = edited(moveWall(PAINTED, 'w6', 500));
    const isBlueLarge = room(wide, 1000).area > room(wide, 5500).area;
    const x = wide.vertices.find(({ id }) => id === 'v1').x;
    const one = freeze(removeWalls(wide, new Set(['w6'])));

    assert.equal(roomsOf(one).length, 1);
    assert.equal(wallColour(one, 1000), isBlueLarge ? BLUE : WHITE);
    assert.equal(floor(one, 1000), isBlueLarge ? 'oak-parquet' : 'white-tiles');

    const two = draw(one, [x, 0], [x, 3000]);

    assert.equal(wallColour(two, 500), BLUE);
    assert.equal(wallColour(two, 5500), WHITE);

    // What is painted while they are one room is painted in both.
    const red = draw(paint(one, 1000, { wallColour: RED }), [x, 0], [x, 3000]);

    assert.equal(wallColour(red, 500), RED);
    assert.equal(wallColour(red, 5500), RED);
    assert.equal(floor(red, 500), 'oak-parquet');
});

await test('both parts of a split wall keep the colour of a face', () => {
    const side = sideOf(PAINTED, 'w0', 1000);
    const plan = freeze(setFaceColour(PAINTED, { wallId: 'w0', side }, RED));
    const split = draw(plan, [1000, 0], [1000, 3000]);
    const red = (one) =>
        [...faceColours(one, OUTSIDE).values()]
            .flatMap(Object.values)
            .filter((colour) => colour === RED).length;

    assert.equal(red(plan), 1);
    assert.equal(red(split), 2);

    // And the wall has it when it is one again.
    const added = split.walls.find(
        ({ id }) =>
            !plan.walls.some((wall) => wall.id === id) &&
            wallLength(split, id) === 3000,
    );

    assert.equal(red(removeWalls(split, new Set([added.id]))), 1);
});

function wallLength(plan, wallId) {
    const wall = plan.walls.find(({ id }) => id === wallId);
    const [a, b] = [wall.start, wall.end].map((id) =>
        plan.vertices.find((vertex) => vertex.id === id),
    );

    return Math.hypot(a.x - b.x, a.y - b.y);
}

await test('undo and redo take every choice back and forth', () => {
    let plan;
    const history = createHistory({ plan: TWO_ROOMS }, (current) => {
        plan = current.plan;
    });
    const steps = [
        (now) => setRoomPaint(now, room(now, 1000), { wallColour: BLUE }),
        (now) =>
            setRoomPaint(now, room(now, 1000), { floorMaterial: 'carpet' }),
        (now) => setRoomPaint(now, room(now, 1000), { floorRotation: 90 }),
        (now) => setFaceColour(now, { wallId: 'w6', side: 'left' }, RED),
        (now) => setFaceColour(now, { wallId: 'w6', side: 'left' }),
        (now) => moveWall(now, 'w6', 500).plan,
    ];
    const seen = [TWO_ROOMS];

    for (const step of steps) {
        history.run((home) => ({ plan: step(home.plan) }));
        seen.push(plan);
    }

    for (const before of seen.slice(0, -1).toReversed()) {
        assert.equal(history.undo(), true);
        assert.deepEqual(plan, before);
    }

    for (const after of seen.slice(1)) {
        assert.equal(history.redo(), true);
        assert.deepEqual(plan, after);
    }
});

await test('paint is a new shape for the 3D view, and the sun is not', () => {
    const face = setFaceColour(PAINTED, { wallId: 'w6', side: 'left' }, RED);

    assert.equal(hasSameShape(TWO_ROOMS, PAINTED), false);
    assert.equal(hasSameShape(PAINTED, face), false);
    assert.equal(
        hasSameShape(PAINTED, setSun(PAINTED, { timeMinutes: 1000 })),
        true,
    );
});

await test('a doorway has the floor of the room that the door opens away from', () => {
    const looks = ['left', 'right'].map((swing) => {
        const plan = withOpenings(PAINTED, {
            type: 'door',
            wallId: 'w6',
            offset: 1500,
            swing,
        });

        return floorsOf(plan)[2].look.material;
    });

    assert.deepEqual([...looks].sort(), ['oak-parquet', 'white-tiles']);

    const swing = other(sideOf(PAINTED, 'w6', 1000));

    assert.equal(looks[['left', 'right'].indexOf(swing)], 'oak-parquet');

    // Outside there is no floor to go on.
    const front = withOpenings(PAINTED, { type: 'door', offset: 1500 });

    assert.equal(floorsOf(front)[2].look.material, 'oak-parquet');
});

await test('every triangle of a wall knows its side', () => {
    const plan = withOpenings(PAINTED, { wallId: 'w6', offset: 1500 });
    const { positions, normals, parts } = wallSurfaces(plan).get('w6');
    const blue = sideOf(plan, 'w6', 1000);

    assert.equal(parts.length * 9, positions.length);
    assert.deepEqual(
        new Set(parts),
        new Set(['between', 'left', 'right', 'top']),
    );
    parts.forEach((part, index) => {
        const [x, up] = normals.slice(index * 9);
        // The blue room is where x is smaller.
        const expected = {
            [blue]: [-1, 0],
            [other(blue)]: [1, 0],
            top: [0, 1],
        }[part];

        if (expected) {
            assert.ok(Math.abs(x - expected[0]) < 1e-9, part);
            assert.ok(Math.abs(up - expected[1]) < 1e-9, part);
        } else {
            assert.ok(Math.abs(x) < 1e-9);
        }
    });
});

await test('the lines around a selection are where it is', () => {
    const side = sideOf(TWO_ROOMS, 'w6', 1000);
    const [face] = surfaceOutlines(TWO_ROOMS, [
        { kind: 'face', id: `w6:${side}` },
    ]);

    assert.ok(face.every(({ x }) => Math.round(x) === 2950));
    assert.deepEqual(
        [...new Set(face.map(({ level }) => level))].sort((a, b) => a - b),
        [0, 2500],
    );

    const [floorLine] = surfaceOutlines(TWO_ROOMS, [
        { kind: 'room', id: `w6:${side}` },
    ]);

    assert.ok(floorLine.every(({ x, level }) => x < 3000 && level === 0));
    assert.deepEqual(surfaceOutlines(TWO_ROOMS, []), []);
    assert.deepEqual(
        surfaceOutlines(EMPTY, [{ kind: 'face', id: 'w6:left' }]),
        [],
    );
});

await test('there are enough floors, and everything has a name', () => {
    const ids = FLOOR_MATERIALS.map(({ id }) => id);

    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.length + 1 >= 8);

    for (const id of [...ids, PLAIN]) {
        assert.ok(messages[`paint.floor_${id}`], id);
    }

    for (const { id, colour } of WALL_COLOURS) {
        assert.ok(messages[`paint.colour_${id}`], id);
        assert.match(colour, /^#[0-9a-f]{6}$/);
    }
});
