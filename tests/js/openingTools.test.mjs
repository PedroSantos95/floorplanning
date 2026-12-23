import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { t } from '../../resources/js/lib/i18n.ts';
import { toPlan } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createOpeningTool } from '../../resources/js/editor/view2d/tools/openingTool.ts';
import { createSelectTool } from '../../resources/js/editor/view2d/tools/selectTool.ts';
import { createWallTool } from '../../resources/js/editor/view2d/tools/wallTool.ts';
import { EMPTY, freeze, placesOf, ROOM, SIZE, withOpenings } from './plans.mjs';

/**
 * A tool on a screen where 1 pixel is 10 mm. The room goes from 100,100 to
 * 520,450 pixels.
 */
function setUp(create, initial = ROOM) {
    const plan = shallowRef(freeze(initial));
    const items = shallowRef([]);
    const view = shallowRef({ x: 100, y: 100, scale: 0.1 });
    let steps = 0;
    const history = createHistory({ plan: initial, items: [] }, (current) => {
        plan.value = freeze(current.plan);
        steps++;
    });
    const tool = create({
        store: {
            plan,
            items,
            products: createProductList([]),
            ...history,
            ...createSelection(plan, items),
        },
        library: new Map(),
        settings: { wallThickness: SIZE.thickness, wallHeight: SIZE.height },
        view,
        glide: () => {},
    });
    const at = (x, y, keys = {}) => ({
        screen: { x, y },
        plan: toPlan(view.value, { x, y }),
        alt: false,
        shift: false,
        time: 0,
        ...keys,
    });

    return {
        tool,
        history,
        plan,
        changes: () => steps,
        press: (...place) => tool.pointerDown(at(...place)),
        move: (...place) => tool.pointerMove(at(...place)),
        release: (...place) => tool.pointerUp(at(...place)),
        click: (...place) => {
            tool.pointerMove(at(...place));
            tool.pointerDown(at(...place));
            tool.pointerUp?.(at(...place));
        },
        key: (key, more = {}) => tool.keyDown({ key, ...more }),
        places: () => placesOf(plan.value),
        hint: () => tool.hint.value,
    };
}

const placing = (type) => (context) => createOpeningTool(type, context);
const problem = (key, values) => ({ text: t(key, values), isProblem: true });

await test('the preview follows the pointer and a click places it', () => {
    const { tool, move, click, plan, places, history, changes } = setUp(
        placing('door'),
    );

    move(300, 300);
    assert.equal(tool.preview.value, undefined);
    move(203, 105);
    assert.equal(tool.preview.value.opening.offset, 1030);
    move(250, 110);
    assert.equal(tool.preview.value.opening.offset, 1500);
    assert.equal(changes(), 0);

    click(250, 110);
    assert.deepEqual(places(), [['w0', 1500]]);

    const [door] = plan.value.openings;
    assert.match(door.id, /^[\da-f-]{36}$/);
    assert.deepEqual(
        [door.width, door.height, door.sill, door.hinge, door.swing],
        [800, 2000, 0, 'left', 'right'],
    );

    // The next one waits until the pointer moves on.
    assert.equal(tool.preview.value, undefined);
    click(252, 110);
    assert.equal(places().length, 1);
    click(400, 110);
    assert.equal(places().length, 2);

    history.undo();
    assert.equal(places().length, 1);
    history.undo();
    assert.equal(places().length, 0);
});

await test('a window has its own size and says why it stops', () => {
    const { move, click, plan, hint } = setUp(placing('window'));

    assert.equal(hint().text, t('editor.opening_start_window'));
    move(105, 100);
    assert.deepEqual(hint(), problem('editor.opening_end'));
    click(200, 100);
    assert.deepEqual(plan.value.openings[0], {
        id: plan.value.openings[0].id,
        type: 'window',
        wallId: 'w0',
        offset: 1000,
        width: 1200,
        height: 1200,
        sill: 900,
    });
    move(230, 100);
    assert.deepEqual(hint(), problem('editor.opening_overlap'));
    move(350, 100);
    assert.equal(hint().text, t('editor.opening_place'));
});

