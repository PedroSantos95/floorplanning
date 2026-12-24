import assert from 'node:assert/strict';
import test from 'node:test';
import {
    Box3,
    BoxGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    PerspectiveCamera,
    Raycaster,
    Texture,
    Vector3,
} from 'three';
import { shallowRef } from 'vue';
import {
    bottomOf,
    ceilingAt,
} from '../../resources/js/editor/model/itemHeight.ts';
import { newItem } from '../../resources/js/editor/model/items.ts';
import { itemLooks } from '../../resources/js/editor/model/productItem.ts';
import { roomSelection } from '../../resources/js/editor/model/selection.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createItemActions } from '../../resources/js/editor/store/itemActions.ts';
import { createSelection } from '../../resources/js/editor/store/selection.ts';
import { createItemLayer } from '../../resources/js/editor/view3d/itemLayer.ts';
import { createItemMarks } from '../../resources/js/editor/view3d/itemMarks.ts';
import { createItemTool } from '../../resources/js/editor/view3d/itemTool.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createModelFiles } from '../../resources/js/editor/view3d/modelFiles.ts';
import { createPhotoFiles } from '../../resources/js/editor/view3d/photoFiles.ts';
import { t } from '../../resources/js/lib/i18n.ts';
import { EMPTY, freeze, itemOf, planOf, ROOM } from './plans.mjs';

const modelOf = (id, change = {}) => ({
    id,
    name: id,
    width: 1000,
    depth: 500,
    height: 800,
    mount: 'floor',
    modelUrl: `/library/${id}.glb`,
    ...change,
});
const LIBRARY = [
    modelOf('sofa', { tintable: true }),
    modelOf('lamp', { mount: 'ceiling' }),
];
/** What a drag out of the library carries. */
const [SOFA, LAMP] = LIBRARY.map((model) => newItem(model, 'new'));

/** A file of the default size with a mark at the front, 100 mm deep. */
function shapeOf(change = {}) {
    const main = new MeshStandardMaterial({ name: 'main', ...change });
    const body = new Mesh(new BoxGeometry(1, 0.8, 0.4), main);
    const front = new Mesh(new BoxGeometry(0.2, 0.2, 0.1), main);

    body.position.set(0, 0.4, -0.05);
    front.position.set(0, 0.1, 0.2);

    return new Group().add(body, front);
}

