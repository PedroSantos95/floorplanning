import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, Texture } from 'three';
import {
    FLOOR_MATERIALS,
    setRoomPaint,
} from '../../resources/js/editor/model/paint.ts';
import { roomsOf } from '../../resources/js/editor/model/rooms.ts';
import { createFloorLayer } from '../../resources/js/editor/view3d/floorLayer.ts';
import { createFloorMaterials } from '../../resources/js/editor/view3d/floorMaterials.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createMerged } from '../../resources/js/editor/view3d/merged.ts';
import { createWallLayer } from '../../resources/js/editor/view3d/wallLayer.ts';
import { COLOURS, ROOM } from './plans.mjs';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const paint = (plan, change) => setRoomPaint(plan, roomsOf(plan)[0], change);

/** Textures that arrive when the test says so. */
function setUpFiles() {
    const asked = [];
    let loaded = 0;
    const floors = createFloorMaterials({
        load: (url) =>
            new Promise((resolve, reject) =>
                asked.push({ url, resolve, reject }),
            ),
        onLoad: () => loaded++,
    });
    const arrive = async () => {
        const textures = asked.splice(0).map(({ resolve }) => {
            const texture = new Texture();

            texture.isDisposed = false;
            texture.addEventListener(
                'dispose',
                () => (texture.isDisposed = true),
            );
            resolve(texture);

            return texture;
        });

        await settle();

        return textures;
    };

    return { asked, floors, arrive, loaded: () => loaded };
}

await test('the textures of a floor load once and only when it is there', async () => {
    const { asked, floors, arrive, loaded } = setUpFiles();

    assert.equal(asked.length, 0);

    const material = floors.get('oak-parquet');

    assert.equal(floors.get('oak-parquet'), material);
    assert.deepEqual(
        asked.map(({ url }) => url),
        ['colour', 'normal', 'roughness'].map(
            (map) => `/materials/oak-parquet-${map}.webp`,
        ),
    );

    // Until then it has the colour that the floor has from far away.
    const { colour, width, depth } = FLOOR_MATERIALS.find(
        ({ id }) => id === 'oak-parquet',
    );

    assert.equal(`#${material.color.getHexString()}`, colour);

    const textures = await arrive();

    assert.equal(loaded(), 1);
    assert.equal(material.map, textures[0]);
    assert.equal(material.color.getHexString(), 'ffffff');

    // The floor is in metres, and the texture shows this much of it.
    for (const { repeat } of textures) {
        assert.ok(Math.abs(repeat.x - 1000 / width) < 1e-9);
        assert.ok(Math.abs(repeat.y - 1000 / depth) < 1e-9);
    }

    floors.keepOnly(new Set(['oak-parquet']));
    assert.ok(textures.every(({ isDisposed }) => !isDisposed));
    floors.keepOnly(new Set());
    assert.ok(textures.every(({ isDisposed }) => isDisposed));
});

await test('textures that come too late are given back', async () => {
    const { floors, arrive, loaded } = setUpFiles();
    const material = floors.get('carpet');

    floors.dispose();

    const textures = await arrive();

    assert.equal(textures.length, 3);
    assert.ok(textures.every(({ isDisposed }) => isDisposed));
    assert.equal(material.map, null);
    assert.equal(loaded(), 0);
});

await test('a floor keeps its colour when a texture is missing', async () => {
    const { asked, floors, loaded } = setUpFiles();
    const material = floors.get('concrete');
    const error = console.error;
    const colour = material.color.getHexString();
    const found = new Texture();
    let isDisposed = false;

    found.addEventListener('dispose', () => (isDisposed = true));
    console.error = () => {};
    asked[0].resolve(found);
    asked[1].reject(new Error('gone'));
    asked[2].reject(new Error('gone'));
    await settle();
    console.error = error;

    assert.equal(material.color.getHexString(), colour);
    assert.equal(material.map, null);
    assert.equal(isDisposed, true);
    assert.equal(loaded(), 0);
});

/** Metres on the texture for each metre of the floor, along x and y. */
function texturePlaces(plan) {
    // Nothing loads files in this test.
    const load = globalThis.document;

    globalThis.document = {
        createElementNS: () => new EventTarget(),
    };

    const layer = createFloorLayer(createMaterials(), () => {});

    layer.update({ plan, items: [], settings: COLOURS });
    globalThis.document = load;

    const { position, uv } = layer.object.children[0].geometry.attributes;

    return Array.from({ length: position.count }, (_, index) => ({
        x: position.getX(index),
        y: position.getZ(index),
        u: uv.getX(index),
        v: uv.getY(index),
    }));
}

await test('planks keep their size and place when a room grows', () => {
    const plan = paint(ROOM, { floorMaterial: 'oak-parquet' });
    const large = {
        ...plan,
        vertices: plan.vertices.map((vertex) =>
            vertex.x === 4200 ? { ...vertex, x: 7777 } : vertex,
        ),
    };

    for (const one of [plan, large]) {
        for (const { x, y, u, v } of texturePlaces(one)) {
            assert.ok(Math.abs(u - x) < 1e-5);
            assert.ok(Math.abs(v + y) < 1e-5);
        }
    }

    // A quarter turn swaps the two directions and nothing else.
    for (const { x, y, u, v } of texturePlaces(
        paint(plan, { floorRotation: 90 }),
    )) {
        assert.ok(Math.abs(u - y) < 1e-5);
        assert.ok(Math.abs(v - x) < 1e-5);
    }
});

await test('only a new colour reaches the merged walls and floors', () => {
    const materials = createMaterials();
    const layers = [createWallLayer, createFloorLayer].map((create) =>
        create(materials, () => {}),
    );
    const merged = createMerged(layers.map(({ object }) => object));
    const show = (plan, settings = COLOURS) => {
        layers.forEach((layer) => layer.update({ plan, items: [], settings }));
        merged.update();
    };
    const shows = (name, colour) => {
        const { color } = merged.object.children.find(
            ({ material }) => material === materials[name],
        ).geometry.attributes;
        const wanted = new Color(colour);

        return Array.from({ length: color.count }).some(
            (_, index) =>
                Math.abs(color.getX(index) - wanted.r) < 1e-4 &&
                Math.abs(color.getY(index) - wanted.g) < 1e-4 &&
                Math.abs(color.getZ(index) - wanted.b) < 1e-4,
        );
    };

    show(ROOM);
    assert.equal(shows('wall', '#4f7396'), false);
    assert.equal(shows('wall', COLOURS.outsideColour), true);

    const blue = paint(ROOM, { wallColour: '#4f7396', floorColour: '#123456' });

    show(blue);
    assert.equal(shows('wall', '#4f7396'), true);
    assert.equal(shows('floor', '#123456'), true);

    show(blue, { ...COLOURS, outsideColour: '#00aa00' });
    assert.equal(shows('wall', '#00aa00'), true);
    assert.equal(shows('wall', COLOURS.outsideColour), false);

    // What was not painted is not made again.
    const before = [...layers[0].object.children];

    show(blue, { ...COLOURS, outsideColour: '#00aa00' });
    assert.deepEqual(layers[0].object.children, before);
});
