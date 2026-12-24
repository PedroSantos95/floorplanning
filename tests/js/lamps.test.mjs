import assert from 'node:assert/strict';
import test from 'node:test';
import {
    Box3,
    BoxGeometry,
    Color,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PerspectiveCamera,
    ShaderLib,
    Vector3,
} from 'three';
import { withCustomModels } from '../../resources/js/editor/model/customModel.ts';
import { segmentCrossing } from '../../resources/js/editor/model/geometry.ts';
import {
    bulbOf,
    haveSameLook,
    isLit,
    lampsOnly,
    lightOf,
    setLight,
    switchAllLamps,
} from '../../resources/js/editor/model/lamps.ts';
import {
    LAMP_DIRECTIONS,
    LAMP_WALL_NUMBERS,
    lampWalls,
} from '../../resources/js/editor/model/lampWalls.ts';
import { wallSegments } from '../../resources/js/editor/model/wallSegments.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { sunOf } from '../../resources/js/editor/model/sun.ts';
import { createDaylight } from '../../resources/js/editor/view3d/daylight.ts';
import { createItemLayer } from '../../resources/js/editor/view3d/itemLayer.ts';
import { createLampLights } from '../../resources/js/editor/view3d/lampLights.ts';
import { createLampShader } from '../../resources/js/editor/view3d/lampShader.ts';
import {
    createLampTurns,
    nearestLamps,
} from '../../resources/js/editor/view3d/lampTurns.ts';
import {
    lampLighting,
    lightingAt,
} from '../../resources/js/editor/view3d/lighting.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { EMPTY, freeze, itemOf, planOf, ROOM, withOpenings } from './plans.mjs';

const modelOf = (id, light) => ({
    id,
    width: 400,
    depth: 400,
    height: 1600,
    modelUrl: `/library/${id}.glb`,
    tintable: false,
    light,
});
const LIBRARY = [
    modelOf('floor-lamp', { kind: 'point', at: [0, 1400, 0], strength: 1 }),
    modelOf('arc-lamp', { kind: 'spot', at: [0, 1500, 100], strength: 1 }),
    modelOf('pendant', { kind: 'spot', at: [0, 100, 0], strength: 3 }),
    modelOf('box', null),
];
const MODELS = new Map(LIBRARY.map((model) => [model.id, model]));

const lampAt = (id, x, y, change = {}) =>
    itemOf({
        id,
        libraryModelId: 'floor-lamp',
        x,
        y,
        width: 400,
        depth: 400,
        height: 1600,
        ...change,
    });
const all = (items) => new Set(items.map(({ id }) => id));

await test('a lamp without settings is on, at 100 percent and warm', () => {
    const lamp = lampAt('a', 0, 0);

    assert.deepEqual(lightOf(lamp), {
        isOn: true,
        strength: 100,
        colour: 'warm',
    });
    assert.equal(isLit(lamp, MODELS), true);
    assert.equal(isLit({ ...lamp, lightOn: false }, MODELS), false);
    // Nothing else gives light, also when it was a lamp before.
    assert.equal(isLit(itemOf({ lightOn: true }), MODELS), false);
});

await test('only selected lamps change, and only what is new is stored', () => {
    const items = freeze([
        lampAt('a', 0, 0),
        lampAt('b', 0, 0),
        itemOf({ id: 'box' }),
    ]);
    const next = setLight(items, new Set(['a', 'box']), MODELS, {
        strength: 63.6,
        colour: 'cool',
    });

    assert.deepEqual(next[0], {
        ...items[0],
        lightStrength: 64,
        lightColour: 'cool',
    });
    assert.equal(next[1], items[1]);
    assert.equal(next[2], items[2]);

    // The same list, so that nothing is saved and there is no step to undo.
    assert.equal(setLight(items, all(items), MODELS, { isOn: true }), items);
    assert.equal(
        setLight(next, new Set(['a']), MODELS, { strength: 64 }),
        next,
    );

    const [held] = setLight(items, all(items), MODELS, { strength: 900 });
    assert.equal(held.lightStrength, 200);
    assert.equal(
        setLight(items, all(items), MODELS, { strength: 1 })[0].lightStrength,
        10,
    );

    assert.deepEqual(lampsOnly(items.slice(0, 2), MODELS), items.slice(0, 2));
    assert.deepEqual(lampsOnly(items, MODELS), []);
});

