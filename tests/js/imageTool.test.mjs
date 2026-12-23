import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import { roundPoint } from '../../resources/js/editor/model/geometry.ts';
import { imageToPlan } from '../../resources/js/editor/model/planImage.ts';
import { toPlan, toScreen } from '../../resources/js/editor/model/viewport.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createImageTool } from '../../resources/js/editor/view2d/tools/imageTool.ts';

const IMAGE = {
    id: 1,
    url: '/homes/1/image/1',
    width: 1000,
    height: 800,
    placement: {
        x: 0,
        y: 0,
        rotation: 0,
        mmPerPixel: null,
        opacity: 50,
        hidden: false,
    },
};

const scaled = (changes = {}) => ({
    ...IMAGE,
    placement: { ...IMAGE.placement, mmPerPixel: 10, ...changes },
});

/**
 * An image tool on a screen of 1200 by 1000 where 1 pixel is 10 mm. The image
 * goes from 100,100 to 1100,900.
 */
function setUp(initial, answer) {
    const planImage = shallowRef(initial);
    const view = shallowRef({ x: 600, y: 500, scale: 0.1 });
    const calls = [];
    let steps = { canUndo: false };
    const history = createHistory(
        { plan: 1, items: 1, planImage: initial },
        (current, state) => {
            planImage.value = current.planImage;
            steps = state;
        },
    );
    const show = (image) => history.replace('planImage', image);
    const tool = createImageTool({
        store: {
            ...history,
            planImage,
            isImageBusy: shallowRef(false),
            uploadPlanImage: async (file, at) => {
                calls.push(['upload', file, at]);

                if (!answer) {
                    show(IMAGE);
                }

                return answer;
            },
            removePlanImage: async () => {
                calls.push(['remove']);
                show(undefined);
            },
        },
        view,
        fit: () => calls.push(['fit']),
        centre: () => ({ x: 610, y: 480 }),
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
        calls,
        move,
        press,
        release,
        placement: () => planImage.value.placement,
        canUndo: () => steps.canUndo,
        key: (key, more = {}) => tool.keyDown({ key, ...more }),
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
    };
}

await test('after an upload it asks for two points and the distance', async () => {
    const { tool, calls, click, placement, history, canUndo } =
        setUp(undefined);

    await tool.upload('file');
    assert.deepEqual(calls, [['upload', 'file', { x: 100, y: -200 }], ['fit']]);
    assert.equal(tool.mode.value, 'scale');
    assert.equal(canUndo(), false);

    click(200, 200);
    assert.equal(tool.isLineDone.value, false);
    click(620, 200);
    assert.equal(tool.isLineDone.value, true);

    assert.equal(tool.setDistance('long'), false);
    assert.equal(tool.hint.value.isProblem, true);
    assert.equal(placement().mmPerPixel, null);

    assert.equal(tool.setDistance('4.20'), true);
    assert.equal(placement().mmPerPixel, 10);
    assert.equal(tool.mode.value, undefined);

    history.undo();
    assert.equal(placement().mmPerPixel, null);
    history.redo();
    assert.equal(placement().mmPerPixel, 10);
});

await test('a refused upload says why and changes nothing', async () => {
    const { tool, calls } = setUp(undefined, 'Not an image.');

    await tool.upload('file');

    assert.deepEqual(tool.hint.value, {
        text: 'Not an image.',
        isProblem: true,
    });
    assert.equal(tool.mode.value, undefined);
    assert.equal(calls.length, 1);
});

await test('the tool begins with the scale only when there is none', () => {
    assert.equal(setUp(IMAGE).tool.mode.value, 'scale');
    assert.equal(setUp(scaled()).tool.mode.value, undefined);
    assert.equal(
        setUp(scaled({ mmPerPixel: null, hidden: true })).tool.mode.value,
        undefined,
    );
});

await test('points go on the image, can be dragged and are taken back one by one', () => {
    const { tool, click, drag, history, canUndo } = setUp(IMAGE);

    click(50, 200);
    assert.equal(tool.hint.value.isProblem, true);
    assert.equal(tool.line.value, undefined);

    click(200, 200);
    click(500, 200);
    drag([500, 200], [700, 200]);
    const { start, end } = tool.line.value;
    assert.deepEqual(
        [start, end].map((point) => roundPoint(point)),
        [
            { x: -4000, y: -3000 },
            { x: 1000, y: -3000 },
        ],
    );

    assert.equal(tool.undo(), true);
    assert.equal(tool.undo(), true);
    assert.equal(tool.line.value, undefined);
    assert.equal(tool.undo(), false);
    assert.equal(canUndo(), false);
    assert.equal(history.undo(), false);
});

await test('check tells the distance and changes nothing', () => {
    const { tool, click, move, canUndo, key } = setUp(scaled());

    tool.toggle('check');
    click(200, 200);
    move(400, 200);
    assert.equal(tool.length.value, 2000);
    click(200, 550);
    assert.equal(tool.length.value, 3500);
    assert.match(tool.hint.value.text, /3\.50 m/);
    assert.equal(canUndo(), false);

    // A third click measures something else.
    click(300, 300);
    assert.equal(tool.isLineDone.value, false);

    assert.equal(key('Escape'), true);
    assert.equal(tool.mode.value, 'check');
    assert.equal(key('Escape'), true);
    assert.equal(tool.mode.value, undefined);
    assert.equal(key('Escape'), false);
});

await test('the image moves only in the mode for it', () => {
    const { tool, drag, key, placement, canUndo } = setUp(scaled());

    drag([600, 500], [700, 550]);
    assert.equal(key('ArrowLeft'), false);
    tool.toggle('check');
    drag([600, 500], [700, 550]);
    tool.toggle('scale');
    drag([600, 500], [700, 550]);
    assert.equal(canUndo(), false);

    tool.toggle('adjust');
    drag([600, 500], [700, 550]);
    assert.deepEqual([placement().x, placement().y], [1000, 500]);
    assert.equal(canUndo(), true);

    // Beside the image there is nothing to drag.
    drag([20, 20], [300, 300]);
    assert.deepEqual([placement().x, placement().y], [1000, 500]);
});

await test('a drag is one step and Escape takes it back', () => {
    const { tool, press, move, key, drag, placement, history, canUndo } =
        setUp(scaled());

    tool.toggle('adjust');
    press(600, 500);
    move(650, 500);
    move(700, 500);
    assert.equal(tool.undo(), true);
    assert.equal(key('Escape'), true);
    assert.equal(placement().x, 0);
    assert.equal(canUndo(), false);
    move(800, 500);
    assert.equal(placement().x, 0);

    drag([600, 500], [700, 500]);
    history.undo();
    assert.equal(placement().x, 0);
    assert.equal(canUndo(), false);
});

await test('the handle turns the image and snaps to straight unless Alt is held', () => {
    const { tool, drag, placement } = setUp(scaled());
    const view = { x: 600, y: 500, scale: 0.1 };

    tool.toggle('adjust');
    const handle = toScreen(view, tool.handle.value);
    assert.deepEqual(handle, { x: 600, y: 68 });

    // One degree past a quarter turn.
    const almost = { x: 600 + 432, y: 500 + 432 * Math.tan(Math.PI / 180) };
    drag([600, 68], [almost.x, almost.y]);
    assert.equal(placement().rotation, 90);

    drag([1032, 500], [almost.x, almost.y], { alt: true });
    assert.equal(placement().rotation, 91);
});

await test('arrow keys in a row are one step', () => {
    const { tool, key, placement, history } = setUp(scaled());

    tool.toggle('adjust');
    key('ArrowRight');
    key('ArrowRight', { shiftKey: true });
    key('ArrowUp');
    assert.deepEqual([placement().x, placement().y], [110, -10]);

    history.undo();
    assert.deepEqual([placement().x, placement().y], [0, 0]);
});

await test('rotation, opacity and hiding can be undone', () => {
    const { tool, placement, history, canUndo } = setUp(scaled());

    assert.equal(tool.setRotation('-1.5'), true);
    assert.equal(tool.setRotation('left'), false);
    tool.setOpacity(60);
    tool.setOpacity(80);
    tool.endOpacity();
    tool.setOpacity(30);
    tool.setHidden(true);
    assert.deepEqual(
        [placement().rotation, placement().opacity, placement().hidden],
        [358.5, 30, true],
    );

    history.undo();
    assert.equal(placement().hidden, false);
    history.undo();
    assert.equal(placement().opacity, 80);
    history.undo();
    assert.equal(placement().opacity, 50);
    history.undo();
    assert.equal(placement().rotation, 0);
    assert.equal(canUndo(), false);
});

await test('a hidden image has no mode', () => {
    const { tool, click } = setUp(scaled({ hidden: true }));

    tool.toggle('scale');
    click(200, 200);

    assert.equal(tool.mode.value, undefined);
    assert.equal(tool.line.value, undefined);
});

await test('the points stay on the image when it is turned', () => {
    const { tool, click } = setUp(scaled());

    tool.toggle('check');
    click(200, 200);
    click(500, 200);
    tool.setRotation('90');

    assert.deepEqual(
        tool.line.value.start,
        imageToPlan(scaled({ rotation: 90 }), { x: 100, y: 100 }),
    );
    assert.equal(tool.length.value, 3000);
});
