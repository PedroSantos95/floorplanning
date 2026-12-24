import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { createCameraLink } from '../../resources/js/editor/view3d/cameraLink.ts';
import { createCeilingLayer } from '../../resources/js/editor/view3d/ceilingLayer.ts';
import { createFloorLayer } from '../../resources/js/editor/view3d/floorLayer.ts';
import { createFrames } from '../../resources/js/editor/view3d/frames.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createMerged } from '../../resources/js/editor/view3d/merged.ts';
import { createOpeningLayer } from '../../resources/js/editor/view3d/openingLayer.ts';
import { createOrbitCamera } from '../../resources/js/editor/view3d/orbitCamera.ts';
import { createRoofLayer } from '../../resources/js/editor/view3d/roofLayer.ts';
import { createWalkCamera } from '../../resources/js/editor/view3d/walkCamera.ts';
import { createWallLayer } from '../../resources/js/editor/view3d/wallLayer.ts';
import { COLOURS, EMPTY, planOf, ROOM, withOpenings } from './plans.mjs';

/** Two rooms side by side, w6 between them. */
const ROOMS = planOf(
    [
        [0, 0],
        [4000, 0],
        [7000, 0],
        [7000, 3000],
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

/** Count the geometries that are given back. */
function countDisposed(layer) {
    const disposed = new Set();
    const listen = () =>
        layer.object.traverse(({ geometry }) =>
            geometry?.addEventListener('dispose', () => disposed.add(geometry)),
        );

    return { disposed, listen };
}

await test('the scene is not mirrored: y of the plan is z, height is y', () => {
    const layer = createWallLayer(createMaterials());

    layer.update({ plan: ROOM, items: [], settings: COLOURS });

    const box = new Box3().setFromObject(layer.object);
    const near = (point, expected) =>
        point.distanceTo(new Vector3(...expected)) < 1e-5;

    assert.ok(near(box.min, [-0.05, 0, -0.05]));
    assert.ok(near(box.max, [4.25, 2.5, 3.55]));
});

await test('only walls that look different are made again', () => {
    const layer = createWallLayer(createMaterials());
    const { disposed, listen } = countDisposed(layer);

    layer.update({ plan: ROOMS, items: [], settings: COLOURS });
    listen();

    const before = [...layer.object.children];

    // A window changes its own wall.
    const plan = withOpenings(ROOMS, { offset: 2000 });

    layer.update({ plan, items: [], settings: COLOURS });
    assert.equal(layer.object.children.length, 7);
    assert.equal(
        before.filter((mesh) => layer.object.children.includes(mesh)).length,
        6,
    );
    assert.equal(disposed.size, 1);

    // The same walls again change nothing.
    listen();
    layer.update({ plan: { ...plan }, items: [], settings: COLOURS });
    assert.equal(disposed.size, 1);

    layer.update({ plan: EMPTY, items: [], settings: COLOURS });
    assert.equal(layer.object.children.length, 0);
    assert.equal(disposed.size, 8);
});

await test('only the floor of a room that changed is made again', () => {
    const layer = createFloorLayer(createMaterials());
    const { disposed, listen } = countDisposed(layer);

    layer.update({ plan: ROOMS, items: [], settings: COLOURS });
    listen();

    const [left, right] = layer.object.children;

    // The right side moves out, which leaves the left room as it was.
    layer.update({
        plan: {
            ...ROOMS,
            vertices: ROOMS.vertices.map((vertex) =>
                vertex.x === 7000 ? { ...vertex, x: 8000 } : vertex,
            ),
        },
        items: [],
        settings: COLOURS,
    });
    assert.equal(layer.object.children.length, 2);
    assert.equal(layer.object.children.includes(left), true);
    assert.equal(layer.object.children.includes(right), false);
    assert.equal(disposed.size, 1);

    // Every triangle looks up.
    for (const { geometry } of layer.object.children) {
        const { position } = geometry.attributes;
        const [a, b, c] = [0, 1, 2].map(() => new Vector3());

        for (let at = 0; at < geometry.index.count; at += 3) {
            [a, b, c].forEach((corner, index) =>
                corner.fromBufferAttribute(
                    position,
                    geometry.index.getX(at + index),
                ),
            );
            assert.ok(b.sub(a).cross(c.sub(a)).y > 0);
        }
    }
});

await test('doors and windows come, change and go', () => {
    const layer = createOpeningLayer(createMaterials());
    const plan = withOpenings(
        ROOM,
        { offset: 2100 },
        { type: 'door', wallId: 'w1', offset: 1000 },
    );

    layer.update({ plan, items: [], settings: COLOURS });

    const [window, door] = layer.object.children;

    assert.deepEqual(
        [window, door].map(({ children }) => children.length),
        [5, 1],
    );

    layer.update({
        plan: {
            ...plan,
            openings: [{ ...plan.openings[0], sill: 500 }, plan.openings[1]],
        },
        items: [],
        settings: COLOURS,
    });
    assert.equal(layer.object.children.length, 2);
    assert.equal(layer.object.children.includes(door), true);
    assert.equal(layer.object.children.includes(window), false);

    layer.update({ plan: ROOM, items: [], settings: COLOURS });
    assert.equal(layer.object.children.length, 0);
});

await test('a building is drawn as one mesh for every material', () => {
    const materials = createMaterials();
    const layers = [
        createFloorLayer,
        createWallLayer,
        createOpeningLayer,
        createCeilingLayer,
        createRoofLayer,
    ].map((create) => create(materials, () => {}));
    const merged = createMerged(layers.map(({ object }) => object));
    const show = (plan) => {
        layers.forEach((layer) =>
            layer.update({ plan, items: [], settings: COLOURS }),
        );
        merged.update();
    };
    const meshOf = (name) =>
        merged.object.children.find(
            ({ material }) => material === materials[name],
        );
    const boxesOf = (name) => {
        const apart = new Box3();

        layers.forEach(({ object }) =>
            object.traverse((part) => {
                if (part.material === materials[name]) {
                    apart.expandByObject(part);
                }
            }),
        );

        return [apart, new Box3().setFromObject(meshOf(name))];
    };

    assert.ok(layers.every(({ isMerged }) => isMerged));
    show(
        withOpenings(
            ROOMS,
            { offset: 2000 },
            { type: 'door', wallId: 'w6', offset: 1500 },
        ),
    );

    // The others are for the ground and for items.
    const names = Object.keys(materials).filter(
        (name) => !['ground', 'placeholder', 'custom'].includes(name),
    );

    assert.equal(merged.object.children.length, names.length);

    // Everything is where it was, turned doors too.
    for (const name of names) {
        const [apart, together] = boxesOf(name);

        assert.ok(apart.min.distanceTo(together.min) < 1e-5, name);
        assert.ok(apart.max.distanceTo(together.max) < 1e-5, name);
    }

    assert.deepEqual(
        names.map((name) => {
            const { castShadow, receiveShadow } = meshOf(name);

            return [name, castShadow, receiveShadow];
        }),
        [
            ['wall', true, true],
            ['floor', false, true],
            ['ceiling', false, true],
            ['roof', true, false],
            ['leaf', true, true],
            ['frame', true, true],
            ['pane', false, false],
        ],
    );

    // What is replaced is given back.
    let disposed = 0;

    for (const { geometry } of merged.object.children) {
        geometry.addEventListener('dispose', () => disposed++);
    }

    show(EMPTY);
    assert.equal(merged.object.children.length, 0);
    assert.equal(disposed, names.length);
});

await test('frames are drawn when asked for and not while paused', () => {
    const waiting = new Map();
    let id = 0;
    let drawn = 0;

    globalThis.requestAnimationFrame = (callback) => {
        waiting.set(++id, callback);

        return id;
    };
    globalThis.cancelAnimationFrame = (frame) => waiting.delete(frame);

    const next = () => {
        const callbacks = [...waiting.values()];

        waiting.clear();
        callbacks.forEach((callback) => callback());
    };
    const frames = createFrames(() => drawn++);

    next();
    assert.equal(drawn, 0);

    frames.request();
    frames.request();
    next();
    next();
    assert.equal(drawn, 1);

    frames.request();
    frames.setPaused(true);
    frames.request();
    next();
    assert.equal(drawn, 1);

    frames.setPaused(false);
    next();
    next();
    assert.equal(drawn, 2);

    // Nothing was asked for in the meantime.
    frames.setPaused(true);
    frames.setPaused(false);
    next();
    assert.equal(drawn, 2);

    frames.request();
    frames.dispose();
    next();
    frames.request();
    next();
    assert.equal(drawn, 2);
});

/** Enough of a canvas for the controls. */
function fakeCanvas() {
    const canvas = Object.assign(new EventTarget(), {
        style: {},
        clientWidth: 800,
        clientHeight: 600,
        setPointerCapture() {},
        releasePointerCapture() {},
        getBoundingClientRect: () => ({
            left: 0,
            top: 0,
            width: 800,
            height: 600,
        }),
        getRootNode: () => canvas,
    });

    canvas.ownerDocument = canvas;

    return canvas;
}

function boxOf(width, depth) {
    return new Box3(new Vector3(0, 0, 0), new Vector3(width, 2.5, depth));
}

function sees({ camera }, box) {
    camera.updateMatrixWorld();

    return [box.min, box.max].every((point) => {
        const { x, y } = point.clone().project(camera);

        return Math.abs(x) < 1 && Math.abs(y) < 1;
    });
}

await test('the camera shows the whole home until the user takes it', () => {
    const canvas = fakeCanvas();
    let changes = 0;
    const orbit = createOrbitCamera(canvas, boxOf(4, 3), () => changes++);

    for (const [width, height] of [
        [1200, 800],
        [500, 900],
        [900, 300],
    ]) {
        orbit.resize(width, height);
        assert.ok(sees(orbit, boxOf(4, 3)));
    }

    // It stays where it is as long as the home fits in view.
    const before = orbit.camera.position.clone();

    orbit.setHome(boxOf(3.9, 3));
    assert.ok(orbit.camera.position.equals(before));

    orbit.setHome(boxOf(60, 40));
    assert.ok(sees(orbit, boxOf(60, 40)));

    // Someone who has zoomed keeps the camera.
    canvas.dispatchEvent(
        Object.assign(new Event('wheel'), {
            deltaY: -100,
            deltaMode: 0,
            clientX: 400,
            clientY: 300,
        }),
    );

    const own = orbit.camera.position.clone();

    changes = 0;
    orbit.setHome(boxOf(200, 200));
    orbit.resize(700, 700);
    assert.ok(orbit.camera.position.equals(own));
    assert.equal(changes, 0);

    orbit.reset();
    assert.ok(sees(orbit, boxOf(200, 200)));
    assert.ok(changes > 0);
    orbit.dispose();
});

await test('a ceiling hangs over every room and looks down', () => {
    const materials = createMaterials();
    const layer = createCeilingLayer(materials);

    layer.update({ plan: ROOMS, items: [], settings: COLOURS });
    assert.equal(layer.object.children.length, 2);

    for (const { geometry } of layer.object.children) {
        const { position, normal } = geometry.attributes;
        const [a, b, c] = [0, 1, 2].map((at) =>
            new Vector3().fromBufferAttribute(
                position,
                geometry.index.getX(at),
            ),
        );

        // It hides the line where the walls meet the roof.
        assert.ok(Math.abs(position.getY(0) - 2.48) < 1e-6);
        assert.equal(normal.getY(0), -1);
        assert.ok(b.sub(a).cross(c.sub(a)).y < 0);
    }

    // Nobody sees it until a walk starts.
    assert.equal(materials.ceiling.visible, false);
    layer.dispose();
});

/** A canvas in a browser that gives the pointer, or does not. */
function lockingCanvas(gives = true) {
    const canvas = fakeCanvas();
    const change = (element) => {
        canvas.pointerLockElement = element;
        canvas.dispatchEvent(new Event('pointerlockchange'));
    };

    return Object.assign(canvas, {
        pointerLockElement: null,
        requestPointerLock: async () => {
            if (!gives) {
                throw new Error('refused');
            }

            change(canvas);
        },
        exitPointerLock: () => change(null),
        look: (movementX, movementY = 0) =>
            canvas.dispatchEvent(
                Object.assign(new Event('mousemove'), { movementX, movementY }),
            ),
    });
}

const START = { point: { x: 1000, y: 3000 }, facing: { x: 0, y: -1 } };

async function startWalk(gives) {
    const canvas = lockingCanvas(gives);
    let ends = 0;
    const walker = createWalkCamera(canvas, () => ends++);

    walker.setPlan(ROOM);
    walker.setEyeHeight(1600);

    return {
        canvas,
        walker,
        answer: await walker.start(START),
        ends: () => ends,
        near: (...expected) =>
            assert.ok(
                walker.camera.position.distanceTo(new Vector3(...expected)) <
                    0.002,
                JSON.stringify(walker.camera.position),
            ),
    };
}

await test('the speed is the same at every frame rate', async () => {
    for (const gap of [7, 16, 33, 200]) {
        const { walker, near } = await startWalk();
        let time = 5000;

        near(1, 1.6, 3);
        walker.step(time);
        assert.equal(walker.keyDown({ code: 'KeyW' }), true);

        for (const end = time + 1400; time < end;) {
            time = Math.min(end, time + gap);
            walker.step(time);
        }

        // 1.4 seconds at 1.4 metres per second.
        near(1, 1.6, 3 - 1.96);
        walker.dispose();
    }
});

await test('keys, Shift and the mouse set the way', async () => {
    const { canvas, walker, near } = await startWalk();
    let time = 0;
    const go = (...codes) => {
        codes.forEach((code) => walker.keyDown({ code }));
        walker.step(time);
        walker.step((time += 100));
        codes.forEach((code) => walker.keyUp({ code }));
    };

    go('ArrowRight');
    near(1.14, 1.6, 3);
    go('KeyA');
    near(1, 1.6, 3);
    go('ArrowUp', 'KeyS');
    near(1, 1.6, 3);
    go('KeyW', 'ShiftLeft');
    near(1, 1.6, 2.72);

    // A quarter turn to the right, at 0.002 radians for a pixel.
    canvas.look(Math.PI / 2 / 0.002);
    go('KeyW');
    near(1.14, 1.6, 2.72);

    // Looking at the floor does not slow anyone down.
    canvas.look(0, 5000);
    go('KeyW');
    near(1.28, 1.6, 2.72);

    walker.keyDown({ code: 'KeyW' });
    walker.releaseKeys();
    go();
    near(1.28, 1.6, 2.72);
    assert.equal(walker.keyDown({ code: 'KeyV' }), false);

    walker.setEyeHeight(1000);
    near(1.28, 1, 2.72);
    walker.dispose();
});

await test('a long gap between frames counts as a short one', async () => {
    const { walker, near } = await startWalk();

    walker.step(0);
    walker.keyDown({ code: 'KeyW' });
    walker.step(60_000);
    near(1, 1.6, 3 - 0.35);
    walker.dispose();
});

await test('a walk ends once, whoever ends it', async () => {
    const lost = await startWalk();

    assert.equal(lost.answer, 'walking');
    lost.canvas.exitPointerLock();
    assert.equal(lost.walker.isWalking(), false);
    lost.walker.stop();
    assert.equal(lost.ends(), 1);

    const stopped = await startWalk();

    stopped.walker.stop();
    assert.equal(stopped.canvas.pointerLockElement, null);
    assert.equal(stopped.ends(), 1);
});

await test('a refused pointer or a closed view starts no walk', async () => {
    const error = console.error;

    console.error = () => {};

    const refused = await startWalk(false);

    // The event that some browsers send instead of a rejection.
    refused.canvas.requestPointerLock = () => {
        refused.canvas.dispatchEvent(new Event('pointerlockerror'));
    };
    assert.equal(refused.answer, 'refused');
    assert.equal(await refused.walker.start(START), 'refused');
    assert.equal(refused.walker.isWalking(), false);
    assert.equal(refused.ends(), 0);
    console.error = error;

    const canvas = lockingCanvas();
    const walker = createWalkCamera(canvas, () => {});

    walker.setPlan(ROOM);

    const answer = walker.start(START);

    walker.dispose();
    assert.notEqual(await answer, 'walking');
    assert.equal(canvas.pointerLockElement, null);
});

await test('the walker makes way for a wall that appears', async () => {
    const { walker, ends } = await startWalk();
    const wall = (thickness) =>
        planOf(
            [
                [-20_000, 3000],
                [20_000, 3000],
            ],
            [[0, 1]],
            { thickness, height: 2500 },
        );

    walker.setPlan(wall(100));
    assert.ok(Math.abs(walker.camera.position.z - 3) >= 0.299);
    assert.equal(walker.isWalking(), true);

    // Nothing but wall for metres around.
    walker.setPlan(wall(30_000));
    assert.equal(walker.isWalking(), false);
    assert.equal(ends(), 1);
});

await test('cameras with a link move together, whichever the user takes', () => {
    const link = createCameraLink();
    const [left, right] = [fakeCanvas(), fakeCanvas()];
    let changes = 0;
    const first = createOrbitCamera(left, boxOf(4, 3), () => {}, link);
    const second = createOrbitCamera(right, boxOf(4, 3), () => changes++, link);
    const together = () =>
        first.camera.position.distanceTo(second.camera.position) < 1e-6 &&
        first.camera.quaternion.angleTo(second.camera.quaternion) < 1e-6;
    const zoom = (canvas, deltaY) =>
        canvas.dispatchEvent(
            Object.assign(new Event('wheel'), {
                deltaY,
                deltaMode: 0,
                clientX: 400,
                clientY: 300,
            }),
        );

    first.resize(700, 700);
    second.resize(700, 700);
    assert.ok(together());

    const before = first.camera.position.clone();

    changes = 0;
    zoom(left, -300);
    assert.ok(first.camera.position.distanceTo(before) > 0.1);
    assert.ok(together());
    assert.ok(changes > 0);

    zoom(right, 500);
    assert.ok(together());

    // The other one is not fitted again either, now that the user has it.
    const own = second.camera.position.clone();

    second.resize(500, 900);
    assert.ok(second.camera.position.equals(own));

    // One that comes later starts at the same place.
    const third = createOrbitCamera(fakeCanvas(), boxOf(4, 3), () => {}, link);

    assert.ok(third.camera.position.distanceTo(own) < 1e-6);
    third.dispose();

    second.resize(700, 700);
    first.reset();
    assert.ok(together());
    assert.ok(sees(second, boxOf(4, 3)));

    second.dispose();

    const left2 = second.camera.position.clone();

    zoom(left, -300);
    assert.ok(second.camera.position.equals(left2));
    first.dispose();
});