await test('all lamps go off while one is on, and undo brings each back', () => {
    const before = freeze([
        lampAt('a', 0, 0),
        lampAt('b', 0, 0, { lightOn: false }),
        itemOf({ id: 'box' }),
    ]);
    const off = switchAllLamps(before, MODELS);

    assert.deepEqual(
        off.map((item) => isLit(item, MODELS)),
        [false, false, false],
    );
    assert.equal(off[1], before[1]);
    assert.deepEqual(
        switchAllLamps(off, MODELS).map((item) => isLit(item, MODELS)),
        [true, true, false],
    );
    assert.equal(switchAllLamps([before[2]], MODELS).length, 1);

    let shown = { items: before };
    const history = createHistory(shown, (next) => (shown = next));

    history.run(({ items }) => ({ items: switchAllLamps(items, MODELS) }));
    assert.equal(isLit(shown.items[0], MODELS), false);
    history.undo();
    assert.equal(shown.items, before);
    history.redo();
    assert.equal(isLit(shown.items[0], MODELS), false);
});

await test('the bulb goes along when a lamp is moved, turned or resized', () => {
    const arc = MODELS.get('arc-lamp');
    const lamp = lampAt('a', 1000, 2000, {
        libraryModelId: 'arc-lamp',
        rotation: 90,
        depth: 800,
        height: 800,
        elevation: 50,
    });
    const { point, height } = bulbOf(ROOM, lamp, arc);

    // Its front faces left, and it is twice as deep and half as high.
    assert.ok(Math.abs(point.x - 800) < 1e-6);
    assert.ok(Math.abs(point.y - 2000) < 1e-6);
    assert.equal(height, 50 + 750);

    // One on the ceiling hangs by its top, below walls of 2.50 m.
    const hanging = bulbOf(
        ROOM,
        lampAt('b', 1000, 1000, { mount: 'ceiling', height: 800 }),
        MODELS.get('pendant'),
    );
    assert.equal(hanging.height, 2500 - 800 + 50);
});

/** What the shader does with the numbers, without the soft edge. */
function gets(numbers, bulb, { x, y, height }) {
    const [dx, dy] = [x - bulb.point.x, y - bulb.point.y];
    const away = Math.hypot(dx, dy);
    const turn = (Math.atan2(dy, dx) * LAMP_DIRECTIONS) / (2 * Math.PI);
    const row =
        ((Math.round(turn) + LAMP_DIRECTIONS) % LAMP_DIRECTIONS) *
        LAMP_WALL_NUMBERS;
    const [first, low, high, second] = numbers.slice(row, row + 4);
    const slope = (height - bulb.height) / away;

    return away < first || (slope > low && slope < high && away < second);
}

