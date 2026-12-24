import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, BufferGeometry, Group, Mesh, Raycaster, Vector3 } from 'three';
import { shallowRef } from 'vue';
import { withCustomModels } from '../../resources/js/editor/model/customModel.ts';
import {
    isOnItem,
    isOval,
    outlineOf,
} from '../../resources/js/editor/model/outline.ts';
import { findOverlaps } from '../../resources/js/editor/model/overlaps.ts';
import {
    changeModel,
    customModelOf,
    itemLooks,
    modelSourceOf,
    resetSizes,
    showCustomModel,
} from '../../resources/js/editor/model/productItem.ts';
import { createCustomModels } from '../../resources/js/editor/store/customModels.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { createPointerRest } from '../../resources/js/editor/store/pointerRest.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { createCustomShapes } from '../../resources/js/editor/view3d/customShapes.ts';
import { createItemLayer } from '../../resources/js/editor/view3d/itemLayer.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { buildPartsModel } from '../../resources/js/editor/view3d/partsModel.ts';
import { freeze, itemOf, ROOM } from './plans.mjs';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const answerOf = (name) =>
    read(`docs/tests/parts-list/products/${name}/answer-1.json`);

const part = (change = {}) => ({
    shape: 'box',
    size: [100, 100, 100],
    position: [50, 50, 50],
    rotation: [0, 0, 0],
    color: '#808080',
    radius: 0,
    points: [],
    ...change,
});

/** An L, as a sofa with a chaise on the right. */
const CHAISE = freeze({
    parts: [
        part({ size: [1000, 400, 400], position: [500, 200, 200] }),
        part({ size: [300, 400, 800], position: [850, 200, 400] }),
    ],
    outline: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0.7, 1],
        [0.7, 0.5],
        [0, 0.5],
    ],
    top: [],
    isOfPhoto: true,
});

const range = { min: 100, max: 5000 };
const modelOf = (id, change = {}) => ({
    id,
    name: id,
    width: 1000,
    depth: 800,
    height: 400,
    limits: { width: range, depth: range, height: range },
    mount: 'floor',
    outline: 'rectangle',
    tintable: true,
    modelUrl: `/library/${id}.glb`,
    ...change,
});
const LIBRARY = [modelOf('box'), modelOf('sofa')];
const MODELS = new Map(LIBRARY.map((model) => [model.id, model]));

const productOf = (change = {}) => ({
    id: 7,
    name: 'Synthetic sofa',
    width: 1000,
    depth: 800,
    height: 400,
    photoUrl: '/products/7/photo',
    customModel: null,
    ...change,
});
const BUILT = productOf({ customModel: CHAISE });

const sofaOf = (change = {}) =>
    itemOf({
        id: 'a',
        libraryModelId: 'sofa',
        x: 2000,
        y: 1500,
        width: 1000,
        depth: 800,
        height: 400,
        productId: 7,
        colour: '#336699',
        ...change,
    });

const byId = (...products) => new Map(products.map((one) => [one.id, one]));

// Shapes

await test('a built shape reaches as far as the check on the server says', () => {
    for (const { part: one, min, max } of read(
        'tests/fixtures/parts-extents.json',
    )) {
        // Two dots at the corners of a larger box keep the scale known.
        const from = -2000;
        const to = 2000;
        const dot = (at) => part({ size: [2, 2, 2], position: [at, at, at] });
        const shape = buildPartsModel({
            parts: [one, dot(from + 1), dot(to - 1)],
        });
        const side = to - from;
        const colours = shape.getAttribute('color').count;
        const position = shape.getAttribute('position');
        const reach = new Box3();

        // The dots come last, with 24 corners each.
        for (let at = 0; at < colours - 48; at++) {
            reach.expandByPoint(
                new Vector3().fromBufferAttribute(position, at),
            );
        }

        const real = (v) => [v.x * side, v.y * side + from, v.z * side];

        [
            [real(reach.min), min],
            [real(reach.max), max],
        ].forEach(([built, checked]) =>
            built.forEach((value, axis) =>
                // Round shapes have flat sides, and plates have rounded edges,
                // so they reach a little less.
                assert.ok(
                    Math.abs(value - checked[axis]) <
                        (one.shape === 'extrude' ? 8 : 5),
                    `${one.shape} ${one.rotation} ${'xyz'[axis]}: ${value} and ${checked[axis]}`,
                ),
            ),
        );
        shape.dispose();
    }
});