await test('without walls or room the tool says so', () => {
    assert.equal(
        setUp(placing('door'), EMPTY).hint().text,
        t('editor.opening_no_walls'),
    );

    const low = {
        ...ROOM,
        walls: ROOM.walls.map((wall) => ({ ...wall, height: 1500 })),
    };
    const { click, hint, places } = setUp(placing('door'), low);

    click(300, 100);
    assert.deepEqual(hint(), problem('editor.opening_too_tall'));
    assert.deepEqual(places(), []);
});

const FURNISHED = withOpenings(
    ROOM,
    { type: 'door', offset: 1000 },
    { offset: 3000 },
);

await test('a door is selected by its gap, leaf or arc', () => {
    const { click, tool } = setUp(createSelectTool, FURNISHED);
    const kinds = () => tool.selection.value.map(({ kind, id }) => kind + id);

    // The gap runs from 160 to 240, the leaf hangs at 160.
    for (const [x, y] of [
        [200, 101],
        [161, 150],
        [216, 161],
    ]) {
        click(x, y);
        assert.deepEqual(kinds(), ['openingo0'], `${x},${y}`);
        click(300, 300);
        assert.deepEqual(kinds(), []);
    }

    click(260, 100);
    assert.deepEqual(kinds(), ['wallw0']);
});

await test('a drag along the wall is one step and stops at the limits', () => {
    const { press, move, release, places, history, hint } = setUp(
        createSelectTool,
        FURNISHED,
    );

    press(400, 100);
    move(420, 130);
    assert.deepEqual(places()[1], ['w0', 3200]);
    move(700, 100);
    assert.deepEqual(places()[1], ['w0', 3550]);
    assert.deepEqual(hint(), problem('editor.opening_end'));
    move(290, 100);
    assert.deepEqual(places()[1], ['w0', 2000]);
    assert.deepEqual(hint(), problem('editor.opening_overlap'));
    release(290, 100);
    history.undo();
    assert.deepEqual(places()[1], ['w0', 3000]);
    history.redo();
    assert.deepEqual(places()[1], ['w0', 2000]);
});

await test('a drag to another wall, and Escape takes it back', () => {
    const { press, move, places, key } = setUp(createSelectTool, FURNISHED);

    press(200, 100);
    move(250, 250);
    assert.deepEqual(places()[0], ['w0', 1500]);
    move(515, 300);
    assert.deepEqual(places()[0], ['w1', 2000]);
    // It stays there while the pointer crosses the room again.
    move(400, 300);
    assert.deepEqual(places()[0], ['w1', 2000]);
    key('Escape');
    assert.deepEqual(places()[0], ['w0', 1000]);
});

await test('a drag that ends where it began leaves no step', () => {
    const { press, move, release, plan, history } = setUp(
        createSelectTool,
        FURNISHED,
    );

    press(200, 100);
    move(250, 100);
    move(200, 100);
    release(200, 100);
    assert.equal(plan.value, FURNISHED);
    assert.equal(history.undo(), false);
});

await test('arrow keys move an opening along its wall only', () => {
    const { click, key, places, hint } = setUp(createSelectTool, FURNISHED);

    click(200, 100);
    key('ArrowRight');
    key('ArrowLeft', { shiftKey: true });
    assert.deepEqual(places()[0], ['w0', 910]);
    key('ArrowDown');
    assert.equal(hint().text, t('editor.select_along'));
    assert.deepEqual(places()[0], ['w0', 910]);

    for (let press = 0; press < 9; press++) {
        key('ArrowLeft', { shiftKey: true });
    }

    assert.deepEqual(places()[0], ['w0', 510]);
    assert.deepEqual(hint(), problem('editor.opening_end'));
});

