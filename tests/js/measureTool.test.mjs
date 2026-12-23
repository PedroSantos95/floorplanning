import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { measurementsOf } from '../../resources/js/editor/model/measurements.ts';
import { toPlan } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createMeasureTool } from '../../resources/js/editor/view2d/tools/measureTool.ts';
import { createSelectTool } from '../../resources/js/editor/view2d/tools/selectTool.ts';
import { freeze, ROOM } from './plans.mjs';

/**
 * 1 pixel is 10 mm. The middle of the walls of the room goes from 100,100 to
 * 520,450 pixels, and its floor from 105,105 to 515,445.
 */
function setUp() {
    const plan = shallowRef(freeze(ROOM));
    const items = shallowRef([]);
    const view = shallowRef({ x: 100, y: 100, scale: 0.1 });
    const history = createHistory({ plan: ROOM, items: [] }, (current) => {
        plan.value = freeze(current.plan);
    });
    const store = {
        plan,
        items,
        products: createProductList([]),
        ...history,
        ...createSelection(plan, items),
    };
    let time = 0;
    const using = (tool) => {
        const at = (x, y, keys = {}) => ({
            screen: { x, y },
            plan: toPlan(view.value, { x, y }),
            alt: false,
            shift: false,
            time: (time += 1000),
            ...keys,
        });
        const press = (...place) => tool.pointerDown(at(...place));
        const move = (...place) => tool.pointerMove(at(...place));
        const release = (...place) => tool.pointerUp(at(...place));

        return {
            tool,
            press,
            move,
            release,
            click: (...place) => {
                move(...place);
                press(...place);
                release(...place);
            },
            key: (key) => tool.keyDown({ key }),
        };
    };

    return {
        history,
        plan,
        measure: using(createMeasureTool({ store, view, library: new Map() })),
        select: using(createSelectTool({ store, view, library: new Map() })),
        selection: () => store.selection.value.map(({ kind }) => kind),
        lines: () =>
            measurementsOf(plan.value).map(({ start, end }) => [
                start.x,
                start.y,
                end.x,
                end.y,
            ]),
    };
}

await test('two clicks measure, with a live line before the second one', () => {
    const { measure, lines, history, plan } = setUp();
    const { tool, click, move } = measure;

    click(107, 107);
    assert.deepEqual(tool.from.value, { x: 50, y: 50 });
    assert.deepEqual(lines(), []);
    move(300, 300);
    assert.deepEqual(tool.line.value, {
        start: { x: 50, y: 50 },
        end: { x: 2000, y: 2000 },
    });
    move(513, 443);
    assert.equal(tool.snapped.value.kind, 'corner');
    click(513, 443);
    assert.deepEqual(lines(), [[50, 50, 4150, 3450]]);
    assert.equal(tool.from.value, undefined);
    history.undo();
    assert.equal(plan.value, ROOM);
    history.redo();
    assert.equal(lines().length, 1);
});

await test('one click between two walls measures the clear distance', () => {
    const { measure, lines } = setUp();
    const { tool, click, move } = measure;

    move(150, 250);
    assert.deepEqual(tool.line.value.end, { x: 4150, y: 1500 });
    click(150, 250);
    assert.deepEqual(lines(), [[50, 1500, 4150, 1500]]);
    // A click outside starts a measurement of two points.
    click(700, 250);
    assert.equal(lines().length, 1);
    assert.deepEqual(tool.from.value, { x: 6000, y: 1500 });
});

await test('Alt or a drag starts anywhere between the walls', () => {
    const { measure, lines } = setUp();
    const { click, press, move, release } = measure;

    click(150, 250, { alt: true });
    click(260.04, 250, { alt: true });
    press(200, 200);
    move(250, 200);
    move(300, 200);
    release(300, 200);
    assert.deepEqual(lines(), [
        [500, 1500, 1600, 1500],
        [1000, 1000, 2000, 1000],
    ]);
});

await test('Shift keeps the measurement straight', () => {
    const { measure, lines } = setUp();

    measure.click(107, 300);
    measure.click(510, 340, { shift: true });
    assert.deepEqual(lines(), [[50, 2000, 4150, 2000]]);
});

await test('a double click counts once', () => {
    const { measure, lines } = setUp();
    const { tool, press, release } = measure;

    press(107, 107, { time: 1 });
    release(107, 107);
    press(513, 107, { time: 9001 });
    release(513, 107);
    press(513, 107, { time: 9101 });
    release(513, 107);
    assert.deepEqual(lines(), [[50, 50, 4150, 50]]);
    assert.equal(tool.from.value, undefined);
});

await test('Escape and undo first take back the first point', () => {
    const { measure } = setUp();
    const { tool, click, key } = measure;

    assert.equal(key('Escape'), false);
    click(107, 107);
    assert.equal(key('Escape'), true);
    assert.equal(tool.from.value, undefined);
    click(107, 107);
    assert.equal(tool.undo(), true);
    assert.equal(tool.from.value, undefined);
    assert.equal(tool.undo(), false);
});

await test('one is deleted, the rest are cleared, and undo brings them back', () => {
    const { measure, select, selection, lines, history, plan } = setUp();

    measure.click(150, 250);
    measure.click(300, 150);
    measure.click(150, 400);
    assert.equal(measure.tool.count.value, 3);

    select.click(250, 250);
    assert.deepEqual(selection(), ['measurement']);
    assert.equal(select.key('Delete'), true);
    assert.equal(lines().length, 2);
    measure.tool.clear();
    assert.equal(plan.value.measurements, undefined);
    history.undo();
    assert.equal(lines().length, 2);
    history.undo();
    assert.equal(lines().length, 3);
    history.redo();
    history.redo();
    assert.equal(lines().length, 0);
});

await test('a selected measurement is dragged, also by one end', () => {
    const { measure, select, lines, history } = setUp();
    const { press, move, release, key, tool } = select;

    measure.click(150, 250);
    select.click(250, 250);
    press(250, 250);
    move(252, 290);
    release(252, 290);
    // It keeps to the faces of the walls.
    assert.deepEqual(lines(), [[50, 1900, 4150, 1900]]);

    press(515, 290);
    move(400, 300);
    move(400, 300, { shift: true });
    assert.deepEqual(lines(), [[50, 1900, 3000, 1900]]);
    release(400, 300, { shift: true });
    history.undo();
    assert.deepEqual(lines(), [[50, 1900, 4150, 1900]]);

    press(515, 290);
    move(400, 300);
    key('Escape');
    release(400, 300);
    assert.deepEqual(lines(), [[50, 1900, 4150, 1900]]);
    assert.equal(tool.hint.value.isProblem, undefined);

    key('ArrowDown');
    assert.deepEqual(lines(), [[50, 1910, 4150, 1910]]);
});

await test('a click on the length selects the measurement', () => {
    const { measure, select, selection, plan } = setUp();

    measure.click(150, 250);
    select.click(300, 235, {
        label: { of: 'measurement', id: plan.value.measurements[0].id },
    });
    assert.deepEqual(selection(), ['measurement']);
});
