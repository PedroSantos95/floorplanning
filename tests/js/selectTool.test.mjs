import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { t } from '../../resources/js/lib/i18n.ts';
import {
    parseLength,
    parseThickness,
} from '../../resources/js/editor/model/length.ts';
import { toPlan } from '../../resources/js/editor/model/viewport.ts';
import { drawWall } from '../../resources/js/editor/model/walls.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createSelectTool } from '../../resources/js/editor/view2d/tools/selectTool.ts';
import { freeze, ROOM, SIZE, wallsOf } from './plans.mjs';

/**
 * A select tool on a screen where 1 pixel is 10 mm. The room goes from 100,100
 * to 520,450 pixels.
 */
function setUp(initial = ROOM) {
    const plan = shallowRef(freeze(initial));
    const items = shallowRef([]);
    const view = shallowRef({ x: 100, y: 100, scale: 0.1 });
    let steps = 0;
    const history = createHistory(
        { plan: initial, items: [] },
        (current, state) => {
            plan.value = freeze(current.plan);
            steps = state;
        },
    );
    const tool = createSelectTool({
        store: {
            plan,
            items,
            products: createProductList([]),
            ...history,
            ...createSelection(plan, items),
        },
        library: new Map(),
        view,
    });
    const at = (x, y, keys = {}) => ({
        screen: { x, y },
        plan: toPlan(view.value, { x, y }),
        alt: false,
        shift: false,
        time: 0,
        ...keys,
    });
    const press = (...place) => tool.pointerDown(at(...place));
    const move = (...place) => tool.pointerMove(at(...place));
    const release = (...place) => tool.pointerUp(at(...place));

    return {
        tool,
        history,
        plan,
        press,
        move,
        release,
        canUndo: () => steps.canUndo,
        walls: () => wallsOf(plan.value),
        selected: () => tool.selection.value.map(({ id }) => id).sort(),
        click: (...place) => {
            press(...place);
            release(...place);
        },
        drag: (from, to, keys) => {
            press(...from, keys);
            move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, keys);
            move(...to, keys);
            release(...to, keys);
        },
        key: (key, more = {}) => tool.keyDown({ key, ...more }),
    };
}

const PULLED_OUT = [
    [0, 0, 5000, 0],
    [5000, 0, 5000, 3500],
    [5000, 3500, 0, 3500],
    [0, 3500, 0, 0],
];

await test('clicks select, Shift adds and takes away, Escape clears', () => {
    const { click, selected, key, canUndo } = setUp();

    click(300, 103);
    assert.deepEqual(selected(), ['w0']);
    click(517, 452);
    assert.deepEqual(selected(), ['v2']);
    click(300, 100, { shift: true });
    click(520, 300, { shift: true });
    assert.deepEqual(selected(), ['v2', 'w0', 'w1']);
    click(300, 100, { shift: true });
    assert.deepEqual(selected(), ['v2', 'w1']);
    click(300, 300, { shift: true });
    assert.deepEqual(selected(), ['v2', 'w1']);
    assert.equal(key('Escape'), true);
    assert.deepEqual(selected(), []);
    assert.equal(key('Escape'), false);
    click(300, 100);
    click(50, 300);
    assert.deepEqual(selected(), []);
    assert.equal(canUndo(), undefined);
});

await test('a click on the floor selects the room, to paint it', () => {
    const { tool, click, drag, key, plan, canUndo } = setUp();
    const kinds = () => tool.selection.value.map(({ kind }) => kind);
    const before = plan.value;

    // Away from the name of the room.
    click(200, 200);
    assert.deepEqual(kinds(), ['room']);
    assert.equal(tool.hint.value.text, t('editor.select_room'));

    // It stays selected while keys that move or delete do nothing.
    key('Delete');
    key('ArrowRight');
    assert.deepEqual(kinds(), ['room']);
    assert.equal(tool.hint.value.text, t('editor.select_only_surface'));
    assert.equal(plan.value, before);
    assert.equal(canUndo(), undefined);

    // With a wall it is not selected any more.
    click(300, 100, { shift: true });
    assert.deepEqual(kinds(), ['wall']);

    drag([200, 200], [300, 300]);
    assert.deepEqual(kinds(), []);
    click(200, 200);
    assert.equal(key('Escape'), true);
    assert.deepEqual(kinds(), []);
});

