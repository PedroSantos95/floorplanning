import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { createFloorLayer } from '../../resources/js/editor/view3d/floorLayer.ts';
import { createFrames } from '../../resources/js/editor/view3d/frames.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createOpeningLayer } from '../../resources/js/editor/view3d/openingLayer.ts';
import { createOrbitCamera } from '../../resources/js/editor/view3d/orbitCamera.ts';
import { createWallLayer } from '../../resources/js/editor/view3d/wallLayer.ts';
import { EMPTY, planOf, ROOM, withOpenings } from './plans.mjs';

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

    layer.update({ plan: ROOM, items: [] });

    const box = new Box3().setFromObject(layer.object);
    const near = (point, expected) =>
        point.distanceTo(new Vector3(...expected)) < 1e-5;

    assert.ok(near(box.min, [-0.05, 0, -0.05]));
    assert.ok(near(box.max, [4.25, 2.5, 3.55]));
});

await test('only walls that look different are made again', () => {
    const layer = createWallLayer(createMaterials());
    const { disposed, listen } = countDisposed(layer);

    layer.update({ plan: ROOMS, items: [] });
    listen();

    const before = [...layer.object.children];

    // A window changes its own wall.
    const plan = withOpenings(ROOMS, { offset: 2000 });

    layer.update({ plan, items: [] });
    assert.equal(layer.object.children.length, 7);
    assert.equal(
        before.filter((mesh) => layer.object.children.includes(mesh)).length,
        6,
    );
    assert.equal(disposed.size, 1);

    // The same walls again change nothing.
    listen();
    layer.update({ plan: { ...plan }, items: [] });
    assert.equal(disposed.size, 1);

    layer.update({ plan: EMPTY, items: [] });
    assert.equal(layer.object.children.length, 0);
    assert.equal(disposed.size, 8);
});

await test('only the floor of a room that changed is made again', () => {
    const layer = createFloorLayer(createMaterials());
    const { disposed, listen } = countDisposed(layer);

    layer.update({ plan: ROOMS, items: [] });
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

    layer.update({ plan, items: [] });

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
    });
    assert.equal(layer.object.children.length, 2);
    assert.equal(layer.object.children.includes(door), true);
    assert.equal(layer.object.children.includes(window), false);

    layer.update({ plan: ROOM, items: [] });
    assert.equal(layer.object.children.length, 0);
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