/** Files that arrive when the test says so. */
function setUpFiles() {
    const asked = [];
    const calls = { loaded: 0, failed: 0 };
    const files = createModelFiles({
        library: LIBRARY,
        load: (url) =>
            new Promise((resolve, reject) =>
                asked.push({ url, resolve, reject }),
            ),
        onLoad: () => calls.loaded++,
        onFail: () => calls.failed++,
    });

    return { asked, calls, files };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

async function quietly(action) {
    const error = console.error;

    console.error = () => {};
    await action();
    console.error = error;
}

await test('a file is asked for once, whoever shows it', async () => {
    const { asked, calls, files } = setUpFiles();

    for (let i = 0; i < 10; i++) {
        assert.equal(files.get('sofa'), undefined);
    }

    assert.deepEqual(
        asked.map(({ url }) => url),
        ['/library/sofa.glb'],
    );

    const shape = shapeOf();

    asked[0].resolve(shape);
    await settle();
    assert.equal(files.get('sofa'), shape);
    assert.equal(calls.loaded, 1);
    assert.equal(asked.length, 1);
    assert.ok(shape.children.every((mesh) => mesh.castShadow));
    files.dispose();
});

await test('several failures are told once and not tried again', async () => {
    const { asked, calls, files } = setUpFiles();

    await quietly(async () => {
        files.get('sofa');
        files.get('lamp');
        // Not in the library at all.
        files.get('gone');
        asked.forEach(({ reject }) => reject(new Error('404')));
        await settle();
    });

    assert.equal(files.get('sofa'), undefined);
    assert.equal(asked.length, 2);
    assert.deepEqual(calls, { loaded: 0, failed: 1 });
});

await test('leaving releases every shape, also one that arrives later', async () => {
    const { asked, calls, files } = setUpFiles();
    const released = [];
    const listen = (shape, name) =>
        shape.traverse((mesh) => {
            for (const part of [
                mesh.geometry,
                mesh.material,
                mesh.material?.map,
            ]) {
                part?.addEventListener('dispose', () => released.push(name));
            }
        });
    const [early, late] = [
        shapeOf({ map: new Texture() }),
        shapeOf({ map: new Texture() }),
    ];

    listen(early, 'early');
    listen(late, 'late');
    files.get('sofa');
    files.get('lamp');
    asked[0].resolve(early);
    await settle();
    files.dispose();
    assert.ok(released.includes('early') && !released.includes('late'));

    asked[1].resolve(late);
    await settle();
    // Two geometries, and the material and its texture that both share.
    assert.equal(new Set(released).size, 2);
    assert.ok(released.filter((name) => name === 'late').length >= 4);
    assert.equal(calls.loaded, 1);
    assert.equal(calls.failed, 0);
});

function setUpLayer(photoFor = () => undefined) {
    const shapes = new Map();
    const materials = createMaterials();
    const layer = createItemLayer(
        materials,
        { get: (id) => shapes.get(id) },
        LIBRARY,
        { tintOf: itemLooks(LIBRARY).tintOf, photoFor },
    );

    return { layer, materials, shapes };
}

const near = (actual, ...expected) =>
    assert.ok(
        actual.distanceTo(new Vector3(...expected)) < 1e-4,
        `${JSON.stringify(actual)} is not ${expected.join()}`,
    );

await test('a box of the right size stands in until the model is there', () => {
    const { layer, materials, shapes } = setUpLayer();
    const item = itemOf({
        libraryModelId: 'sofa',
        x: 2000,
        y: 1000,
        width: 2000,
        depth: 500,
        height: 400,
        elevation: 100,
        rotation: 90,
    });

    layer.update({ plan: ROOM, items: [item] });

    const [stand] = layer.object.children;
    const size = () => new Box3().setFromObject(stand);

    assert.equal(stand.children[0].material, materials.placeholder);
    near(size().min, 1.75, 0.1, 0);
    near(size().max, 2.25, 0.5, 2);

    shapes.set('sofa', shapeOf());
    layer.showLoaded();
    assert.equal(layer.object.children[0], stand);
    near(size().min, 1.75, 0.1, 0);
    near(size().max, 2.25, 0.5, 2);

    // At 90 degrees the front faces left on the plan, which is -x.
    const front = stand.children[0].children[1];

    assert.ok(front.getWorldPosition(new Vector3()).x < 2);
});

await test('items share shapes and only what changed is touched', () => {
    const { layer, shapes } = setUpLayer();
    const items = ['a', 'b', 'c'].map((id, at) =>
        itemOf({ id, libraryModelId: 'sofa', x: at * 2000 }),
    );

    shapes.set('sofa', shapeOf());
    layer.update({ plan: EMPTY, items });

    const stands = [...layer.object.children];
    const bodies = stands.map((stand) => stand.children[0]);

    assert.equal(
        new Set(bodies.map((body) => body.children[0].geometry)).size,
        1,
    );
    assert.equal(
        new Set(bodies.map((body) => body.children[0].material)).size,
        1,
    );

    layer.update({ plan: EMPTY, items: [items[0], { ...items[1], x: 9000 }] });
    assert.deepEqual(layer.object.children, stands.slice(0, 2));
    assert.equal(stands[1].children[0], bodies[1]);
    near(stands[1].position, 9, 0, 0);
});

await test('a colour stays with its item and is released with it', () => {
    const { layer, shapes } = setUpLayer();
    const main = new MeshStandardMaterial({ name: 'main', color: '#888888' });
    const wood = new MeshStandardMaterial({ name: 'wood', color: '#553311' });
    const part = (material) => new Mesh(new BoxGeometry(), material);
    const released = [];

    for (const id of ['sofa', 'lamp']) {
        shapes.set(id, new Group().add(part(main), part(main), part(wood)));
    }

    const one = (id, change = {}) =>
        itemOf({ id, libraryModelId: 'sofa', ...change });
    const blue = one('blue', { colour: '#1f4e8c' });
    const materialsOf = (at) =>
        layer.object.children[at].children[0].children.map(
            ({ material }) => material,
        );
    const show = (...items) => layer.update({ plan: EMPTY, items });

    show(
        blue,
        one('red', { colour: '#aa2211' }),
        one('plain'),
        // The library says that this model takes no colour.
        one('lamp', { libraryModelId: 'lamp', colour: '#1f4e8c' }),
    );

    const [tinted] = materialsOf(0);

    assert.equal(tinted.color.getHexString(), '1f4e8c');
    assert.equal(materialsOf(0)[1], tinted);
    assert.equal(materialsOf(0)[2], wood);
    assert.equal(materialsOf(1)[0].color.getHexString(), 'aa2211');
    assert.deepEqual(materialsOf(2), [main, main, wood]);
    assert.deepEqual(materialsOf(3), [main, main, wood]);
    assert.equal(main.color.getHexString(), '888888');

    for (const material of [main, wood]) {
        material.addEventListener('dispose', () => assert.fail('is shared'));
    }

    // A move keeps the material, another colour or a removal releases it.
    tinted.addEventListener('dispose', () => released.push('blue'));
    show({ ...blue, x: 500 });
    assert.equal(materialsOf(0)[0], tinted);
    assert.deepEqual(released, []);
    show({ ...blue, colour: '#00ff00' });
    assert.deepEqual(released, ['blue']);
    materialsOf(0)[0].addEventListener('dispose', () => released.push('gone'));
    show();
    assert.deepEqual(released, ['blue', 'gone']);

    show(blue);
    materialsOf(0)[0].addEventListener('dispose', () => released.push('all'));
    layer.dispose();
    assert.deepEqual(released, ['blue', 'gone', 'all']);
});

await test('a box shows a photo on its front and top, cut to each', () => {
    const photo = new Texture({ width: 200, height: 100 });
    let current;
    const { layer, materials } = setUpLayer(() => current);
    const item = itemOf({
        libraryModelId: 'box',
        width: 1000,
        depth: 1000,
        height: 1000,
    });
    const show = (one) => layer.update({ plan: EMPTY, items: [one] });
    const mesh = () => layer.object.children[0].children[0];
    const cut = ({ map }) => [...map.repeat, ...map.offset];

    show(item);
    assert.equal(mesh().material, materials.placeholder);

    // The photo has arrived.
    current = photo;
    layer.showLoaded();

    const [right, left, top, bottom, front, back] = mesh().material;

    assert.ok(top.map.source === photo.source && top.map !== photo);
    assert.equal(front.map.source, photo.source);
    assert.ok([right, left, bottom, back].every(({ map }) => map === null));
    // The middle half of a photo that is twice as wide as the face.
    assert.deepEqual(cut(front), [0.5, 1, 0.25, 0]);

    show({ ...item, height: 250 });
    assert.equal(mesh().material[4], front);
    assert.deepEqual(cut(front), [1, 0.5, 0, 0.25]);
    assert.deepEqual(cut(top), [0.5, 1, 0.25, 0]);

    const released = [];

    [front, front.map, top, top.map, right].forEach((part, at) =>
        part.addEventListener('dispose', () => released.push(at)),
    );
    photo.addEventListener('dispose', () => assert.fail('is shared'));
    // The product was deleted, and its size stays.
    current = undefined;
    layer.showLoaded();
    assert.deepEqual(new Set(released), new Set([0, 1, 2, 3, 4]));
    assert.equal(mesh().material, materials.placeholder);
    assert.equal(mesh().scale.x, 1);
});

await test('a photo is fetched once and released, and may fail', async () => {
    const asked = [];
    let loaded = 0;
    const photos = createPhotoFiles({
        onLoad: () => loaded++,
        load: (url) =>
            new Promise((resolve, reject) =>
                asked.push({ url, resolve, reject }),
            ),
    });
    const released = [];
    const textureOf = (name) => {
        const texture = new Texture();

        texture.addEventListener('dispose', () => released.push(name));

        return texture;
    };

    photos.get('/a');
    photos.get('/a');
    photos.get('/b');
    photos.get('/late');
    assert.deepEqual(
        asked.map(({ url }) => url),
        ['/a', '/b', '/late'],
    );

    const early = textureOf('early');

    await quietly(async () => {
        asked[0].resolve(early);
        asked[1].reject(new Error('404'));
        await settle();
    });
    assert.equal(photos.get('/a'), early);
    assert.equal(photos.get('/b'), undefined);
    assert.deepEqual([asked.length, loaded], [3, 1]);

    photos.dispose();
    asked[2].resolve(textureOf('late'));
    await settle();
    assert.deepEqual([released, loaded], [['early', 'late'], 1]);
});

/** Two rooms beside each other, the right one with higher walls. */
const HIGH = planOf(
    [
        [0, 0],
        [4000, 0],
        [8000, 0],
        [8000, 3000],
        [4000, 3000],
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
const TWO_HEIGHTS = {
    ...HIGH,
    walls: HIGH.walls.map((wall, at) => ({
        ...wall,
        height: [1, 2, 3].includes(at) ? 3200 : 2500,
    })),
};

await test('a lamp hangs from the ceiling of its room by the top', () => {
    const lamp = itemOf({ mount: 'ceiling', height: 900, y: 1500 });

    assert.equal(ceilingAt(TWO_HEIGHTS, { x: 2000, y: 1500 }), 2500);
    assert.equal(ceilingAt(TWO_HEIGHTS, { x: 6000, y: 1500 }), 3200);
    assert.equal(ceilingAt(TWO_HEIGHTS, { x: -900, y: 1500 }), 3200);
    assert.equal(ceilingAt(EMPTY, { x: 0, y: 0 }), 2500);
    assert.equal(bottomOf(TWO_HEIGHTS, { ...lamp, x: 2000 }), 1600);
    assert.equal(bottomOf(TWO_HEIGHTS, { ...lamp, x: 6000 }), 2300);
    assert.equal(bottomOf(TWO_HEIGHTS, itemOf({ elevation: 700 })), 700);
});

await test('the ray finds the nearest item, and the shape behind a box', () => {
    const { layer, shapes } = setUpLayer();
    const ray = (x, z) =>
        new Raycaster(new Vector3(x, 5, z), new Vector3(0, -1, 0));

    shapes.set('sofa', shapeOf());

    const low = itemOf({ id: 'low', libraryModelId: 'sofa', height: 400 });
    // Its box covers the low one and its shape only the back of it.
    const high = itemOf({
        id: 'high',
        libraryModelId: 'lamp',
        width: 1000,
        depth: 500,
        height: 2000,
    });
    const arm = new Mesh(new BoxGeometry(1, 0.1, 0.1));

    arm.position.set(0, 0.75, -0.2);
    shapes.set('lamp', new Group().add(arm));
    layer.update({ plan: EMPTY, items: [low, high] });
    layer.object.updateMatrixWorld(true);

    assert.equal(layer.pick(ray(0, -0.2)).id, 'high');
    assert.equal(layer.pick(ray(0, 0)).id, 'low');
    assert.ok(Math.abs(layer.pick(ray(0, 0)).point.y - 0.4) < 1e-6);
    assert.equal(layer.pick(ray(3, 0)), undefined);

    // A turned item is hit where it is, not in the box around it.
    layer.update({
        plan: EMPTY,
        items: [{ ...low, width: 2000, depth: 200, rotation: 45 }],
    });
    assert.equal(layer.pick(ray(0.6, 0.6)).id, 'low');
    assert.equal(layer.pick(ray(0.6, -0.6)), undefined);
});

await test('one selected item gets a ring with its knob behind it', () => {
    const marks = createItemMarks();
    const item = itemOf({ x: 1000, y: 1000, elevation: 200, rotation: 90 });

    assert.equal(marks.ring(), undefined);
    marks.show([item], ROOM);
    assert.deepEqual(marks.ring(), { id: 'i0', level: 200 });

    const [knob] = marks.ringPoints();

    // The front faces left, so the back is to the right.
    assert.ok(knob.x > 1.3);
    assert.ok(Math.abs(knob.z - 1) < 1e-6 && Math.abs(knob.y - 0.2) < 1e-6);
    marks.follow(new PerspectiveCamera(), () => 0.01);

    marks.show([item, itemOf({ id: 'other' })], ROOM);
    assert.equal(marks.ring(), undefined);
    marks.show([], ROOM);
    assert.equal(marks.object.children[0].children.length, 0);
    marks.dispose();
});

const ITEMS = freeze([
    itemOf({ id: 'sofa', x: 1000, y: 1000, width: 1600, depth: 900 }),
    itemOf({ id: 'table', x: 3000, y: 2500, width: 800, depth: 800 }),
]);

/** A view from straight above in which a pixel is 10 mm. */
function setUpTool() {
    const plan = shallowRef(ROOM);
    const items = shallowRef(ITEMS);
    const history = createHistory({ plan: ROOM, items: ITEMS }, (current) => {
        plan.value = freeze(current.plan);
        items.value = freeze(current.items);
    });
    const selection = createSelection(plan, items);
    const itemActions = createItemActions({
        ...selection,
        items,
        run: history.run,
    });
    const state = { ring: false, sky: false, levels: [] };
    const snaps = shallowRef(true);
    const tool = createItemTool(
        { plan, items, ...history, ...selection, itemActions, snaps },
        {
            pick(x, y) {
                if (state.ring) {
                    return { part: 'ring', id: 'sofa', level: 0 };
                }

                const item = items.value.find(
                    (one) =>
                        Math.abs(one.x - x * 10) <= one.width / 2 &&
                        Math.abs(one.y - y * 10) <= one.depth / 2,
                );

                return item && { part: 'item', id: item.id, level: 500 };
            },
            placeAt(x, y, level) {
                state.levels.push(level);

                return state.sky
                    ? undefined
                    : { point: { x: x * 10, y: y * 10 }, pixel: 10 };
            },
            surfaceAt: () => state.surface,
        },
        new Map(LIBRARY.map((model) => [model.id, model])),
    );
    const at = (x, y, keys = {}) => ({
        x,
        y,
        alt: false,
        shift: false,
        ...keys,
    });
    const place = (id) => {
        const { x, y, rotation } = items.value.find((one) => one.id === id);

        return [x, y, rotation];
    };

    return {
        ...selection,
        tool,
        history,
        items,
        snaps,
        state,
        place,
        ids: () => selection.selection.value.map(({ id }) => id),
        down: (...args) => tool.pointerDown(at(...args)),
        move: (...args) => tool.pointerMove(at(...args)),
        up: (...args) => tool.pointerUp(at(...args)),
        key: (key, keys = {}) => tool.keyDown({ key, ...keys }),
    };
}

await test('a click selects, Shift adds and a click beside clears', () => {
    const { down, up, ids, history, items } = setUpTool();

    assert.equal(down(100, 100), true);
    up(101, 101);
    assert.deepEqual(ids(), ['sofa']);

    down(300, 250, { shift: true });
    up(300, 250, { shift: true });
    assert.deepEqual(ids(), ['sofa', 'table']);
    down(100, 100, { shift: true });
    up(100, 100, { shift: true });
    assert.deepEqual(ids(), ['table']);

    // Turning the camera leaves the selection and every item alone.
    assert.equal(down(200, 200), false);
    up(260, 200);
    assert.deepEqual(ids(), ['table']);
    assert.equal(down(200, 200), false);
    up(200, 201);
    assert.deepEqual(ids(), []);
    assert.equal(items.value, ITEMS);
    assert.equal(history.undo(), false);
});

await test('a click on a floor or a wall selects it to be painted', () => {
    const { tool, down, up, key, state, ids, selection, history } = setUpTool();
    const click = (...args) => {
        down(...args);
        up(...args);
    };

    for (const surface of [
        roomSelection(ROOM, { x: 2000, y: 2000 })[0],
        { kind: 'face', id: 'w1:right' },
    ]) {
        state.surface = surface;
        click(200, 200);
        assert.deepEqual(selection.value, [surface]);
        assert.equal(tool.hint.value.text, t(`editor.view3d_${surface.kind}`));

        // It cannot be deleted, and Escape lets go of it.
        assert.equal(key('Delete'), false);
        assert.equal(key('Escape'), true);
        assert.deepEqual(ids(), []);
        assert.equal(key('Escape'), false);
    }

    // It is only ever selected alone.
    click(200, 200);
    down(200, 200);
    up(260, 200);
    assert.deepEqual(ids(), ['w1:right']);
    click(100, 100, { shift: true });
    assert.deepEqual(ids(), ['sofa']);
    assert.equal(history.undo(), false);
});

await test('a drag keeps the offset, snaps to centimetres and is one step', () => {
    const { tool, down, move, up, place, history, state } = setUpTool();

    down(90.4, 100);
    assert.equal(tool.isBusy.value, true);
    move(92, 100);
    // Still a click.
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);
    move(110, 120);
    move(120.8, 130.3);
    assert.deepEqual(place('sofa'), [1300, 1300, 0]);
    // It is held where it was grabbed, above the floor.
    assert.ok(state.levels.every((level) => level === 500));
    move(120.83, 130.31, { alt: true });
    assert.deepEqual(place('sofa'), [1304, 1303, 0]);

    // Towards the sky it waits.
    state.sky = true;
    move(500, 500);
    assert.deepEqual(place('sofa'), [1304, 1303, 0]);
    up(500, 500);
    assert.equal(tool.isBusy.value, false);

    history.undo();
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);
    assert.equal(history.undo(), false);
    history.redo();
    assert.deepEqual(place('sofa'), [1304, 1303, 0]);
});

await test('Escape takes a drag back, and letting go changes nothing more', () => {
    const { tool, down, move, up, place, history } = setUpTool();

    down(100, 100);
    move(150, 150);
    tool.cancel();
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);
    move(170, 170);
    up(170, 170);
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);
    assert.equal(history.undo(), false);
});