await test('a rectangle selects what is completely inside', () => {
    const { press, move, release, selected, key, drag } = setUp();

    drag([50, 50], [560, 200]);
    assert.deepEqual(selected(), ['v0', 'v1', 'w0']);
    drag([560, 400], [500, 500], { shift: true });
    assert.deepEqual(selected(), ['v0', 'v1', 'v2', 'w0']);

    press(50, 50);
    move(600, 600);
    assert.equal(selected().length, 8);
    key('Escape');
    assert.deepEqual(selected(), ['v0', 'v1', 'v2', 'w0']);
    release(600, 600);
    assert.deepEqual(selected(), ['v0', 'v1', 'v2', 'w0']);
});

await test('a dragged wall moves sideways in one step', () => {
    const { drag, walls, history, plan } = setUp();

    drag([520, 300], [600, 380]);
    assert.deepEqual(walls(), PULLED_OUT);
    history.undo();
    assert.equal(plan.value, ROOM);
    assert.equal(history.undo(), false);
    history.redo();
    assert.deepEqual(walls(), PULLED_OUT);
});

await test('a dragged corner snaps in line and Alt turns that off', () => {
    const { press, move, release, walls, tool } = setUp();

    press(521, 451);
    move(600, 456);
    assert.equal(tool.snapped.value.kind, 'aligned');
    assert.deepEqual(walls()[1], [4200, 0, 4990, 3500]);
    move(600, 456, { alt: true });
    assert.equal(tool.snapped.value, undefined);
    assert.deepEqual(walls()[1], [4200, 0, 4990, 3550]);
    release(600, 456, { alt: true });
    assert.deepEqual(walls()[1], [4200, 0, 4990, 3550]);
});

await test('Escape and undo take back a drag, and no other key works', () => {
    const { press, move, release, key, plan, history, tool } = setUp();

    for (const stop of [() => key('Escape'), () => tool.undo()]) {
        press(520, 300);
        move(600, 300);
        assert.notEqual(plan.value, ROOM);
        assert.equal(key('Delete'), true);
        assert.equal(plan.value.walls.length, 4);
        assert.equal(stop(), true);
        assert.equal(plan.value, ROOM);
        move(620, 300);
        release(620, 300);
        assert.equal(plan.value, ROOM);
    }

    assert.equal(history.undo(), false);
    assert.equal(history.redo(), false);
});

await test('a corner passes over other walls without taking them along', () => {
    const { plan: withWall } = drawWall(
        ROOM,
        { x: 1000, y: 1000 },
        { x: 3000, y: 1000 },
        SIZE,
    );
    const { press, move, release, walls, selected } = setUp(withWall);

    press(400, 200);
    move(520, 200);
    assert.equal(walls().length, 6);
    move(300, 200);
    release(300, 200);
    assert.deepEqual(walls().slice(0, 4), wallsOf(ROOM));
    assert.deepEqual(walls()[4], [1000, 1000, 2000, 1000]);
    assert.equal(selected().length, 1);
});

await test('a refused drag stays at the last possible place', () => {
    const { press, move, release, walls, tool } = setUp();

    press(520, 300);
    move(300, 300);
    move(100, 300);
    assert.deepEqual(tool.hint.value, {
        text: t('editor.wall_too_short'),
        isProblem: true,
    });
    release(100, 300);
    assert.deepEqual(walls()[1], [2000, 0, 2000, 3500]);
});

await test('arrow keys nudge in steps of 10 and 100 mm', () => {
    const { click, key, walls, tool, history, plan } = setUp();

    click(520, 300);
    key('ArrowRight');
    key('ArrowRight', { shiftKey: true });
    assert.deepEqual(walls()[1], [4310, 0, 4310, 3500]);
    key('ArrowUp');
    assert.equal(tool.hint.value.text, t('editor.select_sideways'));
    history.undo();
    assert.deepEqual(walls()[1], [4210, 0, 4210, 3500]);
    history.undo();
    assert.equal(plan.value, ROOM);

    click(520, 450);
    key('ArrowDown');
    key('ArrowDown', { repeat: true });
    key('ArrowDown', { repeat: true });
    assert.deepEqual(walls()[1], [4200, 0, 4200, 3530]);
    history.undo();
    assert.equal(plan.value, ROOM);
});