await test('light stops at walls and goes through doors and windows', () => {
    // Three rooms in a row: a door, then a low wall, and a window outside.
    const plan = withOpenings(
        planOf(
            [
                [0, 0],
                [4000, 0],
                [8000, 0],
                [12000, 0],
                [12000, 4000],
                [8000, 4000],
                [4000, 4000],
                [0, 4000],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 4],
                [4, 5],
                [5, 6],
                [6, 7],
                [7, 0],
                [1, 6],
                [2, 5],
            ],
        ),
        { type: 'door', wallId: 'w8', offset: 2000 },
        { wallId: 'w6', offset: 2000 },
    );
    plan.walls[9].height = 1000;

    const segments = wallSegments(plan);
    const reaches = (bulb, target) => {
        const way = { start: bulb.point, end: target };
        // Every wall on the way, from the nearest.
        const met = segments
            .flatMap(({ wall, segment }) => {
                const at = segmentCrossing(way, segment);

                return at ? [{ wall, segment, at }] : [];
            })
            .map(({ wall, segment, at }) => {
                const share =
                    Math.hypot(at.x - way.start.x, at.y - way.start.y) /
                    Math.hypot(
                        way.end.x - way.start.x,
                        way.end.y - way.start.y,
                    );
                const height =
                    bulb.height + share * (target.height - bulb.height);
                const along = Math.hypot(
                    at.x - segment.start.x,
                    at.y - segment.start.y,
                );

                return {
                    share,
                    isOpen:
                        height > wall.height ||
                        plan.openings.some(
                            (one) =>
                                one.wallId === wall.id &&
                                Math.abs(one.offset - along) < one.width / 2 &&
                                height > one.sill &&
                                height < one.sill + one.height,
                        ),
                };
            })
            .sort((a, b) => a.share - b.share);

        return met.length === 0 || (met.length === 1 && met[0].isOpen);
    };
    let random = 1;
    const next = (to) => {
        random = (random * 16807) % 2147483647;

        return (random / 2147483647) * to;
    };

    for (const bulb of [
        { point: { x: 1500, y: 1700 }, height: 1400 },
        { point: { x: 6000, y: 2500 }, height: 2200 },
        { point: { x: 7000, y: 1000 }, height: 500 },
    ]) {
        const numbers = lampWalls(plan, bulb, 20000);
        let wrong = 0;
        let lit = 0;

        for (let i = 0; i < 4000; i++) {
            const target = {
                x: next(13000) - 500,
                y: next(6000) - 1000,
                height: next(2500),
            };
            const isLitUp = reaches(bulb, target);

            lit += isLitUp ? 1 : 0;
            wrong += isLitUp === gets(numbers, bulb, target) ? 0 : 1;
        }

        assert.ok(lit > 400 && lit < 3000, `${lit} points are lit`);
        // A third of a degree can miss at the edge of a door.
        assert.ok(wrong < 20, `${wrong} of 4000 points are wrong`);
    }

    // Far above the walls and with no walls at all, light goes everywhere.
    assert.equal(
        gets(
            lampWalls(EMPTY, { point: { x: 0, y: 0 }, height: 1400 }, 20000),
            { point: { x: 0, y: 0 }, height: 1400 },
            { x: 9000, y: 9000, height: 0 },
        ),
        true,
    );
});

await test('a lamp in the next room leaves a room dark, also without shadows', () => {
    const wall = planOf(
        [
            [0, -5000],
            [0, 5000],
        ],
        [[0, 1]],
    );
    const bulb = { point: { x: -1000, y: 0 }, height: 1500 };
    const numbers = lampWalls(wall, bulb, 20000);

    assert.equal(gets(numbers, bulb, { x: -10, y: 0, height: 0 }), true);
    assert.equal(gets(numbers, bulb, { x: 60, y: 0, height: 0 }), false);
    assert.equal(gets(numbers, bulb, { x: 60, y: 3000, height: 2400 }), false);
});

await test('shadows go to the nearest lamps and stay for a small difference', () => {
    const lamps = [5, 1, 3, 2, 4].map((distance) => ({
        id: `at${distance}`,
        distance,
    }));

    assert.deepEqual(nearestLamps(lamps, new Set()), ['at1', 'at2', 'at3']);
    // One that is only a little farther keeps them.
    const near = [...lamps, { id: 'held', distance: 3.3 }];
    assert.equal(nearestLamps(near, new Set(['held'])).includes('held'), true);
    assert.equal(nearestLamps(near, new Set()).includes('held'), false);
    const far = [...lamps, { id: 'held', distance: 9 }];
    assert.equal(nearestLamps(far, new Set(['held'])).includes('held'), false);
});