await test('every recorded product is one mesh of one metre that stands on the floor', () => {
    for (const name of ['shelf', 'table', 'sofa', 'armchair', 'chair']) {
        const shape = buildPartsModel(answerOf(name));

        shape.computeBoundingBox();

        const { min, max } = shape.boundingBox;

        [
            ...min
                .toArray()
                .map((value, axis) => [value, [-0.5, 0, -0.5][axis]]),
            ...max.toArray().map((value, axis) => [value, [0.5, 1, 0.5][axis]]),
        ].forEach(([value, wanted]) =>
            assert.ok(Math.abs(value - wanted) < 1e-6, name),
        );
        assert.ok(shape.index.count / 3 < 40_000, `${name} has few triangles`);
        assert.ok(shape.getAttribute('normal').array.every(Number.isFinite));
        shape.dispose();
    }
});

await test('the colours of the parts are in the mesh', () => {
    const shape = buildPartsModel({
        parts: [
            part({ color: '#ff0000' }),
            part({ color: '#0000ff', position: [150, 50, 50] }),
        ],
    });
    const colour = shape.getAttribute('color');

    assert.deepEqual([colour.getX(0), colour.getZ(0)], [1, 0]);
    assert.deepEqual(
        [colour.getX(colour.count - 1), colour.getZ(colour.count - 1)],
        [0, 1],
    );
});

await test('a model without a volume is not built, and one that fails is skipped', () => {
    const flat = part({
        shape: 'lathe',
        points: [
            [0, 0],
            [50, 0],
        ],
    });

    assert.equal(buildPartsModel({ parts: [flat] }), undefined);

    const { error } = console;
    console.error = () => {};

    const shapes = createCustomShapes();
    assert.equal(
        shapes.get({ parts: [part({ shape: 'constructor' })] }),
        undefined,
    );
    console.error = error;
});

// Items

await test('an item shows the custom model only while its product has one', () => {
    const plain = sofaOf();
    const custom = sofaOf({ modelSource: 'custom' });

    assert.equal(customModelOf(custom, byId(BUILT)), CHAISE);
    assert.equal(customModelOf(plain, byId(BUILT)), undefined);
    assert.equal(customModelOf(custom, byId(productOf())), undefined);
    // The product was deleted.
    assert.equal(customModelOf(custom, byId()), undefined);

    assert.equal(modelSourceOf(custom, byId(BUILT)), 'custom');
    assert.equal(modelSourceOf(custom, byId()), 'library');
    assert.equal(
        modelSourceOf(sofaOf({ libraryModelId: 'box' }), byId(BUILT)),
        'box',
    );
});

await test('switching the model keeps the size, the product and the place', () => {
    const items = freeze([sofaOf()]);
    const custom = freeze(showCustomModel(items, 'a'));

    assert.deepEqual(custom, [{ ...items[0], modelSource: 'custom' }]);
    assert.equal(showCustomModel(custom, 'a'), custom);

    // Back to the model it had, and on to the box.
    assert.deepEqual(changeModel(custom, 'a', MODELS.get('sofa')), items);
    assert.deepEqual(changeModel(custom, 'a', MODELS.get('box')), [
        { ...items[0], libraryModelId: 'box' },
    ]);
});

await test('a custom model stays when the size goes back to that of the product', () => {
    const small = {
        ...modelOf('small'),
        limits: { width: { min: 100, max: 900 }, depth: range, height: range },
    };
    const library = new Map([...MODELS, ['small', small]]);
    const items = [
        sofaOf({
            libraryModelId: 'small',
            width: 800,
            modelSource: 'custom',
        }),
    ];
    const [item] = resetSizes(items, new Set(['a']), library, byId(BUILT));

    assert.deepEqual(
        [item.width, item.libraryModelId, item.modelSource],
        [1000, 'box', 'custom'],
    );
});

await test('a custom model has its own colours and no photo', () => {
    const { tintOf, photoOf, customOf } = itemLooks(LIBRARY, () => byId(BUILT));
    const custom = sofaOf({ libraryModelId: 'box', modelSource: 'custom' });
    const box = sofaOf({ libraryModelId: 'box' });

    assert.deepEqual(
        [tintOf(custom), photoOf(custom), customOf(custom)],
        [undefined, undefined, CHAISE],
    );
    assert.deepEqual(
        [tintOf(box), photoOf(box), customOf(box)],
        ['#336699', '/products/7/photo', undefined],
    );
});