await test('a nudged corner leaves a wall it has touched', () => {
    const { plan: withWall } = drawWall(
        ROOM,
        { x: 1000, y: 1000 },
        { x: 4100, y: 1000 },
        SIZE,
    );
    const { click, key, walls } = setUp(withWall);

    click(510, 200);
    key('ArrowRight', { shiftKey: true });
    assert.equal(walls().length, 6);
    key('ArrowLeft', { shiftKey: true });
    assert.equal(walls().length, 5);
});

await test('Delete removes walls, and a corner only with its walls', () => {
    const { click, key, plan, tool, history, selected } = setUp();

    click(520, 450);
    assert.equal(key('Delete'), true);
    assert.equal(plan.value, ROOM);
    assert.equal(tool.hint.value.isProblem, true);

    click(300, 100);
    click(520, 300, { shift: true });
    key('Backspace');
    assert.equal(plan.value.walls.length, 2);
    assert.deepEqual(selected(), []);
    history.undo();
    assert.deepEqual(selected(), ['w0', 'w1']);
});

await test('a click on a length asks for a new one', () => {
    const { click, tool, walls, selected } = setUp();
    const label = { of: 'wall', wallId: 'w2', centre: { x: 2100, y: 3700 } };

    click(310, 470, { label });
    assert.deepEqual(selected(), ['w2']);
    assert.deepEqual(tool.typingAt.value, label.centre);
    // `w2` goes from right to left, so its right end is its start.
    assert.equal(tool.movingEnd.value, 'start');
    assert.equal(tool.setLength('5000'), true);
    assert.deepEqual(walls(), PULLED_OUT);

    tool.flipEnd();
    assert.equal(tool.movingEnd.value, 'end');
    assert.equal(tool.setLength('4.2'), true);
    assert.deepEqual(walls()[2], [5000, 3500, 800, 3500]);

    assert.equal(tool.setLength('wide'), false);
    assert.equal(tool.hint.value.text, t('editor.wall_not_a_length'));
    assert.equal(tool.setLength('10mm'), false);
    assert.equal(tool.hint.value.text, t('editor.wall_too_short'));
});

await test('a click on the label of a room asks for its name', () => {
    const { click, press, tool, plan, history, selected } = setUp();
    const label = { of: 'room', centre: { x: 2100, y: 1750 } };

    click(300, 100);
    click(310, 275, { label });
    assert.deepEqual(selected(), []);
    assert.equal(tool.namedRoom.value.area, 13_940_000);
    assert.equal(tool.hint.value.text, t('editor.room_naming'));
    assert.equal(tool.setRoomName('Kitchen'), true);
    assert.equal(plan.value.rooms[0].name, 'Kitchen');
    assert.equal(tool.setRoomName('Kitchen'), true);

    // The name is one step.
    history.undo();
    assert.equal(plan.value, ROOM);
    assert.equal(history.undo(), false);
    history.redo();
    assert.equal(plan.value.rooms[0].name, 'Kitchen');

    press(300, 300);
    assert.equal(tool.namedRoom.value, undefined);
});

await test('the panel changes every selected wall', () => {
    const { click, tool, plan } = setUp();

    click(300, 100);
    click(520, 300, { shift: true });
    assert.equal(tool.segment.value, undefined);
    assert.equal(tool.setThickness('200'), true);
    assert.equal(tool.setHeight('2,7'), true);
    assert.deepEqual(
        plan.value.walls.map(({ thickness, height }) => [thickness, height]),
        [
            [200, 2700],
            [200, 2700],
            [100, 2500],
            [100, 2500],
        ],
    );
    assert.equal(tool.setThickness('2 m'), false);
    assert.equal(tool.hint.value.text, t('editor.wall_thickness'));
});

await test('a thickness is read in centimetres or millimetres', () => {
    assert.equal(parseThickness('20'), 200);
    assert.equal(parseThickness('12,5'), 125);
    assert.equal(parseThickness('200'), 200);
    assert.equal(parseThickness('0.2'), 200);
    assert.equal(parseThickness('200 mm'), 200);
    assert.equal(parseThickness('thin'), undefined);
    assert.equal(parseLength('4.20 m'), 4200);
});