await test('one lamp fades out before another one takes its shadows', () => {
    const turns = createLampTurns();
    const shares = () =>
        Object.fromEntries(
            turns.turns
                .filter(({ lamp }) => lamp)
                .map(({ lamp, share }) => [lamp, share]),
        );
    let now = 0;
    const settle = () => {
        let steps = 0;

        while (turns.step((now += 16))) {
            assert.ok(++steps < 100, 'it never ends');
            assert.ok(Object.keys(shares()).length <= 3);
        }

        return steps;
    };

    turns.want(['a', 'b', 'c']);
    assert.equal(turns.step(now), true);
    assert.deepEqual(shares(), { a: 0, b: 0, c: 0 });
    assert.ok(settle() > 10);
    assert.deepEqual(shares(), { a: 1, b: 1, c: 1 });

    turns.want(['a', 'b', 'd']);
    turns.step((now += 16));
    turns.step((now += 16));
    // Still the old one, which gets weaker bit by bit.
    assert.ok(shares().c < 1 && shares().c > 0.8);
    assert.equal(shares().d, undefined);
    settle();
    assert.deepEqual(shares(), { a: 1, b: 1, d: 1 });
    assert.equal(turns.step((now += 16)), false);

    // It comes back while it fades.
    turns.want(['a', 'b', 'c']);
    turns.step((now += 16));
    turns.step((now += 16));
    turns.want(['a', 'b', 'd']);
    settle();
    assert.deepEqual(shares(), { a: 1, b: 1, d: 1 });
});

function setUpLights(items, plan = ROOM, customOf) {
    const lights = createLampLights(LIBRARY, customOf);
    const camera = new PerspectiveCamera();
    const slots = lights.object.children.filter(({ isLight }) => isLight);
    let now = 0;
    const home = { plan, items };

    camera.position.set(2, 1.6, 1.75);
    lights.update(home, true);

    const frame = () => {
        const answer = lights.prepare(camera, (now += 16));
        const drawn = slots.filter(({ shadow }) => shadow.needsUpdate);

        // What `WebGLShadowMap` does.
        drawn.forEach(({ shadow }) => (shadow.needsUpdate = false));

        return { ...answer, drawn: drawn.length };
    };

    const settle = () => {
        let drawn = 0;

        for (let i = 0; i < 100; i++) {
            const answer = frame();

            drawn += answer.drawn;

            if (!answer.goesOn) {
                return drawn + frame().drawn;
            }
        }

        return assert.fail('it never ends');
    };

    const update = (next, isPlanNew = false) => {
        Object.assign(home, next);
        lights.update({ ...home }, isPlanNew);
    };

    return { lights, camera, slots, frame, settle, update };
}

await test('the number of lights never changes, and three have shadows', () => {
    const lamps = Array.from({ length: 12 }, (_, i) =>
        lampAt(`l${i}`, 300 + i * 300, 1500),
    );
    const { slots, settle, update, camera, lights } = setUpLights(lamps);
    const on = () => slots.filter(({ intensity }) => intensity > 0);

    assert.equal(slots.length, 6);
    // One drawing for each lamp, and none after that.
    assert.equal(settle(), 3);
    assert.equal(on().length, 3);
    assert.ok(on().every(({ position }) => Math.abs(position.x - 2) < 0.7));

    // A small step changes nothing. A walk to the other end does.
    camera.position.x += 0.3;
    assert.equal(settle(), 0);
    camera.position.x = 0;
    assert.equal(settle(), 3);
    assert.ok(on().every(({ position }) => position.x < 1));

    update({ items: [] });
    settle();
    assert.equal(on().length, 0);
    assert.equal(slots.length, 6);
    assert.ok(slots.every(({ visible, castShadow }) => visible && castShadow));

    lights.setShadows(false);
    assert.ok(slots.every(({ visible }) => !visible));
    lights.dispose();
});