await test('Alt counts while the pointer stands still', () => {
    const { tool, down, move, place } = setUpTool();

    down(100, 100);
    move(110.33, 100);
    assert.deepEqual(place('sofa'), [1100, 1000, 0]);
    tool.setAlt(true);
    assert.deepEqual(place('sofa'), [1103, 1000, 0]);
    tool.setAlt(false);
    assert.deepEqual(place('sofa'), [1100, 1000, 0]);
});

await test('selected items move together and walls stay', () => {
    const { select, down, move, up, place, history } = setUpTool();

    select([
        { kind: 'item', id: 'sofa' },
        { kind: 'item', id: 'table' },
        { kind: 'wall', id: 'w0' },
    ]);
    down(100, 100);
    move(120, 90);
    up(120, 90);
    assert.deepEqual(place('sofa'), [1200, 900, 0]);
    assert.deepEqual(place('table'), [3200, 2400, 0]);
    history.undo();
    assert.deepEqual(place('table'), [3000, 2500, 0]);
});

await test('the ring turns in steps of 15 degrees and freely with Alt', () => {
    const { select, state, down, move, up, place, history } = setUpTool();

    select([{ kind: 'item', id: 'sofa' }]);
    state.ring = true;
    // From above the item to its right is clockwise.
    down(100, 20);
    move(178, 98);
    assert.deepEqual(place('sofa'), [1000, 1000, 90]);
    move(150, 31, { alt: true });
    assert.deepEqual(place('sofa'), [1000, 1000, 35.9]);
    up(150, 31, { alt: true });
    history.undo();
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);

    // A click on the ring changes nothing.
    down(100, 20);
    up(100, 20);
    assert.equal(history.undo(), false);
});

