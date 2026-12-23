import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { createLibraryDrags } from '../../resources/js/editor/libraryDrag.ts';
import { toPlan } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createItemActions } from '../../resources/js/editor/store/itemActions.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createSelectTool } from '../../resources/js/editor/view2d/tools/selectTool.ts';
import { t } from '../../resources/js/lib/i18n.ts';
import { freeze, itemOf, ROOM } from './plans.mjs';

/** Two items in the room, on a screen where 1 pixel is 10 mm. */
const ITEMS = freeze([
    itemOf({ id: 'sofa', x: 1000, y: 1000, width: 1600, depth: 900 }),
    itemOf({ id: 'table', x: 3000, y: 2500, width: 800, depth: 800 }),
]);

function setUp(initialItems = ITEMS) {
    const plan = shallowRef(ROOM);
    const items = shallowRef(initialItems);
    const view = shallowRef({ x: 100, y: 100, scale: 0.1 });
    let shown = 0;
    const history = createHistory(
        { plan: ROOM, items: initialItems },
        (current) => {
            shown++;
            plan.value = freeze(current.plan);
            items.value = freeze(current.items);
        },
    );
    const selection = createSelection(plan, items);
    const itemActions = createItemActions({
        ...selection,
        items,
        run: history.run,
    });
    const tool = createSelectTool({
        store: { plan, items, ...history, ...selection, itemActions },
        library: new Map([['box', { name: 'Box' }]]),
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
        items,
        itemActions,
        press,
        move,
        release,
        shown: () => shown,
        places: () => items.value.map(({ x, y, rotation }) => [x, y, rotation]),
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
        control: (letter, more = {}) =>
            tool.controlKeyDown(letter, { key: letter, ...more }),
        /** Undo everything and count the steps. */
        undoAll: () => {
            let steps = 0;

            while (history.undo()) {
                steps++;
            }

            return steps;
        },
    };
}

await test('an item is dragged in one step, and Alt goes to the millimetre', () => {
    const { drag, places, selected, undoAll, items, tool } = setUp();

    drag([200, 200], [253, 231]);
    assert.deepEqual(places()[0], [1530, 1310, 0]);
    assert.deepEqual(selected(), ['sofa']);
    assert.equal(tool.hint.value.text, t('editor.select_item'));
    drag([253, 231], [253.4, 240.7], { alt: true });
    assert.deepEqual(places()[0], [1534, 1407, 0]);
    assert.equal(undoAll(), 2);
    assert.equal(items.value, ITEMS);
});

await test('several items keep their distance', () => {
    const { click, drag, places, selected, undoAll } = setUp();

    click(200, 200);
    click(400, 350, { shift: true });
    assert.deepEqual(selected(), ['sofa', 'table']);
    drag([400, 350], [423, 340]);
    assert.deepEqual(places(), [
        [1230, 900, 0],
        [3230, 2400, 0],
    ]);
    assert.equal(undoAll(), 1);
});

await test('walls and items move and go in one step each', () => {
    const { drag, key, items, plan, undoAll, history } = setUp();

    // The rectangle takes the whole room.
    drag([50, 50], [600, 600]);
    drag([400, 350], [450, 400]);
    assert.deepEqual(
        plan.value.vertices.map(({ x, y }) => [x, y]),
        [
            [500, 500],
            [4700, 500],
            [4700, 4000],
            [500, 4000],
        ],
    );
    assert.deepEqual(
        items.value.map(({ x, y }) => [x, y]),
        [
            [1500, 1500],
            [3500, 3000],
        ],
    );
    key('ArrowRight');
    key('ArrowRight', { repeat: true });
    assert.equal(items.value[0].x, 1520);
    key('Delete');
    assert.deepEqual([plan.value.walls, items.value], [[], []]);
    history.undo();
    assert.deepEqual([plan.value.walls.length, items.value.length], [4, 2]);
    assert.equal(undoAll(), 2);
    assert.equal(plan.value, ROOM);
    assert.equal(items.value, ITEMS);
    history.redo();
    history.redo();
    history.redo();
    assert.deepEqual([plan.value.walls, items.value], [[], []]);
});

await test('the handle turns in steps of 15 degrees, or freely with Alt', () => {
    const { click, press, move, release, places, tool, key, undoAll } = setUp();

    click(200, 200);
    // 26 pixels behind the back, which is at the top.
    assert.deepEqual(tool.turnHandle.value, { x: 1000, y: 290 });
    press(200, 129);
    assert.equal(tool.cursor.value, 'grabbing');
    release(200, 129);
    assert.deepEqual(places()[0], [1000, 1000, 0]);

    press(200, 129);
    move(270, 199);
    assert.deepEqual(places()[0], [1000, 1000, 90]);
    assert.equal(tool.turning.value, t('editor.degrees', { value: 90 }));
    assert.equal(key('r'), true);
    move(270, 205);
    assert.equal(places()[0][2], 90);
    move(270, 205, { alt: true });
    assert.equal(places()[0][2], 94.1);
    release(270, 205, { alt: true });
    assert.equal(places()[0][2], 94.1);
    assert.equal(undoAll(), 1);

    press(200, 129);
    move(270, 199);
    assert.equal(key('Escape'), true);
    assert.deepEqual(places()[0], [1000, 1000, 0]);
    release(270, 199);
    assert.equal(undoAll(), 0);
});

await test('R turns by 90 degrees and four times is where it began', () => {
    const { click, key, places, undoAll, shown } = setUp(
        freeze([
            itemOf({ id: 'a', x: 0, y: 1000, width: 555, depth: 300 }),
            itemOf({ id: 'b', x: 1001, y: 1500, width: 400, depth: 401 }),
        ]),
    );
    const before = places();

    assert.equal(key('r'), false);
    click(100, 200);
    key('R');
    assert.deepEqual(places()[0], [0, 1000, 90]);
    click(200, 250, { shift: true });

    const start = places();

    for (let turn = 0; turn < 4; turn++) {
        key('r');
        key('r', { repeat: true });
    }

    assert.deepEqual(places(), start);
    assert.equal(undoAll(), 5);
    assert.deepEqual(places(), before);
    assert.ok(shown() > 0);
});

await test('Ctrl+D, Ctrl+C and Ctrl+V add copies and select them', () => {
    const { click, control, places, selected, undoAll, items, key } = setUp();

    assert.equal(control('d'), false);
    assert.equal(control('c'), false);
    assert.equal(control('v'), false);

    click(400, 350);
    assert.equal(control('d'), true);
    assert.equal(control('d', { repeat: true }), true);
    assert.deepEqual(places()[2], [3900, 2500, 0]);
    assert.deepEqual(selected(), [items.value[2].id]);
    assert.match(items.value[2].id, /^[0-9a-f-]{36}$/);

    click(200, 200);
    assert.equal(control('c'), true);
    control('v');
    control('v');
    assert.deepEqual(places().slice(3), [
        [2700, 1000, 0],
        [4400, 1000, 0],
    ]);
    // What was copied can be pasted after it is gone.
    click(200, 200);
    key('Delete');
    control('v');
    assert.equal(items.value.length, 5);
    assert.equal(new Set(items.value.map(({ id }) => id)).size, 5);
    assert.equal(undoAll(), 5);
    assert.equal(items.value, ITEMS);
});

await test('a position and a rotation can be typed', () => {
    const { click, tool, places, undoAll } = setUp();

    click(200, 200);
    assert.equal(tool.setPlacement('x', '1.25'), true);
    assert.equal(tool.setPlacement('y', '-300 mm'), true);
    assert.equal(tool.setPlacement('rotation', '37'), true);
    assert.deepEqual(places()[0], [1250, -300, 37]);
    assert.equal(tool.setPlacement('rotation', 'left'), false);
    assert.equal(tool.hint.value.text, t('editor.item_not_an_angle'));
    assert.equal(tool.setPlacement('x', '600 m'), false);
    assert.equal(tool.hint.value.text, t('editor.wall_outside'));
    assert.equal(undoAll(), 3);
});

await test('an item comes before the label of a room, a rug does not', () => {
    const label = { of: 'room', centre: { x: 1000, y: 1000 } };
    const on = setUp();

    on.click(200, 200, { label });
    assert.deepEqual(on.selected(), ['sofa']);
    assert.equal(on.tool.namedRoom.value, undefined);

    const rug = setUp(freeze([{ ...ITEMS[0], height: 10 }]));

    rug.click(200, 200, { label });
    assert.deepEqual(rug.selected(), []);
    assert.deepEqual(rug.tool.namingAt.value, label.centre);
});

await test('a model is dragged from the library to the view below it', () => {
    const listeners = new Map();
    const view = {};
    let under = null;

    globalThis.window = {
        addEventListener: (type, listener) => listeners.set(type, listener),
        removeEventListener: (type) => listeners.delete(type),
    };
    globalThis.document = { elementFromPoint: () => under };

    const send = (type, event) =>
        listeners.get(type)?.({
            type,
            pointerId: 1,
            altKey: false,
            stopPropagation() {},
            preventDefault() {},
            ...event,
        });
    const drags = createLibraryDrags();
    const dropped = [];
    const target = {
        element: () => ({ contains: (element) => element === view }),
        drop: (drag) => dropped.push([drag.model, drag.clientX, drag.alt]),
    };
    const stop = drags.accept(target);
    const start = () =>
        drags.start('bed', {
            button: 0,
            pointerId: 1,
            clientX: 10,
            clientY: 10,
        });

    // A click is not a drag.
    start();
    send('pointermove', { clientX: 12, clientY: 10 });
    assert.equal(drags.current.value, undefined);
    send('pointerup', { clientX: 12, clientY: 10 });
    assert.deepEqual(dropped, []);

    start();
    send('pointermove', { clientX: 60, clientY: 10 });
    assert.equal(drags.current.value.over, undefined);
    under = view;
    send('pointermove', { clientX: 300, clientY: 10 });
    assert.equal(drags.current.value.over, target);
    send('keydown', { key: 'Alt' });
    assert.equal(drags.current.value.alt, true);
    send('pointerup', { clientX: 310, clientY: 10, altKey: true });
    assert.deepEqual(dropped, [['bed', 310, true]]);
    assert.equal(drags.current.value, undefined);

    // Escape, and a drop beside every view, add nothing.
    start();
    send('pointermove', { clientX: 300, clientY: 10 });
    send('keydown', { key: 'Escape' });
    assert.equal(drags.current.value, undefined);
    send('pointerup', { clientX: 300, clientY: 10 });
    start();
    under = null;
    send('pointermove', { clientX: 300, clientY: 10 });
    send('pointerup', { clientX: 300, clientY: 10 });
    assert.equal(dropped.length, 1);
    assert.equal(listeners.size, 0);
    stop();
});