await test('shadows are drawn again only when something near has changed', () => {
    const lamp = lampAt('a', 1000, 1000);
    const box = itemOf({ id: 'box', x: 2000, y: 1000 });
    const far = itemOf({ id: 'far', x: 60000, y: 0 });
    const { settle, update, camera, lights } = setUpLights([lamp, box, far]);
    const redraws = (items, isPlanNew) => {
        update({ items }, isPlanNew);

        return settle();
    };

    assert.equal(settle(), 1);
    camera.position.x += 3;
    assert.equal(settle(), 0);

    // Its own light, and something out of reach.
    const dim = { ...lamp, lightStrength: 50, lightColour: 'cool' };
    assert.equal(haveSameLook([lamp, box], [dim, box]), true);
    assert.equal(haveSameLook([lamp, box], [lamp, { ...box, x: 1 }]), false);
    assert.equal(redraws([dim, box, far]), 0);
    assert.equal(redraws([dim, box, { ...far, x: 61000 }]), 0);

    // Something in its light, the lamp itself, a wall and a loaded model.
    assert.equal(redraws([dim, { ...box, x: 2500 }]), 1);
    assert.equal(redraws([{ ...dim, x: 1100 }]), 1);
    assert.equal(redraws([{ ...dim, x: 1100 }], true), 1);
    lights.showLoaded();
    assert.equal(settle(), 1);
    lights.dispose();
});

await test('an item with a custom model is no lamp, until it loses that', () => {
    const lamp = lampAt('a', 1000, 1000, { modelSource: 'custom' });
    let custom = { parts: [], outline: 'rectangle', top: [] };
    const customOf = ({ modelSource }) =>
        modelSource === 'custom' ? custom : undefined;
    const models = withCustomModels(LIBRARY, customOf);

    assert.equal(isLit(lamp, models), false);
    assert.deepEqual(lampsOnly([lamp], models), []);

    const items = [lamp];
    assert.equal(switchAllLamps(items, models), items);
    assert.equal(isLit(lampAt('b', 0, 0), models), true);

    const { slots, settle, lights } = setUpLights(items, ROOM, customOf);
    const on = () => slots.filter(({ intensity }) => intensity > 0).length;

    settle();
    assert.equal(on(), 0);

    // Its product was deleted, so the model of the library shows again.
    custom = undefined;
    lights.showLoaded();
    settle();
    assert.equal(on(), 1);
    lights.dispose();
});

await test('a lamp gives the same light with and without shadows', () => {
    const shaderOf = (lights) => {
        const material = new MeshStandardMaterial();
        const shader = {
            uniforms: {},
            fragmentShader: ShaderLib.standard.fragmentShader,
        };

        lights.applyTo(new Mesh(new BoxGeometry(), material));
        material.onBeforeCompile(shader);

        return shader;
    };
    const lamp = lampAt('a', 1000, 1000, { lightStrength: 50 });
    const { lights, slots, frame, settle } = setUpLights([lamp]);
    const { uniforms } = shaderOf(lights);
    const { colour, strength, reach } = lampLighting(lightOf(lamp), {
        strength: 1,
    });
    const total = () =>
        uniforms.lampLights.value[0].x +
        slots.reduce(
            (sum, { color, intensity }) => sum + color.r * intensity,
            0,
        );

    for (let i = 0; i < 30; i++) {
        frame();
        assert.ok(Math.abs(total() - colour.r * strength) < 1e-6);
    }

    settle();
    assert.equal(uniforms.lampCount.value, 1);
    // It has all of its light with shadows now, so the shader skips it.
    assert.equal(uniforms.lampPlaces.value[0].w, 0);

    lights.setShadows(false);
    settle();
    assert.equal(uniforms.lampPlaces.value[0].w, reach);
    assert.ok(Math.abs(total() - colour.r * strength) < 1e-6);
    lights.dispose();
});