await test('keys work on the selected items only', () => {
    const { select, items, place, history, key, ids } = setUpTool();

    assert.equal(key('Delete'), false);
    select([
        { kind: 'item', id: 'sofa' },
        { kind: 'wall', id: 'w0' },
    ]);
    assert.equal(key('r'), true);
    assert.deepEqual(place('sofa'), [1000, 1000, 90]);
    assert.equal(key('Delete'), true);
    assert.deepEqual(
        items.value.map(({ id }) => id),
        ['table'],
    );
    history.undo();
    assert.equal(items.value.length, 2);
    history.redo();
    assert.equal(items.value.length, 1);
    history.undo();

    assert.equal(key('d', { ctrlKey: true }), true);
    assert.equal(items.value.length, 3);
    assert.equal(key('c', { ctrlKey: true }), true);
    assert.equal(key('v', { ctrlKey: true }), true);
    assert.equal(items.value.length, 4);
    assert.equal(key('Escape'), true);
    assert.deepEqual(ids(), []);
    assert.equal(key('w'), false);
});

await test('a model from the library stands on the floor or hangs', () => {
    const { tool, state } = setUpTool();
    const sofa = tool.itemUnder(SOFA, { x: 100.4, y: 50, alt: false });

    assert.deepEqual([sofa.x, sofa.y, sofa.elevation], [1000, 500, 0]);
    assert.deepEqual(state.levels, [0]);

    state.levels.length = 0;
    tool.itemUnder(LAMP, { x: 100, y: 50, alt: true });
    // By its middle: 800 high below a ceiling at 2500.
    assert.deepEqual(state.levels, [2100, 2100]);

    state.sky = true;
    assert.equal(tool.itemUnder(SOFA, { x: 1, y: 1, alt: false }), undefined);
});