await test('Delete removes an opening and leaves its wall', () => {
    const { click, key, places, plan, history } = setUp(
        createSelectTool,
        FURNISHED,
    );

    click(200, 100);
    key('Delete');
    assert.deepEqual(places(), [['w0', 3000]]);
    assert.equal(plan.value.walls.length, 4);
    history.undo();
    assert.equal(places().length, 2);
});

await test('the panel changes the size and flips a door', () => {
    const { click, tool, plan, hint, history } = setUp(
        createSelectTool,
        FURNISHED,
    );
    const door = () => plan.value.openings[0];

    click(200, 100);
    assert.equal(tool.setOpening('width', '90'), true);
    assert.equal(door().width, 900);
    assert.equal(tool.setOpening('height', '2.6'), false);
    assert.deepEqual(hint(), problem('editor.opening_too_tall'));
    assert.equal(tool.setOpening('height', 'x'), false);
    assert.deepEqual(hint(), problem('editor.opening_not_a_length'));
    tool.flipDoors('hinge');
    tool.flipDoors('swing');
    assert.deepEqual([door().hinge, door().swing], ['right', 'left']);
    history.undo();
    assert.deepEqual([door().hinge, door().swing], ['right', 'right']);
    history.undo();
    history.undo();
    assert.deepEqual(plan.value, FURNISHED);

    click(400, 100);
    assert.equal(tool.setOpening('sill', '0'), true);
    assert.equal(plan.value.openings[1].sill, 0);
});

await test('a wall that gets too short says that its window is gone', () => {
    const { click, tool, places, hint, history, plan } = setUp(
        createSelectTool,
        withOpenings(ROOM, { offset: 3000 }),
    );

    click(150, 100);
    assert.equal(tool.setLength('1'), true);
    assert.deepEqual(places(), []);
    assert.deepEqual(hint(), problem('editor.opening_lost_window'));
    history.undo();
    assert.deepEqual(places(), [['w0', 3000]]);
    assert.equal(plan.value.vertices[1].x, 4200);
});

await test('a drag tells of a lost window only while it is gone', () => {
    const { press, move, release, places, hint } = setUp(
        createSelectTool,
        withOpenings(ROOM, { offset: 3000 }, { type: 'door', offset: 1000 }),
    );

    press(520, 300);
    move(200, 300);
    assert.deepEqual(places(), [['w0', 550]]);
    assert.deepEqual(hint(), problem('editor.opening_lost_window'));
    move(150, 300);
    assert.deepEqual(
        hint(),
        problem('editor.opening_lost_several', { count: 2 }),
    );
    move(400, 300);
    assert.equal(places().length, 2);
    assert.equal(hint().isProblem, undefined);
    move(200, 300);
    release(200, 300);
    assert.deepEqual(hint(), problem('editor.opening_lost_window'));
});

await test('a lowered wall keeps its door and says why', () => {
    const { click, tool, hint, plan } = setUp(createSelectTool, FURNISHED);

    click(260, 100);
    assert.equal(tool.setHeight('1.90'), false);
    assert.deepEqual(hint(), problem('editor.wall_below_opening'));
    assert.equal(plan.value, FURNISHED);
});

await test('a box takes everything, which moves together', () => {
    const { press, move, release, places, plan, tool } = setUp(
        createSelectTool,
        FURNISHED,
    );

    press(50, 50);
    move(600, 500);
    release(600, 500);
    assert.equal(tool.selection.value.length, 10);
    press(200, 100);
    move(250, 180, { alt: true });
    release(250, 180, { alt: true });
    assert.deepEqual(places(), placesOf(FURNISHED));
    assert.deepEqual(plan.value.vertices[0], { id: 'v0', x: 500, y: 800 });
});

await test('a drawn wall splits a wall and tells what had no room', () => {
    const { click, places, hint } = setUp(
        createWallTool,
        withOpenings(ROOM, { offset: 2100, width: 4000 }),
    );

    click(310, 100);
    click(310, 450);
    assert.deepEqual(places(), []);
    assert.deepEqual(hint(), problem('editor.opening_lost_window'));
});