await test('the outline is that of the custom model, at the size of the item', () => {
    const models = withCustomModels(LIBRARY, (item) =>
        customModelOf(item, byId(BUILT)),
    );
    const custom = sofaOf({ modelSource: 'custom' });

    assert.deepEqual(
        outlineOf(custom, models).map(({ x, y }) => [
            Math.round(x),
            Math.round(y),
        ]),
        [
            [1500, 1100],
            [2500, 1100],
            [2500, 1900],
            [2200, 1900],
            [2200, 1500],
            [1500, 1500],
        ],
    );
    assert.equal(isOnItem(custom, { x: 1700, y: 1800 }, models), false);
    assert.equal(isOnItem(sofaOf(), { x: 1700, y: 1800 }, models), true);
    assert.equal(isOval(custom, models), false);
});

await test('an overlap is checked again when only the model changes', () => {
    const customs = shallowRef(CHAISE);
    const models = withCustomModels(LIBRARY, ({ modelSource }) =>
        modelSource ? customs.value : undefined,
    );
    // Something stands in the corner that the chaise leaves free.
    const items = [
        sofaOf({ modelSource: 'custom' }),
        itemOf({ id: 'b', x: 1750, y: 1750, width: 300, depth: 300 }),
    ];
    const home = { plan: ROOM, items };
    const first = findOverlaps(home, models);

    assert.equal(first.warnings.length, 0);

    customs.value = undefined;
    const second = findOverlaps(home, models, first);
    assert.equal(second.warnings.length, 1);

    customs.value = CHAISE;
    assert.equal(findOverlaps(home, models, second).warnings.length, 0);
    // It is gone with the other item, though nothing else has changed.
    assert.equal(
        findOverlaps({ plan: ROOM, items: [items[1]] }, models, second).warnings
            .length,
        0,
    );
});

// The 3D view

await test('in 3D a custom model has the exact size, shadows and one mesh', () => {
    const products = shallowRef(byId(BUILT));
    const looks = itemLooks(LIBRARY, () => products.value);
    const shapes = createCustomShapes();
    const asked = [];
    const layer = createItemLayer(
        createMaterials(),
        {
            get(id) {
                asked.push(id);

                return new Group();
            },
        },
        LIBRARY,
        {
            tintOf: looks.tintOf,
            photoFor: () => undefined,
            customFor: (item) => {
                const model = looks.customOf(item);

                return model && shapes.get(model);
            },
        },
    );
    const items = Array.from({ length: 10 }, (_, index) =>
        sofaOf({ id: `i${index}`, modelSource: 'custom', rotation: 90 }),
    );

    layer.update({ plan: ROOM, items });

    // The file of the library model is not loaded for nothing.
    assert.deepEqual(asked, []);

    const meshes = [];
    layer.object.traverse((one) => one instanceof Mesh && meshes.push(one));
    assert.equal(meshes.length, 10);
    assert.equal(new Set(meshes.map(({ geometry }) => geometry)).size, 1);
    assert.equal(new Set(meshes.map(({ material }) => material)).size, 1);
    assert.ok(meshes.every((one) => one.castShadow && one.receiveShadow));

    layer.object.updateMatrixWorld(true);
    const size = new Box3()
        .setFromObject(layer.object.children[0], true)
        .getSize(new Vector3());
    // A quarter turn, so the depth lies along x.
    [size.x, size.y, size.z].forEach((side, axis) =>
        assert.ok(Math.abs(side - [0.8, 0.4, 1][axis]) < 1e-6),
    );

    const ray = new Raycaster(new Vector3(2, 5, 1.5), new Vector3(0, -1, 0));
    assert.ok(layer.pick(ray));

    // The product is deleted, and the model of the library takes its place.
    products.value = byId();
    layer.showLoaded();
    assert.equal(asked.length, 10);

    let disposed = 0;
    meshes[0].geometry.addEventListener('dispose', () => disposed++);
    layer.dispose();
    assert.equal(disposed, 0);
    shapes.dispose();
    assert.equal(disposed, 1);
    assert.ok(meshes[0].geometry instanceof BufferGeometry);
});

// Building one

function open({ items = [sofaOf()], agrees = true } = {}) {
    const products = createProductList([productOf(), productOf({ id: 8 })]);
    const shown = shallowRef(items);
    const history = createHistory(
        { plan: ROOM, items },
        (current) => (shown.value = freeze(current.items)),
    );
    const call = {
        problem: shallowRef(),
        failure: shallowRef(),
        asked: [],
        ask: (id, again) => {
            call.asked.push([id, again]);

            return new Promise((resolve) => (call.answer = resolve));
        },
    };
    const log = { ready: [], confirmed: 0, saved: 0 };
    const server = { reply: () => ({ product: BUILT }) };
    const customModels = createCustomModels({
        store: { ...history, products },
        call,
        save: async () => {
            log.saved++;

            return server.reply();
        },
        confirm: () => {
            log.confirmed++;

            return agrees;
        },
        onReady: ({ name }) => log.ready.push(name),
        whenReleased: async () => {},
    });

    return { products, shown, history, call, log, server, customModels };
}

