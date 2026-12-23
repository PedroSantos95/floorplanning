import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { t } from '../../resources/js/lib/i18n.ts';
import { placeAt, toPlan } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createWallTool } from '../../resources/js/editor/view2d/tools/wallTool.ts';
import { EMPTY, freeze, ROOM, wallsOf } from './plans.mjs';

/** A wall tool on a screen where 1 pixel is 10 mm, driven by pixels. */
function setUp(initial = EMPTY) {
    const plan = shallowRef(freeze(initial));
    const view = shallowRef({ x: 0, y: 0, scale: 0.1 });
    const history = createHistory({ plan: initial }, (current) => {
        plan.value = freeze(current.plan);
    });
    const tool = createWallTool({
        store: { plan, ...history },
        settings: { wallThickness: 120, wallHeight: 2400 },
        view,
        glide: (point, screen) => {
            view.value = placeAt(view.value.scale, point, screen);
        },
    });
    let time = 0;
    const at = (x, y, alt = false) => ({
        screen: { x, y },
        plan: toPlan(view.value, { x, y }),
        alt,
        time: (time += 1000),
    });

    return {
        tool,
        history,
        at,
        walls: () => wallsOf(plan.value),
        plan,
        move: (...place) => tool.pointerMove(at(...place)),
        click: (...place) => {
            tool.pointerMove(at(...place));
            tool.pointerDown(at(...place));
            tool.pointerUp(at(...place));
        },
        type: (keys) => {
            for (const key of keys) {
                tool.keyDown({ key });
            }
        },
        enter: () => tool.keyDown({ key: 'Enter' }),
        escape: () => tool.keyDown({ key: 'Escape' }),
    };
}

await test('clicks draw a run that ends when the loop closes', () => {
    const { tool, click, walls, plan } = setUp();

    click(0, 0);
    click(420, 2);
    click(418, 350);
    click(3, 351);
    assert.ok(tool.from.value);
    click(4, 5);

    assert.deepEqual(walls(), [
        [0, 0, 4200, 0],
        [4200, 0, 4200, 3500],
        [4200, 3500, 0, 3500],
        [0, 3500, 0, 0],
    ]);
    assert.equal(plan.value.walls[0].thickness, 120);
    assert.equal(plan.value.walls[0].height, 2400);
    assert.equal(tool.from.value, undefined);
});

await test('typed lengths draw a room by only pointing the way', () => {
    const { tool, click, move, type, enter, walls } = setUp();

    click(100, 100);
    move(180, 104);
    type('4.20');
    assert.equal(tool.preview.value.length, 4200);
    enter();
    // The end of the wall has come to the pointer.
    assert.equal(tool.preview.value, undefined);
    move(181, 160);
    type('3,5');
    enter();
    move(120, 161);
    type('4200');
    enter();
    move(121, 120);
    type('350cm');
    enter();

    assert.deepEqual(walls(), [
        [1000, 1000, 5200, 1000],
        [5200, 1000, 5200, 4500],
        [5200, 4500, 1000, 4500],
        [1000, 4500, 1000, 1000],
    ]);
    assert.equal(tool.from.value, undefined);
});

await test('a length needs a direction and has to be a length', () => {
    const { tool, click, move, type, enter, walls } = setUp();

    click(0, 0);
    type('42');
    enter();
    assert.deepEqual(tool.hint.value, {
        text: t('editor.wall_no_direction'),
        isProblem: true,
    });

    move(100, 0);
    type('..');
    enter();
    assert.equal(tool.hint.value.text, t('editor.wall_not_a_length'));
    assert.deepEqual(walls(), []);

    for (let index = 0; index < 4; index++) {
        tool.keyDown({ key: 'Backspace' });
    }

    assert.equal(tool.typed.value, '');
    assert.equal(tool.preview.value.length, 1000);
});

await test('Escape clears the typed length, then ends the run', () => {
    const { tool, click, move, type, escape } = setUp();

    click(0, 0);
    move(100, 0);
    type('4');
    escape();
    assert.equal(tool.typed.value, '');
    assert.ok(tool.from.value);
    escape();
    assert.equal(tool.from.value, undefined);
    assert.equal(escape(), false);
});

await test('a double click ends the run at its last wall', () => {
    const { tool, click, at, walls } = setUp();

    click(0, 0);
    const first = at(300, 0);
    tool.pointerMove(first);
    tool.pointerDown(first);
    tool.pointerUp(first);
    tool.pointerDown({ ...first, time: first.time + 150 });

    assert.equal(walls().length, 1);
    assert.equal(tool.from.value, undefined);
});

await test('a double click that closes the loop does not start a run', () => {
    const { tool, click, at, walls } = setUp();

    click(0, 0);
    click(300, 0);
    click(300, 300);
    const last = at(0, 0);
    tool.pointerDown(last);
    tool.pointerDown({ ...last, time: last.time + 150 });

    assert.equal(walls().length, 3);
    assert.equal(tool.from.value, undefined);
});

await test('a slow second click on a snapped corner ends the run', () => {
    const { tool, click, move, walls } = setUp();

    click(0, 0);
    click(300, 9);
    assert.deepEqual(walls(), [[0, 0, 3000, 0]]);
    assert.equal(tool.preview.value, undefined);
    move(302, 10);
    assert.equal(tool.preview.value, undefined);
    click(302, 10);
    assert.equal(walls().length, 1);
    assert.equal(tool.from.value, undefined);
});

await test('pressing, dragging and releasing draws a wall', () => {
    const { tool, at, walls } = setUp();

    tool.pointerDown(at(0, 0));
    tool.pointerMove(at(200, 0));
    tool.pointerUp(at(200, 0));
    assert.deepEqual(walls(), [[0, 0, 2000, 0]]);
    assert.ok(tool.from.value);
});

await test('Alt leaves the angle and the corners alone', () => {
    const { click, move, tool, walls } = setUp(ROOM);

    click(100, 100, true);
    move(300, 109);
    assert.equal(tool.snapped.value.kind, 'direction');
    move(300, 109, true);
    assert.equal(tool.snapped.value.kind, 'none');
    click(300, 109, true);
    assert.deepEqual(walls().at(-1), [1000, 1000, 3000, 1090]);
});

await test('undo and redo keep the run going', () => {
    const { tool, history, click, move, walls } = setUp();

    click(0, 0);
    click(300, 0);
    click(300, 200);
    assert.equal(tool.undo(), true);
    assert.deepEqual(tool.from.value, { x: 3000, y: 0 });
    assert.equal(tool.redo(), true);
    assert.deepEqual(tool.from.value, { x: 3000, y: 2000 });

    tool.undo();
    tool.undo();
    assert.deepEqual(walls(), []);
    assert.deepEqual(tool.from.value, { x: 0, y: 0 });
    // The last undo takes back the first click. Then the usual undo is next.
    tool.undo();
    assert.equal(tool.from.value, undefined);
    assert.equal(tool.undo(), false);

    move(10, 10);
    assert.equal(tool.redo(), false);
    history.redo();
    history.redo();
    assert.equal(walls().length, 2);
});

await test('a refused wall says why and keeps the run', () => {
    const { tool, click, walls } = setUp(ROOM);

    click(0, 0);
    click(420, 0);
    assert.deepEqual(tool.hint.value, {
        text: t('editor.wall_duplicate'),
        isProblem: true,
    });
    assert.equal(walls().length, 4);
    assert.deepEqual(tool.from.value, { x: 0, y: 0 });
});