await test('the shader of Three.js still has the places that are changed', () => {
    const shader = createLampShader();
    const material = new MeshStandardMaterial();
    const plain = new MeshBasicMaterial();
    const standard = {
        uniforms: {},
        fragmentShader: ShaderLib.standard.fragmentShader,
    };

    shader.applyTo(
        new Group().add(
            new Mesh(new BoxGeometry(), [material, plain]),
            new Group(),
        ),
    );
    material.onBeforeCompile(standard);
    assert.match(standard.fragmentShader, /uniform int lampCount;/);
    assert.match(standard.fragmentShader, /lampReaches\( i, from \)/);
    // The sun, the lamps with shadows and any others are left out when off.
    assert.ok(
        standard.fragmentShader.split('if ( directLight.visible ) RE_Direct(')
            .length > 3,
    );
    assert.equal(Object.hasOwn(plain, 'onBeforeCompile'), false);
    shader.dispose();
});

await test('only the lamp that is on glows, in its own colour', () => {
    const glow = new MeshStandardMaterial({ name: 'glow', color: '#fff1d0' });
    const metal = new MeshStandardMaterial({ name: 'metal' });
    const shape = new Group().add(
        new Mesh(new BoxGeometry(), glow),
        new Mesh(new BoxGeometry(), metal),
    );
    const layer = createItemLayer(
        createMaterials(),
        { get: () => shape },
        LIBRARY,
    );
    const materialsOf = (at) =>
        layer.object.children[at].children[0].children.map(
            ({ material }) => material,
        );
    const items = [
        lampAt('a', 0, 0),
        lampAt('b', 900, 0, { lightOn: false }),
        lampAt('c', 1800, 0, { lightColour: 'cool', lightStrength: 25 }),
    ];

    layer.update({ plan: EMPTY, items });

    const [warm, off, cool] = [0, 1, 2].map((at) => materialsOf(at)[0]);

    assert.ok(warm.emissiveIntensity > cool.emissiveIntensity);
    assert.ok(cool.emissiveIntensity > 0);
    assert.equal(off.emissiveIntensity, 0);
    assert.ok(warm.emissive.r > warm.emissive.b);
    assert.ok(cool.emissive.b > cool.emissive.r);
    // The model itself and its other parts are as they were.
    assert.deepEqual(glow.emissive, new Color(0));
    assert.equal(materialsOf(0)[1], metal);
    assert.equal(materialsOf(1)[1], metal);

    // A drag of the slider makes nothing new.
    layer.update({
        plan: EMPTY,
        items: [{ ...items[0], lightOn: false }, items[1], items[2]],
    });
    assert.equal(materialsOf(0)[0], warm);
    assert.equal(warm.emissiveIntensity, 0);

    const released = [];
    glow.addEventListener('dispose', () => assert.fail('is shared'));
    warm.addEventListener('dispose', () => released.push('warm'));
    layer.update({ plan: EMPTY, items: items.slice(1) });
    assert.deepEqual(released, ['warm']);
    layer.dispose();
});

await test('a lamp is brighter than the night and weaker than the sun', () => {
    const lamp = lampLighting(lightOf({}), { strength: 1 });
    /** Two metres away, as strong as a light from far away. */
    const near = lamp.strength / 2 ** 2;
    const night = lightingAt(-20).fillStrength;
    const noon = lightingAt(60);

    assert.ok(near > night);
    assert.ok(near < (noon.sunStrength + noon.fillStrength) / 4);
    // Where it stops nobody sees an edge.
    assert.ok(lamp.strength / lamp.reach ** 2 < night / 10);
});

await test('the shadows of a lamp do not draw those of the sun again', () => {
    const renderer = { shadowMap: {} };
    const daylight = createDaylight(renderer);
    const sun = daylight.object.children.find(({ castShadow }) => castShadow);

    daylight.setSun({ ...sunOf(ROOM, '2026-06-21'), timeMinutes: 720 });
    daylight.setContent(new Box3(new Vector3(), new Vector3(4, 2.5, 3)));
    daylight.prepareShadows();
    assert.equal(sun.shadow.autoUpdate, false);
    assert.equal(sun.shadow.needsUpdate, true);

    // It has been drawn, and nothing about the sun changes.
    sun.shadow.needsUpdate = false;
    daylight.prepareShadows();
    assert.equal(sun.shadow.needsUpdate, false);
    daylight.dispose();
});