await test('a new model is shown, and undo switches back without losing it', async () => {
    const { products, shown, history, call, log, customModels } = open();
    const state = () => customModels.stateOf(products.byId.value.get(7));
    const done = customModels.build(shown.value[0], productOf());

    assert.equal(state().working, true);
    // One call at a time.
    const other = customModels.stateOf(productOf({ id: 8 }));
    assert.ok(!other.working && other.disabledReason);
    await customModels.build(shown.value[0], productOf());
    assert.deepEqual(call.asked, [[7, false]]);

    // The user goes on in the meantime.
    history.run(({ items }) => ({ items: [{ ...items[0], x: 2500 }] }));
    call.answer({ parts: [] });
    await done;

    assert.deepEqual(state(), {
        working: false,
        problem: undefined,
        disabledReason: undefined,
        needsAnotherCall: false,
    });
    assert.deepEqual(shown.value, [
        { ...sofaOf(), x: 2500, modelSource: 'custom' },
    ]);

    history.undo();
    assert.deepEqual(shown.value, [{ ...sofaOf(), x: 2500 }]);
    assert.equal(products.byId.value.get(7).customModel, CHAISE);
    history.redo();
    assert.equal(shown.value[0].modelSource, 'custom');
    assert.deepEqual(log.ready, []);
});

await test('a refused answer changes nothing, and another call needs a yes', async () => {
    for (const agrees of [false, true]) {
        const { products, shown, call, log, server, customModels } = open({
            agrees,
        });
        const state = () => customModels.stateOf(products.byId.value.get(7));

        server.reply = () => ({ refused: 'Does not fit.' });

        const done = customModels.build(shown.value[0], productOf());
        call.answer({ parts: [] });
        await done;

        assert.equal(state().problem, 'Does not fit.');
        assert.equal(state().needsAnotherCall, true);
        assert.deepEqual(shown.value, [sofaOf()]);

        void customModels.build(shown.value[0], productOf());
        assert.equal(log.confirmed, 1);
        assert.deepEqual(
            call.asked,
            agrees
                ? [
                      [7, false],
                      [7, true],
                  ]
                : [[7, false]],
        );
    }
});

await test('a failed call can be tried again, and says why it failed', async () => {
    const { products, shown, call, log, customModels } = open();
    const fail = async (problem, failure) => {
        const done = customModels.build(shown.value[0], productOf());

        call.problem.value = problem;
        call.failure.value = failure;
        call.answer(undefined);
        await done;

        return customModels.stateOf(products.byId.value.get(7));
    };

    const stopped = await fail('It took too long.', 'time_limit');
    assert.match(stopped.problem, /It took too long\./);
    assert.equal(stopped.needsAnotherCall, false);
    assert.equal((await fail('?', 'wrong_shape')).needsAnotherCall, true);
    assert.deepEqual([log.saved, log.confirmed], [0, 0]);
    assert.deepEqual(shown.value, [sofaOf()]);
});

await test('without its item the model is kept, and without its product it is not', async () => {
    const gone = open();
    let done = gone.customModels.build(gone.shown.value[0], productOf());
    gone.history.run(() => ({ items: [] }));
    gone.call.answer({ parts: [] });
    await done;
    assert.deepEqual(gone.shown.value, []);
    assert.deepEqual(gone.log.ready, ['Synthetic sofa']);

    const deleted = open();
    done = deleted.customModels.build(deleted.shown.value[0], productOf());
    deleted.products.remove(7);
    deleted.call.answer({ parts: [] });
    await done;
    assert.equal(deleted.products.byId.value.has(7), false);
    assert.deepEqual(deleted.shown.value, [sofaOf()]);
});

await test('a product without a photo has no model to build', () => {
    const { customModels } = open();

    assert.ok(
        customModels.stateOf(productOf({ photoUrl: null })).disabledReason,
    );
});

await test('what arrives in the middle of a drag waits until it ends', async () => {
    const target = new EventTarget();
    const rest = createPointerRest(target);
    const send = (type, buttons = 0) =>
        target.dispatchEvent(Object.assign(new Event(type), { buttons }));
    let isDone = false;

    await rest.whenReleased();
    send('pointerdown', 1);
    const waiting = rest.whenReleased().then(() => (isDone = true));
    send('pointermove', 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(isDone, false);
    send('pointerup');
    await waiting;
    assert.equal(isDone, true);
    rest.dispose();
});
