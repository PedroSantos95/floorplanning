import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shallowRef } from 'vue';
import { createLibraryDrags } from '../../resources/js/editor/libraryDrag.ts';
import {
    footprintOf,
    onPlan,
} from '../../resources/js/editor/model/footprint.ts';
import { distance } from '../../resources/js/editor/model/geometry.ts';
import { toPlan } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createItemActions } from '../../resources/js/editor/store/itemActions.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createSelectTool } from '../../resources/js/editor/view2d/tools/selectTool.ts';
import { t } from '../../resources/js/lib/i18n.ts';
import { freeze, itemOf, ROOM } from './plans.mjs';

const LIBRARY = new Map(
    JSON.parse(
        readFileSync(
            new URL('../../resources/library/catalogue.json', import.meta.url),
            'utf8',
        ),
    ).models.map((model) => [model.id, model]),
);

/** Two items in the room, on a screen where 1 pixel is 10 mm. */
const ITEMS = freeze([
    itemOf({ id: 'sofa', x: 1000, y: 1000, width: 1600, depth: 900 }),
    itemOf({ id: 'table', x: 3000, y: 2500, width: 800, depth: 800 }),
]);

function setUp(initialItems = ITEMS, saved = []) {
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
    const products = createProductList(saved);
    const tool = createSelectTool({
        store: { plan, items, products, ...history, ...selection, itemActions },
        library: LIBRARY,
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
        products,
        press,
        move,
        release,
        shown: () => shown,
        sizes: () =>
            items.value.map(({ width, depth, height }) => [
                width,
                depth,
                height,
            ]),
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

await test('a drag to a wall moves and turns in one step', () => {
    const { press, move, release, places, tool, history, items, undoAll } =
        setUp();

    // The wall on the right has its face at 4150.
    press(200, 200);
    move(400, 200);
    move(468, 200);
    assert.deepEqual(places()[0], [3700, 1000, 90]);
    assert.equal(tool.snapped.value.kind, 'wall');
    assert.equal(tool.snapped.value.guides.length, 1);
    // Alt lets go of it, and it faces as before.
    move(468, 200, { alt: true });
    assert.deepEqual(places()[0], [3680, 1000, 0]);
    assert.equal(tool.snapped.value, undefined);
    move(468, 200);
    release(468, 200);
    assert.deepEqual(places()[0], [3700, 1000, 90]);
    assert.equal(tool.snapped.value, undefined);
    assert.equal(undoAll(), 1);
    assert.equal(items.value, ITEMS);
    history.redo();
    assert.deepEqual(places()[0], [3700, 1000, 90]);
});

await test('Escape takes back the turn towards a wall too', () => {
    const { press, move, places, key, items, undoAll } = setUp();

    press(200, 200);
    move(468, 200);
    assert.equal(places()[0][2], 90);
    key('Escape');
    assert.equal(items.value, ITEMS);
    assert.equal(undoAll(), 0);
});

await test('turned by hand on a wall it keeps that while it slides along', () => {
    const { press, move, release, drag, places, items, tool, undoAll } = setUp([
        itemOf({ id: 'chair', x: 2000, y: 1500, width: 800, depth: 700 }),
    ]);

    drag([300, 250], [300, 142]);
    assert.deepEqual(places()[0], [2000, 400, 0]);

    const { x, y } = tool.turnHandle.value;
    press(100 + x / 10, 100 + y / 10);
    move(100 + x / 10 + 11, 100 + y / 10);
    release(100 + x / 10 + 11, 100 + y / 10);
    assert.deepEqual(places()[0], [2000, 400, 15]);

    drag([300, 140], [250, 143]);
    drag([250, 140], [230, 147]);
    assert.equal(places()[0][2], 15);
    assert.equal(tool.snapped.value, undefined);

    const [back] = footprintOf(items.value[0]).sort((a, b) => a.y - b.y);
    assert.ok(back.y >= 50 && back.y < 51, `the corner is at ${back.y}`);

    // Away from the wall and back again it is brought there anew.
    drag([230, 145], [230, 250]);
    assert.equal(places()[0][2], 15);
    drag([230, 250], [230, 141]);
    assert.deepEqual(places()[0], [1300, 400, 0]);
    assert.equal(undoAll(), 6);
    assert.deepEqual(places()[0], [2000, 1500, 0]);
});

await test('a side that is dragged stops at the wall in one step', () => {
    const { click, press, move, release, items, tool, undoAll } = setUp([
        itemOf({ id: 'box', x: 1000, y: 1000, width: 800, depth: 800 }),
    ]);

    click(200, 200);
    press(200, 160);
    move(200, 107);
    assert.equal(tool.snapped.value.kind, 'wall');
    release(200, 107);
    assert.deepEqual([items.value[0].depth, items.value[0].y], [1350, 725]);
    assert.equal(undoAll(), 1);
});

/** A sofa of 160 by 90 cm, which can be 130 to 200 cm wide. */
const SOFA = freeze([
    itemOf({
        id: 'sofa',
        libraryModelId: 'sofa-two-seat',
        x: 1000,
        y: 1000,
        width: 1600,
        depth: 900,
        height: 820,
    }),
]);

const TABLE = itemOf({
    id: 'table',
    libraryModelId: 'dining-table-round',
    x: 3000,
    y: 2500,
    width: 1100,
    depth: 1100,
    height: 750,
});

await test('a side is dragged up to its limit in one step', () => {
    const { click, press, move, release, tool, ...home } = setUp(SOFA);

    click(200, 200);
    assert.deepEqual(
        tool.sideHandles.value.map(({ side, at }) => [side, at.x, at.y]),
        [
            ['back', 1000, 550],
            ['right', 1800, 1000],
            ['front', 1000, 1450],
            ['left', 200, 1000],
        ],
    );

    // A click changes nothing.
    click(280, 200);
    assert.equal(home.items.value, SOFA);

    press(280, 200);
    assert.equal(tool.cursor.value, 'ew-resize');
    move(290.4, 230);
    assert.deepEqual(home.sizes(), [[1700, 900, 820]]);
    assert.deepEqual(home.places(), [[1050, 1000, 0]]);
    assert.deepEqual(tool.resizing.value, { side: 'right', text: '170 cm' });
    assert.equal(tool.hint.value.text, t('editor.select_dragging'));
    move(290.4, 230, { alt: true });
    assert.deepEqual(home.sizes(), [[1704, 900, 820]]);

    move(400, 200);
    assert.deepEqual(home.sizes(), [[2000, 900, 820]]);
    assert.deepEqual(home.places(), [[1200, 1000, 0]]);
    assert.equal(tool.hint.value.text, 'Width for this model: 130 to 200 cm.');
    assert.equal(home.key('r'), true);
    move(-100, 200);
    assert.deepEqual(home.sizes(), [[1300, 900, 820]]);
    assert.deepEqual(home.places(), [[850, 1000, 0]]);
    release(-100, 200);
    assert.equal(tool.resizing.value, undefined);
    assert.equal(home.undoAll(), 1);
    assert.equal(home.items.value, SOFA);
    home.history.redo();
    assert.deepEqual(home.sizes(), [[1300, 900, 820]]);
});

await test('Escape and undo take a resize back, and back again is no step', () => {
    const { click, press, move, release, tool, items, key, undoAll } =
        setUp(SOFA);

    click(200, 200);
    press(200, 245);
    move(200, 255);
    assert.equal(items.value[0].depth, 1000);
    key('Escape');
    release(200, 255);
    assert.equal(items.value, SOFA);

    press(200, 245);
    move(200, 255);
    assert.equal(tool.undo(), true);
    release(200, 255);
    assert.equal(items.value, SOFA);

    press(200, 245);
    move(200, 255);
    move(200, 245);
    release(200, 245);
    assert.equal(items.value[0].depth, 900);
    assert.equal(undoAll(), 0);
});

await test('the sides of a turned item are dragged along the item', () => {
    const { click, press, move, release, sizes, places, tool } = setUp(
        freeze([{ ...SOFA[0], rotation: 90 }]),
    );

    click(200, 200);
    // The right side is now below.
    press(200, 280);
    assert.equal(tool.cursor.value, 'ns-resize');
    move(230, 300);
    release(230, 300);
    assert.deepEqual(sizes(), [[1800, 900, 820]]);
    assert.deepEqual(places(), [[1000, 1100, 90]]);
});

await test('an item of a product goes back to the size of the product', () => {
    const product = {
        id: 7,
        name: 'Harbour',
        width: 1500,
        depth: 880,
        height: 800,
        photoUrl: null,
    };
    const { click, tool, sizes, items, history, products, undoAll } = setUp(
        freeze([{ ...SOFA[0], ...product, id: 'sofa', productId: 7 }]),
        [product],
    );
    const size = [1500, 880, 800];

    click(200, 200);

    const [item] = tool.items.value;

    assert.equal(tool.productOf(item), product);
    assert.equal(tool.nameOf(item), 'Harbour');
    assert.equal(tool.hasOwnSize.value, true);

    tool.setItemSize('width', '190');
    assert.equal(tool.hasOwnSize.value, false);
    tool.resetSize();
    assert.deepEqual(sizes(), [size]);

    // Another model is one step, with the same size and product.
    tool.changeModel('box');
    assert.equal(items.value[0].libraryModelId, 'box');
    assert.equal(items.value[0].productId, 7);
    assert.deepEqual(sizes(), [size]);
    history.undo();
    assert.equal(items.value[0].libraryModelId, 'sofa-two-seat');
    history.redo();
    assert.equal(items.value[0].libraryModelId, 'box');

    // One that cannot have the size, or does not exist, is no step.
    tool.changeModel('fridge-small');
    tool.changeModel('gone');
    assert.equal(undoAll(), 3);

    // Without its product it keeps its size, and undo goes on.
    history.redo();
    products.remove(7);
    assert.equal(tool.productOf(items.value[0]), undefined);
    assert.equal(tool.nameOf(items.value[0]), 'Two-seat sofa');
    assert.deepEqual(sizes(), [[1900, 880, 800]]);
    history.redo();
    assert.deepEqual(sizes(), [size]);
});

await test('one drag after the other does not move the opposite side', () => {
    const { click, press, move, release, items, tool } = setUp(
        freeze([{ ...SOFA[0], rotation: 37 }]),
    );
    const left = () =>
        onPlan(items.value[0], { x: -items.value[0].width / 2, y: 0 });
    const start = left();

    click(200, 200);

    for (let time = 0; time < 60; time++) {
        const { at } = tool.sideHandles.value.find(
            ({ side }) => side === 'right',
        );
        const [x, y] = [100 + at.x / 10, 100 + at.y / 10];
        const by = time % 2 === 0 ? 7.3 : -6.9;

        press(x, y);
        move(x + by, y + by, { alt: true });
        release(x + by, y + by, { alt: true });
        assert.ok(distance(left(), start) < 0.7072);
    }
});

await test('the handles of a small item leave room to drag it', () => {
    const { click, drag, tool, places, sizes } = setUp(
        freeze([itemOf({ id: 'a', x: 1000, y: 1000, width: 60, depth: 40 })]),
    );

    click(200, 200);

    const points = [
        ...tool.sideHandles.value.map(({ at }) => at),
        { x: 1000, y: 1000 },
        tool.turnHandle.value,
    ].map(({ x, y }) => ({ x: x / 10, y: y / 10 }));

    points.forEach((a, index) =>
        points.slice(index + 1).forEach((b) => assert.ok(distance(a, b) >= 18)),
    );
    drag([200, 200], [230, 200]);
    assert.deepEqual(places()[0], [1300, 1000, 0]);
    // The handle stands off, and the item follows the pointer all the same.
    drag([248, 200], [258, 200]);
    assert.deepEqual(sizes()[0], [160, 40, 600]);
});

await test('a typed size is corrected to the limit with a note', () => {
    const { click, tool, sizes, places, undoAll, items } = setUp(SOFA);

    click(200, 200);
    assert.equal(tool.setItemSize('width', '900'), true);
    assert.deepEqual(sizes(), [[2000, 900, 820]]);
    assert.deepEqual(places(), [[1000, 1000, 0]]);
    assert.deepEqual(tool.hint.value, {
        text: 'Width for this model: 130 to 200 cm.',
        isProblem: true,
    });
    assert.equal(tool.setItemSize('height', '90'), true);
    assert.deepEqual(sizes(), [[2000, 900, 900]]);
    assert.equal(tool.hint.value.text, t('editor.select_item'));
    assert.equal(tool.setItemSize('depth', 'deep'), false);
    assert.equal(tool.hint.value.text, t('editor.item_not_a_size'));
    assert.equal(tool.hasOwnSize.value, false);
    tool.resetSize();
    assert.deepEqual(sizes(), [[1600, 900, 820]]);
    assert.equal(tool.hasOwnSize.value, true);
    assert.equal(undoAll(), 3);
    assert.equal(items.value, SOFA);
});

await test('proportions are kept where the model says so, until switched', () => {
    const { click, drag, tool, sizes, undoAll } = setUp(freeze([TABLE]));

    click(400, 350);
    assert.equal(tool.keepsProportions.value, true);
    drag([455, 350], [500, 350]);
    assert.deepEqual(sizes(), [[1173, 1173, 800]]);
    tool.setItemSize('width', '160');
    assert.deepEqual(sizes(), [[1173, 1173, 800]]);
    assert.equal(
        tool.hint.value.text,
        'Width in these proportions: 99.7 to 117.3 cm. Turn off Keep proportions for 70 to 160 cm.',
    );
    tool.keepProportions(false);
    assert.equal(tool.keepsProportions.value, false);
    tool.setItemSize('width', '160');
    assert.deepEqual(sizes(), [[1600, 1173, 800]]);
    assert.equal(undoAll(), 2);
    // The switch is not part of the home.
    assert.equal(tool.keepsProportions.value, false);
});

await test('a typed size goes to every item within its own limits', () => {
    const { click, tool, sizes, undoAll } = setUp(
        freeze([...SOFA, TABLE, itemOf({ id: 'box', x: 5000, y: 1000 })]),
    );

    click(200, 200);
    click(400, 350, { shift: true });
    assert.deepEqual(tool.sideHandles.value, []);
    assert.equal(tool.keepsProportions.value, 'indeterminate');
    click(600, 200, { shift: true });
    tool.setItemSize('width', '110');
    assert.deepEqual(sizes(), [
        [1300, 900, 820],
        [1100, 1100, 750],
        [1100, 600, 600],
    ]);
    assert.equal(
        tool.hint.value.text,
        'Some items stopped at their own limit. Width: Two-seat sofa 130 to 200 cm.',
    );
    tool.keepProportions(false);
    assert.equal(tool.keepsProportions.value, false);
    tool.setItemSize('depth', '80');
    assert.deepEqual(
        sizes().map(([, depth]) => depth),
        [800, 800, 800],
    );
    tool.resetSize();
    assert.deepEqual(sizes(), [
        [1600, 900, 820],
        [1100, 1100, 750],
        [600, 600, 600],
    ]);
    assert.equal(undoAll(), 3);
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
        drop: (drag) => dropped.push([drag.item, drag.clientX, drag.alt]),
    };
    const stop = drags.accept(target);
    const start = () =>
        drags.start(
            { item: 'bed', pictureUrl: '/bed.webp' },
            {
                button: 0,
                pointerId: 1,
                clientX: 10,
                clientY: 10,
            },
        );

    // A click is not a drag.
    start();
    send('pointermove', { clientX: 12, clientY: 10 });
    assert.equal(drags.current.value, undefined);
    send('pointerup', { clientX: 12, clientY: 10 });
    assert.deepEqual(dropped, []);

    start();
    send('pointermove', { clientX: 60, clientY: 10 });
    assert.equal(drags.current.value.over, undefined);
    assert.equal(drags.current.value.pictureUrl, '/bed.webp');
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