/** The faces of the room are 50 mm inside its corners. */
await test('an item goes flat against a wall and turns its back, in one step', () => {
    const { down, move, up, place, history } = setUpTool();

    down(100, 100);
    // The middle of the left wall, with the sofa still facing down.
    move(55, 170);
    up(55, 170);

    const [x, , rotation] = place('sofa');

    assert.deepEqual([x, rotation], [500, 270]);
    history.undo();
    assert.deepEqual(place('sofa'), [1000, 1000, 0]);
    assert.equal(history.undo(), false);
});

await test('an item that was turned by hand at a wall keeps its rotation', () => {
    const { history, down, move, place } = setUpTool();

    history.run(({ items }) => ({
        items: items.map((item) =>
            item.id === 'sofa'
                ? { ...item, x: 1500, y: 500, rotation: 180 }
                : item,
        ),
    }));
    down(150, 50);
    move(165, 53);
    assert.deepEqual(place('sofa'), [1650, 500, 180]);
});

await test('without the magnet nothing snaps, as with Alt', () => {
    const { tool, snaps, down, move, place } = setUpTool();

    snaps.value = false;
    down(100, 100);
    move(55.13, 170);
    assert.deepEqual(place('sofa'), [551, 1700, 0]);

    const { x, y, rotation } = tool.itemUnder(SOFA, {
        x: 100.13,
        y: 35,
        alt: false,
    });

    assert.deepEqual([x, y, rotation], [1001, 350, 0]);
});

await test('a group snaps by the item that was grabbed and is not turned', () => {
    const { select, down, move, place, history } = setUpTool();

    select([
        { kind: 'item', id: 'sofa' },
        { kind: 'item', id: 'table' },
    ]);
    down(100, 100);
    // The sofa is 800 mm from its middle to its left end.
    move(89, 100);
    assert.deepEqual(place('sofa'), [850, 1000, 0]);
    assert.deepEqual(place('table'), [2850, 2500, 0]);
    history.undo();
    assert.deepEqual(place('table'), [3000, 2500, 0]);
});

await test('a model from the library turns its back to a wall', () => {
    const { tool } = setUpTool();
    const { x, rotation } = tool.itemUnder(SOFA, {
        x: 33,
        y: 170,
        alt: false,
    });

    assert.deepEqual([x, rotation], [300, 270]);
    tool.endDrop();
});
