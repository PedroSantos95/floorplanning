import assert from 'node:assert/strict';
import test from 'node:test';
import { wallOutlines } from '../../resources/js/editor/model/wallOutlines.ts';
import { drawWall, splitWall } from '../../resources/js/editor/model/walls.ts';
import { EMPTY, freeze, planOf, ROOM, SIZE, wallsOf } from './plans.mjs';

freeze(ROOM);

const at = (x, y) => ({ x, y });

/** Draw walls through the points and return the last result. */
function draw(plan, ...points) {
    return points.slice(1).reduce(
        (result, point, index) => {
            const drawn = drawWall(result.plan, points[index], point, SIZE);
            assert.equal(drawn.refused, undefined);

            return drawn;
        },
        { plan },
    );
}

await test('a wall uses the given thickness and height', () => {
    const { plan, closedLoop } = draw(EMPTY, at(0, 0), at(4200, 0));

    assert.deepEqual(wallsOf(plan), [[0, 0, 4200, 0]]);
    assert.equal(plan.walls[0].thickness, 100);
    assert.equal(plan.walls[0].height, 2500);
    assert.equal(closedLoop, false);
    assert.deepEqual(EMPTY.walls, []);
});

await test('a room shares its corners and closes with the last wall', () => {
    const open = draw(
        EMPTY,
        at(0, 0),
        at(4200, 0),
        at(4200, 3500),
        at(0, 3500),
    );
    const closed = draw(open.plan, at(0, 3500), at(0, 0));

    assert.equal(open.closedLoop, false);
    assert.equal(closed.closedLoop, true);
    assert.equal(closed.plan.vertices.length, 4);
    assert.equal(closed.plan.walls.length, 4);
});

await test('a wall between the middles of two walls splits both', () => {
    const { plan, closedLoop } = draw(ROOM, at(2000, 0), at(2000, 3500));

    assert.equal(closedLoop, true);
    assert.equal(plan.vertices.length, 6);
    assert.deepEqual(wallsOf(plan), [
        [0, 0, 2000, 0],
        [2000, 0, 4200, 0],
        [4200, 0, 4200, 3500],
        [4200, 3500, 2000, 3500],
        [2000, 3500, 0, 3500],
        [0, 3500, 0, 0],
        [2000, 0, 2000, 3500],
    ]);
    // The first part keeps the id, so what refers to the wall still finds it.
    assert.equal(plan.walls[0].id, 'w0');
    assert.equal(new Set(plan.walls.map(({ id }) => id)).size, 7);
});

await test('a split keeps the other fields of the wall', () => {
    const plan = planOf(
        [
            [0, 0],
            [900, 0],
            [400, 0],
        ],
        [[0, 1]],
        {
            thickness: 200,
            height: 1000,
        },
    );
    const { walls } = splitWall(plan, 'w0', 'v2', () => 'new');

    assert.deepEqual(walls, [
        { id: 'w0', start: 'v0', end: 'v2', thickness: 200, height: 1000 },
        { id: 'new', start: 'v2', end: 'v1', thickness: 200, height: 1000 },
    ]);
});

await test('walls that cross are joined where they cross', () => {
    const { plan } = draw(ROOM, at(2000, -1000), at(2000, 5000));

    assert.equal(plan.walls.length, 9);
    assert.ok(plan.vertices.some(({ x, y }) => x === 2000 && y === 0));
    assert.ok(plan.vertices.some(({ x, y }) => x === 2000 && y === 3500));
});

await test('a wall through a corner is joined to it', () => {
    const { plan } = draw(ROOM, at(-1000, 0), at(0, 0), at(0, -1000));
    const { plan: through } = draw(plan, at(-500, 500), at(500, -500));

    assert.ok(wallsOf(through).some((wall) => String(wall) === '-500,500,0,0'));
});

await test('a wall on an oblique wall is joined after rounding', () => {
    const slanted = planOf(
        [
            [0, 0],
            [3000, 1000],
        ],
        [[0, 1]],
    );
    const { plan } = draw(slanted, at(1000, 333), at(1000, 3000));

    assert.equal(plan.walls.length, 3);
    assert.equal(plan.vertices.length, 4);
});

await test('walls on top of a wall are refused', () => {
    const refusal = (from, to) => drawWall(ROOM, from, to, SIZE).refused;

    assert.equal(refusal(at(0, 0), at(4200, 0)), 'duplicate');
    assert.equal(refusal(at(4200, 0), at(0, 0)), 'duplicate');
    assert.equal(refusal(at(1000, 0), at(2000, 0)), 'duplicate');
});

await test('only the part beyond an existing wall is added', () => {
    const { plan } = draw(ROOM, at(1000, 0), at(6000, 0));

    assert.deepEqual(wallsOf(plan).at(-1), [4200, 0, 6000, 0]);
    assert.equal(plan.walls.length, 6);
});

await test('short walls and short leftovers are refused', () => {
    assert.equal(
        drawWall(EMPTY, at(0, 0), at(49, 0), SIZE).refused,
        'too_short',
    );
    assert.equal(drawWall(EMPTY, at(0, 0), at(50, 0), SIZE).refused, undefined);
    assert.equal(
        drawWall(ROOM, at(20, 0), at(2000, 2000), SIZE).refused,
        'too_close',
    );
});

await test('walls the server would refuse are refused', () => {
    assert.equal(
        drawWall(EMPTY, at(0, 0), at(500001, 0), SIZE).refused,
        'outside',
    );

    const full = planOf(
        Array.from({ length: 1001 }, (_, index) => [index * 100, 0]),
        Array.from({ length: 1000 }, (_, index) => [index, index + 1]),
    );

    assert.equal(
        drawWall(full, at(0, 0), at(0, 1000), SIZE).refused,
        'too_many',
    );
});

/** Area of a polygon, whatever its direction. */
function area(points) {
    return Math.abs(
        points.reduce((sum, { x, y }, index) => {
            const next = points[(index + 1) % points.length];

            return sum + (x * next.y - next.x * y) / 2;
        }, 0),
    );
}

const totalArea = (plan) =>
    [...wallOutlines(plan).values()].reduce((sum, one) => sum + area(one), 0);

await test('a free wall is a rectangle at its real thickness', () => {
    const plan = planOf(
        [
            [0, 0],
            [1000, 0],
        ],
        [[0, 1]],
    );

    assert.equal(totalArea(plan), 1000 * 100);
});

await test('the walls of a room fill the space between its two faces', () => {
    const between = 4300 * 3600 - 4100 * 3400;

    assert.ok(Math.abs(totalArea(ROOM) - between) < 1);

    // An inner wall adds only what is inside the room.
    const { plan } = draw(ROOM, at(2000, 0), at(2000, 3500));
    assert.ok(Math.abs(totalArea(plan) - between - 3400 * 100) < 1);
});

await test('a sharp corner does not grow a long point', () => {
    const sharp = planOf(
        [
            [0, 0],
            [3000, 0],
            [0, 200],
        ],
        [
            [0, 1],
            [1, 2],
        ],
    );
    const points = [...wallOutlines(sharp).values()].flat();

    assert.ok(Math.max(...points.map(({ x }) => x)) < 3250);
});
